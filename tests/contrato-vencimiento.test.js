import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { contratoVencimiento, finFinanciado, vs, alerts } from '../src/calc.js';
import { iso } from '../src/utils.js';
import { settings } from '../src/settings.js';

// AF407KK: financiado creado con inicio 04/10/2024 y 157 cuotas. El plan termina
// el 08/10/2027; la vigencia de alquiler (12 meses) vencería el 04/10/2025.
const AF407KK = {
  id: 'af407', patente: 'AF407KK', marca: 'Toyota', modelo: 'Etios', anio: '2022',
  tipo: 'financiado', choferId: 'd1', monto: 180, cuotas: 157, total: 28260, inicio: '2024-10-04',
};

describe('vencimiento de contrato: financiado vs alquiler', () => {
  const vigenciaAlquilerOrig = settings.vigenciaContratoAlquilerMeses;
  const vigenciaFinOrig = settings.vigenciaContratoFinanciadoMeses;

  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 19, 12)); // sábado 19/12/2026
    localStorage.clear();
    settings.vigenciaContratoAlquilerMeses = 12;
    settings.vigenciaContratoFinanciadoMeses = 12;
    S.payments = []; S.depositos = []; S.gastos = []; S.multas = []; S.drivers = [{ id: 'd1', nombre: 'Gabriel López Albarrán' }];
    S.recordatorios = []; S.mantenimientos = []; S.siniestros = []; S.cars = [];
    tocarDatos();
  });
  afterEach(() => {
    vi.useRealTimers();
    settings.vigenciaContratoAlquilerMeses = vigenciaAlquilerOrig;
    settings.vigenciaContratoFinanciadoMeses = vigenciaFinOrig;
  });

  it('un financiado vence con el fin estimado de las cuotas, no a los 12 meses', () => {
    expect(iso(finFinanciado(AF407KK))).toBe('2027-10-08');
    expect(contratoVencimiento(AF407KK)).toBe('2027-10-08');
    const s = vs(contratoVencimiento(AF407KK));
    expect(s.cls).toBe('ok');
    expect(s.d).toBeGreaterThan(0);
  });

  it('el aviso de contrato vencido no aparece en AF407KK el 19/12/2026', () => {
    S.cars = [AF407KK]; tocarDatos();
    expect(alerts().some(x => x.key === 'car:af407:contrato')).toBe(false);
  });

  it('otros financiados de 2024 siguen vigentes si el plan de cuotas no terminó', () => {
    const af156 = { id: 'af156', patente: 'AF156JQ', tipo: 'financiado', choferId: 'd1', monto: 180, cuotas: 157, total: 28260, inicio: '2024-09-12' };
    const af651 = { id: 'af651', patente: 'AF651SR', tipo: 'financiado', choferId: 'd1', monto: 180, cuotas: 157, total: 28260, inicio: '2024-12-16' };
    expect(vs(contratoVencimiento(af156)).cls).toBe('ok');
    expect(vs(contratoVencimiento(af651)).cls).toBe('ok');
    S.cars = [af156, af651]; tocarDatos();
    expect(alerts().some(x => x.key === 'car:af156:contrato' || x.key === 'car:af651:contrato')).toBe(false);
  });

  it('un financiado mensual usa el fin del plan mensual', () => {
    const c = Object.assign({}, AF407KK, { frecuencia: 'mensual' });
    expect(contratoVencimiento(c)).toBe(iso(finFinanciado(c)));
    expect(contratoVencimiento(c)).not.toBe('2025-10-04');
  });

  it('sin cuotas cargadas el financiado no inventa un vencimiento de 12 meses', () => {
    expect(contratoVencimiento({ tipo: 'financiado', inicio: '2024-10-04', choferId: 'd1' })).toBe(null);
  });

  it('generar el PDF no acorta ni alarga el plan de un financiado', () => {
    const c = Object.assign({}, AF407KK, { contratoHistorial: [{ fecha: '2026-12-19' }] });
    expect(contratoVencimiento(c)).toBe('2027-10-08');
  });

  it('cuando el plan de cuotas ya terminó, el financiado sí figura vencido', () => {
    const c = Object.assign({}, AF407KK, { inicio: '2026-01-02', cuotas: 10 });
    const fin = contratoVencimiento(c);
    expect(fin).toBe(iso(finFinanciado(c)));
    expect(vs(fin).cls).toBe('bad');
    S.cars = [c]; tocarDatos();
    expect(alerts().some(x => x.key === 'car:af407:contrato')).toBe(true);
  });

  it('el alquiler sigue venciendo a los meses de vigencia desde el inicio o el último contrato', () => {
    const alq = { id: 'alq1', patente: 'AA000AA', tipo: 'alquiler', choferId: 'd1', monto: 200000, inicio: '2024-10-04' };
    expect(contratoVencimiento(alq)).toBe('2025-10-04');
    expect(vs(contratoVencimiento(alq)).t).toBe('Vencido hace 441 d');
    const renovado = Object.assign({}, alq, { contratoHistorial: [{ fecha: '2026-06-01' }] });
    expect(contratoVencimiento(renovado)).toBe('2027-06-01');
    S.cars = [alq]; tocarDatos();
    expect(alerts().some(x => x.key === 'car:alq1:contrato')).toBe(true);
  });
});
