import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { tipoPersona, esComprador, rolDeAuto, pasaTipoPersona, vistaPreviaCompradores, proponerComprador } from '../src/personas.js';
import { reclasificarCompradoresView, aplicarReclasificacionCompradores, cambiarTipoPersona } from '../src/forms/personas-ui.js';
import { calc, driverDebt } from '../src/calc.js';
import { carForm } from '../src/forms/car.js';
import { asignarChoferForm } from '../src/forms/asignacion.js';
import { listAutos } from '../src/views/autos.js';
import { nuevoChoferDesde, crearChoferRapido } from '../src/forms/chofer-rapido.js';

const auto = (id, tipo, choferId, extra = {}) => Object.assign({ id, patente: id.toUpperCase(), tipo, choferId, monto: tipo === 'financiado' ? 100 : 300000, inicio: '2026-11-02', cuotas: 80, total: 8000 }, extra);

describe('rol Comprador para autos financiados', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 10, 22, 12));
    document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div><div id="list"></div>';
    document.querySelectorAll('.toast').forEach(t => t.remove());
    S.profilesEnabled = false; S.profile = null;
    S.payments = []; S.depositos = []; S.gastos = []; S.mantenimientos = []; S.multas = [];
    S.siniestros = []; S.inspecciones = []; S.recordatorios = []; S.proveedores = []; S.repuestos = [];
    S.drivers = [
      { id: 'carlos', nombre: 'Carlos Calderón' },                       // financia AC929UW
      { id: 'ana', nombre: 'Ana', tipoPersona: 'chofer' },               // alquila
      { id: 'mixto', nombre: 'Mixto' },                                  // financia y alquila
      { id: 'viejo', nombre: 'Viejo' },                                  // financiado vendido
      { id: 'yaes', nombre: 'Ya es', tipoPersona: 'comprador' },         // ya marcado
    ];
    S.cars = [
      auto('ac929uw', 'financiado', 'carlos'),
      auto('alq1', 'alquiler', 'ana'),
      auto('fin2', 'financiado', 'mixto'),
      auto('alq2', 'alquiler', 'mixto'),
      auto('fin3', 'financiado', 'viejo', { vendido: true }),
      auto('fin4', 'financiado', 'yaes'),
    ];
    tocarDatos();
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
  });
  afterEach(() => vi.useRealTimers());

  it('una persona sin tipoPersona se trata como chofer', () => {
    expect(tipoPersona({ id: 'x' })).toBe('chofer');
    expect(tipoPersona({ id: 'x', tipoPersona: '' })).toBe('chofer');
    expect(tipoPersona(null)).toBe('chofer');
    expect(esComprador({ tipoPersona: 'comprador' })).toBe(true);
    expect(pasaTipoPersona({ id: 'x' }, 'choferes')).toBe(true);
    expect(pasaTipoPersona({ id: 'x' }, 'compradores')).toBe(false);
    expect(pasaTipoPersona({ id: 'x' }, 'todos')).toBe(true);
  });

  it('un auto Financiado dice "Comprador"; uno de alquiler, "Chofer"', () => {
    expect(rolDeAuto({ tipo: 'financiado' })).toBe('Comprador');
    expect(rolDeAuto({ tipo: 'alquiler' })).toBe('Chofer');
    expect(rolDeAuto('disponible')).toBe('Chofer');

    carForm('ac929uw');
    let html = document.getElementById('modal').innerHTML;
    expect(html).toContain('Comprador asignado');
    expect(document.getElementById('lblpersona').textContent).toBe('Comprador');

    carForm('alq1');
    html = document.getElementById('modal').innerHTML;
    expect(html).toContain('Chofer asignado');
    expect(document.getElementById('lblpersona').textContent).toBe('Chofer');

    asignarChoferForm('ac929uw');
    expect(document.getElementById('ac_lblpersona').textContent).toBe('Comprador');
    expect(document.getElementById('ac_compwrap').style.display).toBe('');
    asignarChoferForm('alq1');
    expect(document.getElementById('ac_lblpersona').textContent).toBe('Chofer');
    expect(document.getElementById('ac_compwrap').style.display).toBe('none');
  });

  it('en el listado de autos, un financiado sin persona dice "Sin comprador"', () => {
    S.cars.push(auto('fin5', 'financiado', ''));
    tocarDatos();
    const html = listAutos();
    expect(html).toContain('Sin comprador');
  });

  it('la vista previa incluye compradores de financiados activos y deja aparte a quien también alquila', () => {
    const { aMarcar, aRevisar } = vistaPreviaCompradores();
    expect(aMarcar.map(x => x.d.id)).toEqual(['carlos']);
    expect(aRevisar.map(x => x.d.id)).toEqual(['mixto']);
    // No aparecen: quien solo alquila, quien tiene el financiado vendido, ni quien ya es comprador.
    const todos = [...aMarcar, ...aRevisar].map(x => x.d.id);
    expect(todos).not.toContain('ana');
    expect(todos).not.toContain('viejo');
    expect(todos).not.toContain('yaes');
  });

  it('la reclasificación muestra la vista previa y solo cambia al confirmar, agregando solo tipoPersona', async () => {
    const antes = JSON.parse(JSON.stringify(S.drivers.find(d => d.id === 'carlos')));
    reclasificarCompradoresView();
    const html = document.getElementById('modal').innerHTML;
    expect(html).toContain('Carlos Calderón');
    expect(html).toContain('Para decidir a mano');
    expect(html).toContain('Mixto');
    expect(document.querySelectorAll('.rc_sel').length).toBe(1);
    // Mirar la vista previa no cambia nada.
    expect(S.drivers.find(d => d.id === 'carlos').tipoPersona).toBeUndefined();

    await aplicarReclasificacionCompradores();
    const carlos = S.drivers.find(d => d.id === 'carlos');
    expect(carlos.tipoPersona).toBe('comprador');
    const { tipoPersona: _t, updated_at: _u, ...resto } = carlos;
    const { updated_at: _u2, ...restoAntes } = antes;
    expect(resto).toEqual(restoAntes);
    // Al que alquila también no se lo tocó.
    expect(S.drivers.find(d => d.id === 'mixto').tipoPersona).toBeUndefined();
    expect(S.drivers.find(d => d.id === 'ana').tipoPersona).toBe('chofer');
  });

  it('cambiar el tipo a mano no cambia el id ni el auto asignado', async () => {
    await cambiarTipoPersona('ana', 'comprador');
    expect(S.drivers.find(d => d.id === 'ana').tipoPersona).toBe('comprador');
    expect(S.cars.find(c => c.id === 'alq1').choferId).toBe('ana');
    await cambiarTipoPersona('ana', 'chofer');
    expect(S.drivers.find(d => d.id === 'ana').tipoPersona).toBe('chofer');
  });

  it('se propone marcar comprador solo al asignar a un Financiado a quien todavía no lo es', () => {
    expect(proponerComprador('carlos', 'financiado')).toBe(true);
    expect(proponerComprador('yaes', 'financiado')).toBe(false);
    expect(proponerComprador('carlos', 'alquiler')).toBe(false);
    expect(proponerComprador('', 'financiado')).toBe(false);
  });

  it('una persona creada desde un auto Financiado nace como comprador', async () => {
    Object.assign(window, { nuevoChoferDesde });
    asignarChoferForm('ac929uw');
    const sel = document.getElementById('ac_chofer');
    sel.value = '__nuevo';
    expect(nuevoChoferDesde(sel)).toBe(true);
    expect(document.getElementById('modal2').innerHTML).toContain('Nuevo comprador');
    document.getElementById('crq_nombre').value = 'Nueva Compradora';
    await crearChoferRapido();
    const nueva = S.drivers.find(d => d.nombre === 'Nueva Compradora');
    expect(nueva.tipoPersona).toBe('comprador');
  });

  it('la deuda de los financiados sigue en cero aunque la persona sea comprador (PR #12)', () => {
    S.drivers.find(d => d.id === 'carlos').tipoPersona = 'comprador';
    tocarDatos();
    const c = S.cars.find(x => x.id === 'ac929uw');
    expect(calc(c).debt).toBe(0);
    expect(driverDebt('carlos')).toBe(0);
    // El de alquiler sigue debiendo como siempre.
    expect(calc(S.cars.find(x => x.id === 'alq1')).debt).toBeGreaterThan(0);
  });
});
