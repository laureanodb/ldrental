// Licencia de conducir: tema propio en "Para corregir" para los choferes activos sin foto o sin vencimiento, y aviso
// interno (que no frena) al asignarle un auto a alguien con la licencia vencida. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { paraCorregir } from '../src/para-corregir.js';
import { clavesDeAviso } from '../src/revision-diaria.js';
import { viewParaCorregir } from '../src/forms/para-corregir-ui.js';
import { completarDato, cerrarCompletarDato, guardarDatoFaltante, sePuedeCompletar } from '../src/forms/completar-dato.js';
import { avisoLicencia, avisarLicencia } from '../src/forms/aviso-licencia.js';
import { asignarChoferForm, guardarAsignacionChofer, asignarAutoForm, guardarAsignacionAuto } from '../src/forms/asignacion.js';
import { cerrarYAsignarForm } from '../src/forms/asignaciones-ui.js';
import { altaRapidaAutoForm } from '../src/forms/alta-rapida.js';
import { traspasoForm } from '../src/forms/traspaso.js';
import { reemplazoTemporalForm } from '../src/forms/reemplazo-temporal.js';
import { carForm } from '../src/forms/car.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

const HOY = '2026-12-23', FOTO = 'Foto de la licencia', VENCE = 'Vencimiento de la licencia';
const VENCIDA = 'La licencia de Vera Vencida venció el 22/12/2026';
const choferes = () => [
  { id: 'vera', nombre: 'Vera Vencida', licVenc: '2026-12-22' },
  { id: 'ok', nombre: 'Olga Enregla', licVenc: '2028-01-01' },
  { id: 'sin', nombre: 'Simón Sinfecha' },
];
const libre = o => ({ id: 'libre', patente: 'AA111AA', tipo: 'disponible', ...o });
const alquilado = o => ({ id: 'alq', patente: 'BB222BB', tipo: 'alquiler', choferId: 'ok', inicio: '2026-12-16', monto: 100000, ...o });
const poner = (cars, drivers = choferes()) => { S.cars = cars; S.drivers = drivers; tocarDatos(); };
const modal = () => document.getElementById('modal');
const caja = sel => document.getElementById(sel + '_licencia').textContent;
const elegir = (sel, id) => { const s = document.getElementById(sel); s.value = id; expect(s.getAttribute('onchange')).toContain('avisarLicencia(this)'); avisarLicencia(s); };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 23, 12));
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
  S.profilesEnabled = false; S.profile = null;
  ['payments', 'depositos', 'gastos', 'mantenimientos', 'multas', 'siniestros', 'inspecciones', 'recordatorios'].forEach(k => { S[k] = []; });
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
  window.render = () => {}; window.carForm = () => {}; window.driverForm = () => {};
  poner([]);
});
afterEach(() => { cerrarCompletarDato(); vi.useRealTimers(); setSb(null); S.profilesEnabled = false; S.profile = null; poner([], []); });

describe('Para corregir: licencia', () => {
  const lista = (...drivers) => { poner([], drivers); return paraCorregir({ drivers, hoy: HOY }); };
  const avisos = (...drivers) => lista(...drivers).filter(x => x.tipo === 'licencia');
  const conFoto = { docs: { lic: 'ruta/lic.jpg' } };

  it('dice cuál falta', () => {
    expect(avisos({ id: 'd', nombre: 'Dora' })[0]).toMatchObject({ id: 'd', driverId: 'd', titulo: 'Dora', nivel: 'revisar', datos: [FOTO, VENCE], detalle: 'Falta: ' + FOTO + ' · ' + VENCE });
    expect(avisos({ id: 'd', licVenc: '2028-01-01' })[0].datos).toEqual([FOTO]);
    expect(avisos({ id: 'd', ...conFoto })[0].datos).toEqual([VENCE]);
  });
  it('la foto vale en Documentación o en los archivos; vencida no es "falta"', () => {
    expect(avisos({ id: 'a', licVenc: '2020-01-01', ...conFoto }, { id: 'b', licVenc: '2028-01-01', files: [{ id: 'f', cat: 'lic' }] })).toEqual([]);
  });
  it('no cuenta inactivos ni prospectos', () => {
    expect(avisos({ id: 'a', inactivo: true }, { id: 'b', prospecto: true })).toEqual([]);
  });
  it('no se repite en Fichas incompletas, que sigue con lo demás', () => {
    const L = lista({ id: 'd', nombre: 'Dora' });
    expect(L.map(x => x.tipo)).toEqual(['licencia', 'fichas']);
    const { datos } = L[1];
    expect(datos).toEqual(expect.arrayContaining(['Teléfono', 'Tipo de licencia', 'DNI (copia)']));
    [FOTO, VENCE, 'Licencia (copia)'].forEach(n => expect(datos).not.toContain(n));
  });
  it('cargar uno de los dos no hace "nuevo" el aviso del otro', () => {
    const previas = clavesDeAviso(avisos({ id: 'd' })[0]);
    expect(previas).toHaveLength(2);
    clavesDeAviso(avisos({ id: 'd', licVenc: '2028-01-01' })[0]).forEach(k => expect(previas).toContain(k));
  });
  it('cada dato se carga desde ahí, y mirar no cambia nada', async () => {
    const base = usarBaseFalsa({ drivers: [{ id: 'd', nombre: 'Dora' }] });
    poner([], [{ id: 'd', nombre: 'Dora' }]);
    const antes = JSON.stringify(S.drivers), h = viewParaCorregir();
    expect(h).toContain('Choferes sin la foto o el vencimiento de la licencia');
    expect(h).toContain('Subir foto de la licencia'); expect(h).toContain('+ ' + VENCE);
    expect(JSON.stringify(S.drivers)).toBe(antes);
    [FOTO, VENCE].forEach(n => expect(sePuedeCompletar('driver', n)).toBe(true));
    completarDato('driver', 'd', FOTO);
    expect(document.querySelector('#modal2 input[type=file]').getAttribute('onchange')).toContain("'lic'");
    completarDato('driver', 'd', VENCE);
    document.getElementById('cd_v').value = '2029-03-04';
    await guardarDatoFaltante();
    expect(S.drivers[0].licVenc).toBe('2029-03-04');
    expect(base.filas('drivers')[0]).toMatchObject({ licVenc: '2029-03-04' });
  });
  it('en solo lectura se ve qué falta, sin botones para cargarlo', () => {
    poner([], [{ id: 'd', nombre: 'Dora' }]);
    S.profilesEnabled = true; S.profile = { rol: 'lectura', activo: true };
    const h = viewParaCorregir();
    expect(h).toContain(FOTO); expect(h).not.toContain('completarDato(');
  });
});

