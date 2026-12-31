// Actas de entrega y devolución: firma desde el portal, qué actas ve cada chofer, fotos por lado y actas viejas.
// Datos inventados; la función portal-chofer es el código real contra una base en memoria.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { usarBaseFalsa } from './helpers/base-falsa.js';
import { cargarFuncion } from './helpers/funciones.js';
import { S, setSb, setAs } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import * as acta from '../src/forms/acta.js';
import { carForm } from '../src/forms/car.js';
import { initPortal } from '../src/portal.js';
import { actasPendientesHtml, misActasHtml } from '../src/portal-actas.js';
import { nombreCampo, valorLegible } from '../src/forms/historial-cambios-ui.js';
import { LADOS, actasDelChofer, estadoActa, impedimentoFirmaActa, ultimaEntrega } from '../supabase/functions/_shared/actas.js';

// PDF de mentira: anota lo que se dibuja.
const pdfs = vi.hoisted(() => []);
vi.mock('jspdf', () => ({ jsPDF: class {
  constructor() {
    const pdf = { pasos: [], archivo: '' }; pdfs.push(pdf);
    // Sin `then`: si no, al devolverlo de una función async parece una promesa que nunca termina.
    return new Proxy({}, { get: (_t, k) => k === 'then' ? undefined : k === 'internal' ? { pageSize: { getWidth: () => 210, getHeight: () => 297 } }
      : k === 'splitTextToSize' ? t => [t] : k === 'getNumberOfPages' ? () => 1 : k === 'output' ? () => new Blob(['pdf'], { type: 'application/pdf' })
      : k === 'save' ? n => { pdf.archivo = n; } : (...a) => { pdf.pasos.push([k, ...a]); } });
  }
} }));
const textos = p => p.pasos.filter(x => x[0] === 'text').flatMap(x => x[1]);
const imagenes = p => p.pasos.filter(x => x[0] === 'addImage');

const VACIO = ['payments', 'gastos', 'proveedores', 'sanciones', 'prospectos', 'inspecciones', 'mantenimientos', 'multas', 'depositos', 'siniestros', 'recordatorios', 'encuestas', 'repuestos'];
const PNG = 'data:image/png;base64,' + btoa('firma');
const VIEJA = { id: 'v1', tipo: 'entrega', fecha: '2026-11-01', choferId: 'd1', km: 1000, combustible: 'Lleno', limpieza: 'Limpio', elementos: [], observaciones: '', numero: 'ACT-00000001', archivo: '2026/vieja.pdf', danosNuevos: [] };
const PEDIDA = { id: 'p1', tipo: 'devolucion', fecha: '2026-12-30', choferId: 'd1', km: 5000, numero: 'ACT-00000002', archivo: '', pedidoFirma: '2026-12-30T12:00:00Z', contenido: [['Vehículo', [['Auto', 'Fiat <b>Cronos</b>']]]], fotos: [{ lado: 'frente', id: '2026/frente.jpg' }], firmaEmpresa: '2026/empresa.png' };
const FIRMA = { firmadoEn: '2026-12-30T15:00:00Z', firmaPath: '2026/firma-acta-1.png', nombreFirmante: 'Ana Prueba', dniFirmante: '30111222', ip: '1.2.3.4' };
const FOTOS = [
  { id: '2026/wsp.jpg', name: 'entrega-2026-12-29-AA111AA.jpg', cat: 'fotos', type: 'image/jpeg', fecha: '2026-12-29' },
  { id: '2026/portal.jpg', name: 'foto-chofer.jpg', cat: 'fotos', type: 'image/jpeg', fecha: '2026-12-30', subidoPorChofer: true },
  { id: '2026/seguro.jpg', name: 'poliza.jpg', cat: 'seguro', type: 'image/jpeg', fecha: '2026-12-30' },
  { id: 'l1', name: 'link', cat: 'fotos', link: 'https://ejemplo.test/x', fecha: '2026-12-30' },
];
const auto = o => ({ id: 'c1', patente: 'AA111AA', marca: 'Fiat', modelo: 'Cronos', tipo: 'alquiler', choferId: 'd1', km: 4000, inicio: '2026-11-01', monto: 1000, ...o });
const CHOFERES = [{ id: 'd1', nombre: 'Ana Prueba', tel: '1155550101', portalToken: 'tok' }, { id: 'd2', nombre: 'Beto Prueba', portalToken: 'tok2' }];
const el = id => document.getElementById(id);
const copia = x => JSON.parse(JSON.stringify(x));
let base, subidas, borradas, bajadas, noEstan, corte;

