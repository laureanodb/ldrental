// LD Rental — resumen semanal por notificación push.
// Junta lo cobrado en los últimos 7 días, la deuda total de choferes y
// los vencimientos próximos, y lo manda como notificación push a todos
// los dispositivos suscriptos. Se dispara por un cron job aparte del
// resumen diario (ver sql/fase_push_semanal.sql), pensado para los
// lunes. Se puede invocar a mano para probar:
// `supabase functions invoke push-semanal`.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { esperadoAlquiler } from '../_shared/tarifas.js';
import { pagosDelContrato } from '../_shared/cobros-contrato.js';
import { leerTabla } from '../_shared/leer-tabla.js';

const AVISO_DIAS = 15;
// Los mismos vencimientos que la app (VENC en src/constants.js): el GNC son dos campos, oblea y prueba hidráulica.
const VENC_KEYS = ['vtv', 'seguro', 'impuesto', 'cedula', 'gncOblea', 'gncHidraulica', 'habilitacion'];

function diasHasta(fechaIso: string, hoy: Date): number {
  const d = new Date(fechaIso + 'T00:00:00');
  return Math.round((d.getTime() - hoy.getTime()) / 86400000);
}
function fmt(n: number): string {
  return Math.round(n).toLocaleString('es-AR');
}

Deno.serve(async () => {
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY')!;
    const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY')!;
    const vapidSubject = Deno.env.get('VAPID_SUBJECT') || 'mailto:admin@example.com';
    webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);

    const sb = createClient(supabaseUrl, serviceKey);
    // Hoy en Argentina (el servidor corre en UTC).
    const hoyIso = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
    const hoy = new Date(hoyIso + 'T00:00:00');
    const haceSieteDias = new Date(hoy); haceSieteDias.setDate(haceSieteDias.getDate() - 7);
    const haceSieteDiasIso = haceSieteDias.toISOString().slice(0, 10);

    const [carsRaw, paymentsRaw] = await Promise.all([leerTabla(sb, 'cars'), leerTabla(sb, 'payments')]);
    const cars = carsRaw.map((r: any) => Object.assign({ id: r.id }, r.data));
    const payments = paymentsRaw.map((r: any) => Object.assign({ id: r.id }, r.data));

    const cobradoSemana = payments.filter((p: any) => p.tipo !== 'cuota' && p.fecha >= haceSieteDiasIso)
      .reduce((a: number, p: any) => a + (+p.monto || 0), 0);
    const cobradoSemanaUSD = payments.filter((p: any) => p.tipo === 'cuota' && p.fecha >= haceSieteDiasIso)
      .reduce((a: number, p: any) => a + (+p.monto || 0), 0);

    let deudaTotal = 0, deudaTotalUSD = 0;
    for (const c of cars) {
      if (c.vendido || !(c.tipo === 'alquiler' || c.tipo === 'financiado') || !c.inicio || !c.monto) continue;
      if (c.tipo === 'financiado' && !c.registrarPagosEnApp) continue;
      const dias = Math.round((hoy.getTime() - new Date(c.inicio + 'T00:00:00').getTime()) / 86400000);
      if (dias < 0) continue;
      let weeks = Math.floor(dias / 7) + 1;
      if (c.tipo === 'financiado' && c.cuotas) weeks = Math.min(weeks, +c.cuotas);
      // Corte de deuda ("poner en cero" en la app): mismas cuentas que calc() de la app.
      const corte = c.corteDeuda && c.corteDeuda.inicio === c.inicio && c.corteDeuda.fecha ? c.corteDeuda : null;
      const desdeTrack = c.tipo === 'financiado' && c.registrarPagosDesde && c.registrarPagosDesde > c.inicio && (!corte || c.registrarPagosDesde > corte.fecha) ? String(c.registrarPagosDesde) : '';
      const desde = desdeTrack || (corte ? String(corte.fecha) : c.inicio);
      const paid = pagosDelContrato(c, payments).filter((p: any) => p.fecha >= desde)
        .reduce((a: number, p: any) => a + (+p.monto || 0), 0);
      const ajustes = (c.ajustesDeuda || []).filter((x: any) => !(corte || desdeTrack) || String(x.fecha || '') >= desde).reduce((a: number, x: any) => a + (+x.monto || 0), 0);
      let weeksDue = weeks;
      if (desdeTrack) {
        weeksDue = 0; const totalC = +c.cuotas || 0;
        for (let n = 1; n <= (totalC || weeks); n++) {
          if (totalC && n > totalC) break;
          const f = new Date(c.inicio + 'T00:00:00'); f.setDate(f.getDate() + (n - 1) * 7);
          const fi = f.toISOString().slice(0, 10); if (fi > hoyIso) break; if (fi >= desdeTrack) weeksDue++;
        }
      }
      const debt = Math.max(0, Math.max(0, (c.tipo === 'alquiler' ? esperadoAlquiler(c, hoyIso) : weeksDue * c.monto) - (!desdeTrack && corte ? (c.tipo === 'alquiler' ? esperadoAlquiler(c, String(corte.fecha)) : +corte.esperado || 0) : 0)) - paid - ajustes);
      if (c.tipo === 'financiado') deudaTotalUSD += debt; else deudaTotal += debt;
    }

    let vencProximos = 0;
    for (const c of cars) {
      if (c.vendido || c.tipo === 'baja') continue;
      for (const k of VENC_KEYS) {
        const f = c[k]; if (!f) continue;
        if (diasHasta(f, hoy) <= AVISO_DIAS) vencProximos++;
      }
    }

    const partes: string[] = [];
    partes.push('Cobrado: $' + fmt(cobradoSemana) + (cobradoSemanaUSD ? ' + US$' + fmt(cobradoSemanaUSD) : ''));
    partes.push('Deuda: $' + fmt(deudaTotal) + (deudaTotalUSD ? ' + US$' + fmt(deudaTotalUSD) : ''));
    const segVencidos = cars.filter((c: any) => !c.vendido && c.tipo !== 'baja' && c.seguro && diasHasta(c.seguro, hoy) < 0).map((c: any) => c.patente || 'auto');
    if (segVencidos.length) partes.push('Seguro vencido: ' + segVencidos.slice(0, 3).join(', ') + (segVencidos.length > 3 ? ' y ' + (segVencidos.length - 3) + ' más' : ''));
    if (vencProximos) partes.push(vencProximos + ' vencimiento' + (vencProximos === 1 ? '' : 's') + ' próximo' + (vencProximos === 1 ? '' : 's'));
    const body = partes.join(' · ');

    // Si no se pueden leer los dispositivos no se manda nada, como siempre.
    const subs = await leerTabla(sb, 'push_subscriptions', { columnas: 'id,endpoint,p256dh,auth' }).catch((e: any) => { console.log(String(e)); return [] as any[]; });
    let enviados = 0, fallidos = 0;
    for (const s of subs) {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify({ title: 'Resumen semanal', body, url: './' })
        );
        enviados++;
      } catch (e: any) {
        fallidos++;
        if (e && (e.statusCode === 404 || e.statusCode === 410)) {
          await sb.from('push_subscriptions').delete().eq('id', s.id);
        }
      }
    }
    return new Response(JSON.stringify({ ok: true, body, enviados, fallidos }), { headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: String(e) }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
});
