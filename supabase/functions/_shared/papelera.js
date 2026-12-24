// Papelera: lo que se borra queda 30 días en los ajustes compartidos (app_settings 'main', campo `papelera`) para
// poder recuperarlo desde la app. Las mismas reglas para la app (src/forms/papelera.js) y el bot de WhatsApp.
// Cada entrada es { id, col, obj, extra, borrado, por }. JavaScript puro, sin dependencias.
export const DIAS_PAPELERA = 30;
const MAX = 300;

const dias = (desde, hasta) => Math.round((Date.parse(hasta + 'T00:00:00Z') - Date.parse(desde + 'T00:00:00Z')) / 864e5);
// `hoy` es AAAA-MM-DD.
export const diasEnPapelera = (x, hoy) => dias(String(x.borrado).slice(0, 10), hoy);
export const papeleraVigente = (lista, hoy) => (lista || []).filter(x => diasEnPapelera(x, hoy) <= DIAS_PAPELERA);
// Con el mismo id de entrada no se repite: sirve para reintentar un borrado.
export const sumarAPapelera = (lista, entrada, hoy) => papeleraVigente(lista, hoy).filter(x => x.id !== entrada.id).concat([entrada]).slice(-MAX);
