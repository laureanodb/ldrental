// Registro de km recorridos por auto, con datos inventados: cuentas, mantenimiento, flota por semana y pantallas.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { estadoPlanItem } from '../src/calc.js';
import { carForm } from '../src/forms/car.js';
import { viewMantenimiento } from '../src/views/mantenimiento.js';
import { kmFlotaPorSemana, kmFlotaView } from '../src/forms/reportes-extra.js';
import { anularKmRecorrido, detalleServiceKm, guardarKmRecorrido, guardarKmSemana, kmRecorridoForm, kmSemanaForm, seccionKmRecorridos } from '../src/forms/km-recorridos.js';
import { viewMas } from '../src/views/mas.js';
import { avisosDeFila, errorDeFila, kmEntre, kmPorChofer, kmPorMes, kmPorSemana, promedioDiario, serviceKm, superpuestas } from '../supabase/functions/_shared/km-recorridos.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';
import { cargarFuncion, whatsapp } from './helpers/funciones.js';

const HOY = '2026-12-24'; // jueves
const fila = (desde, hasta, km, o = {}) => ({ id: desde + '_' + hasta, desde, hasta, km, fuente: 'GPS SmakeTracker', cargadoPor: 'a@ejemplo.com', cargadoEl: HOY, ...o });
const auto = (kmRecorridos, o = {}) => ({ id: 'c1', patente: 'AA111AA', tipo: 'disponible', kmRecorridos, ...o });
const redondo = L => L.map(x => [x.clave, Math.round(x.km * 100) / 100]);

describe('reparto por semana y por mes', () => {
  it('una fila que cruza dos semanas se reparte según los días', () => {
    // Del viernes 11 al martes 15: 3 días en una semana y 2 en la otra.
    expect(redondo(kmPorSemana(auto([fila('2026-12-11', '2026-12-15', 1000)])))).toEqual([['2026-12-14', 400], ['2026-12-07', 600]]);
  });
  it('una fila que cruza dos meses y el año también, y no se pierde ningún km', () => {
    const c = auto([fila('2026-11-28', '2026-12-07', 1000), fila('2026-12-31', '2027-01-03', 400)]);
    expect(redondo(kmPorMes(c))).toEqual([['2027-01', 300], ['2026-12', 800], ['2026-11', 300]]);
    expect(kmPorSemana(c).reduce((a, x) => a + x.km, 0)).toBeCloseTo(1400);
  });
  it('las anuladas y las rotas no cuentan; un auto viejo sin el campo no falla', () => {
    const c = auto([fila('2026-12-07', '2026-12-13', 700), fila('2026-12-07', '2026-12-13', 900, { id: 'x', anulada: true }), { id: 'rota' }, fila('2026-12-10', '2026-12-01', 5, { id: 'z' })]);
    expect(redondo(kmPorSemana(c))).toEqual([['2026-12-07', 700]]);
    expect(kmPorMes({ id: 'c9' })).toEqual([]);
    expect(promedioDiario({ id: 'c9' }, HOY)).toEqual({ ultimos30: null, inicio: null });
  });
});

describe('promedio diario', () => {
  it('últimos 30 días y desde el inicio, sobre los días que tienen km cargados', () => {
    // La ventana de 30 días arranca el 25/11: de la primera fila entran 6 de sus 10 días.
    const p = promedioDiario(auto([fila('2026-11-21', '2026-11-30', 1000), fila('2026-12-14', '2026-12-20', 1400)]), HOY);
    expect(p.ultimos30).toMatchObject({ km: 2000, dias: 13 });
    expect(p.ultimos30.promedio).toBeCloseTo(2000 / 13);
    expect(p.inicio).toMatchObject({ km: 2400, dias: 17, desde: '2026-11-21' });
  });
  it('sin cargas recientes no hay promedio de 30 días, y un día cargado dos veces cuenta una', () => {
    expect(promedioDiario(auto([fila('2026-09-01', '2026-09-10', 1000)]), HOY)).toMatchObject({ ultimos30: null, inicio: { promedio: 100 } });
    expect(promedioDiario(auto([fila('2026-12-01', '2026-12-10', 500), fila('2026-12-06', '2026-12-10', 500)]), HOY).ultimos30).toMatchObject({ dias: 10, promedio: 100 });
  });
});

