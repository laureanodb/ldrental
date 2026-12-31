// Cédulas de autorizado a conducir: foto, vencimiento con aviso interno y lista en la ficha del chofer. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { usarBaseFalsa } from './helpers/base-falsa.js';
import { S, setSb, setAs } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { alerts } from '../src/calc.js';
import { papelesAuto, estadosCedula, cedulasDeChofer } from '../src/calc-auto.js';
import { avisosPorPestana, semaforo, conFecha } from '../src/vencimientos.js';
import { cedulaForm, guardarCedula, editarCedulaForm, guardarEdicionCedula, bajaCedula, seccionCedulas, cedulasDeChoferHtml } from '../src/forms/auto-extra.js';
import { accionDeAviso, accionDePapel } from '../src/forms/completar-dato.js';
import { driverForm } from '../src/forms/driver.js';
import { rutasEn } from '../src/huerfanos.js';
import { snooze } from '../src/snooze.js';

const VACIO = ['payments', 'gastos', 'proveedores', 'sanciones', 'prospectos', 'inspecciones', 'mantenimientos', 'multas', 'depositos', 'siniestros', 'recordatorios', 'encuestas', 'repuestos'];
const drivers = [{ id: 'd1', nombre: 'Ana Prueba' }, { id: 'd2', nombre: 'Beto Prueba' }];
const auto = (cedulas, o) => ({ id: 'c1', patente: 'AA111AA', tipo: 'alquiler', choferId: 'd1', inicio: '2026-12-01', monto: 1000, cedulasAutorizado: cedulas, ...o });
const ced = o => ({ id: 'x1', choferId: 'd1', alta: '2026-12-01', numero: '', ...o });
const el = id => document.getElementById(id);
const enDom = h => { const d = document.createElement('div'); d.innerHTML = h; return d; };
let base, subidas, borradas, errorSubida;

function cargar(...cars) {
  base = usarBaseFalsa({ cars, drivers });
  VACIO.forEach(k => { S[k] = []; });
  S.cars = structuredClone(cars); S.drivers = structuredClone(drivers); tocarDatos();
}
const avisos = tipo => alerts().filter(a => a.key.includes(':' + tipo));
const elegir = (nombre = 'cedula.pdf', type = 'application/pdf') =>
  Object.defineProperty(el('ca_foto'), 'files', { configurable: true, value: [new File(['abc'], nombre, { type })] });
const guardada = () => base.filas('cars')[0].cedulasAutorizado;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 21, 12));
  localStorage.clear();
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div><div id="toast"></div>';
  S.profilesEnabled = false; S.profile = null; S.user = null;
  subidas = 0; borradas = []; errorSubida = '';
  setAs({
    upload: async b => { if (errorSubida) throw new Error(errorSubida); return { id: '2026/foto' + (++subidas) + '.pdf', contentType: b.type, sizeBytes: b.size }; },
    delete: async id => { borradas.push(id); },
  });
  window.render = () => {}; window.carForm = vi.fn(); window.scrollTo = () => {};
  cargar(auto([]));
});
afterEach(() => { setSb(null); setAs(null); S.profilesEnabled = false; S.profile = null; vi.useRealTimers(); });

