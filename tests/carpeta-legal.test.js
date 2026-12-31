// Carpeta legal del auto: documentos juntos, subida ya clasificada y dónde está el original. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { usarBaseFalsa } from './helpers/base-falsa.js';
import { S, setSb, setAs } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { save } from '../src/data.js';
import { CCATS, DOCS_LEGALES } from '../src/constants.js';
import { carpetaLegal, conOriginal } from '../src/calc-auto.js';
import { delFile, addLink } from '../src/files.js';
import { seccionCarpetaLegal, renderCarpetaLegal, subirDocLegal, originalLegalForm, guardarOriginalLegal, cerrarOriginalLegal } from '../src/forms/carpeta-legal.js';
import { carForm, editarFichaAuto, saveCar } from '../src/forms/car.js';
import { valorLegible, nombreCampo } from '../src/forms/historial-cambios-ui.js';

const VACIO = ['payments', 'gastos', 'proveedores', 'sanciones', 'prospectos', 'inspecciones', 'mantenimientos', 'multas', 'depositos', 'siniestros', 'recordatorios', 'encuestas', 'repuestos'];
const drivers = [{ id: 'd1', nombre: 'Ana Prueba' }];
const auto = o => ({ id: 'c1', patente: 'AA111AA', tipo: 'disponible', ...o });
const arch = (id, cat, o) => ({ id, name: id + '.pdf', cat, type: 'application/pdf', fecha: '2026-12-01', ...o });
const el = id => document.getElementById(id);
const doc = k => document.querySelector('#carpetaLegal [data-legal="' + k + '"]');
const de = (c, k) => carpetaLegal(c).find(x => x.k === k);
const guardado = () => base.filas('cars')[0];
const lectura = () => { S.profilesEnabled = true; S.profile = { rol: 'lectura', activo: true }; };
let base, subidas, borradas;

function cargar(c) {
  base = usarBaseFalsa({ cars: [c], drivers });
  VACIO.forEach(k => { S[k] = []; });
  S.cars = [structuredClone(c)]; S.drivers = structuredClone(drivers); tocarDatos();
}
const elegir = k => Object.defineProperty(el('clIn_' + k), 'files', { configurable: true, value: [new File(['abc'], k + ' nuevo.pdf', { type: 'application/pdf' })] });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 31, 12));
  localStorage.clear();
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div><div id="toast"></div>';
  S.profilesEnabled = false; S.profile = null; S.user = null;
  subidas = 0; borradas = [];
  setAs({
    upload: async b => ({ id: '2026/f' + (++subidas) + '.pdf', contentType: b.type, sizeBytes: b.size }),
    delete: async id => { borradas.push(id); },
  });
  Object.assign(window, { render: () => {}, scrollTo: () => {}, renderCarpetaLegal });
});
afterEach(() => { setSb(null); setAs(null); delete window.renderCarpetaLegal; S.profilesEnabled = false; S.profile = null; vi.useRealTimers(); });

