// Al tocar un chofer se abre primero una vista para mirar (saldo, cuenta corriente y datos) y "Editar" lleva al formulario.
// Datos inventados. Los onclick se ejecutan con new Function, igual que en el navegador.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, ui, setSb } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { iso, today, money } from '../src/utils.js';
import { saldosCuenta } from '../src/calc.js';
import { closeModal, volverDeForm } from '../src/modal.js';
import { aplicarRuta, fichaActual } from '../src/rutas.js';
import { activarModoConsulta, desactivarModoConsulta } from '../src/consulta.js';
import { fichaChoferView } from '../src/forms/ficha-chofer.js';
import { cuentaCorrienteView } from '../src/forms/cuenta.js';
import { driverForm, saveDriver, setTabChofer } from '../src/forms/driver.js';
import { carForm } from '../src/forms/car.js';
import { listChoferes } from '../src/views/choferes.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

const hace = n => { const d = today(); d.setDate(d.getDate() - n); return iso(d); };
const limpio = s => s.replace(/\u00a0/g, ' ');
const modal = () => document.getElementById('modal');
const texto = () => limpio(modal().textContent);
const botones = () => [...modal().querySelectorAll('button')].map(b => b.textContent);
const boton = t => [...modal().querySelectorAll('button')].find(b => b.textContent === t);
const tocar = el => { if (!el) throw new Error('No está lo que hay que tocar'); return new Function('event', el.getAttribute('onclick')).call(el, { stopPropagation() {} }); };
const esVista = () => !document.getElementById('d_nombre') && texto().includes('Datos principales');
const esFormulario = () => Boolean(document.getElementById('d_nombre'));
const rol = r => { S.profilesEnabled = true; S.profile = { rol: r, activo: true }; };

let base;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="list"></div><div id="modal"></div><div id="modal2"></div>';
  localStorage.clear();
  vi.spyOn(history, 'back').mockImplementation(() => {});
  history.replaceState(null, '', '/choferes');
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u1', email: 'admin@ejemplo.com' };
  const datos = {
    cars: [{ id: 'a1', patente: 'AA111AA', tipo: 'alquiler', choferId: 'ana', inicio: hace(40), monto: 100000, historialChoferes: [] }],
    drivers: [
      { id: 'ana', nombre: 'Ana Prueba', tel: '+5491100000000', dni: '11222333', domicilio: 'Calle Falsa 123', licVenc: hace(5), notas: 'Nota <b>inventada</b>' },
      { id: 'viejo', nombre: 'Beto Viejo' }, // registro viejo, casi vacío
    ],
    payments: [{ id: 'p1', carId: 'a1', choferId: 'ana', fecha: hace(3), monto: 30000, tipo: 'alquiler', metodo: 'efectivo', nota: 'pagó una parte' }],
    multas: [{ id: 'm1', carId: 'a1', choferId: 'ana', fecha: hace(20), monto: 5000, estado: 'pendiente' }],
  };
  ['gastos', 'depositos', 'siniestros', 'mantenimientos', 'inspecciones', 'recordatorios', 'sanciones', 'encuestas', 'repuestos', 'proveedores'].forEach(c => { S[c] = []; });
  Object.assign(S, JSON.parse(JSON.stringify(datos)));
  tocarDatos();
  base = usarBaseFalsa(datos);
  Object.assign(ui, { tab: 'choferes', masView: '', desdeMas: 0, qDrivers: '', filtroChofer: '', tipoPersona: 'todos' });
  Object.assign(window, { render: () => {}, renderList: () => {}, fichaChoferView, driverForm, setTabChofer, cuentaCorrienteView, carForm, closeModal });
});
// Al cerrar una ficha, rutas.js espera 300 ms antes de anotar otra: se deja pasar ese rato.
afterEach(() => { closeModal(true); vi.advanceTimersByTime(400); vi.useRealTimers(); desactivarModoConsulta(); vi.restoreAllMocks(); setSb(null); S.user = null; S.profilesEnabled = false; S.profile = null; });

const abrirDesdeLista = () => { const l = document.getElementById('list'); l.innerHTML = listChoferes(); tocar([...l.querySelectorAll('.card.tap')].find(x => x.textContent.includes('Ana Prueba'))); };

