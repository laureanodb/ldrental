// Errores de tipeo en marca, modelo y color de los autos: marcas mal escritas ("Volskwagen")
// y caracteres sueltos que no van ("1.3 ¡"). Se proponen; se corrigen solo si el usuario lo pide.
export const MARCAS = ['Audi', 'BAIC', 'BMW', 'Chery', 'Chevrolet', 'Citroën', 'Dodge', 'DS', 'Fiat', 'Ford', 'Haval', 'Honda', 'Hyundai', 'JAC', 'Jeep', 'Kia', 'Mercedes-Benz', 'Mitsubishi', 'Nissan', 'Peugeot', 'RAM', 'Renault', 'Suzuki', 'Toyota', 'Volkswagen'];
const plano = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '');
// Cantidad de errores entre dos palabras (letra de más, de menos, cambiada o dos letras invertidas).
function distancia(a, b) {
  const m = a.length, n = b.length; if (Math.abs(m - n) > 2) return 3;
  const d = Array.from({ length: m + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[m][n];
}
// La marca bien escrita, si la que hay parece un error de tipeo de una conocida. Si no, ''.
export function marcaCorregida(marca) {
  const p = plano(marca); if (p.length < 3) return '';
  for (const M of MARCAS) {
    const q = plano(M);
    if (p === q) return '';
    if (q.length >= 5 && distancia(p, q) <= (q.length >= 7 ? 2 : 1)) return M;
  }
  return '';
}
// Saca caracteres sueltos que no van en un nombre (¡, ¿, !, ?, *, #…) y espacios de más.
export function textoLimpio(s) {
  return String(s || '').replace(/[^\p{L}\p{N}\s.,\-/+()°'&]/gu, '').replace(/\s+/g, ' ').trim();
}
export function erroresDeTexto(c) {
  const out = [];
  const m = marcaCorregida(c.marca);
  const marcaLimpia = textoLimpio(c.marca);
  if (m) out.push({ campo: 'marca', antes: c.marca, despues: m });
  else if (c.marca && marcaLimpia !== String(c.marca).trim()) out.push({ campo: 'marca', antes: c.marca, despues: marcaLimpia });
  ['modelo', 'color'].forEach(k => { const v = c[k]; if (v && textoLimpio(v) !== String(v).trim()) out.push({ campo: k, antes: v, despues: textoLimpio(v) }); });
  return out;
}
export const listaMarcas = () => '<datalist id="lista_marcas">' + MARCAS.map(m => '<option value="' + m + '">').join('') + '</datalist>';
