// Patrimonio: el saldo de las financiaciones sale de LD, de Kuotta en vivo o de lo cargado a mano, y lo que no se sabe no es cero.
// Datos y cotizaciones inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb } from '../src/state.js';
import { COLS } from '../src/constants.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { closeModal } from '../src/modal.js';
import { patrimonio, patrimonioView } from '../src/forms/patrimonio.js';
import { saldosFinanciados } from '../src/saldo-financiados.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

const AHORA = new Date('2026-12-22T15:00:00Z'), MES = '2026-12';
const auto = (id, patente, o) => ({ id, patente, tipo: 'financiado', choferId: 'ana', inicio: '2026-12-01', monto: 50, cuotas: 100, total: 5000, ...o });
const enLD = o => auto('l', 'AA111AA', { registrarPagosEnApp: true, ...o });
const enKuotta = o => auto('k', 'bb 222-BB', o);
const MANUAL = { cobrado: 2000, falta: 3000, moneda: 'USD', fecha: '2026-12-10', choferId: 'ana' };
const entrada = o => ({ id: 'k1', patente: 'BB222BB', moneda: 'USD', totalFinanciado: 7000, cobrado: 2100, saldo: 4900, cuotasPagas: 30, cuotasTotal: 100, proximaCuota: null, atrasado: false, diasAtraso: 0, actualizadoEn: '2026-12-22T14:30:00Z', ...o });
const PESOS = entrada({ id: 'k2', moneda: 'ARS', saldo: 600000 });
const limpio = s => s.replace(/\u00a0/g, ' ');
const poner = (...cars) => { COLS.forEach(k => { S[k] = []; }); Object.assign(S, { cars, drivers: [{ id: 'ana', nombre: 'Ana Prueba' }] }); tocarDatos(); };

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: AHORA }); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); poner(); });

