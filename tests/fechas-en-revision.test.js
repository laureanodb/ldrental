// Las pantallas y textos de revisión muestran las fechas en día/mes/año, nunca como se guardan (AAAA-MM-DD).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb } from '../src/state.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';
import { tocarDatos } from '../src/memo.js';
import { revisarAuto } from '../src/revisar-tramos.js';
import { revisarDatos } from '../src/revisar-datos.js';
import { cerrarTramosViejos } from '../src/asignaciones.js';
import { planificar, planDeshacerLote, csvDetalleImportacion } from '../src/importar-asignaciones.js';
import { revisarTramosView, corregirTramoForm } from '../src/forms/revisar-tramos-ui.js';
import { revisarDatosView } from '../src/forms/revisar-datos-ui.js';
import { revisarDepositosView } from '../src/forms/depositos-contrato-ui.js';
import { historialImportarView, prepararPlan, confirmarImportacionHistorial, deshacerImportacionView } from '../src/forms/importar-asignaciones-ui.js';

const ISO = /\d{4}-\d{2}-\d{2}/;
const HOY = '2026-12-23', LOTE = 'imp-20261222-0900-abcd';
const modal = () => document.getElementById('modal');
let n = 0;
const ctx = () => ({ cars: S.cars, drivers: S.drivers, payments: S.payments, depositos: S.depositos, multas: S.multas, hoy: HOY, uid: () => 'n' + (++n) });
const textos = p => p.acciones.map(a => a.texto).concat(p.avisos.map(a => a.msg), p.errores.map(a => a.msg), p.posiblesDuplicados.flatMap(d => [d.msg, d.accion.texto]));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 23, 12));
  document.body.innerHTML = '<div id="app"></div><div id="modal"></div><div id="modal2"></div>';
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'admin@ejemplo.com' };
  ['gastos', 'siniestros', 'mantenimientos', 'inspecciones', 'recordatorios', 'multas'].forEach(k => { S[k] = []; });
  S.drivers = [{ id: 'beto', nombre: 'Beto Prueba' }, { id: 'ana', nombre: 'Ana Prueba' }];
  S.cars = [{ id: 'c1', patente: 'AA111AA', tipo: 'alquiler', choferId: 'ana', inicio: '2026-10-21', monto: 300000, historialChoferes: [
    { choferId: 'beto', desde: '2026-10-30', hasta: '2026-12-19' }, { id: 'tA', choferId: 'ana', desde: '2026-12-19', hasta: null }] }];
  S.payments = [{ id: 'p1', carId: 'c1', choferId: 'ana', fecha: '2026-12-09', monto: 300000, tipo: 'alquiler', loteImportacion: LOTE }];
  S.depositos = [{ id: 'd1', driverId: 'beto', fecha: '2026-09-01', monto: 50000, tipo: 'garantia', loteImportacion: LOTE }];
  tocarDatos();
});
afterEach(() => { vi.useRealTimers(); setSb(null); S.user = null; });

