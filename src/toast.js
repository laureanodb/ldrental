// Aviso corto abajo de la pantalla (módulo aparte para que el portal no cargue toda la app).
let toastT;
export function toast(m, type) {
  let t = document.querySelector('.toast'); if (t) t.remove();
  // El tipo explícito manda ('error' u 'ok'). Si no viene, se reconocen los pedidos de corrección
  // ("Poné…", "Completá…", "Elegí…", "Ya existe…", "Falta…") para que no salgan en verde.
  const esError = type === 'error' || (type !== 'ok' && /^(no se pudo|no hay|no se puede|error|inválid|falta|ya existe|primero|solo (un|el) administrador|tu usuario no)|^(?!(sí|así|ahí|acá|allá|aquí|más|después|también|además)(?=[\s,.:]|$))[a-záéíóúñ]+[áéí](?=[\s,.:]|$)/i.test(String(m)));
  t = document.createElement('div'); t.className = 'toast ' + (esError ? 'bad' : 'ok');
  t.textContent = (esError ? '⚠ ' : '✓ ') + m;
  document.body.appendChild(t);
  clearTimeout(toastT); toastT = setTimeout(() => t.remove(), Math.min(9000, Math.max(3200, String(m).length * 55)));
}
