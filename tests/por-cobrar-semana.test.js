// Lo que falta cobrar esta semana, chofer por chofer, y la tarjeta del Panel. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, ui } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { porCobrarSemana, metaSemanalView, diaDeCobro } from '../src/forms/meta-semanal.js';
import { viewPanel } from '../src/views/panel.js';

const HOY = '2026-12-24'; // jueves; la semana va del lunes 21 al domingo 27
// Los alquileres vencen los miércoles (acá, el 23), como en "Quién debe".
const auto = (id, patente, choferId, inicio, o) => ({ id, patente, tipo: 'alquiler', choferId, inicio, monto: 300000, ...o });
const cobro = (id, carId, fecha, monto, o) => ({ id, carId, fecha, monto, tipo: 'alquiler', metodo: 'efectivo', ...o });
const poner = (cars, payments) => {
  Object.assign(S, { cars, payments, drivers: [{ id: 'mg', nombre: 'Martín Gómez' }, { id: 'lf', nombre: 'Lucía Fernández' }, { id: 'jr', nombre: 'Jorge Ramírez' }, { id: 'cb', nombre: 'Carla Benítez' }],
    gastos: [], multas: [], depositos: [], mantenimientos: [], siniestros: [], inspecciones: [], recordatorios: [] });
  tocarDatos();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(HOY + 'T15:00:00Z') });
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
  S.profilesEnabled = false; S.profile = null; settings.featuresMostradas = [];
});
afterEach(() => vi.useRealTimers());

describe('chofer por chofer', () => {
  it('lo que le toca esta semana menos lo que pagó en la semana', () => {
    // c4 arrancó el lunes 2/11: 3 días el primer miércoles y 7 semanas enteras hasta el 23, todo pagado por adelantado el 17.
    const adelantado = Math.round(300000 * 3 / 7) + 7 * 300000;
    poner([
      auto('c1', 'AE 123 BC', 'mg', '2026-11-02'), // no pagó esta semana (sí la anterior)
      auto('c2', 'AD 456 FG', 'lf', '2026-11-02'), // pagó la mitad
      auto('c3', 'AF 789 HJ', 'jr', '2026-11-02'), // pagó todo el martes
      auto('c4', 'AC 321 KL', 'cb', '2026-11-02'), // venía adelantado: no le falta nada
    ], [cobro('p1', 'c2', '2026-12-23', 150000), cobro('p2', 'c3', '2026-12-22', 300000), cobro('p3', 'c1', '2026-12-14', 300000), cobro('p4', 'c4', '2026-12-17', adelantado)]);
    const r = porCobrarSemana();
    expect(r.ars).toMatchObject({ esperado: 1200000, pagado: 750000, falta: 450000, faltan: 2 });
    expect(r.filas.map(x => [x.c.id, x.estado, x.falta, x.dia])).toEqual([['c1', 'vencido', 300000, '2026-12-23'], ['c2', 'vencido', 150000, '2026-12-23'], ['c3', 'pagado', 0, '2026-12-23'], ['c4', 'pagado', 0, '2026-12-23']]);
    // Un pago de la semana anterior no cuenta para esta.
    expect(r.filas.find(x => x.c.id === 'c1').pagado).toBe(0);
  });
  it('con la tarifa que rige ese miércoles', () => {
    poner([auto('c1', 'AE 123 BC', 'mg', '2026-11-02', { tarifas: [{ desde: '2026-11-02', monto: 300000 }, { desde: '2026-12-21', monto: 350000 }], tarifasInicio: '2026-11-02' })], []);
    expect(porCobrarSemana().ars).toMatchObject({ esperado: 350000, falta: 350000 });
  });
  it('lo que uno paga de más no tapa lo que le falta a otro', () => {
    poner([auto('c1', 'AE 123 BC', 'mg', '2026-11-02'), auto('c2', 'AD 456 FG', 'lf', '2026-11-02')],
      [cobro('p1', 'c1', '2026-12-21', 600000)]);
    const r = porCobrarSemana();
    expect(r.ars).toMatchObject({ esperado: 600000, pagado: 300000, falta: 300000, extra: 300000 });
  });
  it('las cuotas en dólares van aparte, y las que se cobran fuera de la app no cuentan', () => {
    poner([
      auto('c1', 'AE 123 BC', 'mg', '2026-11-02'),
      auto('f1', 'AC 321 KL', 'cb', '2026-11-04', { tipo: 'financiado', monto: 250, cuotas: 100, registrarPagosEnApp: true }),
      auto('f2', 'AB 654 MN', 'jr', '2026-11-04', { tipo: 'financiado', monto: 250, cuotas: 100 }), // sin seguimiento de pagos en la app
    ], [cobro('p1', 'f1', '2026-12-23', 100, { tipo: 'cuota' })]);
    const r = porCobrarSemana();
    expect(r.ars.falta).toBe(300000);
    expect(r.usd).toMatchObject({ esperado: 250, pagado: 100, falta: 150 });
    expect(r.filas.find(x => x.c.id === 'f1')).toMatchObject({ usd: true, falta: 150 });
    expect(r.filas.find(x => x.c.id === 'f2')).toBeUndefined();
  });
  it('autos sin chofer o vendidos no cuentan', () => {
    poner([auto('c1', 'AE 123 BC', '', '2026-11-02'), auto('c2', 'AD 456 FG', 'lf', '2026-11-02', { vendido: true })], []);
    expect(porCobrarSemana().filas).toEqual([]);
  });
  it('el día se dice en palabras', () => {
    expect(diaDeCobro('2026-12-24')).toBe('hoy');
    expect(diaDeCobro('2026-12-23')).toBe('venció el miércoles');
    expect(diaDeCobro('2026-12-26')).toBe('le toca el sábado');
  });
});