describe('fechas en día/mes/año', () => {
  it('Revisar tramos: el motivo del cobro que cae en el tramo de otro', () => {
    const motivo = () => revisarAuto(S.cars[0], { payments: S.payments, drivers: S.drivers, hoy: HOY }).cobros[0].motivo;
    expect(motivo()).toBe('cae en el tramo de Beto Prueba (30/10/2026 a 19/12/2026)');
    S.cars[0].historialChoferes[0].hasta = null; tocarDatos();
    expect(motivo()).toBe('cae en el tramo de Beto Prueba (30/10/2026 a hoy)');
  });

  it('las pantallas Revisar datos, Revisar tramos y Revisar depósitos', () => {
    [[revisarDatosView, '30/10/2026 a 19/12/2026'], [revisarTramosView, '30/10/2026 a 19/12/2026'], [revisarDepositosView, '01/09/2026']].forEach(([ver, fecha]) => {
      ver();
      expect(modal().textContent).toContain(fecha);
      expect(modal().textContent).not.toMatch(ISO);
    });
  });

  it('una fecha mal guardada se muestra sin nombrar el formato interno', () => {
    S.payments[0].fecha = '09/12/2026'; tocarDatos();
    const t = revisarDatos({ cars: S.cars, drivers: S.drivers, payments: S.payments, hoy: HOY }).map(x => x.detalle).join('\n');
    expect(t).toContain('"09/12/2026" no tiene el formato correcto');
    expect(t).not.toContain('AAAA-MM-DD');
  });

  it('el campo para corregir la fecha sigue con el valor que necesita el navegador', () => {
    corregirTramoForm('c1', 'c1:h0');
    expect(document.getElementById('rt_desde').value).toBe('2026-10-30');
    expect(modal().textContent).not.toMatch(ISO);
  });

  it('el motivo de un tramo viejo que queda para revisar', () => {
    const { cambios, H } = cerrarTramosViejos([{ choferId: 'beto', desde: '2026-10-30', hasta: null }], 'ana', '2026-10-21');
    expect(cambios[0].motivo).toBe('empieza después del inicio del contrato actual (21/10/2026)');
    expect(H[0].desde).toBe('2026-10-30');
  });

  // La planilla puede traer las fechas como AAAA-MM-DD: igual se muestran día/mes/año y se guardan como siempre.
  const PLANILLAS_PRUEBA = {
    tramos: [
      { patente: 'AA111AA', chofer: 'Beto Prueba', inicio: '2026-10-30', fin: '2026-12-19' },
      { patente: 'AA111AA', chofer: 'Beto Prueba', inicio: '2026-06-01', fin: '2026-07-01' },
      { patente: 'AA111AA', chofer: 'Ana Prueba', inicio: '2026-10-22', tarifa_semanal: '300000' },
    ],
    tarifas: [
      { patente: 'AA111AA', chofer: 'Ana Prueba', tarifa: '310000', vigente_desde: '2026-10-01' },
      { patente: 'AA111AA', chofer: 'Ana Prueba', tarifa: '320000', vigente_desde: '2026-12-20' },
      { patente: 'AA111AA', chofer: 'Beto Prueba', tarifa: '290000', vigente_desde: '2026-11-04' },
      { patente: 'AA111AA', chofer: 'Beto Prueba', tarifa: '290000', vigente_desde: '2026-01-05' },
    ],
    pagos: [
      { patente: 'AA111AA', chofer: 'Ana Prueba', fecha: '2026-12-09', monto: '300000', concepto: 'semana' },
      { patente: 'AA111AA', chofer: 'Ana Prueba', fecha: '2026-12-16', monto: '300000', concepto: 'semana' },
      { patente: 'AA111AA', chofer: 'Ana Prueba', fecha: '2026-12-16', monto: '300000', concepto: 'semana' },
      { patente: 'AA111AA', chofer: 'Beto Prueba', fecha: '2026-11-10', monto: '1000', concepto: 'depósito' },
      { patente: 'AA111AA', chofer: 'Beto Prueba', fecha: '2026-01-10', monto: '1000', concepto: 'semana' },
    ],
  };
  Object.entries(PLANILLAS_PRUEBA).forEach(([tipo, filas]) => it('importar ' + tipo + ': vista previa, avisos, errores y CSV de detalle', () => {
    const p = planificar(tipo, filas.map((f, i) => ({ _fila: i + 2, ...f })), ctx()), T = textos(p);
    expect(T.length).toBeGreaterThanOrEqual(filas.length);
    expect(T.some(t => /\d{2}\/\d{2}\/2026/.test(t))).toBe(true);
    T.forEach(t => expect(t).not.toMatch(ISO));
    const resultado = { resultados: p.acciones.map(a => ({ fila: a.fila, accion: a, resultado: 'cargada', motivo: a.motivo || '' })) };
    expect(csvDetalleImportacion(p, resultado)).not.toMatch(ISO);
  }));

  it('lo que se guarda no cambia de formato', () => {
    const p = planificar('pagos', [{ _fila: 2, ...PLANILLAS_PRUEBA.pagos[1] }], ctx());
    expect(p.acciones[0].pago.fecha).toBe('2026-12-16');
    const t = planificar('tramos', [{ _fila: 2, ...PLANILLAS_PRUEBA.tramos[1] }], ctx());
    expect(t.autos[0].historialChoferes[0]).toMatchObject({ desde: '2026-06-01', hasta: '2026-07-01' });
  });

  it('la pantalla de importar y el resultado', async () => {
    usarBaseFalsa({ cars: S.cars, drivers: S.drivers, payments: S.payments, depositos: S.depositos });
    historialImportarView();
    prepararPlan('pagos', [{ _fila: 2, ...PLANILLAS_PRUEBA.pagos[0] }], 'prueba.csv');
    await confirmarImportacionHistorial();
    const t = document.getElementById('ia_resultado').textContent;
    expect(t).toContain('09/12/2026');
    expect(modal().textContent).not.toMatch(ISO);
  });

  it('deshacer una importación', () => {
    const p = planDeshacerLote(LOTE, S);
    expect(p.borrar.map(x => x.texto)).toEqual(['cobro 09/12/2026 300000', 'depósito 01/09/2026 50000']);
    deshacerImportacionView(LOTE);
    expect(modal().textContent).toContain('cobro 09/12/2026');
    expect(modal().textContent).not.toMatch(ISO);
  });
});
