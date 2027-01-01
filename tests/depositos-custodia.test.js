// Panel "Depósitos en custodia": cada contrato, lo que está sin asignar y el total. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, ui } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { closeModal } from '../src/modal.js';
import { rentabilidadAuto, totalDepositosFlota } from '../src/calc.js';
import { asignacionesDeAuto } from '../src/asignaciones.js';
import { estadoDepositoTramo, panelDepositos } from '../src/depositos-contrato.js';
import { verDetalleTotal } from '../src/forms/detalle-total.js';
import { aplicarRuta, rutaDePantalla } from '../src/rutas.js';
import { viewMas } from '../src/views/mas.js';
import { reportesCompleto as viewReportes } from './helpers/reportes.js';
import { viewDepositos } from '../src/views/depositos.js';

const tramo = (id, choferId, desde, hasta, depositoAcordado) => ({ id, choferId, desde, hasta, estado: hasta ? 'cerrada' : 'activa', depositoAcordado });
const mov = (id, driverId, monto, o) => ({ id, driverId, fecha: '2026-10-05', monto, tipo: 'garantia', ...o });
const DATOS = () => ({
  cars: [
    { id: 'a1', patente: 'AA111AA', tipo: 'alquiler', choferId: 'ana', inicio: '2026-10-01', monto: 1000, historialChoferes: [tramo('t0', 'beto', '2026-01-01', '2026-09-30', 400), tramo('t1', 'ana', '2026-10-01', null, 300)] },
    { id: 'a2', patente: 'BB222BB', tipo: 'alquiler', choferId: 'caro', inicio: '2026-10-01', monto: 1000, historialChoferes: [tramo('t2', 'caro', '2026-10-01', null, 500)] },
    { id: 'a3', patente: 'CC333CC', tipo: 'financiado', choferId: 'dani', inicio: '2026-10-01', monto: 60, cuotas: 10 },
  ],
  drivers: [{ id: 'ana', nombre: 'Ana <i>Prueba</i>' }, { id: 'beto', nombre: 'Beto Prueba', inactivo: true }, { id: 'caro', nombre: 'Caro Prueba' }, { id: 'dani', nombre: 'Dani Prueba' }],
  depositos: [
    mov('d1', 'ana', 300, { carId: 'a1', asignacionId: 't1' }), mov('d2', 'ana', -50, { carId: 'a1', asignacionId: 't1', tipo: 'descuento_multa', nota: 'Multa Nº 7' }),
    mov('d3', 'beto', 400, { carId: 'a1', asignacionId: 't0', fecha: '2026-01-02' }), mov('d4', 'beto', -120, { carId: 'a1', asignacionId: 't0', tipo: 'aplicacion', paymentId: 'p1', fecha: '2026-09-30' }),
    mov('d5', 'beto', -280, { carId: 'a1', asignacionId: 't0', tipo: 'devolucion', fecha: '2026-09-30' }),
    mov('d6', 'caro', 200, { carId: 'a2', asignacionId: 't2' }), mov('d7', 'caro', 70, { fecha: '2026-02-01' }),
    mov('s1', 'ana', 999, { tipo: 'semana_adelantada' }),
  ],
});
const limpio = s => s.replace(/\u00a0/g, ' ');
const poner = (o = {}) => { Object.assign(S, DATOS(), o); tocarDatos(); };
const pantalla = () => { document.getElementById('app').innerHTML = viewDepositos(); };
const caja = clave => document.querySelector('[data-deposito="' + clave + '"]');
const texto = el => limpio(el.textContent);
const abierta = () => document.getElementById('modal').classList.contains('open');
// Toca un número del panel y devuelve lo que se lee en la lista.
function tocar(que, id) {
  const b = [...document.querySelectorAll('#app .ver-total')].find(x => x.getAttribute('onclick').includes("('" + que + "','" + id + "')"));
  expect(b, que + ' ' + id).toBeTruthy();
  new Function('event', 'verDetalleTotal', b.getAttribute('onclick'))({ stopPropagation() {} }, verDetalleTotal);
  return { filas: [...document.querySelectorAll('#modal [data-mov]')].map(texto), total: texto(document.getElementById('detalle_total')) };
}
const rol = r => { S.profilesEnabled = true; S.profile = { id: 'u', rol: r, activo: true }; };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T15:00:00Z') });
  vi.spyOn(history, 'back').mockImplementation(() => {});
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div><div id="toast"></div>';
  Object.assign(S, { payments: [], gastos: [], multas: [], mantenimientos: [], repuestos: [], siniestros: [], inspecciones: [], recordatorios: [], sanciones: [], encuestas: [], proveedores: [], prospectos: [], gastosrecurrentes: [], pendientes: {}, user: { id: 'u', email: 'admin@ejemplo.com' }, profilesEnabled: false, profile: null });
  Object.assign(settings, { featuresMostradas: [], featuresOcultas: [], permisosSecciones: {} });
  Object.assign(ui, { tab: 'mas', masView: 'depositos', desdeMas: 0 });
  Object.assign(window, { closeModal, render: vi.fn() });
  poner();
});
afterEach(() => { closeModal(true); vi.useRealTimers(); vi.restoreAllMocks(); S.user = null; S.profilesEnabled = false; S.profile = null; ui.masView = ''; });

