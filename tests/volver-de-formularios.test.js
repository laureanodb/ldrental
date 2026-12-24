// Cancelar (o guardar) un formulario que se abre desde varias pantallas deja al usuario donde estaba.
// Se toca lo mismo que toca la gente: la fila de la lista, la fila de la ficha y el botón Cancelar.
// Los onclick son texto: se ejecutan con new Function, igual que en el navegador (contra window).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, ui, setSb } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { closeModal, volverDeForm } from '../src/modal.js';
import { anotarPaginaMas } from '../src/rutas.js';
import { carForm, setTabAuto } from '../src/forms/car.js';
import { driverForm } from '../src/forms/driver.js';
import { multaForm, saveMulta } from '../src/forms/multa.js';
import { siniestroForm, saveSiniestro } from '../src/forms/siniestro.js';
import { mantenimientoForm, saveMantenimiento } from '../src/forms/mantenimiento.js';
import { gastoForm, reclamoSeguroForm, guardarReclamoSeguro } from '../src/forms/gasto.js';
import { turnoServiceForm, responderTurno } from '../src/forms/portal-pedidos.js';
import { otForm, cancelarOT, ordenesView } from '../src/forms/ordenes.js';
import { revisarDatosView } from '../src/forms/revisar-datos-ui.js';
import { PAGINAS_MAS, ejecutarAccionMas } from '../src/views/mas.js';
import { listMultas } from '../src/views/multas.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

const modal = () => document.getElementById('modal');
const titulo = () => ((modal().querySelector('h3') || {}).textContent || '').replace(/\?$/, ''); // sin el "?" de ayuda
const abierto = () => modal().classList.contains('open');
const tocar = el => { if (!el) throw new Error('No está lo que hay que tocar'); return new Function('event', el.getAttribute('onclick')).call(el, { stopPropagation() {} }); };
const boton = texto => [...modal().querySelectorAll('button')].find(b => b.textContent === texto);
const fila = (raiz, onclick) => [...raiz.querySelectorAll('[onclick]')].find(e => e.getAttribute('onclick').startsWith(onclick));

let base, fichasAuto;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date(2026, 11, 24, 12) });
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="list"></div><div id="modal"></div><div id="modal2"></div>';
  // Historial en memoria: history.back() de happy-dom no interesa acá, solo a dónde vuelve el formulario.
  vi.spyOn(history, 'back').mockImplementation(() => {});
  history.replaceState(null, '', '/multas');
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u1', email: 'operador@ejemplo.com' };
  const datos = {
    cars: [
      { id: 'c1', patente: 'AA111AA', tipo: 'alquiler', choferId: 'd1', inicio: '2026-11-02', monto: 100000,
        turnosService: [{ id: 't1', estado: 'pedido', motivo: 'Service', fecha: '2026-12-28', pedidoEl: '2026-12-20' }],
        ordenes: [{ id: 'o1', numero: 1, titulo: 'Ruido', estado: 'abierta', fecha: '2026-12-01' }] },
      { id: 'c2', patente: 'BB222BB', tipo: 'disponible' },
    ],
    drivers: [{ id: 'd1', nombre: 'Chofer Inventado', tel: '' }],
    multas: [{ id: 'm1', carId: 'c1', choferId: 'd1', fecha: '2026-12-01', fechaLimitePago: '2026-12-31', monto: 5000, estado: 'pendiente', numeroActa: 'X-1' }],
    siniestros: [{ id: 's1', carId: 'c1', fecha: '2026-12-01', estado: 'abierto' }],
    mantenimientos: [{ id: 'k1', carId: 'c1', item: 'aceite', label: 'Aceite', fecha: '2026-12-01', km: 1000, costo: 10 }],
    gastos: [{ id: 'g1', carId: 'c1', categoria: 'repuesto', fecha: '2026-12-01', costo: 10, reclamoSeguro: true, reclamoEstado: 'pendiente' }],
  };
  Object.assign(S, { payments: [], depositos: [], inspecciones: [], recordatorios: [], proveedores: [], repuestos: [] }, datos);
  tocarDatos();
  base = usarBaseFalsa(datos);
  Object.assign(ui, { tab: 'mas', masView: 'multas', desdeMas: 0, muQ: '', muAuto: '', muEstado: '', muVieja: false });
  fichasAuto = vi.fn(carForm);
  Object.assign(window, { render: () => {}, renderList: () => {}, carForm: fichasAuto, driverForm, setTabAuto, closeModal, volverDeForm, multaForm, saveMulta, revisarDatosView, ordenesView, PAGINAS_MAS, ejecutarAccionMas });
});
// Al cerrar una ficha, rutas.js espera 300 ms a que termine history.back() antes de anotar otra: se deja pasar ese rato.
afterEach(() => { closeModal(true); vi.advanceTimersByTime(400); vi.useRealTimers(); vi.restoreAllMocks(); setSb(null); S.user = null; });

// Abre la multa tocando su fila en la lista de Multas.
const abrirDesdeMultas = () => { const l = document.getElementById('list'); l.innerHTML = listMultas(); tocar(fila(l, "multaForm('c1','m1')")); };
const abrirDesdeFicha = abrir => { abrir(); tocar(fila(modal(), "multaForm('c1','m1')")); fichasAuto.mockClear(); };

