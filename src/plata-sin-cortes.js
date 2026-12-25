// Que un monto como "$ 120.000" o "US$ 250" no se parta en dos renglones en pantallas angostas:
// cambia el espacio entre el símbolo y el número por uno que no corta. Solo toca el texto que se ve
// (no los campos, las notas ni lo que se exporta o se manda por WhatsApp).
const RE = /\$ (?=[-\d])/g;
const SALTEAR = new Set(['TEXTAREA', 'SCRIPT', 'STYLE', 'INPUT']);
function arreglarTexto(n) {
  if (n.nodeValue.indexOf('$ ') < 0) return;
  const p = n.parentNode;
  if (!p || SALTEAR.has(p.nodeName) || p.isContentEditable) return;
  n.nodeValue = n.nodeValue.replace(RE, '$\u00a0');
}
export function arreglarPlata(raiz) {
  if (!raiz) return;
  if (raiz.nodeType === 3) { arreglarTexto(raiz); return; }
  if (raiz.nodeType !== 1 || SALTEAR.has(raiz.nodeName)) return;
  const w = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) arreglarTexto(n);
}
export function plataSinCortes() {
  if (typeof MutationObserver === 'undefined' || !document.body) return;
  arreglarPlata(document.body);
  new MutationObserver(ms => { for (const m of ms) m.addedNodes.forEach(arreglarPlata); }).observe(document.body, { childList: true, subtree: true });
}
