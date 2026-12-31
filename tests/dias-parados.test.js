// Días parado: motivo sugerido o elegido a mano, y el informe por mes. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { usarBaseFalsa } from './helpers/base-falsa.js';
import { S, ui, setSb } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { getQueue, setQueue } from '../src/offline.js';
import { activarModoConsulta, desactivarModoConsulta } from '../src/consulta.js';
import { viewReportes } from '../src/views/reportes.js';
import { autosParadosView, guardarMotivoParada, motivoParadaForm, quitarMotivoParada } from '../src/forms/autos-parados.js';
import { diasParadosView } from '../src/forms/dias-parados.js';
import { autoConMotivo, autoSinMotivo, lineaDeTiempo, mesDeAuto, mesDeFlota, mesesConDatos, motivoParada } from '../src/paradas.js';

const HOY = '2026-12-20', MES = '2026-12';
const VACIO = ['cars', 'drivers', 'payments', 'gastos', 'proveedores', 'sanciones', 'prospectos', 'inspecciones', 'mantenimientos', 'multas', 'depositos', 'siniestros', 'gastosrecurrentes', 'recordatorios', 'encuestas', 'repuestos'];
const el = id => document.getElementById(id);
const modal = () => el('modal');
let base;

const tramo = (id, desde, hasta, o) => ({ id, choferId: 'd1', desde, hasta: hasta || null, estado: hasta ? 'cerrada' : 'activa', ...o });
const auto = o => ({ id: 'c1', patente: 'AA111AA', tipo: 'disponible', fechaCompra: '2025-01-10', ...o });
// Trabajó hasta el 5/12 y desde ahí está libre.
const libre = o => auto({ disponibleDesde: '2026-12-05', valorSemanal: 70000, historialChoferes: [tramo('h1', '2025-01-15', '2026-12-05')], ...o });
const alquilado = (desde, o) => auto({ tipo: 'alquiler', choferId: 'd1', inicio: desde, monto: 70000, historialChoferes: [tramo('h9', desde)], ...o });
function cargar({ cars = [], ...resto }) {
  const datos = { cars, drivers: [{ id: 'd1', nombre: 'Ana Prueba' }], ...resto };
  base = usarBaseFalsa(datos);
  VACIO.forEach(k => { S[k] = []; });
  Object.entries(datos).forEach(([k, L]) => { S[k] = structuredClone(L); }); tocarDatos();
}
const motivo = (c, d) => motivoParada(lineaDeTiempo(c), d);
const sugerido = (c, resto) => { cargar({ cars: [c], ...resto }); const m = motivo(c); expect(m.manual).toBe(false); return m.motivo; };
const guardado = (id = 'c1') => base.filas('cars').find(x => x.id === id);
const rol = r => { S.profilesEnabled = true; S.profile = { rol: r, activo: true }; S.user = { id: 'u1', email: r + '@prueba.test' }; };
const dias = r => [r.trabajados, r.parados, r.sinDatos];
const porMotivo = r => Object.fromEntries(Object.entries(r.motivos).map(([k, m]) => [k, m.dias]));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 20, 12));
  localStorage.clear(); setQueue([]); desactivarModoConsulta();
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div><div id="toast"></div>';
  S.profilesEnabled = false; S.profile = null; S.user = null; ui.tab = 'panel'; ui.masView = '';
  window.scrollTo = () => {};
});
afterEach(() => { vi.restoreAllMocks(); setQueue([]); desactivarModoConsulta(); setSb(null); S.profilesEnabled = false; S.profile = null; S.user = null; vi.useRealTimers(); });

