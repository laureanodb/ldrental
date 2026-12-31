// Repuestos usados en cada auto: de dónde salen, sin duplicados, costos, monedas y permisos. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb } from '../src/state.js';
import { COLS } from '../src/constants.js';
import { tocarDatos } from '../src/memo.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';
import { carForm } from '../src/forms/car.js';
import { cerrarOT } from '../src/forms/ordenes.js';
import { registrarSalidaStock } from '../src/forms/repuesto.js';
import { repuestosDelAuto, seccionRepuestosAuto, totalRepuestos } from '../src/forms/repuestos-auto.js';

const auto = o => ({ id: 'a1', patente: 'AA111AA', tipo: 'disponible', ...o });
const item = (id, nombre, movimientos, o) => ({ id, nombre, categoria: 'filtros', unidad: 'unidad', stockActual: 10, costoUnitario: 9999, movimientos, ...o });
let n = 0;
const salida = o => ({ id: 'm' + (++n), tipo: 'salida', carId: 'a1', cantidad: 1, costoUnitario: 1000, fecha: '2026-12-10', nota: '', ...o });
const service = o => ({ id: 's1', carId: 'a1', item: 'aceite', label: 'Cambio de aceite', tipo: 'preventivo', fecha: '2026-12-10', costo: 50000, marca: '', especificacion: '', ...o });
const orden = o => ({ id: 'o1', numero: 7, titulo: 'Frenos', fecha: '2026-12-01', fechaCierre: '2026-12-05', estado: 'cerrada', repuestos: [], ...o });
const pieza = o => ({ id: 'p1', rid: 'r1', nombre: 'Pastillas', cant: 2, costoUnit: 3000, descontado: true, ...o });
const rol = r => { S.profilesEnabled = true; S.profile = { rol: r, activo: true }; };
const texto = h => { const d = document.createElement('div'); d.innerHTML = h; return d.textContent.replace(/\s+/g, ' '); };

function cargar(d) {
  COLS.forEach(k => { S[k] = structuredClone(d[k] || []); });
  if (!S.cars.length) S.cars = [auto()];
  S.pendientes = {}; tocarDatos();
  return S.cars[0];
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 31, 12));
  localStorage.clear();
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div><div id="toast"></div>';
  S.profilesEnabled = false; S.profile = null; S.user = null; n = 0;
  Object.assign(window, { render: () => {}, scrollTo: () => {} });
});
afterEach(() => { setSb(null); S.profilesEnabled = false; S.profile = null; delete window.carForm; delete window.setTabAuto; vi.useRealTimers(); });

describe('de dónde salen', () => {
  it('services y taller, del más nuevo al más viejo, sin los de otro auto', () => {
    const c = cargar({
      repuestos: [item('r1', 'Filtro', [
        salida({ fecha: '2026-12-02', cantidad: 2, nota: 'Kit: Service 10.000' }),
        salida({ fecha: '2026-12-20', nota: 'Usado en mantenimiento: Cambio de aceite' }),
        salida({ fecha: '2026-12-21', carId: 'a2' }), salida({ fecha: '2026-12-21', carId: undefined })])],
      mantenimientos: [service({ id: 's2', label: 'Cubiertas', fecha: '2026-12-15', marca: 'Marca X', especificacion: '195/65R15' }), service({ id: 's3', carId: 'a2', marca: 'Otra' })],
    });
    expect(repuestosDelAuto(c).map(x => [x.fecha, x.nombre, x.cantidad, x.origen, x.costo])).toEqual([
      ['2026-12-20', 'Filtro', 1, 'service', 1000],
      ['2026-12-15', 'Cubiertas: Marca X · 195/65R15', null, 'service', 50000],
      ['2026-12-02', 'Filtro', 2, 'taller', 2000],
    ]);
  });
  it('no cuenta compras, ajustes, ventas, bajas ni services sin producto anotado', () => {
    const c = cargar({
      repuestos: [item('r1', 'Filtro', [salida({ tipo: 'entrada' }), salida({ tipo: 'ajuste' }), salida({ venta: { precioUnit: 5 } }), salida({ baja: true })])],
      mantenimientos: [service()],
    });
    expect(repuestosDelAuto(c)).toEqual([]);
  });
  it('un repuesto de una orden abierta o cancelada no se cuenta', () => {
    const c = cargar({ cars: [auto({ ordenes: [orden({ estado: 'abierta', repuestos: [pieza({ descontado: false })] }), orden({ id: 'o2', estado: 'cancelada', repuestos: [pieza({ descontado: false })] })] })] });
    expect(repuestosDelAuto(c)).toEqual([]);
  });
  it('mirar no cambia ningún dato', () => {
    const c = cargar({ cars: [auto({ ordenes: [orden({ repuestos: [pieza()] })] })], repuestos: [item('r1', 'Pastillas', [salida({ cantidad: 2, costoUnitario: 0, nota: 'OT 7: Frenos' })])], mantenimientos: [service({ marca: 'X' })] });
    const antes = JSON.stringify(COLS.map(k => S[k]));
    seccionRepuestosAuto(c);
    expect(JSON.stringify(COLS.map(k => S[k]))).toBe(antes);
  });
});