describe('cada contrato', () => {
  it('chofer, auto, fechas, acordado, cobrado, aplicado, devuelto y en custodia', () => {
    pantalla();
    expect(texto(caja('contrato|a1|t1'))).toBe('Ana <i>Prueba</i>AA111AA01/10/2026 – actualDepósito acordado$ 300Cobrado$ 300Aplicado a deudas o daños$ 50Devuelto al chofer$ 0En custodia$ 250');
    expect(texto(caja('contrato|a2|t2'))).toContain('Depósito acordado$ 500Cobrado$ 200');
  });
  it('lo aplicado y lo devuelto van separados, también en un contrato terminado', () => {
    pantalla();
    const t = texto(caja('contrato|a1|t0'));
    ['01/01/2026 – 30/09/2026', 'Aplicado a deudas o daños$ 120', 'Devuelto al chofer$ 280', 'En custodia$ 0'].forEach(x => expect(t).toContain(x));
    expect(document.getElementById('dep_terminados').contains(caja('contrato|a1|t0'))).toBe(true);
  });
  it('una salida que devolvió una parte y aplicó otra se reparte entre las dos', () => {
    poner({ depositos: [mov('d1', 'ana', 300, { carId: 'a1', asignacionId: 't1' }), mov('d2', 'ana', -100, { carId: 'a1', asignacionId: 't1', aplicado: 40 })] }); pantalla();
    expect(tocar('deposito-descontado', 'contrato|a1|t1').total).toBe('Total$ 40');
    expect(tocar('deposito-devuelto', 'contrato|a1|t1').total).toBe('Total$ 60');
  });
  it('son los mismos números que la ficha y Revisar depósitos', () => {
    const P = panelDepositos();
    S.cars.slice(0, 2).flatMap(asignacionesDeAuto).forEach(a => {
      const { recibido, descontado, devuelto, custodia, acordado } = estadoDepositoTramo(a);
      expect(P.contratos.find(x => x.clave === 'contrato|' + a.carId + '|' + a.id)).toMatchObject({ recibido, descontado, devuelto, custodia, acordado });
    });
  });
  it('un contrato terminado con plata guardada queda a la vista y lo dice', () => {
    poner({ depositos: DATOS().depositos.filter(m => m.id !== 'd5') }); pantalla();
    expect(document.getElementById('dep_terminados')).toBeNull();
    expect(texto(caja('contrato|a1|t0'))).toContain('En custodia$ 280El contrato terminó y esta plata sigue guardada.');
  });
  it('un auto viejo, sin historial ni monto acordado, también aparece', () => {
    poner({ cars: [{ id: 'v1', patente: 'VV111VV', tipo: 'alquiler', choferId: 'ana', inicio: '2026-10-01', monto: 1000 }], depositos: [mov('d1', 'ana', 90)] }); pantalla();
    expect(texto(caja('contrato|v1|v1:actual'))).toContain('Depósito acordadoSin cargarCobrado$ 90');
  });
});

