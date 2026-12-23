// Recordatorio de pago a un chofer: el texto, desde cuándo debe y el pedido de la plantilla de WhatsApp.
// Lo usan la app (src/recordatorio-wa.js) y el bot (whatsapp-webhook), así dicen lo mismo. JavaScript puro:
// recibe los datos ya calculados y cómo escribir los montos.

/* `t`: deuda en pesos por tipo ({ alquiler, multas, adelantos, seguro, otras, ars, late, atraso: { … } }, atraso en semanas).
   `cuota`: { debt, late } del contrato. `patente`: puede ser más de una ("AB123CD y AC456EF").
   `financiado` y `registraPagos`: el auto es financiado, y sus cuotas se siguen en la app. */
export function textoRecordatorio({ nombre, patente, financiado, registraPagos, t, cuota, portal }, { money, moneyUSD, num1 }) {
  // "Tenés pendiente $X: alquiler $A (2 semanas de atraso), multas $B (5 semanas de atraso)."
  const sem = w => (w >= 1 ? ' (' + num1(w) + (w < 2 ? ' semana' : ' semanas') + ' de atraso)' : '');
  const mon = financiado ? moneyUSD : money;
  const deuda = () => {
    const nombres = { alquiler: 'alquiler', multas: 'multas', adelantos: 'adelantos', seguro: 'seguro', otras: 'otras deudas' };
    const partes = t ? Object.keys(nombres).filter(k => t[k] > 0).map(k => nombres[k] + ' ' + money(t[k]) + sem(t.atraso[k])) : [];
    if (financiado) {
      if (!registraPagos) return t && t.ars > 0 ? 'Tenés pendiente ' + money(t.ars) + ' (' + partes.join(', ') + '). ' : '';
      const cuotas = cuota && cuota.debt > 0 ? 'Tenés pendiente ' + mon(cuota.debt) + ' de cuotas' + sem(cuota.late) + '. ' : '';
      return cuotas + (t && t.ars > 0 ? 'Además, en pesos: ' + money(t.ars) + ' (' + partes.join(', ') + '). ' : '');
    }
    if (!t || t.ars <= 0) return cuota && cuota.debt > 0 ? 'Tenés pendiente ' + mon(cuota.debt) + sem(cuota.late) + '. ' : '';
    return 'Tenés pendiente ' + money(t.ars) + (partes.length > 1 ? ': ' + partes.join(', ') : sem(t.late)) + '. ';
  };
  const que = financiado && registraPagos ? 'la cuota' : !t || t.alquiler > 0 ? 'el alquiler' : 'lo que tenés pendiente';
  return 'Hola ' + String(nombre || '').split(' ')[0] + ', te escribo por ' + que + (patente ? (que === 'lo que tenés pendiente' ? ' con el auto ' : ' del auto ') + patente : '') + '. ' +
    deuda() +
    (portal ? 'En tu portal ves el detalle y los datos para pagar: ' + portal + ' ' : '') + '¿Cuándo podés pasar a abonarlo? Gracias.';
}

// Lo pagado cubre primero lo más viejo: devuelve desde cuándo se debe lo que queda sin pagar.
// `items`: [{ desde: 'AAAA-MM-DD', monto }].
export function desdeImpago(items, pagado) {
  let resto = pagado;
  for (const x of items.slice().sort((a, b) => String(a.desde).localeCompare(String(b.desde)))) { resto -= x.monto; if (resto < -0.5) return x.desde; }
  return '';
}

// El mensaje de plantilla para Meta. El cuerpo lleva tres variables: {{1}} nombre, {{2}} monto y {{3}} auto.
// Meta rechaza variables vacías, con saltos de línea o con varios espacios seguidos.
export function mensajePlantilla(plantilla, idioma, valores) {
  const parameters = valores.map(v => ({ type: 'text', text: String(v || '').replace(/\s+/g, ' ').trim() || '-' }));
  return { type: 'template', template: { name: plantilla, language: { code: idioma }, components: [{ type: 'body', parameters }] } };
}