describe('en el Panel', () => {
  const panel = () => { ui.tab = 'panel'; ui.masView = ''; document.getElementById('app').innerHTML = viewPanel(); return document.querySelector('#app .semana-cobro'); };
  it('arriba lo que falta, la barra de lo cobrado y quiénes faltan pagar', () => {
    poner([auto('c1', 'AE 123 BC', 'mg', '2026-11-02'), auto('c2', 'AD 456 FG', 'lf', '2026-11-04')], [cobro('p1', 'c2', '2026-12-23', 300000)]);
    const t = panel(), txt = t.textContent.replace(/\u00a0/g, ' ');
    expect(txt).toContain('Falta cobrar esta semana');
    expect(txt).toContain('$ 300.000');
    expect(txt).toContain('50% cobrado');
    expect(t.querySelector('.progreso>i').style.width).toBe('50%');
    expect(txt).toContain('Ya pagaron$ 300.000 de $ 600.000');
    expect(txt).toContain('Faltan pagar (1)');
    expect(txt).toContain('Martín Gómez');
    expect(txt).toContain('venció el miércoles');
    // Tocar el renglón abre el cobro de ese auto; el resto de la tarjeta, el detalle de la semana.
    expect(t.querySelector('.por-cobrar').getAttribute('onclick')).toBe("event.stopPropagation();payForm('c1')");
    expect(t.getAttribute('onclick')).toBe('metaSemanalView()');
  });
  it('con todo cobrado lo dice', () => {
    poner([auto('c1', 'AE 123 BC', 'mg', '2026-11-02')], [cobro('p1', 'c1', '2026-12-21', 300000)]);
    const txt = panel().textContent;
    expect(txt).toContain('Semana cobrada');
    expect(txt).toContain('100% cobrado');
    expect(txt).not.toContain('Faltan pagar');
  });
  it('el detalle lista a los que faltan y a los que ya pagaron', () => {
    poner([auto('c1', 'AE 123 BC', 'mg', '2026-11-02'), auto('c2', 'AD 456 FG', 'lf', '2026-11-04')], [cobro('p1', 'c2', '2026-12-23', 300000)]);
    metaSemanalView();
    const m = document.getElementById('modal').textContent;
    expect(m).toContain('Faltan pagar (1)');
    expect(m).toContain('Ya pagaron (1)');
    expect(m).toContain('Día por día');
  });
});

describe('el que venía adelantado', () => {
  it('figura entre los que ya pagaron', () => {
    const adelantado = Math.round(300000 * 3 / 7) + 8 * 300000;
    poner([auto('c1', 'AE 123 BC', 'mg', '2026-11-02')], [cobro('p1', 'c1', '2026-12-17', adelantado)]);
    metaSemanalView();
    expect(document.getElementById('modal').textContent).toContain('✓ venía adelantado');
  });
});
