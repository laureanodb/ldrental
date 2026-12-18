// Tablas opcionales que puede faltar crear en Supabase (cajachica, app_errores…).
// Si una falta, se anota acá por unas horas para no pedirla en cada pantalla (cada pedido
// fallido deja un error 404 en la consola). "Revisar instalación" las prueba siempre.
const CLAVE = 'ld-tablas-faltantes', HORAS = 6;
const leer = () => { try { return JSON.parse(localStorage.getItem(CLAVE) || '{}') || {}; } catch (e) { return {}; } };
const escribir = o => { try { localStorage.setItem(CLAVE, JSON.stringify(o)); } catch (e) {} };

// ¿El error dice que la tabla no existe?
export const esTablaFaltante = err => !!err && (err.code === 'PGRST205' || err.code === 'PGRST204' || err.code === '42P01' || err.code === '42703' || err.status === 404 || /could not find the table|could not find the column|does not exist|relation .* does not exist|schema cache/i.test(String(err.message || err.details || '')));
export function tablaFalta(nombre) {
  const t = leer()[nombre];
  return !!t && Date.now() - t < HORAS * 3600e3;
}
export function marcarTabla(nombre, falta) {
  const o = leer();
  if (falta) o[nombre] = Date.now(); else delete o[nombre];
  escribir(o);
}
