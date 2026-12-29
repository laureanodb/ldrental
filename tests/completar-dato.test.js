// Completar lo que falta desde la lista: cada dato que falta es un botón que abre una ventanita con ese campo solo
// (o con el botón para subir el papel). Datos inventados.
import { describe, it, expect, beforeEach } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { completarDato, guardarDatoFaltante, cerrarCompletarDato, chipsFaltantes, datoDeAviso, accionDeAviso, accionDePapel, sePuedeCompletar, especDe } from '../src/forms/completar-dato.js';
import { carForm } from '../src/forms/car.js';
import { camposAuto, camposChofer, fichaCompletaCard } from '../src/forms/ficha-completa.js';

const auto = o => ({ id: 'c1', patente: 'AE 123 BC', marca: 'Fiat', modelo: 'Cronos', tipo: 'disponible', ...o });
const chofer = o => ({ id: 'd1', nombre: 'Martín Gómez', tel: '+5491155551234', ...o });
const m2 = () => document.getElementById('modal2');
const poner = (id, v) => { document.getElementById(id).value = v; };
const error = () => document.getElementById('cd_err').textContent;

beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
  document.querySelectorAll('.toast').forEach(t => t.remove());
  S.profilesEnabled = false; S.profile = null;
  Object.assign(S, { cars: [auto()], drivers: [chofer()], payments: [], depositos: [], gastos: [], mantenimientos: [], multas: [], siniestros: [], inspecciones: [], recordatorios: [] });
  tocarDatos();
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
  window.render = () => {};
  cerrarCompletarDato();
});

describe('todo lo que falta en una ficha tiene cómo cargarse', () => {
  it('cada dato de la ficha del auto y del chofer', () => {
    const vacio = { id: 'x', tipo: 'alquiler' };
    camposAuto(vacio).forEach(([n]) => expect(sePuedeCompletar('car', n), n).toBe(true));
    camposChofer({ id: 'x' }).forEach(([n]) => expect(sePuedeCompletar('driver', n), n).toBe(true));
  });
  it('lo que se carga en la ficha lleva a una pestaña que existe', () => {
    carForm('c1');
    const tabs = [...document.querySelectorAll('#modal .tabs[data-scope="auto"] .tab, #modal .tab[data-tab]')].map(b => b.dataset.tab);
    camposAuto({ id: 'x', tipo: 'alquiler' }).map(([n]) => especDe('car', n)).filter(e => e.t === 'ficha' && e.tab).forEach(e => expect(tabs, e.tab).toContain(e.tab));
  });
  it('en la ficha, los datos que faltan son botones', () => {
    const h = fichaCompletaCard(camposAuto(S.cars[0]), 'car', 'c1');
    expect(h).toContain('class="chip-falta"');
    expect(h).toContain('+ Color');
    expect(h).toContain('Subir copia del título');
  });
  it('solo lectura los ve como texto, sin botón', () => {
    S.profilesEnabled = true; S.profile = { rol: 'lectura', activo: true };
    const h = chipsFaltantes('car', 'c1', ['Color', 'Copia del título']);
    expect(h).not.toContain('<button');
    expect(h).toContain('Color');
  });
});

