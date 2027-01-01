// Ítem 9: "Para corregir" en palabras simples, los dos grupos "Depósitos" con nombres distintos, y el depósito
// acordado que falta tratado como dato faltante (no como $ 0 ni "pagado de más"). Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb, ui } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { revisarDatos } from '../src/revisar-datos.js';
import { paraCorregir, nombreTema, NIVELES } from '../src/para-corregir.js';
import { viewParaCorregir } from '../src/forms/para-corregir-ui.js';
import { numerosDeposito, textoEstadoDeposito } from '../src/depositos-contrato.js';
import { textosDeMotivos } from '../src/revisar-tramos.js';
import { CLAVE_REVISION, clavesDeAviso, avisosNuevos, guardarRevision } from '../src/revision-diaria.js';

const HOY = '2026-12-23';
const COLECCIONES = ['cars', 'drivers', 'payments', 'depositos', 'multas', 'gastos'];
const poner = datos => { COLECCIONES.forEach(k => { S[k] = datos[k] || []; }); tocarDatos(); };
const TODO = { revisar: true, admin: true };
const lista = datos => { poner(datos); return paraCorregir({ ...datos, hoy: HOY, puede: TODO }); };

const rodman = { id: 'rodman', nombre: 'Rodman Liendo' }, ronny = { id: 'ronny', nombre: 'Ronny Pérez' };
const alquilado = (cambios = {}, tramo = {}) => ({ id: 'ad', patente: 'AD059EO', tipo: 'alquiler', choferId: 'rodman', inicio: '2026-11-04', monto: 330000,
  historialChoferes: [{ id: 't-rodman', choferId: 'rodman', desde: '2026-11-04', hasta: null, estado: 'activa', depositoAcordado: 440000, ...tramo }], ...cambios });
const dep = m => ({ id: 'd1', driverId: 'rodman', carId: 'ad', asignacionId: 't-rodman', fecha: '2026-11-04', monto: 440000, tipo: 'garantia', ...m });

// Una flota con problemas de casi todos los temas, incluidos los del historial viejo.
const flota = () => ({
  cars: [
    alquilado(),
    { id: 'b', patente: 'BB222BB', tipo: 'alquiler', choferId: 'ronny', inicio: '2026-10-01', monto: 100000, historialChoferes: [
      { choferId: 'rodman', desde: '2026-08-01', hasta: '2026-10-20' }, { id: 'b2', choferId: 'ronny', desde: '2026-10-01', hasta: null, estado: 'activa' }] },
    { id: 'c', patente: 'CC333CC', tipo: 'alquiler', choferId: 'borrado', inicio: '2026-11-01', monto: 1 },
  ],
  drivers: [rodman, ronny],
  payments: [
    { id: 'p1', carId: 'borrado', choferId: 'rodman', tipo: 'alquiler', monto: 100, fecha: '2026-12-02' },
    { id: 'p2', carId: 'ad', choferId: 'rodman', tipo: 'alquiler', monto: 100, fecha: '02/12/2026' },
    { id: 'p3', carId: 'ad', choferId: 'rodman', tipo: 'alquiler', monto: 100, fecha: '2026-12-30' },
  ],
  depositos: [dep({ asignacionId: '', monto: 500000 }), dep({ id: 'd2', driverId: 'borrado', asignacionId: '', carId: '' }),
    { id: 'g1', driverId: 'ronny', fecha: '2026-12-01', monto: 50, tipo: 'garantia' }, { id: 'g2', driverId: 'ronny', fecha: '2026-12-01', monto: 50, tipo: 'garantia' }],
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 23, 12));
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
  localStorage.clear();
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'prueba@ejemplo.com' };
  ['siniestros', 'inspecciones', 'recordatorios', 'mantenimientos'].forEach(k => { S[k] = []; });
  Object.assign(ui, { tab: 'mas', masView: 'paracorregir', pcGrupos: undefined });
  poner({});
});
afterEach(() => { vi.useRealTimers(); setSb(null); S.user = null; localStorage.clear(); });

describe('avisos en palabras simples', () => {
  it('ningún aviso dice "tramo", "sin id", "historial viejo" ni "imputar"', () => {
    const L = lista(flota());
    expect(L.length).toBeGreaterThan(5);
    // "Revisar tramos" es el nombre de la pantalla, así que se permite.
    const sinPantalla = t => t.replace(/Revisar tramos/g, '');
    const malos = L.filter(x => /\btramos?\b|sin id|historial viejo|imput/i.test(sinPantalla(x.detalle) + ' ' + x.titulo));
    expect(malos.map(x => x.detalle)).toEqual([]);
  });
  it('el historial viejo se explica sin códigos', () => {
    expect(textosDeMotivos(['sin id', 'viene del historial viejo'])).toEqual(['Se cargó cuando la app todavía no guardaba cada contrato por separado, así que las fechas pueden no ser exactas']);
    expect(textosDeMotivos(['se superpone con otro chofer'])).toEqual(['En esas fechas el auto también figura con otro chofer']);
    expect(textosDeMotivos(['otro motivo'])).toEqual(['otro motivo']);
  });
  it('los avisos de fechas del historial dicen qué pasa y dónde se corrige', () => {
    const L = lista(flota()).filter(x => x.tipo === 'tramos' && x.carId === 'b');
    expect(L.length).toBeGreaterThan(0);
    expect(L.some(x => /^Tuvo el auto /.test(x.detalle) && /Revisar tramos/.test(x.detalle))).toBe(true);
  });
});

