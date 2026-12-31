// VTV: turno en la agenda, resultado, comprobante e historial de turnos. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { usarBaseFalsa } from './helpers/base-falsa.js';
import { S, setSb, setAs } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { alerts } from '../src/calc.js';
import { historialVtv, estadoVtv } from '../src/calc-auto.js';
import { eventosDelDia, agendaView } from '../src/forms/agenda.js';
import { seccionVtv, vtvTurnoForm, guardarVtvTurno, borrarVtvTurno, vtvResultadoForm, guardarVtvResultado, completarAuto } from '../src/forms/auto-extra.js';
import { rutasEn } from '../src/huerfanos.js';

const HOY = '2026-12-21';
const VACIO = ['drivers', 'payments', 'gastos', 'proveedores', 'sanciones', 'prospectos', 'inspecciones', 'mantenimientos', 'multas', 'depositos', 'siniestros', 'recordatorios', 'encuestas', 'repuestos'];
const auto = o => ({ id: 'c1', patente: 'AA111AA', tipo: 'disponible', vtv: '2027-01-10', ...o });
const turno = (fecha, o) => ({ fecha, hora: '09:30', lugar: 'Planta Prueba', ...o });
const el = id => document.getElementById(id);
const enDom = h => { const d = document.createElement('div'); d.innerHTML = h; return d; };
let base, subidas, borradas, errorSubida;

function cargar(...cars) {
  base = usarBaseFalsa({ cars });
  VACIO.forEach(k => { S[k] = []; });
  S.cars = structuredClone(cars); tocarDatos();
}
const guardado = () => base.filas('cars')[0];
const elegir = () => Object.defineProperty(el('vr_foto'), 'files', { configurable: true, value: [new File(['abc'], 'oblea.pdf', { type: 'application/pdf' })] });
const llenar = (o, pre = 'vr_') => Object.entries(o).forEach(([k, v]) => { el(pre + k).value = v; });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 21, 12));
  localStorage.clear();
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div><div id="toast"></div>';
  S.profilesEnabled = false; S.profile = null; S.user = null;
  subidas = 0; borradas = []; errorSubida = '';
  setAs({
    upload: async b => { if (errorSubida) throw new Error(errorSubida); return { id: '2026/vtv' + (++subidas) + '.pdf', contentType: b.type, sizeBytes: b.size }; },
    delete: async id => { borradas.push(id); },
  });
  window.render = () => {}; window.carForm = vi.fn(); window.scrollTo = () => {};
});
afterEach(() => { setSb(null); setAs(null); S.profilesEnabled = false; S.profile = null; vi.useRealTimers(); });

describe('agenda', () => {
  const vtv = f => eventosDelDia(f).filter(e => e.tipo === 'VTV');
  it('el turno sale solo en su día, con hora y lugar, y al tocarlo abre la ficha', () => {
    cargar(auto({ vtvTurno: turno('2026-12-22') }));
    expect(vtv('2026-12-22')).toEqual([{ tipo: 'VTV', texto: 'AA111AA · Turno de VTV', sub: 'a las 09:30 · Planta Prueba', accion: "carForm('c1')", cls: 'info' }]);
    expect(vtv(HOY)).toEqual([]);
    agendaView(2);
    const fila = [...document.querySelectorAll('#modal .card')].find(x => x.textContent.includes('Turno de VTV'));
    expect(fila.querySelector('.tap').getAttribute('onclick')).toBe("carForm('c1')");
  });
  it('sin hora ni lugar también sale; los vendidos y los autos sin turno, no', () => {
    cargar(auto({ vtvTurno: { fecha: HOY } }), auto({ id: 'c2', vendido: true, vtvTurno: turno(HOY) }), auto({ id: 'c3', vtvTurno: null }), auto({ id: 'c4' }));
    expect(vtv(HOY).map(e => [e.accion, e.sub])).toEqual([["carForm('c1')", '']]);
  });
  it('va después de los de taller, y los vencimientos siguen saliendo', () => {
    cargar(auto({ vtv: HOY, vtvTurno: turno(HOY), turnosService: [{ fecha: HOY, estado: 'confirmado' }] }));
    expect(eventosDelDia(HOY).map(e => e.tipo)).toEqual(['Taller', 'VTV', 'Vence']);
  });
});

