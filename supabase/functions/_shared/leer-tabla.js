// Lee TODAS las filas de una tabla. Supabase corta cada pedido en 1000 sin avisar (también con limit(5000)),
// y con cobros de menos la deuda sale mal. Mismo archivo para la app y las funciones del servidor.
const PAGINA = 1000;
const noExiste = e => e.code === 'PGRST205' || e.code === '42P01';

// Devuelve las filas como vienen de la base. Si falla cualquier página tira error: nunca devuelve una parte.
//   columnas: qué traer (tiene que incluir id) · filtrar: q => q.gte(...) para leer solo algunas filas
//   opcional: si la tabla todavía no se creó devuelve []; cualquier otro error se tira igual
export async function leerTabla(sb, tabla, { columnas = 'id,data', filtrar = q => q, opcional = false } = {}) {
  const filas = new Map(); // por id: si entra una fila nueva mientras se lee, otra puede venir repetida
  let desde = 0;
  for (;;) {
    const { data, error } = await filtrar(sb.from(tabla).select(columnas)).order('id').range(desde, desde + PAGINA - 1);
    if (error && opcional && noExiste(error)) return [];
    if (error || !data) throw Object.assign(new Error('No se pudo leer ' + tabla + ': ' + ((error && error.message) || 'sin respuesta')), { code: error && error.code });
    // Sigue hasta una página vacía: una página corta no alcanza como final si el servidor corta en menos de 1000.
    if (!data.length) return [...filas.values()];
    data.forEach(f => filas.set(f.id, f));
    desde += data.length;
  }
}