describe('armar la carpeta', () => {
  it('cada documento tiene su categoría de archivo, sin repetir ni cambiar las que ya estaban', () => {
    const cats = CCATS.map(x => x[0]);
    DOCS_LEGALES.forEach(([k]) => expect(cats).toContain(k));
    expect(new Set(cats).size).toBe(cats.length);
    expect(cats.filter(k => !['form08', 'prenda', 'dominio'].includes(k))).toEqual(['cedula', 'titulo', 'seguro', 'seguroCredencial', 'seguroCertificado', 'vtv', 'patente', 'gnc', 'contrato', 'acta', 'manual', 'fotos', 'otro']);
  });
  it('un auto viejo sin nada: los cinco documentos vacíos, y mirar no cambia el auto', () => {
    [auto(), auto({ files: null, carpetaLegal: null }), auto({ carpetaLegal: { titulo: null } })].forEach(c => {
      const antes = JSON.stringify(c), L = carpetaLegal(c);
      expect(L.map(x => x.k)).toEqual(['titulo', 'cedula', 'form08', 'prenda', 'dominio']);
      L.forEach(x => { expect(x.archivos).toEqual([]); expect(x.original).toBe(''); });
      expect(seccionCarpetaLegal(c).match(/Sin archivo/g)).toHaveLength(5);
      expect(JSON.stringify(c)).toBe(antes);
    });
  });
  it('reparte los archivos por categoría, el más nuevo primero, sin mezclar los demás', () => {
    const c = auto({ files: [arch('t1', 'titulo'), arch('t2', 'titulo', { fecha: '2026-12-20' }), arch('t3', 'titulo', { fecha: '2026-12-20' }), arch('p', 'prenda'), arch('v', 'vtv')] });
    expect(de(c, 'titulo').archivos.map(f => f.id)).toEqual(['t3', 't2', 't1']);
    expect(de(c, 'prenda').archivos.map(f => f.id)).toEqual(['p']);
    expect(carpetaLegal(c).flatMap(x => x.archivos)).toHaveLength(4);
    expect(c.files.map(f => f.id)).toEqual(['t1', 't2', 't3', 'p', 'v']);
  });
  it('el 08 dice si está marcado como firmado', () => {
    expect(de(auto({ form08: true }), 'form08').firmado).toBe(true); expect(de(auto(), 'form08').firmado).toBe(false);
    expect(seccionCarpetaLegal(auto({ form08: true }))).toContain('08 firmado');
    expect(seccionCarpetaLegal(auto())).toContain('Sin marcar como firmado');
  });
  it('en Cédula se ven también las fotos de las cédulas de autorizado activas', () => {
    const x = o => ({ id: 'x1', choferId: 'd1', foto: { id: '2026/ced.jpg' }, ...o });
    cargar(auto({ cedulasAutorizado: [x(), x({ id: 'x2', baja: '2026-12-01' }), x({ id: 'x3', foto: undefined })] }));
    expect(de(S.cars[0], 'cedula').autorizados.map(y => y.id)).toEqual(['x1']);
    const h = seccionCarpetaLegal(S.cars[0]);
    expect(h).toContain('Ana Prueba'); expect(h).toContain('data-id="2026/ced.jpg"');
  });
  it('cambiar un original conserva los demás y no toca el auto', () => {
    const c = auto({ carpetaLegal: { titulo: { original: 'Oficina', otro: 1 }, prenda: { original: 'Banco' } } }), antes = JSON.stringify(c);
    expect(conOriginal(c, 'titulo', 'Gestoría')).toEqual({ titulo: { original: 'Gestoría', otro: 1 }, prenda: { original: 'Banco' } });
    expect(conOriginal(auto(), 'dominio', 'Oficina')).toEqual({ dominio: { original: 'Oficina' } });
    expect(JSON.stringify(c)).toBe(antes);
  });
  it('en el historial de cambios se lee claro', () => {
    expect(nombreCampo('carpetaLegal')).toContain('Carpeta legal');
    expect(valorLegible('carpetaLegal', { prenda: { original: 'Banco' }, titulo: { original: '' } })).toBe('Prenda: Banco');
    expect(valorLegible('carpetaLegal', {})).toBe('—');
  });
});