describe('sin contar dos veces', () => {
  it('el service y su salida del pañol son uno solo, y no se pierde la marca', () => {
    const c = cargar({ repuestos: [item('r1', 'Aceite', [salida({ cantidad: 4, nota: 'Usado en mantenimiento: Cambio de aceite' })], { unidad: 'litro' })], mantenimientos: [service({ marca: 'Shell', especificacion: '5W30' })] });
    const L = repuestosDelAuto(c);
    expect(L).toHaveLength(1);
    expect(L[0]).toMatchObject({ nombre: 'Aceite', cantidad: 4, unidad: 'litros', origen: 'service', costo: 4000, detalle: 'Cambio de aceite (Shell · 5W30)' });
  });
  it('si después se corrigió la fecha del service sigue siendo uno; otro service igual de otro mes se muestra', () => {
    const c = cargar({ repuestos: [item('r1', 'Aceite', [salida({ nota: 'Usado en mantenimiento: Cambio de aceite' })])], mantenimientos: [service({ marca: 'Shell', fecha: '2026-12-08' }), service({ id: 's2', marca: 'Shell', fecha: '2026-10-08' })] });
    expect(repuestosDelAuto(c).map(x => x.fecha)).toEqual(['2026-12-10', '2026-10-08']);
  });
  it('la orden cerrada, su salida y su mantenimiento son uno solo, con el costo del día de la salida', () => {
    const c = cargar({
      cars: [auto({ ordenes: [orden({ repuestos: [pieza()] })] })],
      repuestos: [item('r1', 'Pastillas', [salida({ cantidad: 2, costoUnitario: 3500, fecha: '2026-12-05', nota: 'OT 7: Frenos' })])],
      mantenimientos: [service({ item: 'ot', label: 'OT 7: Frenos', otId: 'o1', marca: 'Marca X', fecha: '2026-12-05' })],
    });
    expect(repuestosDelAuto(c).map(x => [x.nombre, x.origen, x.costo])).toEqual([['Pastillas', 'taller', 7000]]);
  });
  it('dos renglones iguales en la orden son dos repuestos: una salida no tapa a los dos', () => {
    const c = cargar({
      cars: [auto({ ordenes: [orden({ repuestos: [pieza(), pieza({ id: 'p2' })] })] })],
      repuestos: [item('r1', 'Pastillas', [salida({ cantidad: 2, fecha: '2026-12-05', nota: 'OT 7: Frenos' })])],
    });
    expect(repuestosDelAuto(c).map(x => x.costo)).toEqual([2000, 6000]);
  });
  it('si el ítem se borró del pañol, queda lo que anotó la orden', () => {
    const c = cargar({ cars: [auto({ ordenes: [orden({ repuestos: [pieza()] })] })] });
    expect(repuestosDelAuto(c)).toMatchObject([{ nombre: 'Pastillas', cantidad: 2, costo: 6000, fecha: '2026-12-05', origen: 'taller' }]);
  });
  it('con los guardados reales de la app: cerrar una orden y descontar en un service', async () => {
    const d = { cars: [auto({ km: 100, ordenes: [orden({ estado: 'abierta', fechaCierre: '', repuestos: [pieza({ descontado: false })] })] })], repuestos: [item('r1', 'Pastillas', [], { costoUnitario: 3000 })], mantenimientos: [service({ marca: 'Shell' })] };
    usarBaseFalsa(d); cargar(d);
    Object.assign(window, { carForm: () => {}, setTabAuto: () => {} });
    document.getElementById('modal').innerHTML = '<input id="otc_fecha" value="2026-12-30"><input id="otc_km" value="100">';
    await cerrarOT('a1', 'o1');
    await registrarSalidaStock('r1', 1, '2026-12-10', 'a1', 'Usado en mantenimiento: Cambio de aceite');
    expect(S.mantenimientos).toHaveLength(2);
    expect(repuestosDelAuto(S.cars[0]).map(x => [x.fecha, x.cantidad, x.origen, x.costo])).toEqual([['2026-12-30', 2, 'taller', 6000], ['2026-12-10', 1, 'service', 3000]]);
  });
});

