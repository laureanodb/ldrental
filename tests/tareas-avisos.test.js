// Tareas: aviso dentro de la app a quien la recibe, y cierre con comentario o foto. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { usarBaseFalsa } from './helpers/base-falsa.js';
import { S, ui, setSb, setAs } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { settings } from '../src/settings.js';
import { load, flushQueue } from '../src/data.js';
import { getQueue, setQueue } from '../src/offline.js';
import { viewPanel } from '../src/views/panel.js';
import { alertRow } from '../src/views/shared.js';
import { agendaView } from '../src/forms/agenda.js';
import { recordatoriosView, saveRecordatorio, toggleHechoRecordatorio, avisosDeTareas, tarjetaAvisosTareas, tarjetaMisTareas, marcarTareaVista, tareaView, cerrarTarea, quitarFotoTarea, volverDeTarea } from '../src/forms/recordatorio.js';

const HOY = '2026-12-21';
const ANA = 'ana@prueba.test', BETO = 'beto@prueba.test', CARO = 'caro@prueba.test';
const VACIO = ['cars', 'drivers', 'payments', 'gastos', 'proveedores', 'sanciones', 'prospectos', 'inspecciones', 'mantenimientos', 'multas', 'depositos', 'siniestros', 'recordatorios', 'encuestas', 'repuestos'];
const el = id => document.getElementById(id);
let base, subidas, borradas, errorSubida, antes;

const soy = (email, rol = 'empleado') => { S.user = { id: email, email }; S.profilesEnabled = true; S.profile = { rol, activo: true }; };
async function cargar(...tareas) { base = usarBaseFalsa({ recordatorios: tareas }); await load('recordatorios'); }
const guardada = (id = 't1') => base.filas('recordatorios').find(r => r.id === id);
// Otra persona guarda desde otro celular: cambia el servidor sin que este se entere.
async function otroCambia(id, cambios) {
  const { data } = guardadaCruda(id);
  await base.cliente.from('recordatorios').upsert({ id, data: { ...data, ...cambios } });
}
const guardadaCruda = id => { const { id: _, ...data } = guardada(id); return { data }; };
const conexion = si => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => si });
const tarea = o => ({ id: 't1', texto: 'Llevar el auto', fecha: HOY, asignadoA: BETO, creadoPor: ANA, carId: '', hecho: false, ...o });
const conAviso = o => tarea({ aviso: { id: 'av1', para: BETO, por: ANA, fecha: HOY }, ...o });
async function guardarForm(id, para, texto) {
  await recordatoriosView(id);
  const lista = el('rc_para');
  // happy-dom no siempre respeta la opción marcada con `selected` (el navegador sí): se elige a mano.
  const marcada = lista.querySelector('option[selected]');
  lista.value = marcada ? marcada.value : '';
  if (para !== undefined) {
    if (para && ![...lista.options].some(o => o.value === para)) {
      const o = document.createElement('option'); o.value = para; o.textContent = para; lista.appendChild(o);
    }
    lista.value = para;
  }
  el('rc_texto').value = texto || el('rc_texto').value || 'Tarea nueva';
  await saveRecordatorio(id || null);
}
const elegirFoto = () => Object.defineProperty(el('tc_foto'), 'files', { configurable: true, value: [new File(['abc'], 'obra.gif', { type: 'image/gif' })] });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 21, 12));
  localStorage.clear(); setQueue([]);
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div><div id="toast"></div>';
  antes = { featuresMostradas: settings.featuresMostradas, featuresOcultas: settings.featuresOcultas };
  settings.featuresMostradas = []; settings.featuresOcultas = [];
  VACIO.forEach(k => { S[k] = []; }); tocarDatos(); ui.tab = 'panel';
  subidas = 0; borradas = []; errorSubida = '';
  setAs({
    upload: async b => { if (errorSubida) throw new Error(errorSubida); return { id: '2026/tarea' + (++subidas) + '.gif', contentType: b.type, sizeBytes: b.size }; },
    delete: async id => { borradas.push(id); },
  });
  window.agendaView = agendaView; window.scrollTo = () => {};
  soy(ANA);
});
afterEach(() => { Object.assign(settings, antes); setQueue([]); conexion(true); setSb(null); setAs(null); S.user = null; S.profilesEnabled = false; S.profile = null; vi.useRealTimers(); });