describe('el motivo sugerido', () => {
  const choque = o => ({ id: 's1', carId: 'c1', tipo: 'choque', fecha: '2026-12-04', estado: 'abierto', ...o });
  it('sin chofer, taller, choque, papeles y otro', () => {
    expect(sugerido(libre())).toBe('sin_chofer');
    expect(sugerido(libre({ tipo: 'taller', historialTaller: [{ desde: '2026-12-08', hasta: null }] }))).toBe('taller');
    expect(sugerido(libre(), { siniestros: [choque()] })).toBe('choque');
    expect(sugerido(libre({ vtv: '2026-12-01' }))).toBe('papeles');
    expect(sugerido(libre({ tipo: 'baja' }))).toBe('otro');
  });
  it('el taller va antes que el siniestro, y el siniestro antes que los papeles', () => {
    expect(sugerido(libre({ vtv: '2026-12-01' }), { siniestros: [choque()] })).toBe('choque');
    expect(sugerido(libre({ tipo: 'taller', historialTaller: [{ desde: '2026-12-08' }] }), { siniestros: [choque()] })).toBe('taller');
  });
  it('un siniestro cerrado, de otro auto o anterior al último contrato no cuenta', () => {
    expect(sugerido(libre(), { siniestros: [choque({ estado: 'cerrado' })] })).toBe('sin_chofer');
    expect(sugerido(libre(), { siniestros: [choque({ carId: 'c2' })] })).toBe('sin_chofer');
    expect(sugerido(libre(), { siniestros: [choque({ fecha: '2025-01-12' })] })).toBe('sin_chofer');
  });
  it('papeles: ni el impuesto ni lo que vence hoy frenan; el GNC, solo en un auto a GNC', () => {
    expect(sugerido(libre({ impuesto: '2026-01-01', vtv: HOY }))).toBe('sin_chofer');
    expect(sugerido(libre({ gncOblea: '2026-01-01' }))).toBe('sin_chofer');
    expect(sugerido(libre({ gncOblea: '2026-01-01', combustible: 'gnc' }))).toBe('papeles');
  });
  it('para un día pasado usa el vencimiento que tenía ese día', () => {
    const c = libre({ vtv: '2027-12-01', vencHistorial: [{ tipo: 'vtv', fechaAnterior: '2026-12-07', fechaNueva: '2027-12-01', cambiado: '2026-12-15' }] });
    cargar({ cars: [c] });
    expect(['2026-12-07', '2026-12-08', '2026-12-14', '2026-12-15'].map(d => motivo(c, d).motivo)).toEqual(['sin_chofer', 'papeles', 'papeles', 'sin_chofer']);
  });
});

describe('el motivo elegido a mano', () => {
  it('le gana al sugerido desde su fecha y mientras dure la parada', () => {
    const c = autoConMotivo(libre(), { motivo: 'papeles', nota: 'Falta la cédula', desde: '2026-12-10' });
    cargar({ cars: [c] });
    expect(motivo(c)).toMatchObject({ motivo: 'papeles', manual: true, nota: 'Falta la cédula' });
    expect(motivo(c, '2026-12-09')).toMatchObject({ motivo: 'sin_chofer', manual: false });
    // Entrar al taller sin haber trabajado es la misma parada.
    expect(motivo({ ...c, tipo: 'taller', historialTaller: [{ desde: '2026-12-15' }] }).motivo).toBe('papeles');
  });
  it('no pasa a una parada nueva, tampoco si el contrato empezó y terminó el mismo día', () => {
    const c = autoConMotivo(libre(), { motivo: 'papeles', desde: '2026-12-10' }), h1 = c.historialChoferes[0];
    const otra = { ...c, disponibleDesde: '2026-12-14', historialChoferes: [h1, tramo('h2', '2026-12-12', '2026-12-14')] };
    expect(motivo(otra)).toMatchObject({ motivo: 'sin_chofer', manual: false });
    expect(motivo(otra, '2026-12-11')).toMatchObject({ motivo: 'papeles', manual: true }); // la de antes queda como estaba
    expect(motivo({ ...c, historialChoferes: [h1, tramo('h2', '2026-12-10', '2026-12-10')] }).manual).toBe(false);
  });
  it('en el taller con chofer: si salió, trabajó y volvió a entrar, es otra parada', () => {
    const c = alquilado('2026-11-01', { tipo: 'taller', historialTaller: [{ desde: '2026-12-02', hasta: null }] });
    const con = autoConMotivo(c, { motivo: 'choque', desde: '2026-12-02' });
    expect(motivo(con).motivo).toBe('choque');
    expect(motivo({ ...con, historialTaller: [{ desde: '2026-12-02', hasta: '2026-12-10' }, { desde: '2026-12-15', hasta: null }] })).toMatchObject({ motivo: 'taller', manual: false });
  });
  it('no acepta una fecha futura ni de antes de la parada', () => {
    expect(autoConMotivo(libre(), { motivo: 'otro', desde: '2026-12-21' })).toBeNull();
    expect(autoConMotivo(libre(), { motivo: 'otro', desde: '2026-12-01' })).toBeNull();
    expect(autoConMotivo(libre(), { motivo: 'otro', desde: '2026-12-05' })).toBeTruthy();
  });
  it('corregir reemplaza lo de esta parada desde esa fecha y conserva lo demás; se puede volver al sugerido', () => {
    const viejo = { desde: '2025-01-11', motivo: 'papeles', nota: '', tramo: '' };
    let c = autoConMotivo(libre({ motivosParada: [viejo] }), { motivo: 'choque', desde: '2026-12-10' });
    c = autoConMotivo(c, { motivo: 'otro', desde: '2026-12-08' });
    expect(c.motivosParada.map(x => [x.desde, x.motivo])).toEqual([['2025-01-11', 'papeles'], ['2026-12-08', 'otro']]);
    c = autoConMotivo(c, { motivo: 'taller', desde: '2026-12-15' });
    expect([motivo(c, '2026-12-14').motivo, motivo(c, '2026-12-15').motivo]).toEqual(['otro', 'taller']);
    expect(autoSinMotivo(c).motivosParada).toEqual([viejo]);
  });
});

