// LD Rental — API para cargar multas en lote, con las mismas reglas que "Importar CSV".
//
// POST /functions/v1/importar-multas
//   Autenticación (una de las dos):
//     - Header  x-api-key: <MULTAS_API_TOKEN>   (secreto cargado en Supabase → Edge Functions → Secrets)
//     - Header  Authorization: Bearer <token de sesión de un usuario activo de la app>
//   Cuerpo JSON:
//     { "multas": [ { "patente": "AA199WE", "numero_acta": "Q123", "fecha": "2026-11-02", "monto": 120000, ... } ],
//       "simular": true }   ← opcional: devuelve el resultado sin guardar nada
//   Columnas: las mismas del CSV (patente, numero_acta, fecha, hora, tipo_infraccion, jurisdiccion, lugar,
//   descripcion, monto, fecha_limite_pago, estado, puntos, notas; y opcionales chofer, descontar, fecha_pago).
//   Respuesta: { ok, creadas, actualizadas, errores: [{ fila, patente, acta, motivo }], avisos, descontadas }
import { createClient } from 'npm:@supabase/supabase-js@2';
import { filasDesdeJSON, planificarImportacion } from '../_shared/multas-csv.js';
import { leerTabla } from '../_shared/leer-tabla.js';
import { anotarEnServidor } from '../_shared/historial-cambios.js';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-api-key', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const hoyAR = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const nuevoId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 14);
const ahora = () => new Date().toISOString();