describe('validaciones', () => {
  const c = auto([fila('2026-12-07', '2026-12-13', 700), fila('2026-12-14', '2026-12-20', 700, { anulada: true })]);
  it('errores que no dejan guardar', () => {
    expect(errorDeFila({ desde: '2026-12-07', hasta: '2026-12-07', km: 1 })).toBe('');
    expect(errorDeFila({ desde: '2026-12-08', hasta: '2026-12-07', km: 1 })).toContain('no puede ser anterior');
    expect(errorDeFila({ desde: '', hasta: '2026-12-07', km: 1 })).toContain('fechas');
    for (const km of [0, -5, NaN]) expect(errorDeFila({ desde: '2026-12-07', hasta: '2026-12-07', km })).toContain('mayor que cero');
  });
  it('superposición: alcanza un día en común; no cuentan las vecinas, las anuladas ni ella misma', () => {
    expect(superpuestas(c, { desde: '2026-12-13', hasta: '2026-12-15' })).toHaveLength(1);
    expect(superpuestas(c, { desde: '2026-12-14', hasta: '2026-12-20' })).toHaveLength(0);
    expect(superpuestas(c, c.kmRecorridos[0])).toHaveLength(0);
    expect(avisosDeFila(c, { desde: '2026-12-10', hasta: '2026-12-16', km: 700 }, HOY)[0]).toContain('se superpone con 07/12/2026 al 13/12/2026');
  });
  it('avisa con más de 1.000 km por día, no con 1.000 justos', () => {
    expect(avisosDeFila(c, { desde: '2026-12-21', hasta: '2026-12-22', km: 2000 }, HOY)).toEqual([]);
    expect(avisosDeFila(c, { desde: '2026-12-21', hasta: '2026-12-22', km: 2002 }, HOY)[0]).toContain('1.001 km por día');
  });
});

describe('km desde el último service', () => {
  const plan = (o = {}) => ({ item: 'aceite', label: 'Aceite', intervaloKm: 10000, ultimoKm: 0, ultimaFecha: '2026-12-01', ...o });
  it('sin odómetro: suma el registro desde la fecha del service y estima la fecha', () => {
    // La primera fila empieza antes del service: solo entran los días 1 a 5 de diciembre.
    const c = auto([fila('2026-11-26', '2026-12-05', 2000), fila('2026-12-06', '2026-12-24', 3800)]);
    const k = serviceKm(c, plan(), HOY);
    expect(k).toMatchObject({ fuente: 'registro', recorridos: 4800, restanteKm: 5200, porOdometro: null, difieren: false, diasSinCargar: 0 });
    expect(k.fechaEstimada).toBe('2027-01-19'); // 5.200 km a 200 por día: 26 días
  });
  it('avisa si faltan días sin cargar', () => {
    const k = serviceKm(auto([fila('2026-12-15', '2026-12-24', 1000)]), plan(), HOY);
    expect(k.diasSinCargar).toBe(14);
    expect(detalleServiceKm(k, '2026-12-01')).toContain('14 días sin km cargados');
  });
  it('con odómetro: manda el odómetro, más lo registrado después de su última lectura', () => {
    const c = auto([fila('2026-12-01', '2026-12-10', 2000), fila('2026-12-11', '2026-12-20', 1000)], { km: 52000, kmHistorial: [{ fecha: '2026-12-01', km: 50000 }, { fecha: '2026-12-10', km: 52000 }] });
    expect(serviceKm(c, plan({ ultimoKm: 50000 }), HOY)).toMatchObject({ fuente: 'odometro+registro', recorridos: 3000, restanteKm: 7000, porOdometro: 3000, porRegistro: 3000, difieren: false });
  });
  it('si difieren mucho muestra las dos; si es poco, no', () => {
    const con = km => serviceKm(auto([fila('2026-12-01', '2026-12-20', km)], { km: 54000, kmHistorial: [{ fecha: '2026-12-20', km: 54000 }] }), plan({ ultimoKm: 50000 }), HOY);
    expect(con(3700).difieren).toBe(false);
    const k = con(2500);
    expect(k).toMatchObject({ difieren: true, recorridos: 4000, porOdometro: 4000, porRegistro: 2500 });
    expect(detalleServiceKm(k, '2026-12-01')).toContain('4.000 km por odómetro y 2.500 km por registro');
  });
  it('la única lectura es la del service: no toma 0 km, usa el registro', () => {
    const c = auto([fila('2026-12-01', '2026-12-20', 3000)], { km: 50000, kmHistorial: [{ fecha: '2026-12-01', km: 50000 }] });
    expect(serviceKm(c, plan({ ultimoKm: 50000 }), HOY)).toMatchObject({ fuente: 'registro', recorridos: 3000 });
  });
  it('sin registro, la cuenta es la de siempre', () => {
    expect(serviceKm({ km: 57000 }, plan({ ultimoKm: 50000 }), HOY)).toMatchObject({ fuente: 'odometro', restanteKm: 3000, porRegistro: null, fechaEstimada: '' });
    // Filas anteriores al service: tampoco la cambian.
    expect(serviceKm(auto([fila('2026-10-01', '2026-10-31', 9000)], { km: 80000 }), plan(), HOY).restanteKm).toBe(-70000);
    expect(serviceKm({ km: 1 }, plan({ intervaloKm: null }), HOY)).toBe(null);
  });
  it('sin datos de los últimos 30 días no inventa una fecha', () => {
    expect(serviceKm(auto([fila('2026-10-01', '2026-10-31', 3100)]), plan({ ultimaFecha: '2026-10-01' }), HOY)).toMatchObject({ restanteKm: 6900, fechaEstimada: '', diasEstimados: null });
  });
});