describe('a quién le llega el aviso', () => {
  it('al crearla para otra persona, solo a esa persona', async () => {
    await cargar();
    await guardarForm(null, BETO, 'Buscar la cédula');
    const t = base.filas('recordatorios')[0];
    expect(t).toMatchObject({ asignadoA: BETO, creadoPor: ANA, aviso: { id: expect.any(String), para: BETO, por: ANA, fecha: HOY } });
    expect(avisosDeTareas()).toEqual([]);
    soy(CARO, 'admin'); expect(avisosDeTareas()).toEqual([]);
    soy(BETO); expect(avisosDeTareas().map(r => r.id)).toEqual([t.id]);
  });
  it('para uno mismo no hay aviso', async () => {
    await cargar();
    await guardarForm(null, '', 'Lo mío');
    expect(base.filas('recordatorios')[0]).not.toHaveProperty('aviso');
  });
  it('al reasignarla, el aviso pasa a la persona nueva aunque la anterior lo hubiera visto', async () => {
    await cargar(conAviso({ avisoVisto: 'av1' }));
    await guardarForm('t1', CARO);
    expect(guardada().aviso).toMatchObject({ para: CARO, por: ANA });
    expect(guardada().aviso.id).not.toBe('av1');
    soy(BETO); expect(avisosDeTareas()).toEqual([]);
    soy(CARO); expect(avisosDeTareas()).toHaveLength(1);
  });
  it('editarla sin cambiar de persona no avisa de nuevo', async () => {
    await cargar(conAviso({ avisoVisto: 'av1' }));
    await guardarForm('t1', undefined, 'Otro texto');
    expect(guardada()).toMatchObject({ texto: 'Otro texto', asignadoA: BETO, avisoVisto: 'av1', aviso: { id: 'av1' } });
  });
  it('quien la recibió puede editarla sin que vuelva a manos de quien la cargó', async () => {
    await cargar(conAviso()); soy(BETO);
    await guardarForm('t1', undefined, 'Con otro texto');
    expect(guardada()).toMatchObject({ texto: 'Con otro texto', asignadoA: BETO, creadoPor: ANA });
  });
  it('un administrador que edita la tarea propia de otro no se la queda', async () => {
    await cargar(tarea({ asignadoA: '', creadoPor: BETO })); soy(CARO, 'admin');
    await guardarForm('t1', undefined, 'Corregida');
    expect(guardada()).toMatchObject({ texto: 'Corregida', asignadoA: '', creadoPor: BETO });
    expect(guardada()).not.toHaveProperty('aviso');
  });
  it('tomarla para uno mismo la asigna sin aviso y apaga el anterior', async () => {
    await cargar(conAviso()); soy(CARO, 'admin');
    await guardarForm('t1', '');
    expect(guardada()).toMatchObject({ asignadoA: CARO, aviso: null });
    expect(avisosDeTareas()).toEqual([]);
  });
  it('las tareas viejas no avisan ni se modifican solas', async () => {
    const viejas = [tarea(), { id: 't2', texto: 'Del bot', fecha: HOY, hecho: false }];
    await cargar(...viejas); soy(BETO);
    expect(avisosDeTareas()).toEqual([]);
    viewPanel(); tareaView('t1'); await recordatoriosView();
    expect(base.filas('recordatorios')).toEqual(viejas);
  });
});

describe('dónde se ve', () => {
  it('en Inicio, también sin herramientas avanzadas y sin autos cargados, con el texto escapado', async () => {
    await cargar(conAviso({ texto: '<img src=x onerror=alert(1)>' })); soy(BETO);
    const vacio = viewPanel();
    S.cars = [{ id: 'c1', patente: 'AA111AA', tipo: 'disponible' }]; tocarDatos();
    for (const h of [vacio, viewPanel()]) {
      expect(h).toContain('Te asignaron una tarea');
      expect(h).toContain("tareaView('t1')"); expect(h).toContain("marcarTareaVista('t1')");
      expect(h).not.toContain('<img src=x');
    }
    soy(ANA); expect(viewPanel()).not.toContain('Te asignaron');
  });
  it('si ya está hecha no aparece', async () => {
    await cargar(conAviso({ hecho: true })); soy(BETO);
    expect(tarjetaAvisosTareas()).toBe('');
  });
});