describe('cambiar o borrar el turno', () => {
  const cambiar = async o => { vtvTurnoForm('c1'); llenar(o, 'vt_'); await guardarVtvTurno('c1'); };
  it.each(['2026-12-01', HOY])('el del %s pasa al historial si se cambia de fecha', async f => {
    cargar(auto({ vtvTurno: turno(f) }));
    await cambiar({ fecha: '2027-01-05', hora: '10:00' });
    expect(guardado().vtvTurno).toEqual({ fecha: '2027-01-05', hora: '10:00', lugar: 'Planta Prueba' });
    expect(guardado().vtvHistorial).toEqual([{ id: expect.any(String), fecha: f, hora: '09:30', lugar: 'Planta Prueba' }]);
  });
  it('mover uno futuro, o corregir la hora del mismo día, no agrega nada al historial', async () => {
    cargar(auto({ vtvTurno: turno('2026-12-28') }));
    await cambiar({ fecha: '2026-12-29' });
    expect(guardado().vtvTurno.fecha).toBe('2026-12-29'); expect(guardado().vtvHistorial).toBeUndefined();
    cargar(auto({ vtvTurno: turno('2026-12-01') }));
    await cambiar({ hora: '11:00' });
    expect(guardado().vtvTurno.hora).toBe('11:00'); expect(guardado().vtvHistorial).toBeUndefined();
  });
  it('borrar no lo pierde: el pasado queda sin resultado y el futuro como cancelado', async () => {
    const viejo = { id: 'h1', fecha: '2025-12-01', hora: '', lugar: '', resultado: 'aprobada', fechaResultado: '2025-12-01', nota: '' };
    cargar(auto({ vtvTurno: turno('2026-12-01'), vtvHistorial: [viejo] }));
    await borrarVtvTurno('c1');
    expect(guardado().vtvTurno).toBeNull();
    expect(guardado().vtvHistorial).toEqual([viejo, { id: expect.any(String), ...turno('2026-12-01') }]);
    expect(estadoVtv(guardado().vtvHistorial[1])[1]).toBe('Sin resultado anotado');
    cargar(auto({ vtvTurno: turno('2027-01-05') }));
    await borrarVtvTurno('c1');
    expect(guardado().vtvHistorial).toEqual([{ id: expect.any(String), ...turno('2027-01-05'), cancelado: true }]);
    expect(estadoVtv(guardado().vtvHistorial[0])[1]).toBe('Cancelado');
  });
  it('al renovar la fecha desde la ficha, el turno pasado va al historial y el futuro queda', () => {
    cargar(auto());
    const ex = auto({ vtvTurno: turno('2026-12-20') }), o = completarAuto(ex, { ...ex, vtv: '2027-12-20' });
    expect(o.vtvTurno).toBeNull(); expect(o.vtvHistorial).toEqual([{ id: expect.any(String), ...turno('2026-12-20') }]);
    const fut = auto({ vtvTurno: turno('2027-01-05') }), p = completarAuto(fut, { ...fut, vtv: '2027-12-20' });
    expect(p.vtvTurno).toEqual(fut.vtvTurno); expect('vtvHistorial' in p).toBe(false);
  });
});