describe('los días del mes', () => {
  const mes = (c, m = MES, resto) => { cargar({ cars: [c], ...resto }); return mesDeAuto(c, m); };
  it('mes en curso hasta hoy, y un mes pasado entero', () => {
    const r = mes(libre());
    expect(dias(r)).toEqual([5, 15, 0]); expect(porMotivo(r)).toEqual({ sin_chofer: 15 }); expect(r.hasta).toBe(HOY);
    expect(dias(mes(libre(), '2026-11'))).toEqual([30, 0, 0]);
    expect(mes(libre(), '2027-01')).toBeNull(); // un mes futuro no cuenta nada
  });
  it('reparte los parados entre taller, sin chofer y lo elegido a mano', () => {
    const c = autoConMotivo(libre({ historialTaller: [{ desde: '2026-12-08', hasta: '2026-12-10' }] }), { motivo: 'papeles', desde: '2026-12-16' });
    const r = mes(c);
    expect(porMotivo(r)).toEqual({ sin_chofer: 7, taller: 3, papeles: 5 });
    expect(r.motivos.papeles.sugeridos).toBe(0); expect(r.motivos.taller.sugeridos).toBe(3);
  });
  it('en el taller con chofer cuenta parado, y el día que sale ya trabaja', () => {
    const r = mes(alquilado('2026-11-01', { fechaCompra: '2026-10-20', historialTaller: [{ desde: '2026-12-03', hasta: '2026-12-06' }] }));
    expect(dias(r)).toEqual([17, 3, 0]); expect(r.tallerConChofer).toBe(3);
  });
  it('un taller viejo que quedó abierto no frena a un auto que ya está trabajando', () => {
    const r = mes(alquilado('2026-12-10', { historialChoferes: [tramo('h1', '2025-01-15', '2026-11-30'), tramo('h2', '2026-12-10')], historialTaller: [{ desde: '2026-12-02', hasta: null }] }));
    expect(dias(r)).toEqual([11, 9, 0]); expect(porMotivo(r)).toEqual({ sin_chofer: 1, taller: 8 });
  });
  it('comprado a mitad de mes: cuenta desde la compra', () => {
    const c = alquilado('2026-11-20', { fechaCompra: '2026-11-15' });
    expect(dias(mes(c, '2026-11'))).toEqual([11, 5, 0]);
    expect(mes(c, '2026-10')).toBeNull();
  });
  it('vendido a mitad de mes: cuenta hasta la venta, y después no aparece', () => {
    const c = auto({ vendido: true, fechaVenta: '2026-11-12', historialChoferes: [tramo('h1', '2025-01-15', '2026-11-08')] });
    expect(dias(mes(c, '2026-11'))).toEqual([8, 4, 0]);
    expect(mes(c)).toBeNull();
  });
  it('sin historial, dice sin datos y no lo cuenta como parado', () => {
    expect(dias(mes(auto()))).toEqual([0, 0, 20]);
    expect(dias(mes(auto({ fechaCompra: '' })))).toEqual([0, 0, 20]);
    // Compra vieja y primer contrato mucho después: lo de antes no se sabe.
    expect(dias(mes(alquilado('2026-12-11')))).toEqual([10, 0, 10]);
    // Recién comprado y todavía sin chofer: parado desde la compra.
    expect(dias(mes(auto({ fechaCompra: '2026-12-11' })))).toEqual([0, 10, 0]);
  });
  it('cobros de antes del primer contrato: trabajaba, así que esos días no se dan por parados', () => {
    const c = alquilado('2026-12-11', { fechaCompra: '2026-11-15' });
    expect(dias(mes(c))).toEqual([10, 10, 0]);
    expect(dias(mes(c, MES, { payments: [{ id: 'p1', carId: 'c1', fecha: '2026-11-25', monto: 1000 }] }))).toEqual([10, 0, 10]);
  });
  it('un contrato sin fecha, o viejo que quedó abierto, no inventa días', () => {
    expect(dias(mes(auto({ tipo: 'alquiler', choferId: 'd1', inicio: '', monto: 1 })))).toEqual([0, 0, 20]);
    expect(dias(mes(alquilado('2026-12-11', { historialChoferes: [tramo('h0', '2026-11-20', '', { choferId: 'd2' }), tramo('h9', '2026-12-11')] })))).toEqual([10, 0, 10]);
  });
  it('la flota: totales, orden y los que se fueron sin fecha', () => {
    cargar({ cars: [auto({ id: 'c0', patente: 'SD000AA' }), alquilado('2026-11-01', { id: 'c2', patente: 'BB222BB' }), libre(),
      auto({ id: 'c3', patente: 'CC333CC', vendido: true, historialChoferes: [tramo('h1', '2025-01-15', '2025-06-30')] })] });
    const F = mesDeFlota(MES);
    expect(F.filas.map(r => r.c.id)).toEqual(['c1', 'c2', 'c0']); expect(F.sinSalida.map(c => c.id)).toEqual(['c3']);
    expect(dias(F.total)).toEqual([25, 15, 20]); expect(porMotivo(F.total)).toEqual({ sin_chofer: 15 });
    expect(mesesConDatos()[0]).toBe(MES); expect(mesesConDatos().at(-1)).toBe('2025-01');
  });
});