describe('de dónde sale el saldo de cada auto', () => {
  const uno = (c, vivo) => { poner(c); return saldosFinanciados([c], vivo); };
  it('con los pagos en LD usa LD y nunca le suma Kuotta', () => {
    const r = uno(enLD({ patente: 'BB222BB', kuotta: MANUAL }), [entrada()]);
    expect(r.filas[0]).toMatchObject({ fuente: 'ld', usd: 5000, ars: 0 }); expect(r).toMatchObject({ usd: 5000, ars: 0, sinDato: 0 });
  });
  it('prefiere Kuotta en vivo, cruzado por patente, a lo cargado a mano', () => {
    expect(uno(enKuotta({ kuotta: MANUAL }), [entrada(), entrada({ id: 'z', patente: 'ZZ999ZZ' })])).toMatchObject({ usd: 4900, ars: 0, sinDato: 0, fuentes: { vivo: { n: 1 }, manual: { n: 0 } } });
  });
  it('varias financiaciones de una patente se suman por moneda, sin mezclar, y una repetida va una vez', () => {
    expect(uno(enKuotta(), [entrada(), entrada(), entrada({ id: 'k3', saldo: 100 }), PESOS]).filas[0]).toMatchObject({ fuente: 'vivo', usd: 5000, ars: 600000, n: 3 });
  });
  it.each([['todavía no se sabe', null], ['la lista vacía', []]])('en vivo %s: usa lo cargado a mano, en su moneda y con su fecha', (_, vivo) => {
    expect(uno(enKuotta({ kuotta: MANUAL }), vivo).filas[0]).toMatchObject({ fuente: 'manual', usd: 3000, ars: 0, fecha: '2026-12-10' });
    expect(uno(enKuotta({ kuotta: { ...MANUAL, moneda: 'ARS', falta: 800000 } }), vivo).filas[0]).toMatchObject({ fuente: 'manual', usd: 0, ars: 800000 });
  });
  it('un saldo 0 es un dato: la financiación terminó', () => {
    expect(uno(enKuotta({ kuotta: MANUAL }), [entrada({ saldo: 0 })])).toMatchObject({ usd: 0, sinDato: 0, fuentes: { vivo: { n: 1 } } });
    expect(uno(enKuotta({ kuotta: { ...MANUAL, falta: 0 } }), [])).toMatchObject({ usd: 0, sinDato: 0, fuentes: { manual: { n: 1 } } });
  });
  it.each([
    ['nada cargado', {}, 'no hay saldo de Kuotta en vivo ni cargado a mano'],
    ['solo lo cobrado', { kuotta: { ...MANUAL, falta: null } }, 'a mano se cargó lo cobrado, pero no lo que falta cobrar'],
    ['totales de otro comprador', { kuotta: { ...MANUAL, choferId: 'beto' } }, 'no hay saldo de Kuotta en vivo ni cargado a mano'],
  ])('con %s queda sin dato, no en cero', (_, o, motivo) => {
    const r = uno(enKuotta(o), []); expect(r.sinDato).toBe(1); expect(r.filas[0]).toMatchObject({ fuente: '', motivo });
  });
  it.each([['sin saldo', { saldo: null }], ['en otra moneda', { moneda: 'EUR' }], ['sin moneda', { moneda: '' }]])('si Kuotta manda una financiación %s no suma una parte: usa lo cargado a mano o queda sin dato', (_, o) => {
    const vivo = [entrada(), entrada({ id: 'k9', ...o })];
    expect(uno(enKuotta({ kuotta: MANUAL }), vivo).filas[0]).toMatchObject({ fuente: 'manual', usd: 3000 });
    expect(uno(enKuotta(), vivo)).toMatchObject({ usd: 0, sinDato: 1 });
  });
  it('dos fichas con la misma patente no duplican lo de Kuotta', () => {
    const A = enKuotta(), B = { ...enKuotta({ kuotta: MANUAL }), id: 'k-bis' }; poner(A, B);
    const r = saldosFinanciados([A, B], [entrada()]); expect(r).toMatchObject({ usd: 4900, sinDato: 1 }); expect(r.filas[1].motivo).toContain('misma patente');
  });
  it('un auto de LD sin fecha de inicio tampoco vale cero', () => { expect(uno(enLD({ inicio: '' }), null)).toMatchObject({ usd: 0, sinDato: 1 }); });
});