function cargar(c, drivers = CHOFERES) {
  base = usarBaseFalsa({ cars: [c], drivers });
  base.cliente.storage = { from: () => ({
    createSignedUrl: async p => ({ data: { signedUrl: 'http://firmado/' + p } }),
    download: async p => { bajadas.push(p); return corte ? { data: null, error: { message: 'Failed to fetch' } } : noEstan.includes(p) ? { data: null, error: { message: 'Object not found' } } : { data: new Blob([p], { type: 'image/png' }), error: null }; },
  }) };
  VACIO.forEach(k => { S[k] = []; });
  S.cars = [copia(c)]; S.drivers = copia(drivers); tocarDatos();
}
const guardado = () => base.filas('cars')[0];
const aviso = () => (document.querySelector('.toast') || {}).textContent || '';
const elegirFoto = (id, ...nombres) => Object.defineProperty(el(id), 'files', { configurable: true, writable: true, value: nombres.map(n => new File(['x'], n, { type: 'image/jpeg' })) });
function firmar(id) {
  const cv = el(id); cv.setPointerCapture = () => {};
  cv.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 180 });
  ['pointerdown', 'pointermove', 'pointerup'].forEach((t, i) => cv.dispatchEvent(Object.assign(new Event(t), { clientX: 10 * i, clientY: 10 * i, pointerId: 1 })));
}
const usar = (id, valor) => { const s = [...document.querySelectorAll('.ac_ex')].find(x => x.dataset.id === id); s.value = valor; acta.actaFotoExistente(s); };
const remota = () => { el('ac_remota').checked = true; acta.actaFirmaRemota(); };

