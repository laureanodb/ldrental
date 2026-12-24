// LD Rental — notificación push diaria.
// Junta un resumen de vencimientos urgentes, choferes con deuda y multas
// pendientes, y lo manda como notificación push a todos los dispositivos
// suscriptos. Se dispara por un cron job de Postgres (ver sql/fase_push.sql)
// o se puede invocar a mano para probar: `supabase functions invoke push-diario`.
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

    const [carsRaw, paymentsRaw, multasRaw, driversRaw] = await Promise.all([
      leerTabla(sb, 'cars'),
      leerTabla(sb, 'payments'),
      leerTabla(sb, 'multas', { opcional: true }),
      // Solo para los nombres: si falla, el aviso sale igual y dice "el chofer".
      leerTabla(sb, 'drivers').catch((e: any) => { console.log(String(e)); return [] as any[]; }),
    ]);
    const nombreChofer: Record<string, string> = {};
    driversRaw.forEach((r: any) => { nombreChofer[r.id] = String((r.data && r.data.nombre) || '').split(' ')[0] || 'chofer'; });
    const cars = carsRaw.map((r: any) => Object.assign({ id: r.id }, r.data));
    const payments = paymentsRaw.map((r: any) => Object.assign({ id: r.id }, r.data));
    const multas = multasRaw.map((r: any) => Object.assign({ id: r.id }, r.data));

    let vencUrgentes = 0;
    for (const c of cars) {
      if (c.vendido || c.tipo === 'baja') continue;
      for (const k of VENC_KEYS) {
        const f = c[k]; if (!f) continue;
        if (diasHasta(f, hoy) <= AVISO_DIAS) vencUrgentes++;
      }
    }

    // Seguros vencidos o por vencer, con la patente (es lo más grave tener un auto en la calle sin seguro).
    const segVencidos = cars.filter((c: any) => !c.vendido && c.tipo !== 'baja' && c.seguro && diasHasta(c.seguro, hoy) < 0).map((c: any) => c.patente || 'auto');
    const segPorVencer = cars.filter((c: any) => !c.vendido && c.tipo !== 'baja' && c.seguro && diasHasta(c.seguro, hoy) >= 0 && diasHasta(c.seguro, hoy) <= 7).map((c: any) => c.patente || 'auto');
    const lista = (L: string[]) => L.slice(0, 3).join(', ') + (L.length > 3 ? ' y ' + (L.length - 3) + ' más' : '');
    const seguroTexto = [segVencidos.length ? 'Seguro vencido: ' + lista(segVencidos) : '', segPorVencer.length ? 'Seguro vence esta semana: ' + lista(segPorVencer) : ''].filter(Boolean).join(' · ');

    let choferesConDeuda = 0;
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
      const due = Math.max(0, (c.tipo === 'alquiler' ? esperadoAlquiler(c, hoyIso) : weeksDue * c.monto) - (!desdeTrack && corte ? (c.tipo === 'alquiler' ? esperadoAlquiler(c, String(corte.fecha)) : +corte.esperado || 0) : 0));
      const debt = Math.max(0, due - paid - ajustes);
      if (debt > 0) choferesConDeuda++;
    }

    const multasPendientes = multas.filter((m: any) => m.estado === 'pendiente' || m.estado === 'vencida').length;
    // Multas asignadas a un chofer que vencen ante el organismo en los próximos 7 días: cobrárselas antes del recargo.
    const en7 = new Date(hoy); en7.setDate(en7.getDate() + 7);
    const hasta7 = en7.toISOString().slice(0, 10);
    const porVencer = multas.filter((m: any) => m.choferId && (m.estado === 'pendiente' || m.estado === 'vencida') && !m.descontada && !m.descontadaDeposito && m.fechaLimitePago && m.fechaLimitePago >= hoyIso && m.fechaLimitePago <= hasta7)
      .sort((a: any, b: any) => String(a.fechaLimitePago).localeCompare(String(b.fechaLimitePago)));
    const pesos = (n: number) => '$ ' + Math.round(n).toLocaleString('es-AR');
    const ddmm = (f: string) => f.slice(8, 10) + '/' + f.slice(5, 7);
    const porVencerTexto = porVencer.length === 1
      ? 'Cobrale la multa a ' + (nombreChofer[porVencer[0].choferId] || 'el chofer') + ' (' + pesos(+porVencer[0].monto || 0) + ', vence ' + ddmm(porVencer[0].fechaLimitePago) + ')'
      : porVencer.length + ' multas para cobrar antes del recargo: ' + porVencer.slice(0, 2).map((m: any) => (nombreChofer[m.choferId] || 'chofer') + ' ' + pesos(+m.monto || 0)).join(', ') + (porVencer.length > 2 ? '…' : '');

    const vencTexto = vencUrgentes + ' vencimiento' + (vencUrgentes === 1 ? '' : 's') + ' urgente' + (vencUrgentes === 1 ? '' : 's');
    const deudaTexto = choferesConDeuda + ' chofer' + (choferesConDeuda === 1 ? '' : 'es') + ' con deuda';
    const multasTexto = multasPendientes + ' multa' + (multasPendientes === 1 ? '' : 's') + ' pendiente' + (multasPendientes === 1 ? '' : 's');

    if (!vencUrgentes && !choferesConDeuda && !multasPendientes && !porVencer.length && !seguroTexto) {
      return new Response(JSON.stringify({ ok: true, enviado: false, motivo: 'nada urgente' }), { headers: { 'Content-Type': 'application/json' } });
    }

    // Si no se pueden leer los dispositivos no se manda nada, como siempre.
    const subs = await leerTabla(sb, 'push_subscriptions', { columnas: 'id,endpoint,p256dh,auth,prefs,ultimo_envio' }).catch((e: any) => { console.log(String(e)); return [] as any[]; });
    let enviados = 0, fallidos = 0, agrupados = 0;
    for (const s of subs) {
      if (s.ultimo_envio === hoyIso) { agrupados++; continue; }
      const prefs = s.prefs || {};
      const partes: string[] = [];
      // El seguro vencido va siempre primero y con la patente.
      if (seguroTexto && prefs.vencimientos !== false) partes.push(seguroTexto);
      if (vencUrgentes && prefs.vencimientos !== false) partes.push(vencTexto);
      if (choferesConDeuda && prefs.deuda !== false) partes.push(deudaTexto);
      if (porVencer.length && prefs.multas !== false) partes.push(porVencerTexto);
      else if (multasPendientes && prefs.multas !== false) partes.push(multasTexto);
      if (!partes.length) continue;
      const body = partes.join(' · ');
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify({ title: 'LD Rental', body, url: './' })
        );
        enviados++;
        await sb.from('push_subscriptions').update({ ultimo_envio: hoyIso }).eq('id', s.id);
      } catch (e: any) {
        fallidos++;
        if (e && (e.statusCode === 404 || e.statusCode === 410)) {
          await sb.from('push_subscriptions').delete().eq('id', s.id);
        }
      }
    }
    return new Response(JSON.stringify({ ok: true, enviado: enviados > 0, enviados, fallidos, agrupados }), { headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: String(e) }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
});