describe('anotar el resultado', () => {
  it('aprobada, con nota, comprobante y el vencimiento escrito', async () => {
    cargar(auto({ vtvTurno: turno('2026-12-18') }));
    vtvResultadoForm('c1');
    expect(el('vr_fecha').value).toBe('2026-12-18'); expect(el('vr_vence').value).toBe('');
    llenar({ resultado: 'aprobada', nota: 'Todo bien', vence: '2027-12-18' }); elegir();
    await guardarVtvResultado('c1', '');
    const c = guardado();
    expect(c.vtvTurno).toBeNull(); expect(c.vtv).toBe('2027-12-18');
    expect(c.vencHistorial).toEqual([{ tipo: 'vtv', fechaAnterior: '2027-01-10', fechaNueva: '2027-12-18', cambiado: HOY }]);
    expect(c.vtvHistorial).toEqual([{ id: expect.any(String), ...turno('2026-12-18'), resultado: 'aprobada', fechaResultado: '2026-12-18', nota: 'Todo bien', comprobante: { id: '2026/vtv1.pdf', type: 'application/pdf', size: 3, fecha: HOY } }]);
    expect(enDom(seccionVtv(S.cars[0])).innerHTML).toContain("viewFile('2026/vtv1.pdf','vtv-AA111AA.pdf')");
    // "Archivos huérfanos" lo reconoce como en uso.
    expect(rutasEn(S.cars[0]).has('2026/vtv1.pdf')).toBe(true);
  });
  it('aprobada sin escribir la fecha no cambia el vencimiento', async () => {
    cargar(auto({ vtvTurno: turno(HOY) }));
    vtvResultadoForm('c1'); llenar({ resultado: 'aprobada' }); await guardarVtvResultado('c1', '');
    expect(guardado().vtv).toBe('2027-01-10'); expect(guardado().vencHistorial).toBeUndefined();
    expect(guardado().vtvHistorial[0].resultado).toBe('aprobada');
  });
  it.each(['rechazada', 'condicional'])('%s: el vencimiento no cambia aunque haya quedado una fecha escrita', async resultado => {
    cargar(auto({ vtvTurno: turno(HOY) }));
    vtvResultadoForm('c1'); llenar({ resultado, vence: '2027-12-21' }); await guardarVtvResultado('c1', '');
    expect(guardado().vtv).toBe('2027-01-10'); expect(guardado().vtvHistorial[0]).toMatchObject({ resultado, fecha: HOY });
  });
  it('en un auto viejo sin turno, o con uno futuro, se anota como revisión aparte', async () => {
    cargar(auto());
    vtvResultadoForm('c1'); llenar({ resultado: 'aprobada', fecha: '2026-12-10' }); await guardarVtvResultado('c1', '');
    expect(guardado().vtvHistorial).toEqual([expect.objectContaining({ fecha: '2026-12-10', hora: '', lugar: '', fechaResultado: '2026-12-10' })]);
    const futuro = turno('2027-01-05');
    cargar(auto({ vtvTurno: futuro }));
    vtvResultadoForm('c1'); expect(el('vr_fecha').value).toBe(HOY);
    llenar({ resultado: 'condicional' }); await guardarVtvResultado('c1', '');
    expect(guardado().vtvTurno).toEqual(futuro); expect(guardado().vtvHistorial).toHaveLength(1);
  });
  it.each([
    ['sin resultado', { resultado: '' }], ['sin fecha', { resultado: 'aprobada', fecha: '' }],
    ['con fecha futura', { resultado: 'aprobada', fecha: '2026-12-22' }], ['con un vencimiento que no es posterior', { resultado: 'aprobada', vence: HOY }],
  ])('%s no guarda ni sube nada', async (_, o) => {
    cargar(auto({ vtvTurno: turno(HOY) }));
    vtvResultadoForm('c1'); llenar(o); elegir(); await guardarVtvResultado('c1', '');
    expect(subidas).toBe(0); expect(guardado()).toEqual(auto({ vtvTurno: turno(HOY) }));
  });
  it('completar un renglón del historial no toca los demás ni el turno actual, y conserva el comprobante', async () => {
    const otro = { id: 'h1', fecha: '2025-12-01', hora: '', lugar: '' };
    cargar(auto({ vtvTurno: turno(HOY), vtvHistorial: [otro, { id: 'h2', ...turno('2026-06-01'), cancelado: true, comprobante: { id: '2026/a.pdf' } }] }));
    vtvResultadoForm('c1', 'h2'); expect(el('vr_fecha').value).toBe('2026-06-01');
    llenar({ resultado: 'rechazada', nota: 'Luces' }); await guardarVtvResultado('c1', 'h2');
    expect(guardado().vtvTurno).toEqual(turno(HOY));
    expect(guardado().vtvHistorial).toEqual([otro, { id: 'h2', ...turno('2026-06-01'), comprobante: { id: '2026/a.pdf' }, resultado: 'rechazada', fechaResultado: '2026-06-01', nota: 'Luces' }]);
  });
  it('si el comprobante no se sube, el resultado se guarda y avisa', async () => {
    errorSubida = 'corte'; cargar(auto({ vtvTurno: turno(HOY) }));
    vtvResultadoForm('c1'); llenar({ resultado: 'aprobada' }); elegir(); await guardarVtvResultado('c1', '');
    expect(guardado().vtvHistorial[0].resultado).toBe('aprobada'); expect(guardado().vtvHistorial[0].comprobante).toBeUndefined();
    expect(document.body.textContent).toContain('el comprobante no se pudo subir');
  });
  it('si no se puede guardar, no queda un archivo suelto y el turno sigue', async () => {
    cargar(auto({ vtvTurno: turno(HOY) })); base.fallar('cars', 'sin permiso');
    vtvResultadoForm('c1'); llenar({ resultado: 'aprobada' }); elegir(); await guardarVtvResultado('c1', '');
    expect(borradas).toEqual(['2026/vtv1.pdf']); expect(S.cars[0].vtvTurno).toEqual(turno(HOY)); expect(window.carForm).not.toHaveBeenCalled();
  });
  it('en solo lectura no sube, no guarda y no muestra los botones nuevos', async () => {
    cargar(auto({ vtvTurno: turno(HOY), vtvHistorial: [{ id: 'h1', fecha: '2025-12-01' }] }));
    S.profilesEnabled = true; S.profile = { rol: 'lectura', activo: true };
    expect(seccionVtv(S.cars[0])).not.toContain('vtvResultadoForm');
    vtvResultadoForm('c1'); llenar({ resultado: 'aprobada' }); elegir(); await guardarVtvResultado('c1', ''); await borrarVtvTurno('c1');
    expect(subidas).toBe(0); expect(guardado().vtvTurno).toEqual(turno(HOY)); expect(guardado().vtvHistorial).toHaveLength(1);
  });
});