describe('en la ficha del auto', () => {
  it('abre archivos con comillas en el nombre y links, con el visor de siempre', () => {
    cargar(auto({ files: [arch('2026/a.pdf', 'titulo', { name: "título d'Ana.pdf" }), { id: 'l1', name: 'drive', cat: 'dominio', link: 'https://ejemplo.test/x' }] }));
    carForm('c1');
    const b = doc('titulo').querySelector('.cl-archivo button'), viewFile = vi.fn();
    new Function('viewFile', b.getAttribute('onclick')).call(b, viewFile);
    expect(viewFile).toHaveBeenCalledWith('2026/a.pdf', "título d'Ana.pdf");
    expect(doc('dominio').querySelector('a').getAttribute('href')).toBe('https://ejemplo.test/x');
  });
  it('subir desde la carpeta lo clasifica solo, y aparece también en Archivos', async () => {
    cargar(auto({ files: [arch('v', 'vtv')], notas: 'algo' })); carForm('c1');
    elegir('prenda'); await subirDocLegal('c1', 'prenda');
    expect(guardado().files).toEqual([arch('v', 'vtv'), expect.objectContaining({ id: '2026/f1.pdf', cat: 'prenda', name: 'prenda nuevo.pdf' })]);
    expect(guardado().notas).toBe('algo');
    expect(doc('prenda').textContent).toContain('prenda nuevo.pdf'); expect(doc('titulo').textContent).toContain('Sin archivo');
    expect(el('files').textContent).toContain('prenda nuevo.pdf'); expect(el('clStatus').textContent).toContain('archivo adjuntado');
  });
  it('lo que se agrega o se quita desde Archivos se actualiza en la carpeta', async () => {
    cargar(auto({ files: [arch('2026/t.pdf', 'titulo')] })); carForm('c1');
    await delFile('cars', 'c1', '2026/t.pdf');
    expect(doc('titulo').textContent).toContain('Sin archivo'); expect(borradas).toEqual(['2026/t.pdf']);
    el('f_cat').value = 'dominio'; el('f_link').value = 'https://ejemplo.test/informe';
    await addLink('cars', 'c1');
    expect(doc('dominio').querySelector('a').getAttribute('href')).toBe('https://ejemplo.test/informe');
  });
  it('anota dónde está el original sobre el auto como está ahora, sin perder lo que se estaba editando', async () => {
    cargar(auto({ carpetaLegal: { prenda: { original: 'Banco' } } })); carForm('c1'); editarFichaAuto();
    el('c_notas').value = 'sin guardar';
    originalLegalForm('c1', 'titulo');
    await save('cars', { ...S.cars[0], km: '5000' }); // el auto cambia mientras la ventanita está abierta
    el('cl_original').value = '  Caja fuerte de la oficina '; await guardarOriginalLegal('c1', 'titulo');
    expect(guardado()).toMatchObject({ km: '5000', carpetaLegal: { titulo: { original: 'Caja fuerte de la oficina' }, prenda: { original: 'Banco' } } });
    expect(doc('titulo').textContent).toContain('Caja fuerte de la oficina');
    expect(el('c_notas').value).toBe('sin guardar'); expect(el('modal2').innerHTML).toBe('');
  });
  it('se puede borrar; si no cambió nada, no guarda', async () => {
    cargar(auto({ carpetaLegal: { titulo: { original: 'Oficina' } } })); carForm('c1');
    originalLegalForm('c1', 'prenda'); await guardarOriginalLegal('c1', 'prenda');
    expect(base.pedidos().filter(p => p.tabla === 'cars')).toEqual([]);
    originalLegalForm('c1', 'titulo'); expect(el('cl_original').value).toBe('Oficina');
    el('cl_original').value = ''; await guardarOriginalLegal('c1', 'titulo');
    expect(de(guardado(), 'titulo').original).toBe('');
  });
  it('si falla el guardado, la ventanita sigue abierta con lo escrito', async () => {
    cargar(auto()); carForm('c1'); originalLegalForm('c1', 'titulo');
    base.fallar('cars', 'sin permiso'); el('cl_original').value = 'Oficina'; await guardarOriginalLegal('c1', 'titulo');
    expect(el('cl_original').value).toBe('Oficina'); expect(el('cl_btn').disabled).toBe(false);
    cerrarOriginalLegal(); expect(el('modal2').innerHTML).toBe('');
  });
  it('sin conexión queda en el celular, para sincronizar', async () => {
    cargar(auto()); carForm('c1'); originalLegalForm('c1', 'titulo'); el('cl_original').value = 'Oficina';
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    await guardarOriginalLegal('c1', 'titulo');
    expect(S.cars[0].carpetaLegal).toEqual({ titulo: { original: 'Oficina' } }); expect(guardado().carpetaLegal).toBeUndefined();
  });
  it('guardar la ficha no pierde la carpeta; en un auto viejo no agrega el campo', async () => {
    const carpeta = { titulo: { original: 'Oficina' } };
    const guardarFicha = async nota => {
      carForm('c1'); editarFichaAuto(); el('c_tipo').value = 'disponible'; el('c_notas').value = nota;
      await saveCar(document.createElement('button'), 'c1');
    };
    cargar(auto({ carpetaLegal: carpeta })); await guardarFicha('nota');
    expect(guardado()).toMatchObject({ notas: 'nota', carpetaLegal: carpeta });
    cargar(auto()); await guardarFicha('otra');
    expect(guardado().notas).toBe('otra'); expect('carpetaLegal' in guardado()).toBe(false);
  });
  it('un auto nuevo todavía no la muestra', () => { cargar(auto()); carForm(); expect(el('carpetaLegal')).toBeNull(); });
});

describe('solo lectura y modo consulta', () => {
  it.each([['solo lectura', lectura], ['modo consulta', () => localStorage.setItem('flota-modoconsulta-hasta', '2099-01-01')]])('%s: ve y abre, pero no sube ni edita', async (_, activar) => {
    cargar(auto({ files: [arch('2026/t.pdf', 'titulo')], carpetaLegal: { titulo: { original: 'Oficina' } } }));
    carForm('c1'); elegir('titulo'); activar();
    // Con la ficha ya abierta tampoco se sube ni se guarda nada.
    await subirDocLegal('c1', 'titulo'); originalLegalForm('c1', 'titulo');
    expect(subidas).toBe(0); expect(el('cl_original')).toBeNull(); expect(guardado().files).toHaveLength(1);
    carForm('c1');
    expect(doc('titulo').textContent).toContain('Oficina'); expect(doc('titulo').querySelector('.cl-archivo button').textContent).toBe('Ver');
    expect(document.querySelectorAll('#carpetaLegal input, #carpetaLegal [onclick^="originalLegalForm"]')).toHaveLength(0);
  });
});