describe('costos', () => {
  it('sin costo registrado lo dice y no usa el precio de hoy', () => {
    const c = cargar({ repuestos: [item('r1', 'Filtro', [salida({ costoUnitario: undefined, nota: 'Por WhatsApp' }), salida({ fecha: '2026-12-01' })])] });
    expect(repuestosDelAuto(c)[0].costo).toBeNull();
    const t = texto(seccionRepuestosAuto(c));
    expect(t).toContain('Sin costo registrado'); expect(t).toContain('$ 1.000 en total'); expect(t).toContain('1 no tiene costo registrado y no suma.');
    expect(t).not.toContain('9.999');
  });
  it('si ninguno tiene costo no muestra un total en cero', () => {
    const t = texto(seccionRepuestosAuto(cargar({ mantenimientos: [service({ marca: 'X', costo: 0 })] })));
    expect(t).toContain('sin costos registrados'); expect(t).not.toContain('$ 0');
  });
  it('si la salida no guardó el costo, usa el que anotó la orden', () => {
    const c = cargar({ cars: [auto({ ordenes: [orden({ repuestos: [pieza()] })] })], repuestos: [item('r1', 'Pastillas', [salida({ cantidad: 2, costoUnitario: 0, nota: 'OT 7: Frenos' })])] });
    expect(repuestosDelAuto(c).map(x => x.costo)).toEqual([6000]);
  });
  it('pesos y dólares se suman aparte, y avisa cuando el costo es el del service completo', () => {
    const c = cargar({ repuestos: [item('r1', 'Filtro', [salida()])], mantenimientos: [service({ label: 'Cubiertas', marca: 'X', costo: 60, moneda: 'USD' })] });
    expect(totalRepuestos(repuestosDelAuto(c))).toEqual({ ars: 1000, usd: 60, sinCosto: 0, completos: 1 });
    const t = texto(seccionRepuestosAuto(c));
    expect(t).toContain('$ 1.000 y US$ 60 en total'); expect(t).toContain('puede incluir mano de obra');
  });
});

describe('en la ficha', () => {
  const datos = () => ({ repuestos: [item('r1', '<img src=x onerror=alert(1)>', [salida({ cantidad: 0.25, costoUnitario: 4000, nota: '<b>nota</b>' })])] });
  it('auto sin repuestos, también con registros viejos incompletos', () => {
    expect(texto(seccionRepuestosAuto(cargar({})))).toContain('Todavía no hay repuestos registrados en este auto.');
    expect(texto(seccionRepuestosAuto(cargar({ cars: [auto({ ordenes: null })], repuestos: [{ id: 'r', nombre: 'Viejo' }] })))).toContain('Todavía no hay');
  });
  it('escapa lo que escribió el usuario y no redondea la cantidad', () => {
    const h = seccionRepuestosAuto(cargar(datos()));
    expect(h).not.toContain('<img'); expect(h).not.toContain('<b>nota'); expect(texto(h)).toContain('0,25');
  });
  it('los costos los ven administrador y supervisor; operador y solo lectura ven el resto', () => {
    const c = cargar(datos());
    ['admin', 'supervisor'].forEach(r => { rol(r); expect(texto(seccionRepuestosAuto(c))).toContain('$ 1.000'); });
    ['empleado', 'lectura'].forEach(r => {
      rol(r); const t = texto(seccionRepuestosAuto(c));
      expect(t).toContain('0,25'); expect(t).toContain('10/12/2026'); expect(t).not.toContain('$'); expect(t).not.toMatch(/costo registrado|en total/);
    });
  });
  it('muestra 10 y pliega los demás', () => {
    const h = seccionRepuestosAuto(cargar({ repuestos: [item('r1', 'Filtro', Array.from({ length: 13 }, () => salida()))] }));
    expect(h).toContain('Ver los 3 anteriores');
    const d = document.createElement('div'); d.innerHTML = h;
    expect(d.querySelectorAll('.card')).toHaveLength(13);
    expect([...d.querySelectorAll('.card')].filter(x => x.closest('details'))).toHaveLength(3);
  });
  it('está en la ficha, sin campos para cargar o cambiar, y no reemplaza lo que ya había', () => {
    cargar(datos()); carForm('a1');
    const el = document.getElementById('repuestosAuto');
    expect(el).toBeTruthy();
    expect(el.querySelectorAll('input, select, textarea, .btn')).toHaveLength(0);
    expect(document.getElementById('modal').textContent).toContain('Repuestos consumidos');
  });
});