describe('la ventanita', () => {
  it('un texto: se escribe y se guarda en el auto', async () => {
    completarDato('car', 'c1', 'Color');
    expect(m2().classList.contains('open')).toBe(true);
    expect(m2().textContent).toContain('AE 123 BC');
    poner('cd_v', '  Gris   plata ');
    await guardarDatoFaltante();
    expect(S.cars[0].color).toBe('Gris plata');
    expect(m2().classList.contains('open')).toBe(false);
    // No se pierde nada de lo que ya tenía.
    expect(S.cars[0].marca).toBe('Fiat');
  });
  it('vacío no guarda y lo dice', async () => {
    completarDato('car', 'c1', 'Marca');
    poner('cd_v', '');
    await guardarDatoFaltante();
    expect(error()).toContain('Escribilo');
    expect(m2().classList.contains('open')).toBe(true);
  });
  it('el chasis no se puede repetir con otro auto', async () => {
    S.cars.push(auto({ id: 'c2', patente: 'AF 789 HJ', vin: '9BD123' })); tocarDatos();
    completarDato('car', 'c1', 'Chasis (VIN)');
    poner('cd_v', '9bd123');
    await guardarDatoFaltante();
    expect(error()).toContain('otro auto');
    expect(S.cars[0].vin).toBeUndefined();
  });
  it('el costo de compra pide la moneda', async () => {
    completarDato('car', 'c1', 'Costo de compra');
    poner('cd_v', '12.500.000');
    await guardarDatoFaltante();
    expect(error()).toContain('pesos o en dólares');
    poner('cd_moneda', 'ARS');
    await guardarDatoFaltante();
    expect(S.cars[0]).toMatchObject({ costoCompra: 12500000, costoCompraMoneda: 'ARS' });
  });
  it('un vencimiento nuevo queda en el historial de vencimientos, igual que desde la ficha', async () => {
    S.cars[0] = auto({ seguro: '2026-12-01' }); tocarDatos();
    completarDato('car', 'c1', 'Vencimiento del seguro');
    expect(m2().textContent).toContain('01/12/2026');
    expect(m2().querySelector('.subir-papel')).not.toBeNull();
    poner('cd_v', '2027-06-01');
    await guardarDatoFaltante();
    expect(S.cars[0].seguro).toBe('2027-06-01');
    expect(S.cars[0].vencHistorial).toEqual([expect.objectContaining({ tipo: 'seguro', fechaAnterior: '2026-12-01', fechaNueva: '2027-06-01' })]);
  });
  it('el combustible se elige de la lista', async () => {
    completarDato('car', 'c1', 'Combustible');
    expect(m2().querySelector('select#cd_v')).not.toBeNull();
    poner('cd_v', 'gnc');
    await guardarDatoFaltante();
    expect(S.cars[0].combustible).toBe('gnc');
  });
  it('chofer: el teléfono se guarda para WhatsApp y el DNI se controla', async () => {
    S.drivers = [chofer({ tel: '' })]; tocarDatos();
    completarDato('driver', 'd1', 'Teléfono');
    poner('cd_v', '11 5555-9876');
    await guardarDatoFaltante();
    expect(S.drivers[0].tel).toMatch(/^\+549/);
    completarDato('driver', 'd1', 'DNI');
    poner('cd_v', '123');
    await guardarDatoFaltante();
    expect(error()).toContain('7 u 8');
    poner('cd_v', '30.123.456');
    await guardarDatoFaltante();
    expect(S.drivers[0].dni).toBe('30123456');
  });
  it('contacto de emergencia: nombre y teléfono', async () => {
    completarDato('driver', 'd1', 'Contacto de emergencia');
    poner('cd_v', 'Ana Gómez'); poner('cd_v2', '11 4444-3333');
    await guardarDatoFaltante();
    expect(S.drivers[0].contactoEmergencia).toEqual({ nombre: 'Ana Gómez', tel: expect.stringMatching(/^\+549/) });
  });
  it('un papel muestra los botones para sacar la foto o elegir el archivo', () => {
    completarDato('driver', 'd1', 'Licencia (copia)');
    const inputs = [...m2().querySelectorAll('input[type=file]')];
    expect(inputs).toHaveLength(2);
    expect(inputs[0].getAttribute('capture')).toBe('environment');
    expect(m2().querySelector('#cd_guardar')).toBeNull();
  });
  it('lo que cambia cuentas (montos del seguro, contrato) abre la ficha en su parte', () => {
    const abiertos = [];
    window.carForm = id => abiertos.push(['carForm', id]); window.editarFichaAuto = () => abiertos.push(['editar']); window.setTabAuto = t => abiertos.push(['tab', t]);
    completarDato('car', 'c1', 'Monto mensual del seguro');
    expect(abiertos).toEqual([['carForm', 'c1'], ['editar'], ['tab', 'seguro']]);
    expect(m2().classList.contains('open')).toBe(false);
  });
});

describe('desde los avisos', () => {
  it('las claves de vencimiento se entienden', () => {
    expect(datoDeAviso('car:c1:vtv')).toEqual({ entidad: 'car', id: 'c1', nombre: 'Vencimiento de la VTV' });
    expect(datoDeAviso('driver:d1:lic')).toEqual({ entidad: 'driver', id: 'd1', nombre: 'Vencimiento de la licencia' });
    expect(datoDeAviso('car:c1:gncOblea').nombre).toBe('Vencimiento de la oblea de GNC');
    expect(datoDeAviso('car:c1:contrato')).toBeNull();
    expect(datoDeAviso('multa:m1')).toBeNull();
  });
  it('vencimientos: "Fecha nueva" si ya tenía, y la cédula de autorizado abre su formulario', () => {
    S.cars[0] = auto({ vtv: '2026-12-20' }); tocarDatos();
    expect(accionDeAviso({ key: 'car:c1:vtv' }).texto).toBe('Fecha nueva');
    expect(accionDeAviso({ key: 'car:c1:cedulafalta' })).toEqual({ texto: 'Cargar cédula', accion: "event.stopPropagation();cedulaForm('c1')" });
    expect(accionDeAviso({ key: 'car:c1:cubiertas' })).toBeNull();
    // Un aviso que junta varios no tiene un solo dato que cargar.
    expect(accionDeAviso({ key: 'car:c1:vtv', grupo: [{}, {}] })).toBeNull();
  });
  it('papeles del auto: según lo que falta, la fecha o la copia', () => {
    const c = S.cars[0];
    expect(accionDePapel(c, { label: 'Seguro', estado: 'bad', detalle: 'sin vencimiento cargado' }).accion).toContain("'Vencimiento del seguro'");
    expect(accionDePapel(c, { label: 'Seguro', estado: 'warn', detalle: 'falta la póliza' })).toMatchObject({ texto: 'Subir' });
    expect(accionDePapel(c, { label: 'VTV', estado: 'ok', detalle: 'vence 01/01/2027' })).toBeNull();
    expect(accionDePapel(c, { label: 'Póliza apta para apps', estado: 'warn', detalle: 'sin confirmar' })).toBeNull();
  });
});