describe('las pantallas', () => {
  it('Autos parados muestra el motivo y lo de siempre, sin guardar nada', () => {
    cargar({ cars: [libre()] }); autosParadosView();
    const t = modal().textContent;
    ['AA111AA', 'desde el 05/12/2026', 'Sin chofer', 'sugerido', '70.000', '150.000'].forEach(x => expect(t).toContain(x));
    expect(modal().querySelector('td.num').textContent).toBe('15');
    motivoParadaForm('c1'); diasParadosView();
    expect(base.pedidos()).toEqual([]);
    expect(guardado()).not.toHaveProperty('motivosParada'); expect(S.cars[0]).not.toHaveProperty('motivosParada');
  });
  it('se elige a mano, se guarda en el auto sin tocar lo demás y se puede volver al sugerido', async () => {
    const c = libre({ notas: 'No tocar' }); cargar({ cars: [c] });
    motivoParadaForm('c1');
    expect(el('mp_desde').value).toBe('2026-12-05');
    el('mp_motivo').value = 'papeles'; el('mp_nota').value = '<img src=x onerror=alert(1)>';
    await guardarMotivoParada('c1');
    const { motivosParada, ...resto } = guardado();
    expect(resto).toEqual(c);
    expect(motivosParada).toEqual([{ desde: '2026-12-05', motivo: 'papeles', nota: '<img src=x onerror=alert(1)>', tramo: 'h1', cargado: HOY }]);
    expect(modal().textContent).toContain('Papeles'); expect(modal().querySelector('.motivo-parada .badge')).toBeNull(); expect(modal().querySelector('img')).toBeNull();
    motivoParadaForm('c1'); expect(modal().querySelector('img')).toBeNull();
    await quitarMotivoParada('c1');
    expect(guardado().motivosParada).toEqual([]); expect(modal().querySelector('.motivo-parada').textContent).toContain('sugerido');
  });
  it('no pisa lo que otra persona guardó en el auto mientras tanto', async () => {
    cargar({ cars: [libre()] }); motivoParadaForm('c1');
    await base.cliente.from('cars').update({ data: { ...libre({ km: 99000 }), id: undefined }, updated_at: '2026-12-20T12:00:00.000Z' }).eq('id', 'c1');
    el('mp_motivo').value = 'otro'; await guardarMotivoParada('c1');
    expect(guardado()).toMatchObject({ km: 99000, motivosParada: [{ motivo: 'otro' }] });
  });
  it('sin conexión queda en la cola', async () => {
    cargar({ cars: [libre()] }); vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    motivoParadaForm('c1'); await guardarMotivoParada('c1');
    expect(getQueue()).toHaveLength(1); expect(getQueue()[0]).toMatchObject({ type: 'save', col: 'cars', soloCambios: true });
    expect(S.cars[0].motivosParada).toHaveLength(1);
  });
  it('una fecha que no sirve no se guarda, ni un auto que ya tiene chofer', async () => {
    cargar({ cars: [libre()] }); motivoParadaForm('c1');
    for (const f of ['2026-12-01', '2026-12-25', '']) { el('mp_desde').value = f; await guardarMotivoParada('c1'); }
    S.cars = [alquilado('2026-12-19')]; tocarDatos(); await guardarMotivoParada('c1');
    expect(guardado()).not.toHaveProperty('motivosParada');
  });
  it('solo lectura y modo consulta miran, pero no cambian; el operador sí', async () => {
    cargar({ cars: [libre()] });
    const botones = () => { autosParadosView(); expect(modal().textContent).toContain('Sin chofer'); return modal().querySelectorAll('.motivo-parada button').length; };
    rol('empleado'); expect(botones()).toBe(1);
    motivoParadaForm('c1'); expect(el('mp_motivo')).toBeTruthy();
    rol('lectura'); await guardarMotivoParada('c1'); await quitarMotivoParada('c1');
    expect(botones()).toBe(0); motivoParadaForm('c1'); expect(el('mp_motivo')).toBeNull();
    rol('admin'); activarModoConsulta(1); expect(botones()).toBe(0); await guardarMotivoParada('c1');
    expect(guardado()).not.toHaveProperty('motivosParada');
    diasParadosView(); expect(el('dp_total')).toBeTruthy();
  });
  it('el informe se abre desde Reportes → Autos, cambia de mes y no muestra plata', () => {
    cargar({ cars: [libre(), auto({ id: 'c2', patente: '<b id=x>', fechaCompra: '' })] });
    ui.repTab = 'autos'; expect(viewReportes()).toContain('diasParadosView()'); ui.repTab = 'plata';
    diasParadosView();
    expect(el('dp_mes').value).toBe(MES); expect(modal().textContent).toContain('hasta hoy, 20/12/2026');
    expect(modal().querySelector('[data-auto=c1]').textContent).toMatch(/5 trabajados · 15 parados.*Sin chofer15 días \(sugerido\)/);
    expect(modal().querySelector('[data-auto=c2]').textContent).toContain('Sin datos'); expect(modal().querySelector('#x')).toBeNull();
    expect(el('dp_total').textContent).toContain('25%'); expect(modal().textContent).not.toContain('$');
    diasParadosView('2026-11'); expect(el('dp_mes').value).toBe('2026-11'); expect(el('dp_total').textContent).toContain('30 trabajados');
    diasParadosView('2027-05'); expect(el('dp_mes').value).toBe(MES);
  });
});