describe('el total', () => {
  it('es la suma de los contratos más lo sin asignar, y coincide con Reportes', () => {
    pantalla();
    const P = panelDepositos();
    for (const k of ['recibido', 'descontado', 'devuelto', 'custodia']) expect(P.total[k]).toBe(P.contratos.concat(P.sinAsignar).reduce((t, x) => t + x[k], 0));
    expect(P.total.custodia).toBe(520); expect(totalDepositosFlota()).toBe(520);
    expect(texto(document.getElementById('dep_total'))).toContain('En custodia$ 520');
    expect(texto(caja('suelto|caro'))).toContain('Caro PruebaCobrado$ 70');
    expect(texto(document.getElementById('dep_comparacion'))).toContain('Coincide con Reportes');
  });
  it('se compara con las fichas de los autos', () => {
    // El depósito sin auto de Caro lo muestra su ficha, porque tiene un solo auto.
    expect(S.cars.reduce((t, c) => t + rentabilidadAuto(c).deposito, 0)).toBe(520);
    poner({ depositos: DATOS().depositos.concat(mov('d8', 'beto', 30, { fecha: '2025-01-01' })) }); pantalla();
    expect(texto(document.getElementById('dep_comparacion'))).toContain('La diferencia, $ 30, es de depósitos que no dicen de qué auto son');
  });
  it('un saldo negativo no resta, un huérfano no suma, y se dice por qué', () => {
    poner({ depositos: DATOS().depositos.concat(mov('n1', 'beto', -60, { carId: 'a1', asignacionId: 't0', tipo: 'devolucion' }), mov('h1', 'borrado', 25)) }); pantalla();
    const P = panelDepositos();
    expect(P.total.custodia).toBe(520); expect(totalDepositosFlota()).toBe(520);
    expect(P.total.recibido - P.total.descontado - P.total.devuelto + P.total.deMas).toBe(520);
    // Nada se pierde: con los negativos y los huérfanos da la suma de todos los movimientos.
    expect(P.total.custodia + P.total.negativos.reduce((t, x) => t + x.saldo, 0) + P.huerfanos.custodia).toBe(485);
    const t = texto(document.getElementById('dep_comparacion'));
    ['Coincide con Reportes, Inicio y Patrimonio', 'Beto Prueba: salió más de lo que se cobró', '-$ 60'].forEach(x => expect(t).toContain(x));
    expect(texto(document.getElementById('dep_total'))).toContain('Salió de más: no resta$ 60En custodia$ 520Además hay $ 25 de depósitos de un chofer que ya no está en la app (ver Para corregir).');
    expect(texto(caja('contrato|a1|t0'))).toContain('se devolvió de más $ 60, para revisar');
  });
  it('la semana adelantada va aparte y no suma', () => {
    pantalla();
    expect(texto(document.getElementById('dep_semana'))).toContain('Semana adelantada disponible$ 999');
    expect(texto(document.getElementById('dep_total'))).not.toContain('999');
    expect(panelDepositos().total.movimientos.some(m => m.id === 's1')).toBe(false);
  });
  it('avisa si hay liquidaciones viejas que no separaban lo devuelto de lo aplicado', () => {
    pantalla(); expect(texto(document.getElementById('dep_total'))).not.toContain('liquidaciones viejas');
    poner({ depositos: [mov('d1', 'ana', 300), mov('d2', 'ana', -300, { nota: 'Liquidación final' })] }); pantalla();
    expect(texto(document.getElementById('dep_total'))).toContain('Las liquidaciones viejas no guardaban');
  });
  it('sin datos no se rompe', () => {
    poner({ cars: [], drivers: [], depositos: [] }); pantalla();
    expect(texto(document.getElementById('app'))).toContain('No hay contratos con depósito guardado');
  });
});

describe('tocar un número', () => {
  it('abre los movimientos que lo forman', () => {
    pantalla();
    expect(tocar('deposito-descontado', 'contrato|a1|t1')).toEqual({ filas: ['Descuento por multa05/10/2026 · AA111AA · Multa Nº 7 · Ana <i>Prueba</i>$ 50'], total: 'Total$ 50' });
    const c = tocar('deposito-custodia', 'contrato|a1|t1');
    expect(c.total).toBe('Total$ 250');
    expect(c.filas.map(f => f.match(/-?\$ [\d.]+$/)[0]).sort()).toEqual(['$ 300', '-$ 50'].sort());
  });
  it('el total junta los contratos y lo sin asignar', () => {
    pantalla();
    const t = tocar('deposito-recibido', 'total');
    expect(t.total).toBe('Total$ 970'); expect(t.filas).toHaveLength(4);
    expect(tocar('deposito-custodia', 'suelto|caro').total).toBe('Total$ 70');
  });
});

describe('quién lo ve', () => {
  it.each(['admin', 'supervisor'])('%s lo ve en Más y desde Reportes', r => {
    rol(r); expect(viewMas()).toContain('dep_total'); expect(viewReportes()).toContain("goMas('depositos')");
    ui.masView = ''; expect(viewMas()).toContain("goMas('depositos')");
  });
  it.each(['empleado', 'lectura'])('%s no ve el panel ni puede abrir sus números', r => {
    rol(r);
    expect(viewDepositos()).toBe(''); expect(viewMas()).not.toContain('dep_total'); expect(viewReportes()).not.toContain("goMas('depositos')");
    ui.masView = ''; expect(viewMas()).not.toContain("goMas('depositos')");
    verDetalleTotal('deposito-custodia', 'total'); expect(abierta()).toBe(false);
  });
  it('tiene su dirección', () => {
    expect(rutaDePantalla()).toBe('/mas/depositos-en-custodia');
    ui.masView = ''; history.replaceState(null, '', '/mas/depositos-en-custodia'); aplicarRuta();
    expect(ui.masView).toBe('depositos'); history.replaceState(null, '', '/');
  });
  it('es solo lectura: sin campos y sin cambiar ningún dato', () => {
    const antes = JSON.stringify([S.cars, S.drivers, S.depositos]);
    pantalla(); tocar('deposito-custodia', 'total');
    expect(document.querySelectorAll('input,select,textarea')).toHaveLength(0);
    expect(JSON.stringify([S.cars, S.drivers, S.depositos])).toBe(antes);
  });
});