let numeros;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 31, 12));
  localStorage.clear(); pdfs.length = 0; subidas = []; borradas = []; bajadas = []; noEstan = []; corte = false;
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
  S.profilesEnabled = false; S.profile = null; S.user = null;
  numeros = settings.docNumeros; settings.docNumeros = { acta: 10 };
  setAs({ upload: async b => { const id = '2026/sub' + (subidas.length + 1); subidas.push({ id, type: b.type }); return { id, contentType: b.type, sizeBytes: b.size }; }, delete: async id => { borradas.push(id); } });
  Object.assign(window, { render: () => {}, scrollTo: () => {}, carForm });
  vi.stubGlobal('createImageBitmap', async f => { if (f.name === 'rota.jpg') throw new Error('ilegible'); return { width: 800, height: 600 }; });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(new Proxy({}, { get: () => () => {}, set: () => true }));
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function () { return PNG; });
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(ok => ok(new Blob(['x'], { type: 'image/jpeg' })));
});
afterEach(() => { settings.docNumeros = numeros; setSb(null); setAs(null); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe('reglas', () => {
  it('estados: vieja, pendiente, firmada, cancelada; si firmó antes de la cancelación vale la firma', () => {
    const c = auto({ firmasActas: { p1: FIRMA } });
    expect(estadoActa(auto(), VIEJA)).toBe('comun');
    expect(estadoActa(auto(), PEDIDA)).toBe('pendiente');
    expect(estadoActa(c, PEDIDA)).toBe('firmada');
    expect(estadoActa(auto(), { ...PEDIDA, cancelada: 'x' })).toBe('cancelada');
    expect(estadoActa(c, { ...PEDIDA, cancelada: 'x' })).toBe('firmada');
  });
  it('cada chofer ve solo las actas donde él es el chofer, aunque el auto sea de otro', () => {
    const cars = [auto({ choferId: 'd2', actas: [VIEJA, PEDIDA, { ...VIEJA, id: 'v2', choferId: 'd2' }, { ...VIEJA, id: 'v3', choferId: '' }, { ...PEDIDA, id: 'x', cancelada: 'x' }] }), { id: 'c2', choferId: 'd1' }];
    expect(actasDelChofer(cars, 'd1').map(x => [x.a.id, x.estado])).toEqual([['p1', 'pendiente'], ['v1', 'comun']]);
    expect(actasDelChofer(cars, 'd2').map(x => x.a.id)).toEqual(['v2']);
    expect(actasDelChofer(cars, '')).toEqual([]);
  });
  it('para firmar tiene que ser suya y estar pendiente', () => {
    const c = auto({ actas: [VIEJA, PEDIDA] });
    expect(impedimentoFirmaActa(c, 'p1', 'd1')).toBeNull();
    expect(impedimentoFirmaActa(c, 'p1', 'd2').status).toBe(403);
    expect(impedimentoFirmaActa(c, 'v1', 'd1').status).toBe(409);
    expect(impedimentoFirmaActa(null, 'p1', 'd1').status).toBe(403);
  });
  it('la última entrega no cuenta las canceladas', () => {
    expect(ultimaEntrega(auto({ actas: [VIEJA, { ...PEDIDA, tipo: 'entrega', cancelada: 'x' }] })).id).toBe('v1');
    expect(ultimaEntrega(auto())).toBeUndefined();
  });
  it('en el historial de cambios se lee claro', () => {
    expect(nombreCampo('firmasActas')).toBe('Actas firmadas desde el portal');
    expect(valorLegible('firmasActas', { p1: FIRMA })).toMatch(/^Ana Prueba el 30\/12\/2026/);
  });
});

describe('firmada en el mismo celular', () => {
  it('sin nada nuevo, el acta se guarda y se ve igual que siempre', async () => {
    cargar(auto({ actas: [VIEJA] })); acta.actaForm('c1', 'devolucion');
    await acta.guardarActa('c1', 'devolucion');
    expect(aviso()).toContain('Faltan las firmas'); expect(pdfs).toHaveLength(0);
    firmar('ac_f1'); firmar('ac_f2'); el('ac_obs').value = 'Rayón';
    await acta.guardarActa('c1', 'devolucion');
    const c = guardado();
    expect(c.actas[0]).toEqual(VIEJA);
    expect(Object.keys(c.actas[1]).sort()).toEqual(Object.keys(VIEJA).sort());
    expect(c.actas[1]).toMatchObject({ numero: 'ACT-00000011', archivo: '2026/sub1', km: 4000, observaciones: 'Rayón' });
    expect(c.files).toEqual([expect.objectContaining({ id: '2026/sub1', cat: 'acta', name: 'acta-devolucion-AA111AA-2026-12-31.pdf' })]);
    const T = textos(pdfs[0]);
    expect(T).toEqual(expect.arrayContaining(['Vehículo', 'Fiat Cronos · Patente AA111AA', '4.000 km (3.000 km desde la entrega del 01/11/2026)', 'Elementos', 'Sin daños marcados', 'Observaciones', 'Rayón', 'Firma del chofer: Ana Prueba']));
    expect(T.join()).not.toMatch(/Fotos|portal/);
    expect(imagenes(pdfs[0]).filter(x => x[2] === 'PNG')).toHaveLength(2);
  });
  it('fotos por lado: cada una con su nombre debajo, en orden, y las sueltas aparte', async () => {
    cargar(auto()); acta.actaForm('c1', 'entrega'); firmar('ac_f1'); firmar('ac_f2');
    LADOS.forEach(([k]) => expect(el('ac_lado_' + k)).not.toBeNull());
    elegirFoto('ac_lado_tablero', 't.jpg'); elegirFoto('ac_lado_frente', 'f.jpg'); elegirFoto('ac_fotos', '1.jpg', '2.jpg');
    acta.actaFotoLado('frente'); expect(el('ac_ladoTxt_frente').textContent).toContain('Foto nueva');
    await acta.guardarActa('c1', 'entrega');
    const T = textos(pdfs[0]);
    expect(T.slice(T.indexOf('Fotos por lado'), T.indexOf('Fotos') + 1)).toEqual(['Fotos por lado', 'Frente', 'Tablero', 'Fotos']);
    const J = imagenes(pdfs[0]).filter(x => x[2] === 'JPEG');
    expect(J).toHaveLength(4);
    expect(J[0][5] / J[0][6]).toBeCloseTo(800 / 600); // sin deformar
    expect(guardado().actas[0].fotos).toEqual([{ lado: 'frente' }, { lado: 'tablero' }]);
  });
  it('usa fotos de los archivos sin volver a subirlas: solo imágenes de "fotos"', async () => {
    cargar(auto({ files: FOTOS })); acta.actaForm('c1', 'entrega'); firmar('ac_f1'); firmar('ac_f2');
    acta.actaVerExistentes('c1');
    expect([...document.querySelectorAll('.ac_ex')].map(s => s.dataset.id)).toEqual(['2026/portal.jpg', '2026/wsp.jpg']);
    usar('2026/portal.jpg', 'frente'); usar('2026/wsp.jpg', 'frente'); // el mismo lado: queda la última
    expect(document.querySelector('.ac_ex').value).toBe(''); expect(el('ac_ladoTxt_frente').textContent).toContain('De los archivos');
    usar('2026/portal.jpg', 'auto');
    await acta.guardarActa('c1', 'entrega');
    expect(bajadas).toEqual(['2026/wsp.jpg', '2026/portal.jpg']);
    expect(subidas).toHaveLength(1); // solo el PDF
    expect(guardado().actas[0].fotos).toEqual([{ lado: 'frente', id: '2026/wsp.jpg' }, { lado: '', id: '2026/portal.jpg' }]);
    expect(guardado().files.slice(0, 4)).toEqual(FOTOS);
  });
  it('muchas fotos: se ven de a tandas sin perder lo elegido', () => {
    cargar(auto({ files: Array.from({ length: 40 }, (_, i) => ({ ...FOTOS[0], id: '2026/n' + i + '.jpg' })) }));
    acta.actaForm('c1', 'entrega'); acta.actaVerExistentes('c1'); usar('2026/n39.jpg', 'interior');
    expect(el('ac_verEx').textContent).toBe('Ver más (10)');
    acta.actaVerExistentes('c1');
    expect(document.querySelectorAll('.ac_ex')).toHaveLength(40); expect(document.querySelector('.ac_ex').value).toBe('interior');
  });
  it('no sale con fotos de menos: ilegible, corte de internet o más de 4 sueltas', async () => {
    cargar(auto({ files: FOTOS })); acta.actaForm('c1', 'entrega'); firmar('ac_f1'); firmar('ac_f2');
    elegirFoto('ac_lado_atras', 'rota.jpg'); await acta.guardarActa('c1', 'entrega');
    expect(aviso()).toContain('la foto de Atrás');
    elegirFoto('ac_lado_atras'); acta.actaVerExistentes('c1'); usar('2026/wsp.jpg', 'interior'); corte = true;
    await acta.guardarActa('c1', 'entrega'); expect(aviso()).toContain('no se pudo bajar la foto de Interior');
    corte = false; usar('2026/portal.jpg', 'auto'); elegirFoto('ac_fotos', '1.jpg', '2.jpg', '3.jpg', '4.jpg');
    await acta.guardarActa('c1', 'entrega'); expect(aviso()).toContain('Son hasta 4');
    expect(pdfs).toHaveLength(0); expect(guardado().actas).toBeUndefined(); expect(settings.docNumeros.acta).toBe(10);
  });
});

describe('mandarla a firmar por el portal', () => {
  const mandar = async (tipo = 'entrega') => { acta.actaForm('c1', tipo); remota(); firmar('ac_f2'); await acta.guardarActa('c1', tipo); };
  it('queda esperando con el texto, las fotos y la firma de la empresa, y ofrece el link sin mandar nada', async () => {
    cargar(auto({ files: FOTOS })); const abrir = vi.spyOn(window, 'open').mockImplementation(() => {});
    acta.actaForm('c1', 'entrega'); remota();
    expect(el('ac_f1Box').style.display).toBe('none'); expect(el('ac_btn').textContent).toBe('Mandar a firmar');
    await acta.guardarActa('c1', 'entrega'); expect(aviso()).toContain('Falta la firma de la empresa');
    firmar('ac_f2'); el('ac_km').value = '4500'; elegirFoto('ac_lado_frente', 'f.jpg');
    acta.actaVerExistentes('c1'); usar('2026/wsp.jpg', 'interior');
    await acta.guardarActa('c1', 'entrega');
    const c = guardado(), a = c.actas[0];
    expect(a).toMatchObject({ choferId: 'd1', numero: 'ACT-00000011', archivo: '', firmaEmpresa: '2026/sub1', fotos: [{ lado: 'frente', id: '2026/sub2' }, { lado: 'interior', id: '2026/wsp.jpg' }] });
    expect(estadoActa(c, a)).toBe('pendiente'); expect(a.contenido[0][1][0]).toEqual(['Auto', 'Fiat Cronos · Patente AA111AA']);
    expect(c.km).toBe(4500); expect(c.files).toEqual(FOTOS); expect(pdfs).toHaveLength(0);
    expect(el('modal').textContent).toContain('La app no le manda nada');
    expect(decodeURIComponent(el('modal').querySelector('a.btn').href)).toContain('#/portal/d1/tok');
    expect(abrir).not.toHaveBeenCalled(); expect(globalThis.fetch).not.toHaveBeenCalled();
  });
  it.each([
    ['sin chofer', { choferId: '' }, CHOFERES, 'Elegí el chofer'],
    ['sin link del portal', {}, [{ id: 'd1', nombre: 'Ana' }], 'Primero generá el link'],
    ['chofer dado de baja', {}, [{ ...CHOFERES[0], inactivo: true }], 'no está activo'],
  ])('no la manda: %s', async (_n, o, drivers, texto) => {
    cargar(auto(o), drivers); await mandar();
    expect(aviso()).toContain(texto); expect(subidas).toEqual([]); expect(guardado().actas).toBeUndefined();
  });
  it('en modo consulta no sube nada; si falla el guardado, no deja archivos sueltos', async () => {
    cargar(auto()); localStorage.setItem('flota-modoconsulta-hasta', '2099-01-01');
    await mandar(); expect(subidas).toEqual([]);
    localStorage.clear(); base.fallar('cars', 'sin permiso'); await mandar();
    expect(subidas).toHaveLength(1); expect(borradas).toEqual(['2026/sub1']);
  });
  it('la pendiente se ve en la ficha aunque haya más nuevas; se cancela sin borrarla', async () => {
    const nuevas = [1, 2, 3, 4].map(i => ({ ...VIEJA, id: 'n' + i, fecha: '2026-12-31' }));
    cargar(auto({ actas: [PEDIDA, ...nuevas] })); carForm('c1');
    expect(document.querySelector('#seccionActas [data-acta="p1"]').textContent).toContain('esperando la firma del chofer');
    await acta.cancelarFirmaActa('c1', 'p1');
    expect(guardado().actas).toHaveLength(5); expect(guardado().actas[0]).toMatchObject({ ...PEDIDA, cancelada: expect.any(String) });
    expect(document.querySelector('[data-acta="p1"]')).toBeNull();
  });
  it('firmada: genera el PDF con las dos firmas y queda en los archivos como las demás', async () => {
    cargar(auto({ actas: [VIEJA, PEDIDA], firmasActas: { p1: FIRMA }, files: FOTOS })); carForm('c1');
    expect(document.querySelector('[data-acta="p1"]').textContent).toContain('Generar y descargar');
    await acta.generarActaFirmada('c1', 'p1');
    const p = pdfs[0], T = textos(p).join('\n');
    expect(bajadas).toEqual(['2026/firma-acta-1.png', '2026/empresa.png', '2026/frente.jpg']);
    expect(p.archivo).toBe('acta-devolucion-AA111AA-2026-12-30.pdf');
    expect(T).toContain('Fiat <b>Cronos</b>'); expect(T).toContain('Frente'); expect(T).toContain('N° ACT-00000002');
    expect(T).toMatch(/desde su portal el 30\/12\/2026.*por Ana Prueba, DNI 30111222/);
    expect(guardado().actas[1]).toEqual({ ...PEDIDA, archivo: '2026/sub1' });
    expect(guardado().files.at(-1)).toMatchObject({ id: '2026/sub1', cat: 'acta' });
    expect(settings.docNumeros.acta).toBe(10); // conserva el número que ya tenía
    expect(document.querySelector('[data-acta="p1"]')).toBeNull(); expect(el('seccionActas').textContent).toContain('firmada desde el portal');
  });
  it('si borraron una foto lo dice en el PDF; sin internet no sale; pendiente tampoco', async () => {
    cargar(auto({ actas: [PEDIDA] })); await acta.generarActaFirmada('c1', 'p1'); expect(pdfs).toHaveLength(0);
    cargar(auto({ actas: [PEDIDA], firmasActas: { p1: FIRMA } })); corte = true;
    await acta.generarActaFirmada('c1', 'p1'); expect(pdfs).toHaveLength(0);
    corte = false; noEstan = ['2026/frente.jpg']; await acta.generarActaFirmada('c1', 'p1');
    expect(textos(pdfs[0]).join('\n')).toContain('Frente (ya no están en los archivos del auto)');
  });
});

describe('función portal-chofer', () => {
  let db;
  beforeEach(() => {
    db = { app_settings: [], push_subscriptions: [{ id: 's', endpoint: 'equipo' }], historial_cambios: [], payments: [], multas: [], depositos: [], gastos: [], mantenimientos: [], drivers: copia(CHOFERES),
      cars: [copia(auto({ choferId: 'd2', actas: [VIEJA, PEDIDA, { ...VIEJA, id: 'v2', choferId: 'd2', archivo: '' }] }))] };
  });
  const ver = (id, t) => cargarFuncion('portal-chofer', db).pedir('http://f/?id=' + id + '&t=' + t);
  const firma = (o = {}, f = cargarFuncion('portal-chofer', db)) => f.pedir('http://f/', { method: 'POST', headers: { 'x-forwarded-for': '1.2.3.4' }, body: { id: 'd1', t: 'tok', accion: 'firmar_acta', carId: 'c1', actaId: 'p1', nombre: 'Ana Prueba', dni: '30.111.222', acepto: true, firma: PNG, ...o } });

  it('manda a cada chofer solo lo suyo, y de la pendiente nunca un PDF ni la firma de la empresa', async () => {
    db.cars[0].actas[1].archivo = '2026/no-deberia.pdf';
    const j = await ver('d1', 'tok');
    expect(j.actas).toEqual([{ id: 'v1', carId: 'c1', patente: 'AA111AA', tipo: 'entrega', fecha: '2026-11-01', numero: 'ACT-00000001', firmada: false, url: 'http://firmado/2026/vieja.pdf' }]);
    expect(j.actasPendientes).toEqual([expect.objectContaining({ id: 'p1', contenido: PEDIDA.contenido, fotos: [{ lado: 'frente', url: 'http://firmado/2026/frente.jpg' }] })]);
    expect(JSON.stringify(j)).not.toMatch(/no-deberia|empresa\.png/);
    const k = await ver('d2', 'tok2');
    expect(k.actas.map(a => [a.id, a.url])).toEqual([['v2', '']]); expect(k.actasPendientes).toEqual([]);
  });
  it('sin actas, o con actas rotas, el portal se ve igual', async () => {
    db.cars[0].actas = null; expect(await ver('d1', 'tok')).toMatchObject({ ok: true, actas: [], actasPendientes: [] });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    db.cars[0].actas = { raro: 1 }; expect(await ver('d1', 'tok')).toMatchObject({ ok: true, actas: [], actasPendientes: [] });
  });
  it('firma: guarda quién, cuándo e IP, avisa solo al equipo y no toca las actas', async () => {
    const antes = copia(db.cars[0].actas), f = cargarFuncion('portal-chofer', db);
    expect(await firma({}, f)).toEqual({ ok: true });
    expect(db.cars[0].firmasActas).toEqual({ p1: expect.objectContaining({ nombreFirmante: 'Ana Prueba', dniFirmante: '30111222', ip: '1.2.3.4', firmaPath: f.subidas[0].path }) });
    expect(db.cars[0].actas).toEqual(antes);
    expect(f.destinos).toEqual(['equipo']); expect(f.mensajes).toEqual([]);
    expect(db.historial_cambios.map(h => [h.campo, h.user_email])).toEqual([['firmasActas', 'Portal del chofer: Ana Prueba']]);
    const j = await ver('d1', 'tok');
    expect(j.actasPendientes).toEqual([]); expect(j.actas[0]).toMatchObject({ id: 'p1', firmada: true, url: '' });
    expect(await firma()).toEqual({ ok: false, error: 'Esta acta ya fue firmada' });
  });
  it.each([
    ['otro chofer, aunque tenga el auto', { id: 'd2', t: 'tok2' }, 403], ['token equivocado', { t: 'x' }, 403], ['un acta vieja', { actaId: 'v1' }, 409],
    ['otro auto', { carId: 'c9' }, 403], ['sin DNI', { dni: '' }, 400], ['sin aceptar', { acepto: false }, 400], ['sin firma', { firma: '' }, 400],
  ])('no deja firmar: %s', async (_n, o, estado) => {
    const f = cargarFuncion('portal-chofer', db);
    expect((await firma(o, f)).ok).toBe(false);
    expect(f.estados).toEqual([estado]); expect(f.subidas).toEqual([]); expect(db.cars[0].firmasActas).toBeUndefined();
  });
  it('si la cancelan mientras firma, no la guarda; si cargan otra acta en el medio, quedan las dos cosas', async () => {
    const enElMedio = cambio => { let ya = false; const f = cargarFuncion('portal-chofer', db, { antesDeGuardar: async t => {
      if (ya || t !== 'cars') return; ya = true;
      const { data } = await f.base.from('cars').select('id,data').eq('id', 'c1').maybeSingle();
      await f.base.from('cars').update({ data: { ...data.data, actas: cambio(data.data.actas) }, updated_at: '2026-01-01T00:00:00.000Z' }).eq('id', 'c1');
    } }); return f; };
    expect(await firma({}, enElMedio(L => L.concat([{ ...VIEJA, id: 'otra' }])))).toEqual({ ok: true });
    expect(db.cars[0].actas.map(a => a.id)).toEqual(['v1', 'p1', 'v2', 'otra']); expect(db.cars[0].firmasActas.p1).toBeTruthy();
    delete db.cars[0].firmasActas;
    expect(await firma({}, enElMedio(L => L.map(a => (a.id === 'p1' ? { ...a, cancelada: 'x' } : a))))).toEqual({ ok: false, error: 'Esta acta ya no está para firmar' });
    expect(db.cars[0].firmasActas).toBeUndefined();
  });
});

describe('pantalla del portal', () => {
  const pend = { id: 'p1', carId: 'c1', patente: 'AA111AA', tipo: 'devolucion', fecha: '2026-12-30', numero: 'ACT-2', contenido: PEDIDA.contenido, fotos: [{ lado: 'frente', url: 'http://firmado/f.jpg' }, { lado: 'atras', url: '' }] };
  it('con la función sin publicar no muestra nada nuevo', () => { expect(actasPendientesHtml({})).toBe(''); expect(misActasHtml({})).toBe(''); });
  it('muestra el acta con sus fotos, escapa el texto y dice qué pasa con cada PDF', () => {
    const h = actasPendientesHtml({ nombre: 'Ana', actasPendientes: [pend] });
    expect(h).toContain('Acta de devolución · AA111AA'); expect(h).toContain('Fiat &lt;b&gt;Cronos'); expect(h).toContain('alt="Frente"'); expect(h).toContain('No se pudo cargar');
    const L = misActasHtml({ actas: [{ ...pend, url: 'http://firmado/a.pdf' }, { ...pend, url: '', firmada: true }, { ...pend, url: '' }] });
    expect(L.match(/Descargar</g)).toHaveLength(1); expect(L).toContain('está preparando el PDF'); expect(L).toContain('Pedile el PDF');
  });
  it('pide nombre, DNI, firma y aceptar antes de mandarla', async () => {
    const pedidos = [];
    vi.stubGlobal('fetch', vi.fn(async (u, o) => {
      if (o && o.method === 'POST') { pedidos.push(JSON.parse(o.body)); return { ok: true, json: async () => ({ ok: true }) }; }
      return { ok: true, json: async () => ({ ok: true, nombre: 'Ana Prueba', autos: [], actasPendientes: [pend] }) };
    }));
    await initPortal('d1', 'tok');
    const tocar = async () => { el('fa_btn_0').click(); await new Promise(ok => setTimeout(ok, 5)); };
    await tocar(); expect(el('fa_status_0').textContent).toContain('DNI');
    el('fa_dni_0').value = '30.111.222'; await tocar(); expect(el('fa_status_0').textContent).toContain('Falta tu firma');
    const cv = el('fa_firma_0'); cv.onpointerdown({ clientX: 1, clientY: 1 }); cv.onpointermove({ clientX: 9, clientY: 9 });
    await tocar(); expect(el('fa_status_0').textContent).toContain('Marcá que leíste'); expect(pedidos).toEqual([]);
    el('fa_acepto_0').checked = true; await tocar();
    expect(pedidos).toEqual([{ id: 'd1', t: 'tok', accion: 'firmar_acta', carId: 'c1', actaId: 'p1', nombre: 'Ana Prueba', dni: '30111222', acepto: true, firma: PNG }]);
    expect(el('fa_card_0').textContent).toContain('Acta firmada');
  });
});