describe('historial en la ficha', () => {
  it('va del más nuevo al más viejo, y mirar no cambia nada', () => {
    const c = auto({ vtvHistorial: [
      { id: 'a', fecha: '2025-01-01' }, { id: 'b', fecha: '2026-12-01', resultado: 'rechazada', fechaResultado: '2026-12-02', nota: '<b>x</b>' },
      { id: 'c', fecha: '2025-06-01', cancelado: true }, { id: 'd', fecha: '2025-06-01', resultado: 'condicional', fechaResultado: '2025-06-01' }] });
    const antes = JSON.stringify(c);
    expect(historialVtv(c).map(x => x.id)).toEqual(['b', 'd', 'c', 'a']);
    const F = [...enDom(seccionVtv(c)).querySelectorAll('.vtv-hist')];
    expect(F.map(x => x.querySelector('.badge').textContent)).toEqual(['Rechazada', 'Condicional', 'Cancelado', 'Sin resultado anotado']);
    expect(F[0].textContent).toContain('Resultado del 02/12/2026'); expect(F[0].textContent).toContain('<b>x</b>');
    expect(JSON.stringify(c)).toBe(antes);
  });
  it('un auto viejo sin historial ni turno se ve como siempre', () => {
    const h = enDom(seccionVtv(auto()));
    expect(h.textContent).toContain('sin turno'); expect(h.querySelector('.vtv-hist')).toBeNull();
  });
  it('los avisos del turno siguen igual: el día anterior y el mismo día', () => {
    const avisos = f => { cargar(auto({ vtvTurno: turno(f) })); return alerts().filter(a => a.key.includes(':vtvturno')).map(a => a.t); };
    expect(avisos(HOY)).toEqual(['Hoy a las 09:30 en Planta Prueba']); expect(avisos('2026-12-22')).toEqual(['Mañana a las 09:30 en Planta Prueba']);
    expect(avisos('2026-12-23')).toEqual([]); expect(avisos('2026-12-20')).toEqual([]);
  });
});
