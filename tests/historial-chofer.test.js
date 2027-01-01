// Avisos del historial de autos del chofer (ficha y Para corregir) y etiqueta "Sin teléfono" de la lista. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, ui, setSb } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { closeModal } from '../src/modal.js';
import { periodosPorChofer, avisosHistorial } from '../src/historial-chofer.js';
import { paraCorregir } from '../src/para-corregir.js';
import { fichaChoferView } from '../src/forms/ficha-chofer.js';
import { listChoferes } from '../src/views/choferes.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

const HOY = '2027-01-01';
const COLECCIONES = ['cars', 'drivers', 'payments', 'depositos', 'multas', 'gastos', 'mantenimientos'];
const poner = datos => { COLECCIONES.forEach(k => { S[k] = datos[k] || []; }); tocarDatos(); };
const activo = (choferId, desde) => ({ id: 'act-' + choferId + desde, choferId, desde, hasta: null, estado: 'activa' });
const cerrado = (choferId, desde, hasta, mas) => ({ id: 'cer-' + choferId + desde, choferId, desde, hasta, estado: 'cerrada', saldoFinal: { fecha: hasta, alquiler: 0 }, ...mas });
const libre = (id, patente, ...H) => ({ id, patente, tipo: 'disponible', choferId: '', historialChoferes: H });
const alquilado = (id, patente, choferId, inicio, mas) => ({ id, patente, tipo: 'alquiler', choferId, inicio, monto: 100000, historialChoferes: [activo(choferId, inicio)], ...mas });
const casoOmar = () => ({
  drivers: [{ id: 'omar', nombre: 'Omar Prueba', tel: '+5491100000000', fechaIngreso: '2026-10-30' }],
  cars: [libre('c1', 'OOK915', cerrado('omar', '2026-09-19', '2026-11-25')), alquilado('c2', 'AF388HW', 'omar', '2026-09-19')],
});

const DOS_AUTOS = 'Tiene dos autos al mismo tiempo: OOK915 y AF388HW desde el 19/09/2026 hasta el 25/11/2026';
const INGRESO = 'La fecha de ingreso (30/10/2026) es posterior a su primer auto (19/09/2026)';
const avisos = (cars, d = { id: 'omar' }) => avisosHistorial(d, periodosPorChofer(cars).get(d.id)).map(x => x.texto);
const corregir = datos => { poner(datos); return paraCorregir({ ...datos, hoy: HOY, puede: { revisar: true, admin: true } }); };
const sobreAutos = L => L.filter(x => /dos autos|autos alquilados a la vez|se pisan|dos veces con este auto/.test(x.detalle));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] }); vi.setSystemTime(new Date(2027, 0, 1, 12));
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="list"></div><div id="modal"></div><div id="modal2"></div>';
  localStorage.clear();
  vi.spyOn(history, 'back').mockImplementation(() => {});
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'prueba@ejemplo.com' };
  ['siniestros', 'inspecciones', 'recordatorios', 'sanciones', 'encuestas', 'repuestos', 'proveedores'].forEach(k => { S[k] = []; });
  Object.assign(ui, { tab: 'choferes', masView: '', qDrivers: '', filtroChofer: '', tipoPersona: 'todos' });
  Object.assign(window, { render: () => {}, renderList: () => {} });
  poner({});
});
afterEach(() => { closeModal(true); vi.advanceTimersByTime(400); vi.useRealTimers(); vi.restoreAllMocks(); setSb(null); S.user = null; });

describe('el caso de Omar', () => {
  it('avisa los dos autos y la fecha de ingreso', () => {
    const { cars, drivers } = casoOmar();
    expect(avisos(cars, drivers[0])).toEqual([DOS_AUTOS, INGRESO]);
    expect(avisos(cars.slice().reverse(), drivers[0])).toEqual([DOS_AUTOS, INGRESO]);
  });
  it('se ve en la ficha, sin guardar ni cambiar nada', () => {
    const datos = casoOmar(), base = usarBaseFalsa(datos); poner(datos);
    const antes = JSON.stringify(datos);
    fichaChoferView('omar');
    const t = document.getElementById('fc_avisos').textContent;
    expect(t).toContain(DOS_AUTOS); expect(t).toContain(INGRESO);
    expect(JSON.stringify(datos)).toBe(antes);
    expect(base.pedidos()).toEqual([]);
  });
  it('sale en Para corregir, una vez cada uno, y abre la ficha del chofer', () => {
    const L = corregir(casoOmar());
    expect(L.filter(x => x.detalle === DOS_AUTOS)).toEqual([expect.objectContaining({ tipo: 'tramos', gravedad: 'media', entidad: 'driver', driverId: 'omar', titulo: 'Omar Prueba' })]);
    expect(L.filter(x => x.detalle === INGRESO)).toEqual([expect.objectContaining({ tipo: 'fechas', nivel: 'revisar', gravedad: 'baja', driverId: 'omar' })]);
  });
});

