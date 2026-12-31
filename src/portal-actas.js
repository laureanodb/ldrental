// Actas de entrega y devolución en el portal del chofer: las que esperan su firma y las que ya tiene, para bajar el PDF.
// Si la función portal-chofer publicada todavía no manda estos datos, no se muestra nada.
import { esc, fdate } from './utils.js';
import { nombreLado, nombreTipoActa } from '../supabase/functions/_shared/actas.js';

const nombreActa = a => 'Acta de ' + nombreTipoActa(a.tipo) + (a.patente ? ' · ' + a.patente : '');

export function actasPendientesHtml(j) {
  return (j.actasPendientes || []).map((a, i) => '<div class="sec-t">Acta para firmar</div><div class="card" id="fa_card_' + i + '" style="border-color:var(--warn);margin-bottom:14px">' +
    '<b>' + esc(nombreActa(a)) + '</b><div class="small muted">' + fdate(a.fecha) + (a.numero ? ' · N° ' + esc(a.numero) : '') + '</div>' +
    '<div class="small" style="max-height:320px;overflow:auto;border:1px solid var(--line);border-radius:8px;padding:10px;margin:8px 0">' +
      (a.contenido || []).map(([t, filas]) => '<div style="margin-bottom:8px"><b>' + esc(t) + '</b>' + (filas || []).map(([l, v]) => '<div style="overflow-wrap:anywhere">' + (l ? '<span class="muted">' + esc(l) + ':</span> ' : '') + '<span style="white-space:pre-wrap">' + esc(v) + '</span></div>').join('') + '</div>').join('') +
      ((a.fotos || []).length ? '<b>Fotos</b><div class="two" style="margin-top:4px">' + a.fotos.map(f => { const l = nombreLado(f.lado) || 'Foto'; return '<div>' + (f.url ? '<a target="_blank" rel="noopener" href="' + esc(f.url) + '"><img alt="' + l + '" src="' + esc(f.url) + '" style="width:100%;border-radius:8px;display:block"></a>' : '<span class="muted">No se pudo cargar</span>') + '<div class="small muted">' + l + '</div></div>'; }).join('') + '</div>' : '') + '</div>' +
    '<div class="small muted" style="margin-bottom:8px">Si algo no está bien, no la firmes y avisale a la empresa.</div>' +
    '<div class="two"><label class="f"><span>Nombre y apellido</span><input id="fa_nombre_' + i + '" value="' + esc(j.nombre || '') + '"></label>' +
    '<label class="f"><span>DNI</span><input id="fa_dni_' + i + '" inputmode="numeric"></label></div>' +
    '<div class="small muted" style="margin-bottom:6px">Firmá con el dedo en el recuadro</div>' +
    '<canvas id="fa_firma_' + i + '" width="600" height="180" style="width:100%;height:110px;border:1px solid var(--line);border-radius:8px;touch-action:none;background:#fff;display:block"></canvas>' +
    '<button type="button" class="btn sec sm" style="margin-top:6px" id="fa_limpiar_' + i + '">Borrar firma</button>' +
    '<label class="chk" style="margin-top:8px"><input type="checkbox" id="fa_acepto_' + i + '"><span>Leí el acta completa y estoy de acuerdo</span></label>' +
    '<button class="btn block" style="margin-top:8px" id="fa_btn_' + i + '">Firmar acta</button>' +
    '<div class="small muted" id="fa_status_' + i + '" style="margin-top:6px"></div></div>').join('');
}

export function misActasHtml(j) {
  const L = j.actas || [];
  if (!L.length) return '';
  return '<div class="sec-t">Tus actas de entrega y devolución</div>' + L.map(a => '<div class="card row between" style="gap:8px"><div><div>' + esc(nombreActa(a)) + '</div><div class="small muted">' + fdate(a.fecha) + (a.numero ? ' · N° ' + esc(a.numero) : '') + '</div></div>' +
    (a.url ? '<a class="btn sec sm" target="_blank" rel="noopener" href="' + esc(a.url) + '">Descargar</a>'
      : '<span class="small muted" style="text-align:right">' + (a.firmada ? 'Ya la firmaste. La empresa está preparando el PDF.' : 'Pedile el PDF a la empresa.') + '</span>') + '</div>').join('') +
    (L.some(a => a.url) ? '<div class="small muted" style="margin:-4px 0 12px">Si el link no abre, recargá la página.</div>' : '');
}

export function conectarActas(wrap, j, postPortal, padFirma) {
  (j.actasPendientes || []).forEach((a, i) => {
    const $w = s => wrap.querySelector('#fa_' + s + '_' + i);
    const pad = padFirma($w('firma')), btn = $w('btn'), st = $w('status');
    $w('limpiar').addEventListener('click', pad.limpiar);
    btn.addEventListener('click', async () => {
      const nombre = $w('nombre').value.trim(), dni = $w('dni').value.replace(/\D/g, '');
      if (nombre.length < 3) { st.textContent = 'Escribí tu nombre y apellido'; return; }
      if (dni.length < 6) { st.textContent = 'Escribí tu DNI'; return; }
      if (!pad.trazada()) { st.textContent = 'Falta tu firma en el recuadro'; return; }
      if (!$w('acepto').checked) { st.textContent = 'Marcá que leíste el acta y estás de acuerdo'; return; }
      btn.disabled = true; st.textContent = 'Firmando…';
      const r = await postPortal({ accion: 'firmar_acta', carId: a.carId, actaId: a.id, nombre, dni, acepto: true, firma: pad.png() });
      if (r.ok) $w('card').innerHTML = '<b style="color:var(--ok)">✓ Acta firmada</b><div class="small muted" style="margin-top:4px">Gracias, ' + esc(nombre.split(' ')[0]) + '. La empresa ya recibió tu firma. Cuando prepare el PDF, lo vas a poder descargar desde esta página.</div>';
      else { st.textContent = r.error || 'No se pudo firmar, probá de nuevo.'; btn.disabled = false; }
    });
  });
}