describe('marcar como visto', () => {
  it('queda guardado en la tarea', async () => {
    await cargar(conAviso()); soy(BETO);
    expect(await marcarTareaVista('t1')).toBe(true);
    expect(guardada()).toEqual({ ...conAviso(), avisoVisto: 'av1' });
    expect(avisosDeTareas()).toEqual([]);
    await load('recordatorios'); expect(avisosDeTareas()).toEqual([]); // como en otro celular
  });
  it('no pisa lo que otra persona cambió mientras tanto', async () => {
    await cargar(conAviso()); soy(BETO);
    await otroCambia('t1', { texto: 'Cambiado por Ana', fecha: '2026-12-30' });
    await marcarTareaVista('t1');
    expect(guardada()).toMatchObject({ texto: 'Cambiado por Ana', fecha: '2026-12-30', avisoVisto: 'av1' });
    expect(S.recordatorios[0].texto).toBe('Cambiado por Ana');
  });
  it('sin conexión se sincroniza después y tampoco pisa nada', async () => {
    await cargar(conAviso()); soy(BETO);
    conexion(false);
    expect(await marcarTareaVista('t1')).toBe(true);
    expect(avisosDeTareas()).toEqual([]); expect(guardada()).not.toHaveProperty('avisoVisto');
    await otroCambia('t1', { texto: 'Cambiado por Ana' });
    conexion(true); await flushQueue();
    expect(guardada()).toMatchObject({ texto: 'Cambiado por Ana', avisoVisto: 'av1' });
    expect(getQueue()).toEqual([]);
  });
  it('si se reasignó en el medio, el aviso nuevo sigue sin ver', async () => {
    await cargar(conAviso()); soy(BETO);
    await otroCambia('t1', { aviso: { id: 'av2', para: BETO, por: CARO, fecha: HOY } });
    await marcarTareaVista('t1');
    expect(avisosDeTareas()).toHaveLength(1);
  });
  it('si la borraron, no la vuelve a crear', async () => {
    await cargar(conAviso()); soy(BETO);
    await base.cliente.from('recordatorios').delete().eq('id', 't1');
    expect(await marcarTareaVista('t1')).toBe(false);
    expect(base.filas('recordatorios')).toEqual([]); expect(S.recordatorios).toEqual([]);
  });
  it('nadie más puede marcar el aviso, ni un usuario de solo lectura', async () => {
    await cargar(conAviso());
    soy(CARO, 'admin'); expect(await marcarTareaVista('t1')).toBe(false);
    soy(BETO, 'lectura'); expect(await marcarTareaVista('t1')).toBe(false);
    expect(guardada()).toEqual(conAviso());
    expect(tarjetaAvisosTareas()).toContain('Abrir'); expect(tarjetaAvisosTareas()).not.toContain('Visto');
  });
});

describe('cerrar', () => {
  beforeEach(() => soy(BETO));
  it('sin nada, desde la tarea o con el botón de siempre: no agrega cierres', async () => {
    await cargar(conAviso(), tarea({ id: 't2' }));
    tareaView('t1'); await cerrarTarea('t1');
    expect(guardada()).toMatchObject({ hecho: true, hechoPor: BETO, hechoEl: HOY, avisoVisto: 'av1' });
    expect(guardada()).not.toHaveProperty('cierres');
    await toggleHechoRecordatorio('t2', 'panel');
    expect(guardada('t2')).toEqual(tarea({ id: 't2', hecho: true, hechoPor: BETO, hechoEl: HOY }));
  });
  it('con comentario y foto: quedan guardados y se ven escapados', async () => {
    await cargar(tarea());
    tareaView('t1'); el('tc_comentario').value = 'Listo <b>ya</b>'; elegirFoto();
    await cerrarTarea('t1');
    expect(guardada().cierres).toEqual([{ id: expect.any(String), fecha: HOY, por: BETO, comentario: 'Listo <b>ya</b>', foto: { id: '2026/tarea1.gif', name: 'obra.gif', type: 'image/gif', size: 3, fecha: HOY } }]);
    expect(borradas).toEqual([]);
    soy(CARO, 'supervisor'); await recordatoriosView(null, 'hechas');
    expect(el('modal').textContent).toContain('Listo <b>ya</b>');
    expect(el('modal').querySelector('img[data-path="2026/tarea1.gif"]')).toBeTruthy();
    await recordatoriosView(null, 'mias');
  });
  it('solo comentario, o solo foto', async () => {
    await cargar(tarea(), tarea({ id: 't2' }));
    tareaView('t1'); el('tc_comentario').value = 'Listo'; await cerrarTarea('t1');
    expect(guardada().cierres[0]).toMatchObject({ comentario: 'Listo', foto: null });
    tareaView('t2'); elegirFoto(); await cerrarTarea('t2');
    expect(guardada('t2').cierres[0]).toMatchObject({ comentario: '', foto: { id: '2026/tarea1.gif' } });
  });
  it('reabrir no pierde lo anterior, y cerrarla otra vez lo suma', async () => {
    await cargar(tarea());
    tareaView('t1'); el('tc_comentario').value = 'Primera'; elegirFoto(); await cerrarTarea('t1');
    await toggleHechoRecordatorio('t1', 'tarea');
    expect(guardada()).toMatchObject({ hecho: false, hechoPor: '', cierres: [{ comentario: 'Primera', foto: { id: '2026/tarea1.gif' } }] });
    expect(el('modal').textContent).toContain('Primera');
    el('tc_comentario').value = 'Segunda'; await cerrarTarea('t1');
    expect(guardada().cierres.map(x => x.comentario)).toEqual(['Primera', 'Segunda']);
  });
  it('si la foto no sube, sigue abierta con el comentario escrito y se puede cerrar sin la foto', async () => {
    await cargar(tarea()); errorSubida = 'sin permiso';
    tareaView('t1'); el('tc_comentario').value = 'Listo'; elegirFoto(); await cerrarTarea('t1');
    expect(guardada().hecho).toBe(false);
    expect(el('tc_error').textContent).toContain('No se pudo subir la foto');
    expect(el('tc_comentario').value).toBe('Listo'); expect(el('tc_btn').disabled).toBe(false);
    Object.defineProperty(el('tc_foto'), 'files', { configurable: true, value: [] }); quitarFotoTarea();
    await cerrarTarea('t1');
    expect(guardada().cierres[0]).toMatchObject({ comentario: 'Listo', foto: null });
  });
  it('si no se puede guardar la tarea, borra la foto recién subida', async () => {
    await cargar(tarea());
    tareaView('t1'); elegirFoto(); base.fallar('recordatorios', 'sin permiso'); await cerrarTarea('t1');
    expect(borradas).toEqual(['2026/tarea1.gif']); expect(S.recordatorios[0].hecho).toBe(false);
  });
  it('sin conexión: con comentario queda en la cola; con foto avisa y no la cierra', async () => {
    await cargar(tarea()); conexion(false);
    tareaView('t1'); el('tc_comentario').value = 'Listo'; elegirFoto(); await cerrarTarea('t1');
    expect(el('tc_error').textContent).toContain('hace falta internet'); expect(getQueue()).toEqual([]);
    Object.defineProperty(el('tc_foto'), 'files', { configurable: true, value: [] });
    await cerrarTarea('t1'); expect(getQueue()).toHaveLength(1);
    conexion(true); await flushQueue();
    expect(guardada()).toMatchObject({ hecho: true, cierres: [{ comentario: 'Listo' }] });
  });
});