describe('aviso de vencimiento', () => {
  it.each([
    ['2026-12-20', -1, 'bad', 'Vencido hace 1 d'], ['2026-12-21', 0, 'warn', 'Vence hoy'],
    ['2027-01-20', 30, 'warn', ''], ['2027-01-21', 31, 'ok', ''],
  ])('vence %s: %i días, semáforo %s', (vence, d, color, texto) => {
    cargar(auto([ced({ vence })], { vtv: vence }));
    const a = avisosPorPestana().docs.find(x => x.key === 'car:c1:cedulavence:x1'), vtv = alerts().find(x => x.key === 'car:c1:vtv');
    expect(a).toMatchObject({ who: 'AA111AA', kind: 'car', id: 'c1', d, sub: 'Cédula de autorizado · Ana Prueba' });
    expect(a.t).toContain(texto);
    expect(conFecha(a)).toBe(true); expect(semaforo(a)).toBe(color);
    // La misma anticipación y gravedad que la VTV con esa fecha.
    expect([a.cls, a.gravedad, semaforo(a)]).toEqual([vtv.cls, vtv.gravedad, semaforo(vtv)]);
  });
  it('no avisan las viejas sin fecha, las dadas de baja ni las de autos vendidos', () => {
    cargar(auto([ced(), ced({ id: 'x2', vence: '2026-01-01', baja: '2026-12-10' })]), auto([ced({ vence: '2026-01-01' })], { id: 'c2', vendido: true }));
    expect(avisos('cedulavence')).toEqual([]);
  });
  it('una fecha imposible se avisa como dudosa, no como vencida', () => {
    cargar(auto([ced({ vence: '2016-12-01' })]));
    expect(avisos('cedulavence')[0]).toMatchObject({ dudosa: true, cls: 'warn' });
    expect(estadosCedula(S.cars[0], S.cars[0].cedulasAutorizado[0])).toEqual([['warn', 'Fecha dudosa']]);
  });
  it('se puede posponer, y los avisos de cédula faltante y de baja siguen igual', () => {
    // Id propio: lo pospuesto queda en memoria para los tests que siguen.
    cargar(auto([ced({ id: 'pospuesta', choferId: 'd2', vence: '2026-12-01' })]));
    expect(avisos('cedulafalta')).toHaveLength(1); expect(avisos('cedulabaja')).toHaveLength(1); expect(avisos('cedulavence')).toHaveLength(1);
    snooze('car:c1:cedulavence:pospuesta', 7); tocarDatos();
    expect(avisos('cedulavence')).toEqual([]); expect(avisos('cedulabaja')).toHaveLength(1);
  });
  it('el botón del aviso abre esa cédula; en solo lectura no hay botón', () => {
    cargar(auto([ced({ vence: '2026-12-01' })]));
    expect(accionDeAviso(avisos('cedulavence')[0]).accion).toContain("editarCedulaForm('c1','x1')");
    S.profilesEnabled = true; S.profile = { rol: 'lectura', activo: true };
    expect(accionDeAviso(avisos('cedulavence')[0])).toBeNull();
  });
  it('Papeles del auto: vencida en rojo con su botón; sin fecha queda en orden como siempre', () => {
    const fila = vence => { const c = auto([ced({ vence })]); return [c, papelesAuto(c).find(p => p.label === 'Cédula de autorizado')]; };
    const [c, mala] = fila('2026-12-01');
    expect(mala).toMatchObject({ estado: 'bad', detalle: 'Ana Prueba · vencida' });
    expect(accionDePapel(c, mala).accion).toContain("editarCedulaForm('c1','x1')");
    expect(fila(undefined)[1]).toMatchObject({ estado: 'ok', detalle: 'Ana Prueba' });
  });
});