describe('en la pantalla de Patrimonio', () => {
  let n = 0, fetchOriginal, antes;
  const el = id => document.getElementById(id);
  const texto = () => limpio(el('modal').textContent);
  const foto = () => (settings.patrimonioHistorial || []).find(x => x.mes === MES);
  const responde = (body, status = 200) => fetch.mockImplementation(async () => ({ ok: status < 300, status, json: async () => body }));
  const vivo = (...autos) => ({ ok: true, autos, consultadoEn: '2026-12-22T15:00:00Z', viejo: false });
  const esperar = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  const pasan = min => vi.setSystemTime(Date.now() + min * 60000);

  beforeEach(() => {
    vi.spyOn(history, 'back').mockImplementation(() => {});
    document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="toast"></div>';
    localStorage.clear(); sessionStorage.clear();
    fetchOriginal = globalThis.fetch; globalThis.fetch = vi.fn(); responde(vivo());
    usarBaseFalsa({}).cliente.auth.getSession = async () => ({ data: { session: { access_token: 'token-de-sesion' } } });
    S.user = { id: 'pt' + (++n), email: 'admin@ejemplo.com' }; S.profilesEnabled = true; S.profile = { id: S.user.id, rol: 'admin', activo: true };
    antes = { dolarManual: settings.dolarManual, cajaChica: settings.cajaChica, patrimonioCaja: settings.patrimonioCaja, patrimonioDeudas: settings.patrimonioDeudas, patrimonioHistorial: settings.patrimonioHistorial };
    Object.assign(settings, { dolarManual: 1000, cajaChica: [], patrimonioCaja: 0, patrimonioDeudas: 0, patrimonioHistorial: [] });
  });
  afterEach(() => { closeModal(true); vi.advanceTimersByTime(5000); globalThis.fetch = fetchOriginal; Object.assign(settings, antes); setSb(null); S.user = null; S.profilesEnabled = false; S.profile = null; });

  it('suma LD, Kuotta en vivo y lo cargado a mano, dice cuánto sale de cada uno y pasa solo los dólares', async () => {
    responde(vivo(entrada(), PESOS));
    poner(enLD(), enKuotta(), auto('m', 'CC333CC', { kuotta: MANUAL }), auto('s', 'DD444DD'));
    patrimonioView(); await esperar();
    const t = texto();
    expect(t).toContain('US$ 12.900 al Dólar fijado a mano: $ 1.000'); expect(t).toContain('Más $ 600.000 que ya están en pesos');
    expect(t).toContain('Registrado en LD: US$ 5.000 (1 auto)'); expect(t).toContain('Kuotta en vivo: $ 600.000 y US$ 4.900 (1 auto)');
    expect(t).toContain('Kuotta cargado a mano: US$ 3.000 (1 auto, dato del 10/12/2026)'); expect(t).toContain('Sin dato: 1 auto no suma.');
    expect(patrimonio()).toMatchObject({ saldoFinUSD: 12900, saldoFinARS: 600000, saldoFin: 13500000, finKuotta: 8500000, activo: 13500000, nFinanciados: 4 });
    const fila = id => limpio(document.querySelector('[data-saldo="' + id + '"]').textContent);
    expect(fila('k')).toContain('Kuotta en vivo · 2 financiaciones · actualizado 22/12/2026 11:30'); expect(fila('m')).toContain('Kuotta cargado a mano · dato del 10/12/2026');
    expect(fila('s')).toContain('No suma: no hay saldo de Kuotta en vivo ni cargado a mano'); expect(fila('s')).toContain('Sin dato'); expect(fila('s')).not.toContain('US$ 0');
    expect(foto()).toEqual({ mes: MES, total: 13500000, activo: 13500000, pasivo: 0, kuotta: 8500000, vivo: 1, sinDato: 1, sinValor: 0, faltan: ['s'] });
  });
  it('si no hay ningún dato dice "Sin dato", no $ 0', async () => {
    poner(enKuotta()); patrimonioView(); await esperar();
    expect(texto()).toMatch(/Saldo de las financiaciones.*Sin dato: 1 auto no suma\.Sin dato/); expect(texto()).toContain('Sin el saldo de 1 auto financiado.');
  });
  it('mientras busca avisa y no guarda la foto; al llegar cambia los números sin borrar lo que se escribe', async () => {
    responde(vivo(entrada())); poner(enKuotta({ kuotta: MANUAL })); patrimonioView();
    expect(texto()).toContain('Buscando en Kuotta…'); expect(texto()).toContain('Kuotta cargado a mano: US$ 3.000'); expect(foto()).toBeUndefined();
    el('pt_caja').value = '123'; el('pt_saldo').setAttribute('open', ''); await esperar();
    expect(texto()).toContain('Kuotta en vivo: US$ 4.900'); expect(texto()).not.toContain('Buscando'); expect(el('pt_caja').value).toBe('123'); expect(el('pt_saldo').hasAttribute('open')).toBe(true);
    expect(foto()).toMatchObject({ total: 4900000, vivo: 1 });
  });
  it('si Kuotta falla sigue con lo cargado a mano, avisa y guarda la foto', async () => {
    responde({ ok: false, error: 'Kuotta no anda' }, 502); poner(enKuotta({ kuotta: MANUAL })); patrimonioView(); await esperar();
    expect(texto()).toContain('No se pudo consultar Kuotta (Kuotta no anda)'); expect(texto()).toContain('Kuotta cargado a mano: US$ 3.000'); expect(foto()).toMatchObject({ total: 3000000, kuotta: 3000000 });
  });
  it('si falla después de haber andado usa lo último que informó y dice de cuándo es', async () => {
    responde(vivo(entrada())); poner(enKuotta()); patrimonioView(); await esperar();
    responde({ ok: false, error: 'Kuotta no anda' }, 502); pasan(5); patrimonioView(); await esperar();
    expect(texto()).toContain('US$ 4.900'); expect(texto()).toContain('Es lo último que informó Kuotta, del 22/12/2026 12:00');
  });
  it('sin respuesta de Kuotta no pisa la foto del mes que tenía sus datos', async () => {
    const buena = { mes: MES, total: 4900000, activo: 4900000, pasivo: 0, kuotta: 4900000, vivo: 1 }; settings.patrimonioHistorial = [buena];
    fetch.mockRejectedValue(new TypeError('Failed to fetch')); poner(enKuotta({ kuotta: MANUAL })); patrimonioView(); await esperar();
    expect(texto()).toContain('no hubo conexión'); expect(foto()).toEqual(buena);
  });
  it('sin cotización del dólar no la inventa: suma solo los pesos y no guarda la foto', async () => {
    settings.dolarManual = 0; settings.tipoDolar = 'inexistente'; responde(vivo(entrada(), PESOS)); poner(enKuotta()); patrimonioView(); await esperar(); delete settings.tipoDolar;
    expect(texto()).toContain('US$ 4.900 · sin cotización del dólar: no suma'); expect(patrimonio().saldoFin).toBe(600000); expect(foto()).toBeUndefined();
  });
  it('las fotos viejas quedan igual y la primera con Kuotta aclara el salto', async () => {
    const vieja = { mes: '2026-11', total: 100, activo: 100, pasivo: 0 }; settings.patrimonioHistorial = [vieja];
    poner(enKuotta({ kuotta: MANUAL })); patrimonioView(); await esperar();
    expect(settings.patrimonioHistorial[0]).toEqual(vieja); expect(texto()).toContain('Incluye $ 3.000.000 de saldos de Kuotta que antes no se contaban.');
  });
  it('solo con autos que se registran en LD queda como antes y no consulta Kuotta', () => {
    poner(enLD()); patrimonioView();
    expect(fetch).not.toHaveBeenCalled(); expect(patrimonio()).toMatchObject({ saldoFinUSD: 5000, saldoFin: 5000000, finKuotta: 0 }); expect(foto()).toMatchObject({ total: 5000000, kuotta: 0 });
  });
  it.each([
    ['modo práctica', () => sessionStorage.setItem('ld-practica', '1')],
    ['un perfil que todavía no cargó', () => { S.profilesEnabled = false; S.profile = null; }],
    ['un rol sin acceso', () => { S.profile.rol = 'empleado'; }],
  ])('%s: no llama a Kuotta ni queda buscando; usa lo cargado a mano', async (_, preparar) => {
    preparar(); poner(enKuotta({ kuotta: MANUAL })); patrimonioView(); await esperar();
    expect(fetch.mock.calls.filter(c => String(c[0]).includes('kuotta'))).toEqual([]); expect(texto()).toContain('Kuotta cargado a mano: US$ 3.000'); expect(texto()).not.toContain('Buscando');
  });
  it('en modo consulta muestra los números y no guarda la foto', async () => {
    S.profile.rol = 'lectura'; poner(enKuotta({ kuotta: MANUAL })); patrimonioView(); await esperar();
    expect(texto()).toContain('US$ 3.000'); expect(foto()).toBeUndefined(); expect(el('toast').textContent).toBe('');
  });
  it('no modifica ningún auto', async () => {
    responde(vivo(entrada())); poner(enLD(), enKuotta({ kuotta: MANUAL })); const copia = JSON.stringify(S.cars);
    patrimonioView(); await esperar(); expect(JSON.stringify(S.cars)).toBe(copia);
  });
});