describe('quién puede cerrar', () => {
  it('quien la tiene, el administrador y el supervisor; otro operador y solo lectura, no', async () => {
    for (const [email, rol, puede] of [[BETO, 'empleado', true], [CARO, 'admin', true], [CARO, 'supervisor', true], [CARO, 'empleado', false], [BETO, 'lectura', false]]) {
      await cargar(tarea()); soy(email, rol);
      tareaView('t1');
      expect(Boolean(el('tc_btn')), rol).toBe(puede);
      if (puede) { el('tc_comentario').value = 'Listo'; elegirFoto(); }
      const n = subidas;
      await cerrarTarea('t1');
      expect(subidas - n, rol).toBe(puede ? 1 : 0);
      if (puede) expect(guardada().cierres[0], rol).toMatchObject({ por: email, comentario: 'Listo' });
      else { await toggleHechoRecordatorio('t1', 'panel'); expect(guardada(), rol).toEqual(tarea()); }
    }
  });
});

describe('desde dónde se cierra', () => {
  it('Panel, Agenda, lista y Vencimientos ofrecen foto o comentario sin sacar el botón "Hecha"', async () => {
    await cargar(tarea(), tarea({ id: 't2', fecha: '2026-12-19' })); soy(BETO);
    const panel = tarjetaMisTareas();
    expect(panel).toContain("toggleHechoRecordatorio('t1','panel')"); expect(panel).toContain("tareaView('t1','')");
    agendaView(2);
    for (const id of ['t1', 't2']) {
      expect(el('modal').innerHTML).toContain("toggleHechoRecordatorio('" + id + "','agenda')");
      expect(el('modal').innerHTML).toContain("tareaView('" + id + "','agenda')");
    }
    await recordatoriosView(null, 'mias');
    expect(el('modal').innerHTML).toContain("toggleHechoRecordatorio('t1')"); expect(el('modal').innerHTML).toContain("tareaView('t1','lista')");
    expect(alertRow({ kind: 'recordatorio', id: 't1', key: 'recordatorio:t1', who: 'x', sub: 'Tarea', d: 0, cls: 'warn', t: 'vence hoy' })).toContain("tareaView('t1')");
  });
  it('al volver, regresa a la pantalla de donde salió', async () => {
    await cargar(tarea()); soy(BETO);
    tareaView('t1', 'agenda'); volverDeTarea(); expect(el('modal').querySelector('h3').textContent).toBe('Agenda');
    tareaView('t1'); volverDeTarea(); expect(el('modal').classList.contains('open')).toBe(false);
  });
});
