// Notas de voz de WhatsApp: arma el pedido de transcripción a OpenAI y limpia la respuesta.
// Lo usa whatsapp-webhook. JavaScript puro, sin dependencias, para poder testearlo.

export const URL_TRANSCRIPCION = 'https://api.openai.com/v1/audio/transcriptions';
export const MODELO_VOZ = 'gpt-4o-mini-transcribe';
// Los audios que acepta la API, con la extensión que necesita para reconocerlos. Las notas de voz llegan como ogg.
export const AUDIOS = { 'audio/ogg': 'ogg', 'audio/opus': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/wav': 'wav', 'audio/webm': 'webm' };
// Los comandos del bot esperan los números en cifras y las patentes todo junto.
export const PISTA_VOZ = 'Mensaje en castellano rioplatense para el bot de una flota de autos de alquiler. Los montos, los kilómetros y las fechas van en cifras (100000) y las patentes todo junto, sin espacios ni guiones (AB123CD).';

export function pedidoTranscripcion(bytes, tipo, modelo) {
  const f = new FormData();
  f.append('file', new File([bytes], 'audio.' + AUDIOS[tipo], { type: tipo }));
  f.append('model', modelo || MODELO_VOZ);
  f.append('language', 'es');
  f.append('response_format', 'json');
  f.append('prompt', PISTA_VOZ);
  return f;
}
// Deja el texto como si lo hubieran escrito: en un renglón y sin el punto final que agrega la transcripción
// (si no, quedaría pegado en la descripción de los gastos y los recordatorios).
export function limpiarTranscripcion(d) {
  const s = d && typeof d.text === 'string' ? d.text.replace(/\s+/g, ' ').trim().replace(/[\s.…]+$/, '') : '';
  return /[\p{L}\p{N}]/u.test(s) ? s : '';
}