describe('la vista para mirar', () => {
  it('desde la lista se abre la vista, sin campos para completar, con el saldo y los movimientos', () => {
    abrirDesdeLista();
    expect(esVista()).toBe(true);
    expect(modal().querySelectorAll('input, select, textarea')).toHaveLength(0);
    const s = saldosCuenta('ana');
    expect(s.alquiler).toBeGreaterThan(0);
    expect(texto()).toContain('Debe en pesos' + limpio(money(s.ars)));
    expect(texto()).toContain('Alquiler' + limpio(money(s.alquiler)));
    expect(texto()).toContain('Multas' + limpio(money(5000)));
    expect(texto()).toContain('Nota: pagó una parte');
    ['+5491100000000', '11222333', 'Calle Falsa 123', 'AA111AA', 'Vencido hace 5 d'].forEach(t => expect(texto()).toContain(t));
  });
  it('muestra el mismo saldo que la cuenta corriente', () => {
    fichaChoferView('ana');
    const saldo = () => limpio([...modal().querySelectorAll('.card')].find(c => c.textContent.startsWith('Debe en pesos')).textContent);
    const enFicha = saldo();
    tocar(boton('Ver la cuenta corriente completa'));
    expect(texto()).toContain('Cuenta corriente · Ana Prueba');
    expect(saldo()).toBe(enFicha);
  });
  it('un registro viejo sin los datos se abre igual y dice qué falta', () => {
    fichaChoferView('viejo');
    expect(texto()).toContain('Beto Viejo');
    expect(texto()).toContain('TeléfonoSin cargar');
    expect(texto()).toContain('Sin auto asignado');
    expect(texto()).toContain('Sin movimientos todavía.');
  });
  it('lo escrito por una persona no se interpreta como HTML', () => {
    fichaChoferView('ana');
    expect(texto()).toContain('Nota <b>inventada</b>');
  });
  it('mirar no guarda nada ni ofrece editar cobros', () => {
    const antes = JSON.stringify(base.filas('drivers'));
    fichaChoferView('ana');
    expect(JSON.stringify(base.filas('drivers'))).toBe(antes);
    expect(modal().innerHTML).not.toContain('editarCobroForm');
  });
  it('avisa si mandó algo desde el portal, y "Ver" abre la ficha completa', () => {
    fichaChoferView('ana');
    expect(texto()).not.toContain('Mandó algo desde el portal');
    S.drivers[0].comprobantesPortal = [{ id: 'x/1.jpg', fecha: hace(1) }]; tocarDatos();
    fichaChoferView('ana');
    expect(texto()).toContain('Mandó algo desde el portal');
    tocar(boton('Ver'));
    expect(esFormulario()).toBe(true);
  });
  it('un chofer que no existe no abre nada', () => {
    fichaChoferView('nadie');
    expect(modal().classList.contains('open')).toBe(false);
  });
});

describe('Editar', () => {
  it('abre el formulario de siempre, con sus pestañas, y guarda', async () => {
    fichaChoferView('ana');
    tocar(boton('Editar'));
    expect(esFormulario()).toBe(true);
    expect(modal().classList.contains('lectura')).toBe(false);
    expect(botones()).toEqual(expect.arrayContaining(['Datos', 'Financiación', 'Sanciones y multas', 'Historial', 'Guardar', 'Cancelar']));
    document.getElementById('d_dom').value = 'Otra Calle 456';
    await saveDriver('ana');
    expect(base.filas('drivers').find(d => d.id === 'ana').domicilio).toBe('Otra Calle 456');
  });
  it('el operador puede editar; el rol Solo lectura y el modo consulta no ven "Editar"', () => {
    rol('empleado'); fichaChoferView('ana');
    expect(botones()).toContain('Editar');
    rol('lectura'); fichaChoferView('ana');
    expect(botones()).not.toContain('Editar');
    expect(botones()).toContain('Ver ficha completa');
    S.profilesEnabled = false; S.profile = null; activarModoConsulta(1); fichaChoferView('ana');
    expect(botones()).not.toContain('Editar');
  });
  it('en modo consulta la ficha completa se ve, bloqueada', () => {
    activarModoConsulta(1); fichaChoferView('ana');
    tocar(boton('Ver ficha completa'));
    expect(modal().classList.contains('lectura')).toBe(true); // con esta clase no se ven Guardar ni las acciones
    ['d_nombre', 'd_notas', 'd_condIva', 'dc_dni', 'd_apto'].forEach(id => expect(document.getElementById(id).disabled, id).toBe(true));
    desactivarModoConsulta(); driverForm('ana');
    expect(modal().classList.contains('lectura')).toBe(false);
    expect(document.getElementById('d_nombre').disabled).toBe(false);
  });
});

describe('a dónde vuelve', () => {
  it('desde la cuenta corriente: a la vista si se miraba, a la edición si se editaba', () => {
    fichaChoferView('ana'); cuentaCorrienteView('ana'); tocar(boton('‹ Volver a la ficha'));
    expect(esVista()).toBe(true);
    driverForm('ana'); cuentaCorrienteView('ana'); tocar(boton('‹ Volver a la ficha'));
    expect(esFormulario()).toBe(true);
    expect(modal().querySelector('.tab.on').dataset.tab).toBe('financiacion');
  });
  it('al cancelar otro formulario: a la vista o a la edición, según de dónde se partió', () => {
    fichaChoferView('ana'); volverDeForm();
    expect(esVista()).toBe(true);
    driverForm('ana'); volverDeForm();
    expect(esFormulario()).toBe(true);
  });
  it('la dirección /choferes/<id> abre la vista', () => {
    history.replaceState(null, '', '/choferes/ana');
    aplicarRuta();
    expect(esVista()).toBe(true);
    expect(fichaActual()).toMatchObject({ tipo: 'chofer', id: 'ana' });
  });
  it('desde la ficha del auto se abre la vista, con sus botones a la vista', () => {
    carForm('a1');
    expect(modal().classList.contains('lectura')).toBe(true);
    tocar(modal().querySelector('.persona-nombre'));
    expect(esVista()).toBe(true);
    expect(modal().classList.contains('lectura')).toBe(false);
  });
});
