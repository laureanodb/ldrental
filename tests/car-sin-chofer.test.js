import { describe, it, expect, beforeEach } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { carForm, editarFichaAuto, saveCar, conservarContratoSinChofer } from '../src/forms/car.js';

const financiadoSinChofer = (extra = {}) => Object.assign({
  id: 'cFin', patente: 'KYN450', marca: 'Chevrolet', modelo: 'Onix', tipo: 'financiado',
  choferId: '', monto: 120, cuotas: 80, total: 9600, inicio: '2026-01-01',
  vtv: '2026-06-01', seguro: '2026-08-01', notas: '',
}, extra);

function abrirEdicion(id) {
  carForm(id);
  editarFichaAuto();
  return document.querySelector('#modal .stickysave .btn');
}
function toastTxt() {
  const t = document.querySelector('.toast');
  return t ? t.textContent : '';
}
function auto(id) { return S.cars.find(c => c.id === id); }

describe('financiado sin chofer: papeles no pisan estado ni cuota', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
    document.querySelectorAll('.toast').forEach(t => t.remove());
    S.profilesEnabled = false; S.profile = null;
    S.payments = []; S.depositos = []; S.gastos = []; S.mantenimientos = []; S.multas = [];
    S.siniestros = []; S.inspecciones = []; S.drivers = [{ id: 'd1', nombre: 'Ana' }];
    S.recordatorios = []; S.cars = [];
    tocarDatos();
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
  });

  it('conserva el contrato si no cambió estado ni financiación', () => {
    const ex = financiadoSinChofer();
    expect(conservarContratoSinChofer(ex, { tipo: 'financiado', choferId: '', monto: 120, inicio: '2026-01-01', total: 9600, cuotas: 80, anticipo: 0 })).toBe(true);
    expect(conservarContratoSinChofer(ex, { tipo: 'financiado', choferId: '', monto: 150, inicio: '2026-01-01', total: 9600, cuotas: 80 })).toBe(false);
    expect(conservarContratoSinChofer(ex, { tipo: 'alquiler', choferId: '', monto: 120, inicio: '2026-01-01' })).toBe(false);
    expect(conservarContratoSinChofer(null, { tipo: 'financiado', choferId: '', monto: 120 })).toBe(false);
    expect(conservarContratoSinChofer(Object.assign({}, ex, { frecuencia: undefined }), { tipo: 'financiado', choferId: '', monto: 120, inicio: '2026-01-01', total: 9600, cuotas: 80, frecuencia: 'semanal' })).toBe(true);
  });

  it('editar solo la VTV guarda la fecha y deja estado, chofer y cuota', async () => {
    S.cars = [financiadoSinChofer()];
    tocarDatos();
    const btn = abrirEdicion('cFin');
    document.getElementById('v_vtv').value = '2027-06-01';
    await saveCar(btn, 'cFin');
    expect(toastTxt()).not.toMatch(/no tiene (chofer|comprador)/);
    expect(toastTxt()).toMatch(/Auto guardado/);
    const c = auto('cFin');
    expect(c.vtv).toBe('2027-06-01');
    expect(c.tipo).toBe('financiado');
    expect(c.choferId).toBe('');
    expect(+c.monto).toBe(120);
    expect(+c.cuotas).toBe(80);
    expect(+c.total).toBe(9600);
  });

  it('cambiar solo notas o el seguro tampoco toca el contrato', async () => {
    S.cars = [financiadoSinChofer({ id: 'cNotas', patente: 'AE643AY' })];
    tocarDatos();
    const btn = abrirEdicion('cNotas');
    document.getElementById('c_notas').value = 'papeles en la guantera';
    document.getElementById('v_seguro').value = '2027-08-01';
    await saveCar(btn, 'cNotas');
    expect(toastTxt()).not.toMatch(/no tiene (chofer|comprador)/);
    const c = auto('cNotas');
    expect(c.notas).toBe('papeles en la guantera');
    expect(c.seguro).toBe('2027-08-01');
    expect(c.tipo).toBe('financiado');
    expect(c.choferId).toBe('');
    expect(+c.monto).toBe(120);
  });

  it('si se cambia el estado, avisa y no guarda en el primer toque', async () => {
    S.cars = [financiadoSinChofer({ id: 'cEst', patente: 'AF637AK' })];
    tocarDatos();
    const btn = abrirEdicion('cEst');
    document.getElementById('c_tipo').value = 'alquiler';
    await saveCar(btn, 'cEst');
    expect(toastTxt()).toMatch(/no tiene (chofer|comprador)/);
    expect(toastTxt()).toMatch(/Disponible/);
    expect(auto('cEst').tipo).toBe('financiado');
    expect(+auto('cEst').monto).toBe(120);
  });

  it('si se cambia la cuota, avisa y no guarda en el primer toque', async () => {
    S.cars = [financiadoSinChofer({ id: 'cCuota', patente: 'AD958VH' })];
    tocarDatos();
    const btn = abrirEdicion('cCuota');
    document.getElementById('c_monto').value = '150';
    await saveCar(btn, 'cCuota');
    expect(toastTxt()).toMatch(/no tiene (chofer|comprador)/);
    expect(auto('cCuota').tipo).toBe('financiado');
    expect(+auto('cCuota').monto).toBe(120);
  });

  it('un alquilado sin chofer también puede guardar solo la VTV', async () => {
    S.cars = [{ id: 'cAlq', patente: 'AF388HX', tipo: 'alquiler', choferId: '', monto: 300000, inicio: '2026-01-01', vtv: '2026-06-01' }];
    tocarDatos();
    const btn = abrirEdicion('cAlq');
    document.getElementById('v_vtv').value = '2027-06-01';
    await saveCar(btn, 'cAlq');
    expect(toastTxt()).not.toMatch(/no tiene (chofer|comprador)/);
    const c = auto('cAlq');
    expect(c.vtv).toBe('2027-06-01');
    expect(c.tipo).toBe('alquiler');
    expect(c.choferId).toBe('');
    expect(+c.monto).toBe(300000);
  });
});