describe('en la app', () => {
  let base;
  const PLAN = { item: 'aceite', label: 'Aceite', intervaloKm: 10000, ultimoKm: 0, ultimaFecha: '2026-12-01' };
  const poner = (id, v) => { document.getElementById(id).value = v; };
  const guardado = id => base.filas('cars').find(c => c.id === id).kmRecorridos;
  const modal = () => document.getElementById('modal').textContent;
  const cargar = cars => { S.cars = cars; tocarDatos(); base = usarBaseFalsa({ cars }); };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 24, 12) });
    vi.spyOn(history, 'back').mockImplementation(() => {});
    document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div><div id="toast"></div>';
    localStorage.clear();
    Object.assign(S, { payments: [], depositos: [], gastos: [], mantenimientos: [{ id: 'm1', carId: 'c1', item: 'aceite', fecha: '2026-12-01' }], multas: [], siniestros: [], proveedores: [], repuestos: [], pendientes: {}, drivers: [{ id: 'd1', nombre: 'Ana Inventada' }, { id: 'd2', nombre: 'Beto Inventado' }] });
    S.profilesEnabled = false; S.profile = null; S.user = { id: 'u1', email: 'admin@ejemplo.com' };
    Object.assign(window, { render: () => {}, carForm: () => {}, setTabAuto: () => {} });
    cargar([auto(undefined), { id: 'c2', patente: 'BB222BB', tipo: 'disponible' }, { id: 'c3', patente: 'CC333CC', tipo: 'disponible', vendido: true }]);
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); setSb(null); S.user = null; S.profilesEnabled = false; S.profile = null; });

  it('agregar, editar y anular: queda quién y cuándo, y nada se borra ni toca el odómetro', async () => {
    kmRecorridoForm('c1');
    expect(document.getElementById('kr_desde').value).toBe('2026-12-14'); // la semana pasada, de lunes a domingo
    expect(document.getElementById('kr_fuente').value).toBe('GPS SmakeTracker');
    poner('kr_km', '1.400'); await guardarKmRecorrido('c1', '');
    const [f] = guardado('c1');
    expect(f).toMatchObject({ desde: '2026-12-14', hasta: '2026-12-20', km: 1400, fuente: 'GPS SmakeTracker', cargadoPor: 'admin@ejemplo.com', cargadoEl: HOY });
    kmRecorridoForm('c1', f.id); poner('kr_km', '1500'); poner('kr_fuente', 'manual'); await guardarKmRecorrido('c1', f.id);
    expect(guardado('c1')).toEqual([{ ...f, km: 1500, fuente: 'manual', editadoPor: 'admin@ejemplo.com', editadoEl: HOY }]);
    await anularKmRecorrido('c1', f.id);
    expect(guardado('c1')[0]).toMatchObject({ id: f.id, km: 1500, anulada: true, anuladaPor: 'admin@ejemplo.com' });
    expect(kmEntre(S.cars[0], '2026-12-14', '2026-12-20')).toBe(0);
    expect(base.filas('cars').find(c => c.id === 'c1')).not.toHaveProperty('km');
    const html = seccionKmRecorridos(S.cars[0]);
    expect(html).toContain('14/12/2026 al 20/12/2026');
    expect(html).toContain('<s>');
  });
  it('lo que se superpone avisa y se guarda recién al confirmar; si cambia un dato, avisa de nuevo', async () => {
    cargar([auto([fila('2026-12-14', '2026-12-20', 700)])]);
    kmRecorridoForm('c1'); poner('kr_km', '300');
    await guardarKmRecorrido('c1', '');
    expect(guardado('c1')).toHaveLength(1);
    expect(modal()).toContain('se superpone con 14/12/2026 al 20/12/2026');
    poner('kr_km', '350'); await guardarKmRecorrido('c1', '');
    expect(guardado('c1')).toHaveLength(1);
    await guardarKmRecorrido('c1', '');
    expect(guardado('c1').map(r => r.km)).toEqual([700, 350]);
  });
  it('un doble toque no carga la fila dos veces', async () => {
    kmRecorridoForm('c1'); poner('kr_km', '300');
    await Promise.all([guardarKmRecorrido('c1', ''), guardarKmRecorrido('c1', '')]);
    expect(guardado('c1')).toHaveLength(1);
  });
  it('carga semanal: solo los autos con km, sin los vendidos', async () => {
    kmSemanaForm();
    expect(document.getElementById('ks_c3')).toBe(null);
    poner('ks_c1', '900'); await guardarKmSemana();
    expect(guardado('c1')[0]).toMatchObject({ desde: '2026-12-14', hasta: '2026-12-20', km: 900, fuente: 'GPS SmakeTracker' });
    expect(guardado('c2')).toBe(undefined);
    kmSemanaForm();
    expect(document.getElementById('ksya_c1').textContent).toContain('Ya tiene 900 km');
  });
  it('carga semanal: si falla no se cierra ni pierde lo escrito, y un km inválido no guarda ningún auto', async () => {
    kmSemanaForm(); poner('ks_c1', '900'); poner('ks_c2', '0');
    await guardarKmSemana();
    expect(guardado('c1')).toBe(undefined);
    poner('ks_c2', '800'); base.fallar('cars', 'sin permiso'); await guardarKmSemana();
    expect(document.getElementById('ks_c1').value).toBe('900');
    base.arreglar('cars'); await guardarKmSemana();
    expect([guardado('c1').length, guardado('c2').length]).toEqual([1, 1]);
  });
  it('permisos: administrador y operador cargan; solo lectura mira', async () => {
    cargar([auto([fila('2026-12-14', '2026-12-20', 700)])]);
    S.profilesEnabled = true;
    S.profile = { rol: 'empleado', activo: true };
    expect(seccionKmRecorridos(S.cars[0])).toContain('+ Agregar km recorridos');
    expect(viewMas()).toContain('kmSemanaForm()');
    S.profile = { rol: 'lectura', activo: true };
    const html = seccionKmRecorridos(S.cars[0]);
    expect(html).toContain('700 km');
    expect(html).not.toContain('kmRecorridoForm');
    expect(html).not.toContain('anularKmRecorrido');
    expect(viewMas()).not.toContain('kmSemanaForm()');
    await anularKmRecorrido('c1', S.cars[0].kmRecorridos[0].id);
    expect(guardado('c1')[0].anulada).toBe(undefined);
  });
  it('toca pronto: por km o porque la fecha estimada cae dentro de 15 días', () => {
    const cls = km => { cargar([auto([fila('2026-12-01', '2026-12-24', km)], { mantenimientoPlan: [PLAN] })]); return estadoPlanItem(S.cars[0], PLAN); };
    expect(cls(2400).cls).toBe('ok');
    expect(cls(9100)).toMatchObject({ cls: 'warn', restanteKm: 900 });
    expect(cls(7200)).toMatchObject({ cls: 'warn', restanteKm: 2800 }); // a 300 por día, en 10 días
    expect(cls(10000).cls).toBe('bad');
  });
  it('la ficha y Mantenimiento muestran cuánto falta, la fecha y de dónde sale; abrirlas no guarda nada', () => {
    cargar([auto([fila('2026-12-01', '2026-12-24', 7200)], { mantenimientoPlan: [PLAN] })]);
    carForm('c1');
    expect(modal()).toContain('Toca pronto: 2.800 km');
    expect(modal()).toContain('7.200 km desde el service del 01/12/2026 (registro de km) · faltan 2.800 km · tocaría cerca del 03/01/2027 (a 300 km por día)');
    expect(modal()).toContain('Total por semana');
    expect(viewMantenimiento()).toContain('tocaría cerca del 03/01/2027');
    expect(base.pedidos().filter(p => p.op !== 'select')).toEqual([]);
  });

  describe('Km de la flota por semana', () => {
    // Las semanas del reporte terminan hoy: la última va del 18 al 24 y la anterior del 11 al 17.
    const H = [{ fecha: '2026-12-03', km: 10000 }, { fecha: '2026-12-24', km: 12100 }]; // 100 por día
    it('sin registro sigue con el odómetro', () => {
      cargar([auto(undefined, { kmHistorial: H })]);
      const L = kmFlotaPorSemana(4);
      expect(L.map(x => Math.round(x.km))).toEqual([0, 700, 700, 700]);
      expect(L[3]).toMatchObject({ desde: '2026-12-18', autosRegistro: 0, autosOdometro: 1 });
    });
    it('con filas en esa semana usa el registro, y solo en esa semana y ese auto', () => {
      cargar([auto([fila('2026-12-11', '2026-12-17', 1050)], { kmHistorial: H }), { id: 'c2', patente: 'BB222BB', kmHistorial: H }]);
      const L = kmFlotaPorSemana(4);
      expect(L.map(x => Math.round(x.km))).toEqual([0, 1400, 1750, 1400]);
      expect(L[2]).toMatchObject({ autosRegistro: 1, autosOdometro: 1 });
      kmFlotaView();
      expect(modal()).toContain('registro: 1 auto · odómetro: 1 auto');
    });
    it('una fila anulada no reemplaza al odómetro', () => {
      cargar([auto([fila('2026-12-11', '2026-12-17', 1050, { anulada: true })], { kmHistorial: H })]);
      expect(kmFlotaPorSemana(4)[2]).toMatchObject({ autosRegistro: 0, autosOdometro: 1 });
    });
  });

  it('km por chofer: reparte por los días que lo tuvo cada uno', () => {
    const c = auto([fila('2026-12-01', '2026-12-10', 1000)], { tipo: 'alquiler', choferId: 'd2', inicio: '2026-12-05', historialChoferes: [
      { id: 't1', choferId: 'd1', desde: '2026-12-02', hasta: '2026-12-04' }, { id: 't2', choferId: 'd2', desde: '2026-12-05', hasta: null }] });
    const r = kmPorChofer([c], '2026-12-01', '2026-12-31');
    expect([r[''], r.d1, r.d2].map(Math.round)).toEqual([100, 300, 600]);
  });
});

describe('el bot hace la misma cuenta', () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  it('"service" cuenta el registro aunque no haya odómetro', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(HOY + 'T15:00:00Z'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const db = { cars: [auto([fila('2026-12-01', '2026-12-24', 9400)], { patente: 'AB123CD', mantenimientoPlan: [{ item: 'aceite', label: 'Aceite', intervaloKm: 10000, ultimoKm: 0, ultimaFecha: '2026-12-01' }] })], drivers: [], payments: [], gastos: [] };
    const f = cargarFuncion('whatsapp-webhook', db);
    await whatsapp(f, { texto: 'service AB123CD' });
    expect(f.mensajes.join(' ')).toContain('Aceite: en 600 km');
  });
});