describe('avisoLicencia', () => {
  const de = licVenc => avisoLicencia({ nombre: 'Dora', licVenc }, HOY);
  it('vencida es desde el día siguiente', () => {
    expect(de('2026-12-22')).toMatchObject({ vencida: true });
    expect(de('2026-12-22').texto).toContain('venció el 22/12/2026');
    expect(de('2026-12-23')).toBeNull(); expect(de('2027-01-05')).toBeNull();
  });
  it('vencida hace muchos años también avisa', () => { expect(de('2019-05-01').vencida).toBe(true); });
  it('sin fecha avisa suave; sin chofer, nada', () => {
    [undefined, ''].forEach(f => expect(de(f)).toMatchObject({ vencida: false }));
    expect(avisoLicencia(undefined, HOY)).toBeNull();
  });
});

describe('el aviso en cada camino de asignación', () => {
  it.each([
    ['Asignar chofer', () => { poner([libre()]); asignarChoferForm('libre'); }, 'ac_chofer'],
    ['Finalizar contrato y asignar otro', () => { poner([alquilado()]); cerrarYAsignarForm('alq'); }, 'cya_chofer'],
    ['Alta rápida de auto', () => { poner([]); altaRapidaAutoForm(); }, 'nr_chofer'],
    ['Traspaso', () => { poner([alquilado()]); traspasoForm('alq'); }, 'tr_entrante'],
    ['Ficha del auto', () => { poner([libre()]); carForm('libre'); }, 'c_chofer'],
  ])('%s: sale al elegir y se va al cambiar', (_n, abrir, sel) => {
    abrir();
    expect(caja(sel)).toBe('');
    elegir(sel, 'vera'); expect(caja(sel)).toContain(VENCIDA);
    elegir(sel, 'sin'); expect(caja(sel)).toContain('Falta cargar cuándo vence');
    elegir(sel, ''); expect(caja(sel)).toBe('');
  });
  it('un chofer en regla no muestra nada', () => {
    poner([libre()]); asignarChoferForm('libre'); elegir('ac_chofer', 'ok');
    expect(caja('ac_chofer')).toBe('');
  });
  it('desde la ficha del chofer y en el reemplazo temporal ya sale al abrir', () => {
    poner([libre()]); asignarAutoForm('vera');
    expect(modal().textContent).toContain(VENCIDA);
    asignarAutoForm('ok'); expect(modal().textContent).not.toContain('venció');
    poner([libre(), alquilado({ id: 'taller', tipo: 'taller', choferId: 'vera' })]); reemplazoTemporalForm('taller');
    expect(modal().textContent).toContain(VENCIDA);
  });
  it('el nombre se escapa', () => {
    poner([libre()], [{ id: 'x', nombre: '<img src=x>', licVenc: '2020-01-01' }]); asignarAutoForm('x');
    expect(modal().querySelector('img')).toBeNull();
  });
});

describe('no frena la asignación ni cambia lo que se guarda', () => {
  const asignar = {
    'Asignar chofer': async id => { asignarChoferForm('libre'); elegir('ac_chofer', id); document.getElementById('ac_monto').value = '300000'; await guardarAsignacionChofer('libre'); },
    'Asignar auto': async id => { asignarAutoForm(id); document.getElementById('aa_auto').value = 'libre'; document.getElementById('aa_monto').value = '300000'; await guardarAsignacionAuto(id); },
  };
  it.each(Object.entries(asignar))('%s', async (_n, hacer) => {
    const guardado = async id => {
      usarBaseFalsa({ cars: [libre()], drivers: choferes() }); poner([libre()]);
      await hacer(id);
      const { choferId, tipo, monto, inicio } = S.cars[0];
      expect(S.drivers.find(d => d.id === id).licVenc).toBe(choferes().find(d => d.id === id).licVenc);
      expect(Object.keys(S.cars[0]).some(k => /lic/i.test(k))).toBe(false);
      return { choferId, tipo, monto, inicio };
    };
    expect(await guardado('vera')).toEqual({ choferId: 'vera', tipo: 'alquiler', monto: 300000, inicio: HOY });
    expect(await guardado('ok')).toEqual({ choferId: 'ok', tipo: 'alquiler', monto: 300000, inicio: HOY });
  });
});