describe('Multa: Cancelar y Guardar vuelven a donde estaba el usuario', () => {
  it('desde la lista de Multas, Cancelar cierra y no abre la ficha del auto', () => {
    abrirDesdeMultas();
    expect(titulo()).toBe('Multa — AA111AA');
    tocar(boton('Cancelar'));
    expect(fichasAuto).not.toHaveBeenCalled();
    expect(abierto()).toBe(false);
    expect([ui.tab, ui.masView, location.pathname]).toEqual(['mas', 'multas', '/multas']);
  });
  it('desde la ficha del auto, Cancelar vuelve a la ficha de ese auto', () => {
    abrirDesdeFicha(() => carForm('c1'));
    expect(titulo()).toBe('Multa — AA111AA');
    tocar(boton('Cancelar'));
    expect(abierto()).toBe(true);
    expect(titulo()).toBe('Auto AA111AA');
  });
  it('desde la ficha del chofer, Cancelar vuelve al chofer', () => {
    abrirDesdeFicha(() => driverForm('d1'));
    tocar(boton('Cancelar'));
    expect(fichasAuto).not.toHaveBeenCalled();
    expect(titulo()).toContain('Chofer Inventado');
  });
  it('desde una ventana de Más (Revisar datos), Cancelar vuelve a esa ventana', () => {
    PAGINAS_MAS.set('revisar-datos', 'revisarDatosView()');
    anotarPaginaMas('revisar-datos'); revisarDatosView();
    const antes = titulo();
    multaForm('c1', 'm1');
    tocar(boton('Cancelar'));
    expect(fichasAuto).not.toHaveBeenCalled();
    expect(titulo()).toBe(antes);
  });
  it('haber mirado antes la ficha del auto no cuenta: si se cerró, Cancelar no la vuelve a abrir', () => {
    carForm('c1'); closeModal();
    abrirDesdeMultas(); tocar(boton('Cancelar'));
    expect(fichasAuto).not.toHaveBeenCalled();
    expect(abierto()).toBe(false);
  });
  it('una multa de un auto ya borrado tampoco abre la ficha de otro auto', () => {
    multaForm('no-existe', 'm1'); tocar(boton('Cancelar'));
    expect(fichasAuto).not.toHaveBeenCalled();
    expect(abierto()).toBe(false);
  });
  it('Guardar una multa editada: a la lista si vino de la lista, a la ficha si vino de la ficha', async () => {
    abrirDesdeMultas();
    document.getElementById('mu_monto').value = '6000';
    await tocarGuardar();
    expect(base.filas('multas')[0].monto).toBe(6000);
    expect(fichasAuto).not.toHaveBeenCalled();
    expect(abierto()).toBe(false);

    abrirDesdeFicha(() => carForm('c1'));
    await tocarGuardar();
    expect(titulo()).toBe('Auto AA111AA');
  });
  it('una multa nueva desde Multas queda abierta para adjuntar, y Cancelar vuelve a Multas', async () => {
    multaForm();
    document.getElementById('mu_monto').value = '700';
    await saveMulta(null);
    expect(base.filas('multas')).toHaveLength(2);
    expect(titulo()).toBe('Multa — AA111AA');
    tocar(boton('Cancelar'));
    expect(fichasAuto).not.toHaveBeenCalled();
    expect(abierto()).toBe(false);
  });
});
async function tocarGuardar() {
  expect(boton('Guardar').getAttribute('onclick')).toBe("saveMulta('m1')");
  await saveMulta('m1');
}

describe('Los otros formularios que siempre terminaban en la ficha del auto', () => {
  const FORMS = [
    ['siniestro', () => siniestroForm('c1', 's1'), 'Cancelar', () => saveSiniestro('s1')],
    ['mantenimiento', () => mantenimientoForm('c1', 'k1'), 'Cancelar', () => saveMantenimiento('k1')],
    ['gasto', () => gastoForm('c1'), 'Cancelar', null],
    ['reclamo al seguro', () => reclamoSeguroForm('g1'), 'Cancelar', () => guardarReclamoSeguro('g1')],
    ['turno de service', () => turnoServiceForm('c1', 't1'), 'Volver', () => responderTurno('c1', 't1', 'confirmado')],
    ['orden de trabajo', () => otForm('c1', 'o1'), 'Volver', () => cancelarOT('c1', 'o1')],
  ];
  it.each(FORMS)('%s: salir sin guardar', (_n, abrir, texto) => {
    abrir(); tocar(boton(texto));
    expect(fichasAuto).not.toHaveBeenCalled();
    expect(abierto()).toBe(false);

    carForm('c1'); abrir(); tocar(boton(texto));
    expect(titulo()).toBe('Auto AA111AA');
  });
  it.each(FORMS.filter(f => f[3]))('%s: después de guardar', async (_n, abrir, _t, guardar) => {
    abrir(); await guardar();
    expect(fichasAuto).not.toHaveBeenCalled();
    expect(abierto()).toBe(false);
  });
  it.each(FORMS.filter(f => f[3]))('%s: después de guardar desde la ficha', async (_n, abrir, _t, guardar) => {
    carForm('c1'); abrir(); await guardar();
    expect(titulo()).toBe('Auto AA111AA');
  });
  it('una orden abierta desde el tablero de órdenes de Más vuelve al tablero', () => {
    PAGINAS_MAS.set('ordenes-de-trabajo', 'ordenesView()');
    anotarPaginaMas('ordenes-de-trabajo'); ordenesView();
    otForm('c1', 'o1'); tocar(boton('Volver'));
    expect(fichasAuto).not.toHaveBeenCalled();
    expect(titulo()).toBe('Órdenes de trabajo');
  });
});