describe('cuándo avisa y cuándo no', () => {
  it('sin avisos no hay tarjeta en la ficha', () => {
    poner({ drivers: [{ id: 'omar', nombre: 'Omar' }], cars: [alquilado('c2', 'BB222BB', 'omar', '2026-11-25')] });
    fichaChoferView('omar');
    expect(document.getElementById('modal').textContent).toContain('Omar');
    expect(document.getElementById('fc_avisos')).toBeNull();
  });
  it('cambiar de auto el mismo día, o después, está bien', () => {
    const viejo = libre('c1', 'AA111AA', cerrado('omar', '2026-09-19', '2026-11-25'));
    expect(avisos([viejo, alquilado('c2', 'BB222BB', 'omar', '2026-11-25')])).toEqual([]);
    expect(avisos([viejo, alquilado('c2', 'BB222BB', 'omar', '2026-12-10')])).toEqual([]);
  });
  it('dos autos en curso van sin fecha de fin, y en Para corregir queda solo el aviso que ya existía', () => {
    const datos = { drivers: [{ id: 'omar', nombre: 'Omar' }], cars: [alquilado('c1', 'AA111AA', 'omar', '2026-09-19'), alquilado('c2', 'BB222BB', 'omar', '2026-10-01')] };
    expect(avisos(datos.cars)).toEqual(['Tiene dos autos al mismo tiempo: AA111AA y BB222BB desde el 01/10/2026']);
    expect(sobreAutos(corregir(datos)).map(x => x.detalle)).toEqual(['Figura con 2 autos alquilados a la vez: AA111AA, BB222BB. Si ya devolvió alguno, falta cerrar ese contrato']);
  });
  it('dos períodos en el mismo auto: la ficha avisa y Para corregir no lo repite', () => {
    const datos = { drivers: [{ id: 'omar', nombre: 'Omar' }], cars: [alquilado('c1', 'AA111AA', 'omar', '2026-10-01', { historialChoferes: [cerrado('omar', '2026-09-01', '2026-10-20'), activo('omar', '2026-10-01')] })] };
    expect(avisos(datos.cars)).toEqual(['Tiene dos períodos que se pisan en AA111AA: 01/09/2026 – 20/10/2026 y 01/10/2026 – actual']);
    expect(sobreAutos(corregir(datos))).toHaveLength(1);
  });
  it('el reemplazo temporal en curso no avisa, con cualquiera de las dos marcas', () => {
    const taller = alquilado('c1', 'AA111AA', 'omar', '2026-09-19', { tipo: 'taller' }), reemplazo = alquilado('c2', 'BB222BB', 'omar', '2026-12-20', { historialChoferes: [] });
    expect(avisos([taller, reemplazo])).toHaveLength(1); // sin marcar no hay forma de saberlo
    expect(avisos([taller, { ...reemplazo, esReemplazoTemporalDe: 'c1' }])).toEqual([]);
    expect(avisos([{ ...taller, reemplazoTemporalActivo: true, reemplazoTemporalCarId: 'c2' }, reemplazo])).toEqual([]);
  });
  it('un financiado (en curso o cerrado), un vendido y un tramo que quedó abierto en un auto de otro no avisan', () => {
    const alq = alquilado('c1', 'AA111AA', 'omar', '2026-09-19');
    expect(avisos([alq, alquilado('c2', 'BB222BB', 'omar', '2026-10-01', { tipo: 'financiado' })])).toEqual([]);
    expect(avisos([alq, libre('c2', 'BB222BB', cerrado('omar', '2026-10-01', '2026-11-01', { tipoContrato: 'financiado' }))])).toEqual([]);
    expect(avisos([alq, alquilado('c2', 'BB222BB', 'omar', '2026-10-01', { vendido: true })])).toEqual([]);
    expect(avisos([alq, alquilado('c2', 'BB222BB', 'otro', '2026-12-01', { historialChoferes: [activo('omar', '2026-10-01'), activo('otro', '2026-12-01')] })])).toEqual([]);
  });
  it('una fecha de ingreso igual o anterior al primer auto, vacía o imposible no avisa', () => {
    const { cars } = casoOmar();
    ['2026-09-19', '2025-01-10', '', undefined, '2026-11-31'].forEach(f => expect([f, avisos([cars[1]], { id: 'omar', fechaIngreso: f })]).toEqual([f, []]));
  });
  it('los registros viejos, sin los campos, no rompen', () => {
    expect(avisos([{ id: 'x' }, { id: 'y', choferId: 'omar' }, { id: 'z', choferId: 'omar', historialChoferes: [null, { choferId: 'omar' }] }])).toEqual([]);
    expect(avisosHistorial({ id: 'nadie' }, undefined)).toEqual([]);
  });
});

describe('lista de choferes', () => {
  it('marca "Sin teléfono" solo a quien le falta', () => {
    poner({ drivers: [{ id: 'a', nombre: 'Ana', tel: '+5491100000000' }, { id: 'b', nombre: 'Beto' }, { id: 'c', nombre: 'Carla', tel: ' ' }] });
    const d = document.createElement('div'); d.innerHTML = listChoferes();
    const marcados = [...d.querySelectorAll('.card.tap')].map(x => [...x.querySelectorAll('.badge')].some(b => b.textContent === 'Sin teléfono'));
    expect(marcados).toEqual([false, true, true]); // Ana, Beto, Carla
    expect(d.textContent).toContain('+5491100000000');
  });
});
