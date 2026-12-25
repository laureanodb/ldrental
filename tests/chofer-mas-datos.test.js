// Ficha del chofer: "Más datos" junta los datos adicionales, el contacto de emergencia y los otros teléfonos.
// Cerrado si no hay nada guardado, abierto si hay algo, y guardar lee lo mismo de las dos formas. Datos inventados.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { load } from '../src/data.js';
import { setQueue } from '../src/offline.js';
import { settings } from '../src/settings.js';
import { recordarGrupo } from '../src/forms/grupos.js';
import { driverForm, saveDriver, addTelRow } from '../src/forms/driver.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

const IDS = ['d_referidoPorId', 'd_referidoPor', 'd_canalOrigen', 'd_canalOrigenOtro', 'd_nac', 'd_rating', 'd_ingreso', 'd_nacionalidad', 'd_estadoCivil',
  'd_refNombre', 'd_refTel', 'd_estudios', 'd_otrosIngresos', 'd_ocupacion', 'd_experiencia', 'd_emerg_nombre', 'd_emerg_tel', 'd_tels'];
const COMPLETO = {
  referidoPorId: 'd2', referidoPor: 'Un vecino', canalOrigen: 'otro', canalOrigenOtro: 'Cartel', fechaNacimiento: '1990-05-04', rating: 'bueno', fechaIngreso: '2025-03-01',
  nacionalidad: 'Argentina', estadoCivil: 'Casado', referenciaNombre: 'Rita Prueba', referenciaTel: '+5491155550102', nivelEstudios: 'Secundario',
  otrosIngresos: 'Ninguno', ocupacionAnterior: 'Remisero', experienciaChofer: '2 años',
  contactoEmergencia: { nombre: 'Leo Prueba', tel: '+5491155550103' }, otrosTelefonos: [{ etiqueta: 'Taller', tel: '+5491155550104' }],
};
const VACIO = { id: 'd1', nombre: 'Ana Prueba', tel: '+5491155550101', docs: {} };
const el = id => document.getElementById(id);
const mas = () => el('d_mas');
const conChofer = extra => { S.drivers = [Object.assign({}, VACIO, extra), { id: 'd2', nombre: 'Beto Prueba', docs: {} }]; tocarDatos(); driverForm('d1'); };
let base;
const guardado = () => base.filas('drivers').find(x => x.id === 'd1');

beforeEach(async () => {
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div><div id="toast"></div>';
  localStorage.clear(); setQueue([]);
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u1', email: 'operador@ejemplo.com' };
  ['cars', 'payments', 'multas', 'gastos', 'depositos', 'siniestros', 'mantenimientos', 'inspecciones', 'recordatorios', 'sanciones', 'encuestas', 'repuestos', 'proveedores'].forEach(c => { S[c] = []; });
  base = usarBaseFalsa({ drivers: [VACIO, { id: 'd2', nombre: 'Beto Prueba', docs: {} }] });
  settings.mesesCerrados = []; settings.papelera = [];
  window.render = () => {};
  await load('drivers'); tocarDatos();
});
afterEach(() => { S.user = null; S.drivers = []; S.cars = []; setQueue([]); tocarDatos(); });

describe('"Más datos" en la ficha del chofer', () => {
  it('es un solo plegado, con todos los campos adentro y una sola vez, esté cerrado o abierto', () => {
    for (const extra of [{}, COMPLETO]) {
      conChofer(extra);
      expect(mas().querySelector('summary b').textContent).toBe('Más datos');
      expect(mas().querySelectorAll('details')).toHaveLength(0);
      IDS.forEach(id => {
        expect(document.querySelectorAll('#' + id), id).toHaveLength(1);
        expect(mas().contains(el(id)), id).toBe(true);
      });
    }
  });
  it('lo demás de la ficha queda afuera y "Papeles y onboarding" sigue aparte', () => {
    conChofer({});
    ['d_nombre', 'd_dni', 'd_lic', 'd_tipoLicencia', 'd_cuit', 'd_condIva', 'd_antecedentesVenc', 'd_tel', 'd_dom', 'd_domMaps', 'd_notas', 'files', 'dc_lic'].forEach(id => {
      expect(el(id), id).not.toBeNull();
      expect(mas().contains(el(id)), id).toBe(false);
    });
    expect(document.querySelector('details[data-grupo="chofer:papeles"]')).not.toBeNull();
  });
  it('cerrado si no hay nada cargado, también con los vacíos que deja guardar y en una persona nueva', () => {
    conChofer({});
    expect(mas().open).toBe(false);
    conChofer({ referidoPorId: '', canalOrigen: '', rating: '', fechaIngreso: '', nacionalidad: ' ', contactoEmergencia: { nombre: '', tel: '' }, otrosTelefonos: [] });
    expect(mas().open).toBe(false);
    driverForm();
    expect(mas().open).toBe(false);
  });
  it('abierto con cualquiera de los datos guardado', () => {
    Object.keys(COMPLETO).filter(k => k !== 'canalOrigenOtro').forEach(k => { conChofer({ [k]: COMPLETO[k] }); expect(mas().open, k).toBe(true); });
    conChofer({ contactoEmergencia: { tel: '+5491155550103' } });
    expect(mas().open).toBe(true);
  });
  it('la fecha de ingreso que se completa sola no cuenta como cargada', () => {
    S.cars = [{ id: 'c1', patente: 'AB123CD', tipo: 'alquiler', choferId: 'd1', inicio: '2026-02-03', historialChoferes: [] }];
    conChofer({});
    expect(el('d_ingreso').value).toBe('2026-02-03');
    expect(mas().open).toBe(false);
  });
  it('abrirlo o cerrarlo en un chofer no cambia cómo aparece en otro', () => {
    conChofer(COMPLETO); recordarGrupo(mas());
    conChofer({});
    expect(mas().open).toBe(false);
    recordarGrupo(mas());
    conChofer(COMPLETO);
    expect(mas().open).toBe(true);
  });
  it('guardar deja los mismos valores, esté abierto o cerrado', async () => {
    for (const abierto of [true, false]) {
      conChofer(COMPLETO); mas().open = abierto;
      // happy-dom no respeta el "selected" de la tercera opción en adelante; un navegador, sí.
      mas().querySelectorAll('select').forEach(s => { const o = s.querySelector('option[selected]'); if (o) s.value = o.getAttribute('value'); });
      await saveDriver('d1');
      expect(guardado()).toMatchObject(COMPLETO);
    }
  });
  it('lo que se escribe y después se pliega también se guarda, y al volver aparece abierto', async () => {
    driverForm('d1');
    mas().open = true;
    el('d_emerg_nombre').value = 'Leo Prueba'; addTelRow();
    document.querySelector('.d-tel-etq').value = 'Taller'; document.querySelector('.d-tel-num').value = '+5491155550104';
    mas().open = false;
    await saveDriver('d1');
    expect(guardado()).toMatchObject({ contactoEmergencia: { nombre: 'Leo Prueba' }, otrosTelefonos: COMPLETO.otrosTelefonos });
    driverForm('d1');
    expect(mas().open).toBe(true);
  });
});