describe('cargar y editar', () => {
  it('guarda la foto y el vencimiento dentro de la cédula, y se ven en la lista', async () => {
    cedulaForm('c1'); el('ca_vence').value = '2027-06-01'; el('ca_numero').value = '55'; elegir();
    await guardarCedula('c1');
    expect(guardada()).toEqual([expect.objectContaining({ choferId: 'd1', alta: '2026-12-21', numero: '55', vence: '2027-06-01', foto: { id: '2026/foto1.pdf', type: 'application/pdf', size: 3, fecha: '2026-12-21' } })]);
    const h = seccionCedulas(S.cars[0]);
    expect(h).toContain('vence 01/06/2027');
    expect(enDom(h).innerHTML).toContain("viewFile('2026/foto1.pdf','cedula-AA111AA.pdf')");
    // "Archivos huérfanos" la reconoce como en uso.
    expect(rutasEn(S.cars[0]).has('2026/foto1.pdf')).toBe(true);
  });
  it('sin foto ni vencimiento se guarda como antes', async () => {
    cedulaForm('c1'); await guardarCedula('c1');
    expect(Object.keys(guardada()[0]).sort()).toEqual(['alta', 'choferId', 'id', 'numero']);
  });
  it('si la foto no se sube, lo demás se guarda y avisa', async () => {
    errorSubida = 'sin espacio'; cedulaForm('c1'); el('ca_vence').value = '2027-06-01'; elegir();
    await guardarCedula('c1');
    expect(guardada()[0]).toMatchObject({ choferId: 'd1', vence: '2027-06-01' });
    expect(guardada()[0].foto).toBeUndefined();
    expect(document.body.textContent).toContain('la foto no se pudo subir');
  });
  it('a una cédula vieja se le agrega la foto y la fecha sin tocar el resto; después se puede borrar la fecha', async () => {
    const otra = ced({ id: 'x2', choferId: 'd2', numero: '9' });
    cargar(auto([ced({ numero: '7' }), otra]));
    editarCedulaForm('c1', 'x1'); el('ca_vence').value = '2027-03-01'; elegir();
    await guardarEdicionCedula('c1', 'x1');
    expect(guardada()).toEqual([{ ...ced({ numero: '7' }), vence: '2027-03-01', foto: expect.objectContaining({ id: '2026/foto1.pdf' }) }, otra]);
    editarCedulaForm('c1', 'x1'); expect(el('ca_vence').value).toBe('2027-03-01'); el('ca_vence').value = '';
    await guardarEdicionCedula('c1', 'x1');
    expect(guardada()[0].vence).toBeUndefined(); expect(guardada()[0].foto.id).toBe('2026/foto1.pdf');
  });
  it('si falla el cambio de foto queda la anterior', async () => {
    cargar(auto([ced({ foto: { id: '2026/vieja.jpg' } })]));
    errorSubida = 'corte'; editarCedulaForm('c1', 'x1'); elegir(); await guardarEdicionCedula('c1', 'x1');
    expect(guardada()[0].foto).toEqual({ id: '2026/vieja.jpg' });
  });
  it('si no se puede guardar la cédula, no queda una foto suelta ni se cierra el formulario', async () => {
    base.fallar('cars', 'sin permiso'); cedulaForm('c1'); elegir(); await guardarCedula('c1');
    expect(borradas).toEqual(['2026/foto1.pdf']); expect(window.carForm).not.toHaveBeenCalled();
    expect(S.cars[0].cedulasAutorizado).toEqual([]); expect(el('ca_btn').disabled).toBe(false);
  });
  it('en solo lectura no sube ni guarda nada', async () => {
    S.profilesEnabled = true; S.profile = { rol: 'lectura', activo: true };
    cedulaForm('c1'); elegir(); await guardarCedula('c1');
    expect(subidas).toBe(0); expect(guardada()).toEqual([]);
  });
  it('dar de baja conserva la foto y el vencimiento', async () => {
    cargar(auto([ced({ vence: '2027-01-01', foto: { id: '2026/a.jpg' } })]));
    await bajaCedula('c1', 'x1');
    expect(guardada()[0]).toMatchObject({ baja: '2026-12-21', vence: '2027-01-01', foto: { id: '2026/a.jpg' } });
  });
});

describe('ficha del chofer', () => {
  beforeEach(() => cargar(
    auto([ced({ id: 'a', baja: '2026-12-15', vence: '2026-01-01' }), ced({ id: 'b', alta: '2026-12-16', foto: { id: '2026/b.jpg' } }), ced({ id: 'z', choferId: 'd2' })]),
    auto([ced({ id: 'c', alta: '2026-06-01', vence: '2026-12-01' })], { id: 'c2', patente: 'BB222BB', choferId: 'd2' }),
    auto([ced({ id: 'd', alta: '2026-05-01', vence: '2027-01-05' })], { id: 'c3', patente: 'CC333CC' }),
    { id: 'c4', patente: 'DD444DD', tipo: 'disponible' },
  ));
  it('junta las de todos los autos: activas primero, con su estado', () => {
    expect(cedulasDeChofer('d1').map(x => [x.car.patente, x.cedula.id, estadosCedula(x.car, x.cedula).map(e => e[1])])).toEqual([
      ['AA111AA', 'b', ['Activa']], ['BB222BB', 'c', ['Vencida', 'Ya no maneja']], ['CC333CC', 'd', ['Por vencer']], ['AA111AA', 'a', ['Dada de baja']],
    ]);
  });
  it('se ve en la ficha, con la foto y el enlace al auto, y mirar no cambia nada', () => {
    const antes = JSON.stringify(S.cars);
    driverForm('d1');
    const F = [...document.querySelectorAll('#modal .cedula-chofer')];
    expect(F).toHaveLength(4);
    expect(F[0].innerHTML).toContain("carForm('c1')"); expect(F[0].innerHTML).toContain('2026/b.jpg');
    expect(F[1].textContent).toContain('vence 01/12/2026'); expect(F[1].querySelector('.b-bad').textContent).toBe('Vencida');
    expect(JSON.stringify(S.cars)).toBe(antes);
  });
  it('sin cédulas lo dice', () => { expect(cedulasDeChoferHtml('nadie')).toContain('No tiene cédulas cargadas'); });
});
