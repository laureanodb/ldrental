// Bug 2 del PR #14: tramos cerrados del historial viejo y cobros acreditados al chofer equivocado.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { planPrepararAsignaciones, autoPreparado, asignacionesDeAuto, desgloseCobradoPorChofer, asignacionDePago } from '../src/asignaciones.js';
import { revisarTramos, revisarAuto, corregirTramo, marcarTramoRevisado, deshacerTramo, corregirInicioActivo, reasignarCobro, deshacerCobro } from '../src/revisar-tramos.js';
import { planificar } from '../src/importar-asignaciones.js';
import { actualizarHistorialChoferes } from '../src/forms/car.js';
import { revisarTramosView } from '../src/forms/revisar-tramos-ui.js';

const solapan = (a, b) => a.desde <= (b.hasta || '9999') && b.desde <= (a.hasta || '9999');
const haySuperposicion = c => { const L = asignacionesDeAuto(c); return L.some((a, i) => L.some((b, j) => i < j && a.choferId !== b.choferId && solapan(a, b))); };
const datos = () => ({ cars: S.cars, payments: S.payments, drivers: S.drivers });

describe('tramos del historial viejo', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 19, 12));
    S.payments = []; S.depositos = []; S.multas = []; S.gastos = []; S.mantenimientos = [];
    S.drivers = [{ id: 'alvis', nombre: 'Alvis' }, { id: 'rodman', nombre: 'Rodman' }, { id: 'castillo', nombre: 'Daniel Castillo' }];
    S.cars = [];
    tocarDatos();
  });
  afterEach(() => vi.useRealTimers());

  it('PIB899: preparar muestra el tramo viejo sin cerrar; después de corregir no hay superposición', () => {
    S.cars = [{ id: 'pib', patente: 'PIB899', tipo: 'alquiler', choferId: 'alvis', inicio: '2026-10-21', monto: 360000, historialChoferes: [{ choferId: 'rodman', desde: '2026-10-30', hasta: null }] }];
    tocarDatos();
    const plan = planPrepararAsignaciones();
    expect(plan).toHaveLength(1);
    // Empieza después del inicio del contrato de Alvis: no se puede cerrar solo, queda para revisar.
    expect(plan[0].viejos).toEqual([expect.objectContaining({ choferId: 'rodman', desde: '2026-10-30', revisar: true })]);
    S.cars = [autoPreparado(S.cars[0], 'tA')]; tocarDatos();
    const c = S.cars[0];
    expect(c.historialChoferes.find(h => h.choferId === 'rodman')).toMatchObject({ revisar: true, origen: 'historial-viejo', hasta: null });
    expect(planPrepararAsignaciones()).toHaveLength(0); // no se vuelve a proponer
    expect(haySuperposicion(c)).toBe(true);
    const r = revisarAuto(c, datos());
    const t = r.tramos.find(x => x.choferId === 'rodman');
    expect(t.motivos).toEqual(expect.arrayContaining(['se superpone con otro chofer', 'quedó abierto y no es el chofer actual', 'viene del historial viejo']));
    // Corrección del administrador (sin borrar): el tramo real de Rodman fue antes que el de Alvis.
    S.cars = [corregirTramo(c, t.ref, { desde: '2026-09-01', hasta: '2026-10-20' }, { usuario: 'admin@x', fecha: '2026-12-19' })]; tocarDatos();
    expect(haySuperposicion(S.cars[0])).toBe(false);
    expect(revisarAuto(S.cars[0], datos()).tramos).toEqual([]);
    expect(S.cars[0].historialChoferes).toHaveLength(2);
    // Deshacer vuelve a como estaba.
    const atras = deshacerTramo(S.cars[0], t.ref);
    expect(atras.historialChoferes.find(h => h.choferId === 'rodman')).toMatchObject({ desde: '2026-10-30', hasta: null, revisar: true });
  });

  it('tramo viejo abierto que empezó antes: preparar lo cierra el día anterior al inicio actual', () => {
    S.cars = [{ id: 'pib', patente: 'PIB899', tipo: 'alquiler', choferId: 'alvis', inicio: '2026-10-21', monto: 360000, historialChoferes: [{ choferId: 'rodman', desde: '2026-09-01', hasta: null }] }];
    tocarDatos();
    expect(planPrepararAsignaciones()[0].viejos).toEqual([{ choferId: 'rodman', desde: '2026-09-01', hasta: '2026-10-20', revisar: false }]);
    const c = autoPreparado(S.cars[0], 'tA');
    expect(c.historialChoferes.find(h => h.choferId === 'rodman')).toMatchObject({ hasta: '2026-10-20', origen: 'historial-viejo' });
    expect(haySuperposicion(c)).toBe(false);
  });

  it('importar el tramo actual también cierra el tramo viejo abierto de otro chofer', () => {
    S.cars = [{ id: 'pib', patente: 'PIB899', tipo: 'alquiler', choferId: 'alvis', inicio: '2026-10-21', monto: 360000, historialChoferes: [{ choferId: 'rodman', desde: '2026-09-01', hasta: null }] }];
    tocarDatos();
    let n = 0;
    const p = planificar('tramos', [{ _fila: 2, patente: 'PIB899', chofer: 'Alvis', inicio: '21/10/2026', fin: '' }], { cars: S.cars, drivers: S.drivers, payments: [], depositos: [], multas: [], hoy: '2026-12-19', uid: () => 'u' + (++n) });
    expect(p.avisos.some(a => /tramo viejo sin cerrar de Rodman .* se cierra el 20\/10\/2026/.test(a.msg))).toBe(true);
    expect(p.autos[0].historialChoferes.find(h => h.choferId === 'rodman').hasta).toBe('2026-10-20');
  });

  it('PIB899 = [Rodman 30/10–19/12, Alvis desde 19/12] + cobro de Alvis del 09/12: el desglose lo asigna a Alvis', () => {
    S.cars = [{ id: 'pib', patente: 'PIB899', tipo: 'alquiler', choferId: 'alvis', inicio: '2026-10-21', monto: 360000, historialChoferes: [{ choferId: 'rodman', desde: '2026-10-30', hasta: '2026-12-19' }, { id: 'tA', choferId: 'alvis', desde: '2026-12-19', hasta: null }] }];
    S.payments = [{ id: 'p1', carId: 'pib', choferId: 'alvis', fecha: '2026-12-09', monto: 360000, tipo: 'alquiler' }];
    tocarDatos();
    const d = desgloseCobradoPorChofer(S.cars[0]);
    expect(d.find(x => x.choferId === 'alvis').cobrado).toBe(360000);
    expect((d.find(x => x.choferId === 'rodman') || { cobrado: 0 }).cobrado).toBe(0);
    expect(asignacionDePago(S.payments[0]).choferId).toBe('alvis');
    // La revisión lo muestra: el tramo de Rodman superpuesto, el cobro que cae en su tramo y el inicio del tramo de Alvis.
    const r = revisarAuto(S.cars[0], datos());
    expect(r.tramos.map(t => t.choferId)).toEqual(['rodman']);
    expect(r.inicioDistinto).toMatchObject({ guardado: '2026-12-19', contrato: '2026-10-21' });
    expect(r.cobros).toHaveLength(1);
    expect(r.cobros[0].motivo).toContain('ese día el auto lo tenía Rodman');
    expect(r.cobros[0].tramoPropuesto.id).toBe('tA');
    // Reasignar el cobro y usar el inicio del contrato; las dos cosas se pueden deshacer.
    const p2 = reasignarCobro(S.payments[0], 'tA', { usuario: 'admin@x' });
    expect(p2).toMatchObject({ asignacionId: 'tA', reasignado: { antes: null } });
    expect(deshacerCobro(p2).asignacionId).toBeUndefined();
    S.payments = [p2];
    S.cars = [corregirInicioActivo(S.cars[0], { usuario: 'admin@x' })]; tocarDatos();
    expect(S.cars[0].historialChoferes.find(h => h.id === 'tA').desde).toBe('2026-10-21');
    const r2 = revisarAuto(S.cars[0], datos());
    expect(r2.cobros).toEqual([]);
    expect(r2.inicioDistinto).toBeNull();
  });

  it('AD059EO = [Daniel Castillo 30/10–19/12] + Rodman desde 27/11: aparece en la revisión', () => {
    S.cars = [{ id: 'ad', patente: 'AD059EO', tipo: 'alquiler', choferId: 'rodman', inicio: '2026-11-27', monto: 300000, historialChoferes: [{ choferId: 'castillo', desde: '2026-10-30', hasta: '2026-12-19' }, { id: 'tR', choferId: 'rodman', desde: '2026-12-19', hasta: null }] }];
    tocarDatos();
    const L = revisarTramos(datos());
    expect(L.map(r => r.car.patente)).toEqual(['AD059EO']);
    const t = L[0].tramos[0];
    expect(t).toMatchObject({ choferId: 'castillo', desde: '2026-10-30', hasta: '2026-12-19' });
    expect(t.superponeCon[0]).toMatchObject({ choferId: 'rodman', desde: '2026-11-27' });
    // Marcar como revisado lo saca de la lista (sin borrar) y se puede deshacer.
    const c2 = marcarTramoRevisado(S.cars[0], t.ref, { usuario: 'admin@x' });
    expect(revisarAuto(c2, datos()).tramos).toEqual([]);
    expect(c2.historialChoferes).toHaveLength(2);
    expect(revisarAuto(deshacerTramo(c2, t.ref), datos()).tramos).toHaveLength(1);
  });

  it('un cobro nunca suma en dos tramos', () => {
    S.cars = [{ id: 'pib', patente: 'PIB899', tipo: 'alquiler', choferId: 'alvis', inicio: '2026-10-21', monto: 360000, historialChoferes: [{ choferId: 'rodman', desde: '2026-10-30', hasta: null }, { id: 'tA', choferId: 'alvis', desde: '2026-10-21', hasta: null }] }];
    S.payments = [
      { id: 'p1', carId: 'pib', choferId: 'alvis', fecha: '2026-12-09', monto: 360000, tipo: 'alquiler' },
      { id: 'p2', carId: 'pib', choferId: 'rodman', fecha: '2026-11-05', monto: 100000, tipo: 'alquiler' },
      { id: 'p3', carId: 'pib', fecha: '2026-11-12', monto: 50000, tipo: 'alquiler' },
    ];
    tocarDatos();
    const d = desgloseCobradoPorChofer(S.cars[0]);
    expect(d.reduce((a, x) => a + x.cobrado, 0)).toBe(510000);
    expect(d.find(x => x.choferId === 'alvis').cobrado).toBe(410000); // el de p3 (sin chofer) va al tramo vigente: Alvis
    expect(d.find(x => x.choferId === 'rodman').cobrado).toBe(100000);
  });

  it('al cambiar de chofer, el tramo nuevo arranca en el inicio del contrato y el anterior se cierra el día antes', () => {
    const ex = { id: 'c', tipo: 'alquiler', choferId: 'rodman', inicio: '2026-09-01', monto: 300000, historialChoferes: [{ id: 'tR', choferId: 'rodman', desde: '2026-09-01', hasta: null }] };
    const H = actualizarHistorialChoferes(ex, 'alvis', { desde: '2026-10-21' });
    expect(H.find(h => h.choferId === 'rodman')).toMatchObject({ hasta: '2026-10-20', estado: 'cerrada' });
    expect(H.find(h => h.choferId === 'alvis')).toMatchObject({ desde: '2026-10-21', hasta: null });
    // Sin fecha de inicio: como antes, el día del cambio.
    expect(actualizarHistorialChoferes(ex, 'alvis').find(h => h.choferId === 'alvis').desde).toBe('2026-12-19');
    // Quitar chofer: se cierra hoy.
    expect(actualizarHistorialChoferes(ex, '').find(h => h.choferId === 'rodman').hasta).toBe('2026-12-19');
  });

  it('la pantalla "Revisar tramos del historial" muestra los casos de PIB899 y AD059EO', () => {
    S.profilesEnabled = false;
    S.cars = [
      { id: 'pib', patente: 'PIB899', tipo: 'alquiler', choferId: 'alvis', inicio: '2026-10-21', monto: 360000, historialChoferes: [{ choferId: 'rodman', desde: '2026-10-30', hasta: '2026-12-19' }, { id: 'tA', choferId: 'alvis', desde: '2026-12-19', hasta: null }] },
      { id: 'ad', patente: 'AD059EO', tipo: 'alquiler', choferId: 'rodman', inicio: '2026-11-27', monto: 300000, historialChoferes: [{ choferId: 'castillo', desde: '2026-10-30', hasta: '2026-12-19' }, { id: 'tR', choferId: 'rodman', desde: '2026-12-19', hasta: null }] },
    ];
    S.payments = [{ id: 'p1', carId: 'pib', choferId: 'alvis', fecha: '2026-12-09', monto: 360000, tipo: 'alquiler' }];
    tocarDatos();
    document.body.innerHTML = '<div id="modal"></div>';
    revisarTramosView();
    const t = document.getElementById('modal').textContent;
    expect(t).toContain('PIB899');
    expect(t).toContain('Rodman 30/10/2026 – 19/12/2026');
    expect(t).toContain('AD059EO');
    expect(t).toContain('Daniel Castillo 30/10/2026 – 19/12/2026');
    expect(t).toContain('Cobro de Alvis del 09/12/2026');
    expect(t).toContain('Atarlo al tramo de su chofer');
  });
});