describe('los dos grupos "Depósitos"', () => {
  it('cada nivel tiene su propio nombre', () => {
    expect(nombreTema('depositos', 'plata')).toBe('Depósitos que no cierran con el contrato');
    expect(nombreTema('depositos', 'revisar')).toBe('Depósitos para confirmar: sin contrato asignado o repetidos');
    expect(nombreTema('depositos', 'plata')).not.toBe(nombreTema('depositos', 'revisar'));
  });
  it('un tema que no está en dos niveles conserva su nombre', () => {
    expect(nombreTema('contratos', 'plata')).toBe('Autos y contratos que no cierran');
    expect(nombreTema('fichas')).toBe('Fichas incompletas');
  });
  it('en la pantalla no aparecen dos grupos con el mismo nombre', () => {
    lista(flota());
    const d = document.createElement('div'); d.innerHTML = viewParaCorregir();
    const nombres = [...d.querySelectorAll('details > summary')].map(s => s.textContent.replace(/\s*\(\d+\)\s*$/, '').trim()).filter(Boolean);
    const depositos = nombres.filter(n => /Depósitos/.test(n));
    expect(depositos).not.toContain('Depósitos');
    expect(new Set(depositos).size).toBe(depositos.length);
  });
});

describe('depósito acordado sin cargar', () => {
  it('no se calcula "pagado de más" si falta el acordado', () => {
    const e = numerosDeposito(0, [dep()], false);
    expect(e.pagadoDeMas).toBe(0);
    expect(textoEstadoDeposito(e)).toBe('falta cargar el depósito acordado · pagado $440.000');
    expect(textoEstadoDeposito(numerosDeposito(0, [], false))).toBe('sin depósito acordado cargado · pagado $0');
  });
  it('con el acordado cargado sigue diciendo "pagado de más"', () => {
    const e = numerosDeposito(300000, [dep()], false);
    expect(e.pagadoDeMas).toBe(140000);
    expect(textoEstadoDeposito(e)).toContain('pagado de más $140.000');
  });
  it('en Para corregir pide cargar el acordado, sin decir "pagado de más" ni "acordado $0"', () => {
    const c = alquilado({}, { depositoAcordado: undefined }); delete c.historialChoferes[0].depositoAcordado;
    const L = lista({ cars: [c], drivers: [rodman], depositos: [dep()] }).filter(x => x.tipo === 'depositos');
    expect(L).toHaveLength(1);
    expect(L[0].detalle).toContain('falta cargar el depósito acordado');
    expect(L[0].detalle).not.toMatch(/pagado de más|acordado \$0/);
  });
});

describe('revisión diaria después de cambiar los textos', () => {
  it('los avisos de siempre no figuran como nuevos aunque cambie su texto', () => {
    const antes = [{ tipo: 'tramos', nivel: 'plata', entidad: 'car', id: 'b', detalle: 'Tramo 01/08/2026 – 20/10/2026: sin id, viene del historial viejo' },
      { tipo: 'pagos', nivel: 'plata', entidad: 'payment', id: 'p1', detalle: 'Cobro del 02/12/2026 por $ 100: es de un auto que ya no existe' }];
    const claves = antes.flatMap(clavesDeAviso);
    localStorage.setItem(CLAVE_REVISION, JSON.stringify({ fecha: '2026-12-22', anterior: '', cuentas: { corregir: 2 }, claves, nuevas: [] }));
    const ahora = [{ ...antes[0], detalle: 'Tuvo el auto 01/08/2026 – 20/10/2026. Se cargó cuando la app todavía no guardaba cada contrato por separado' },
      { ...antes[1], detalle: 'Cobro del 02/12/2026 por $ 100: es de un auto que ya no existe en la app' }];
    expect(avisosNuevos(ahora, JSON.parse(localStorage.getItem(CLAVE_REVISION))).size).toBe(0);
    const otro = ahora.concat([{ tipo: 'pagos', nivel: 'plata', entidad: 'payment', id: 'p9', detalle: 'Cobro sin fecha' }]);
    expect([...avisosNuevos(otro, JSON.parse(localStorage.getItem(CLAVE_REVISION)))].map(x => x.id)).toEqual(['p9']);
  });
  it('después de guardar con los textos nuevos, se vuelve a comparar por el texto', () => {
    const a = { tipo: 'pagos', nivel: 'plata', entidad: 'payment', id: 'p1', detalle: 'Cobro A' };
    guardarRevision([a]);
    const r = JSON.parse(localStorage.getItem(CLAVE_REVISION));
    expect(r.textos).toBe(2);
    expect(avisosNuevos([{ ...a, detalle: 'Cobro B' }], r).size).toBe(1);
  });
});