// Compara sin filtrar el largo por el tiempo que tarda.
function igualSeguro(a: string, b: string) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] || 0) ^ (y[i] || 0);
  return d === 0;
}
const todas = async (sb: any, col: string) => (await leerTabla(sb, col)).map((x: any) => Object.assign({ id: x.id }, x.data || {}));
const sinId = (o: any) => { const d = { ...o }; delete d.id; return d; };
const fila = (o: any) => ({ id: o.id, data: sinId(o), updated_at: ahora() });

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, error: 'Usá POST' }, 405);
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  try {
    // ---- Quién llama ----
    let quien = { id: null as string | null, email: 'api' };
    const clave = req.headers.get('x-api-key') || '';
    const secreto = Deno.env.get('MULTAS_API_TOKEN') || '';
    if (clave) {
      if (!secreto || secreto.length < 20 || !igualSeguro(clave, secreto)) return json({ ok: false, error: 'Clave de API inválida' }, 401);
      quien = { id: null, email: 'api:importar-multas' };
    } else {
      const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
      const { data: u } = await sb.auth.getUser(jwt);
      if (!u || !u.user) return json({ ok: false, error: 'Falta autenticación: header x-api-key o la sesión de un usuario' }, 401);
      // Mismas reglas que la base (RLS): solo usuarios activos pueden cargar multas.
      const { data: p } = await sb.from('profiles').select('activo').eq('id', u.user.id).maybeSingle();
      if (p && p.activo === false) return json({ ok: false, error: 'Tu usuario no tiene acceso' }, 403);
      quien = { id: u.user.id, email: u.user.email || '' };
    }

    // ---- Datos ----
    const body = await req.json().catch(() => null);
    const lista = body && Array.isArray(body.multas) ? body.multas : null;
    if (!lista) return json({ ok: false, error: 'Mandá { "multas": [ ... ] }' }, 400);
    if (!lista.length) return json({ ok: false, error: 'La lista está vacía' }, 400);
    if (lista.length > 2000) return json({ ok: false, error: 'Máximo 2000 multas por envío' }, 400);
    const [cars, drivers, multas] = await Promise.all([todas(sb, 'cars'), todas(sb, 'drivers'), todas(sb, 'multas')]);
    const { data: cfg } = await sb.from('app_settings').select('data').eq('id', 'main').maybeSingle();
    const recargoPct = +((cfg && cfg.data && cfg.data.multaRecargoPct) ?? 10);
    const plan = planificarImportacion(filasDesdeJSON(lista), { cars, drivers, multas, hoy: hoyAR(), nuevoId, recargoPct });
    const errores = plan.errores.map((e: any) => ({ fila: e.fila, patente: e.patente, acta: e.acta, motivo: e.motivo }));
    if (body.simular) {
      return json({ ok: true, simulado: true, creadas: plan.crear.length, actualizadas: plan.actualizar.length, errores, avisos: plan.avisos, descuentos: plan.descuentos.length });
    }

    // ---- Guardar ----
    const hechos: any[] = []; // lo guardado, para anotarlo junto en el historial de cambios
    let creadas = 0;
    for (let i = 0; i < plan.crear.length; i += 200) {
      const parte = plan.crear.slice(i, i + 200);
      const r = await sb.from('multas').insert(parte.map(fila));
      if (r.error) { parte.forEach((m: any) => errores.push({ fila: null, patente: '', acta: m.numeroActa, motivo: 'no se pudo guardar: ' + r.error.message })); continue; }
      creadas += parte.length;
      parte.forEach((m: any) => hechos.push({ tabla: 'multas', id: m.id, antes: null, despues: sinId(m) }));
    }
    let actualizadas = 0;
    for (const u of plan.actualizar) {
      const cambios: Record<string, unknown> = {}; u.cambios.forEach((k: string) => { cambios[k] = u.despues[k]; });
      const { data: fresca } = await sb.from('multas').select('data').eq('id', u.despues.id).maybeSingle();
      const antes = sinId((fresca && fresca.data) || u.antes);
      const datos = { ...antes, ...cambios, actualizadaPorImportacion: u.despues.actualizadaPorImportacion };
      delete (datos as any).id;
      const r = await sb.from('multas').update({ data: datos, updated_at: ahora() }).eq('id', u.despues.id);
      if (r.error) errores.push({ fila: u.fila, patente: '', acta: u.despues.numeroActa, motivo: 'no se pudo actualizar: ' + r.error.message });
      else { actualizadas++; hechos.push({ tabla: 'multas', id: u.despues.id, antes, despues: datos }); }
    }
    // Descuentos al chofer, solo si el envío lo pide (columna descontar).
    let descontadas = 0;
    const todasMultas = new Map([...plan.crear, ...plan.actualizar.map((u: any) => u.despues)].map((m: any) => [m.id, m]));
    for (const d of plan.descuentos) {
      const m: any = todasMultas.get(d.multaId); if (!m || !m.choferId) continue;
      const total = -(Math.abs(+m.monto || 0) + (+m.recargo || 0));
      const nota = 'Multa' + (m.numeroActa ? ' Nº ' + m.numeroActa : '');
      if (d.tipo === 'deuda') {
        const { data: c } = await sb.from('cars').select('data').eq('id', m.carId).maybeSingle();
        const car = c && c.data;
        if (!car || !['alquiler', 'financiado'].includes(car.tipo)) { errores.push({ fila: null, patente: car ? car.patente : '', acta: m.numeroActa, motivo: 'no se descontó: el auto no tiene contrato activo' }); continue; }
        const ajustesDeuda = (car.ajustesDeuda || []).concat([{ id: nuevoId(), fecha: hoyAR(), monto: total, motivo: nota, multaId: m.id }]);
        const r = await sb.from('cars').update({ data: { ...car, ajustesDeuda }, updated_at: ahora() }).eq('id', m.carId);
        if (r.error) continue;
        hechos.push({ tabla: 'cars', id: m.carId, antes: car, despues: { ...car, ajustesDeuda } });
        const marcada = await sb.from('multas').update({ data: { ...sinId(m), descontada: true }, updated_at: ahora() }).eq('id', m.id);
        if (!marcada.error) hechos.push({ tabla: 'multas', id: m.id, antes: sinId(m), despues: { ...sinId(m), descontada: true } });
      } else {
        const r = await sb.from('depositos').insert(fila({ id: nuevoId(), driverId: m.choferId, fecha: hoyAR(), monto: total, tipo: 'descuento_multa', multaId: m.id, nota }));
        if (r.error) continue;
        const marcada = await sb.from('multas').update({ data: { ...sinId(m), descontadaDeposito: true }, updated_at: ahora() }).eq('id', m.id);
        if (!marcada.error) hechos.push({ tabla: 'multas', id: m.id, antes: sinId(m), despues: { ...sinId(m), descontadaDeposito: true } });
      }
      descontadas++;
    }
    await sb.from('audit_log').insert({ user_id: quien.id, user_email: quien.email, accion: 'importacion_api_multas(' + creadas + ' nuevas, ' + actualizadas + ' actualizadas)', tabla: 'multas', registro_id: null }).then(() => {}, () => {});
    await anotarEnServidor(sb, hechos, { user_id: quien.id, user_email: quien.email }, 'importacion');
    return json({ ok: true, creadas, actualizadas, errores, avisos: plan.avisos, descontadas });
  } catch (e) {
    return json({ ok: false, error: String((e as Error).message || e).slice(0, 400) }, 500);
  }
});
