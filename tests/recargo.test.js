// Recargo por pago tardío: concepto que se carga a mano, nunca automático.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { calc, deudaPorTipo } from '../src/calc.js';
import { settings } from '../src/settings.js';
import { cobroRepartidoForm, guardarCobroRepartido } from '../src/forms/cobro-repartido.js';
import { cargarDeudaForm, sugerirRecargo, guardarDeudaCargada } from '../src/forms/cargar-deuda.js';
import { RECARGO_CONCEPTO, recargoSugerido } from '../src/recargo.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

const valor = (id, v) => { document.getElementById(id).value = v; };
let base;
describe('recargo por pago tardío (a mano)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 17, 12)); // jueves 17/12: pagó un día tarde
    document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
    S.profilesEnabled = false; S.profile = null; S.user = { id: 'u1', email: 'op@ejemplo.com' };
    const cars = [{ id: 'aa', patente: 'AA199WE', tipo: 'alquiler', choferId: 'ronny', inicio: '2026-12-03', monto: 380000 }];
    const drivers = [{ id: 'ronny', nombre: 'Ronny Velasquez' }];
    Object.assign(S, { cars, drivers, payments: [], depositos: [], multas: [], gastos: [], siniestros: [] }); tocarDatos();
    base = usarBaseFalsa({ cars, drivers });
    window.render = () => {};
  });
  afterEach(() => { vi.useRealTimers(); setSb(null); S.user = null; delete settings.recargoAtrasoSugerido; });

  it('pagar tarde no suma ningún recargo solo', () => {
    // Vencieron los miércoles 9/12 y 16/12: 2 semanas, sin nada extra.
    expect(calc(S.cars[0]).debt).toBe(2 * 380000);
    expect(deudaPorTipo('ronny').otras).toBe(0);
  });

  it('cobro repartido: si lo cobrás, queda anotado como recargo y pagado, sin tocar el alquiler', async () => {
    cobroRepartidoForm('aa');
    expect(document.getElementById('modal').innerHTML).toContain('Recargo por pago tardío');
    valor('cr_alquiler', '380000'); valor('cr_recargo', '15000');
    await guardarCobroRepartido('aa');
    const d = base.filas('drivers').find(x => x.id === 'ronny');
    expect(d.cargosOtros).toEqual([expect.objectContaining({ concepto: RECARGO_CONCEPTO, monto: 15000, recargo: true })]);
    const pagos = base.filas('payments');
    expect(pagos.map(p => [p.tipo, p.monto])).toEqual([['alquiler', 380000], ['cargo', 15000]]);
    expect(pagos[1].nota).toContain(RECARGO_CONCEPTO);
    expect(deudaPorTipo('ronny').otras).toBe(0); // cargado y pagado en el mismo momento
    expect(calc(S.cars[0]).debt).toBe(380000); // el alquiler, igual que sin recargo
  });

  it('si no lo cobrás (atraso corto), el cobro no lleva recargo', async () => {
    cobroRepartidoForm('aa');
    valor('cr_alquiler', '380000');
    await guardarCobroRepartido('aa');
    expect(base.filas('payments')).toHaveLength(1);
    expect(base.filas('drivers').find(x => x.id === 'ronny').cargosOtros).toBeUndefined();
  });

  it('Cargar deuda: el concepto propone el monto de Ajustes y se puede cambiar', async () => {
    settings.recargoAtrasoSugerido = 20000;
    expect(recargoSugerido()).toBe(20000);
    cargarDeudaForm('ronny');
    valor('cd_concepto', RECARGO_CONCEPTO); sugerirRecargo(RECARGO_CONCEPTO);
    expect(document.getElementById('cd_monto').value).toBe('20000');
    valor('cd_monto', '10000');
    await guardarDeudaCargada();
    expect(deudaPorTipo('ronny').otras).toBe(10000);
  });
});
