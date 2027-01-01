// Agenda semanal del equipo: entregas, devoluciones, services y VTV, con hora y responsable y sin plata. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { usarBaseFalsa } from './helpers/base-falsa.js';
import { S, ui, setSb } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { settings } from '../src/settings.js';
import { getQueue, setQueue } from '../src/offline.js';
import { activarModoConsulta, desactivarModoConsulta } from '../src/consulta.js';
import { cambioDeTurnoVtv, historialConTurno } from '../src/calc-auto.js';
import { agendaView } from '../src/forms/agenda.js';
import { viewMas } from '../src/views/mas.js';
import { lunesDe, diasDeSemana, horaValida, eventosDeSemana, agendaSemanalView, agendaSemanalForm, guardarAgendaSemanal } from '../src/forms/agenda-semanal.js';

const HOY = '2026-12-23', LUNES = '2026-12-21'; // miércoles y su lunes
const VACIO = ['cars', 'drivers', 'payments', 'gastos', 'proveedores', 'sanciones', 'prospectos', 'inspecciones', 'mantenimientos', 'multas', 'depositos', 'siniestros', 'recordatorios', 'encuestas', 'repuestos'];
const el = id => document.getElementById(id);
const modal = () => el('modal');
let base, antes;

const auto = o => ({ id: 'c1', patente: 'AA111AA', tipo: 'disponible', ...o });
const alquilado = (inicio, o) => auto({ tipo: 'alquiler', choferId: 'd1', inicio, monto: 99999, historialChoferes: [{ id: 'h1', choferId: 'd1', desde: inicio, hasta: null, estado: 'activa' }], ...o });
const service = o => ({ id: 't1', origen: 'empresa', motivo: 'Frenos', fecha: HOY, fechaConfirmada: HOY, hora: '10:00', horaConfirmada: '10:00', estado: 'confirmado', ...o });
const ANA = { id: 'd1', nombre: 'Ana Prueba' }, BETO = { id: 'd2', nombre: 'Beto Prueba' };
function cargar({ cars = [], drivers = [ANA, BETO], ...resto }) {
  base = usarBaseFalsa({ cars, drivers, ...resto });
  VACIO.forEach(k => { S[k] = []; });
  Object.entries({ cars, drivers, ...resto }).forEach(([k, L]) => { S[k] = structuredClone(L); }); tocarDatos();
}
const semana = (f = LUNES) => eventosDeSemana(f).map(e => [e.tipo, e.fecha, e.chofer]);
const sinVenc = L => L.filter(e => e.tipo !== 'vencimiento');
const guardado = (t = 'cars', id = 'c1') => base.filas(t).find(x => x.id === id);
const rol = r => { S.profilesEnabled = true; S.profile = { rol: r, activo: true }; S.user = { id: 'u1', email: r + '@prueba.test' }; };
async function completar(i, hora, responsable) {
  await agendaSemanalForm(eventosDeSemana(LUNES)[i].id);
  if (hora !== null) el('ags_hora').value = hora;
  el('ags_resp').value = responsable;
  await guardarAgendaSemanal();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 23, 12));
  localStorage.clear(); setQueue([]); desactivarModoConsulta();
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div><div id="toast"></div>';
  antes = { featuresMostradas: settings.featuresMostradas, featuresOcultas: settings.featuresOcultas };
  settings.featuresMostradas = []; settings.featuresOcultas = [];
  S.profilesEnabled = false; S.profile = null; S.user = null; ui.tab = 'panel'; ui.masView = '';
  window.scrollTo = () => {};
});
afterEach(() => { Object.assign(settings, antes); setQueue([]); desactivarModoConsulta(); setSb(null); S.profilesEnabled = false; S.profile = null; S.user = null; vi.useRealTimers(); });

describe('la semana', () => {
  it('va de lunes a domingo, también al cambiar de mes y de año', () => {
    expect(lunesDe('2026-12-21')).toBe('2026-12-21');
    expect(lunesDe('2026-12-27')).toBe('2026-12-21');
    expect(lunesDe('2027-01-01')).toBe('2026-12-28');
    expect(diasDeSemana('2026-12-28')).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
    expect(lunesDe('2028-03-01')).toBe('2028-02-28');
    expect(diasDeSemana('2028-02-28')[1]).toBe('2028-02-29');
  });
  it('entran el lunes y el domingo; el día anterior y el siguiente, no', () => {
    cargar({ cars: ['2026-12-20', '2026-12-21', '2026-12-27', '2026-12-28'].map((fecha, i) => auto({ id: 'c' + i, vtvTurno: { fecha } })) });
    expect(semana().map(e => e[1])).toEqual(['2026-12-21', '2026-12-27']);
  });
  it('se navega a la anterior, la siguiente y la actual', () => {
    cargar({ cars: [auto({ vtvTurno: { fecha: '2027-01-01' } })] });
    const dias = () => [...modal().querySelectorAll('[data-dia]')].map(x => x.dataset.dia);
    const ir = t => [...modal().querySelectorAll('button')].find(b => b.textContent.includes(t)).getAttribute('onclick');
    agendaSemanalView();
    expect(dias()).toEqual(diasDeSemana(LUNES));
    expect(modal().querySelector('[data-dia="' + HOY + '"]').textContent).toContain('Hoy');
    expect(ir('Anterior')).toBe("agendaSemanalView('2026-12-14')");
    expect(ir('Siguiente')).toBe("agendaSemanalView('2026-12-28')");
    expect(ir('Esta semana')).toBe('agendaSemanalView()');
    agendaSemanalView('2026-12-28');
    expect(modal().textContent).toContain('Del 28/12/2026 al 03/01/2027');
    expect(modal().querySelector('[data-dia="2027-01-01"]').textContent).toContain('AA111AA');
    agendaSemanalView(); expect(dias()[0]).toBe(LUNES);
  });
});

describe('qué se muestra', () => {
  it('los cuatro tipos y los vencimientos de papeles, y nada de cobros, multas, deudas ni tareas', () => {
    cargar({
      cars: [alquilado('2026-12-22', { seguro: HOY, vtv: HOY, consultaPatente: { resultado: 'debe', vencimiento: HOY, monto: 5 }, turnosService: [service()], vtvTurno: { fecha: HOY, hora: '08:00' } }),
        auto({ id: 'c2', patente: 'BB222BB', tipo: 'alquiler', choferId: 'd2', inicio: '2026-12-16', monto: 1, historialChoferes: [{ id: 'h2', choferId: 'd2', desde: '2026-12-16', hasta: null }] })],
      drivers: [{ ...ANA, licVenc: HOY, avisosAtraso: [{ id: 'a', pagaEl: HOY }], fechaNacimiento: '1990-12-23' }, { ...BETO, devolucion: { id: 'x', carId: 'c2', fecha: '2026-12-20', fechaDevolucion: '2026-12-24', estado: 'avisada' } }],
      multas: [{ id: 'm1', carId: 'c1', fechaLimitePago: HOY, estado: 'pendiente', monto: 5 }],
      recordatorios: [{ id: 'r1', texto: 'Comprar aceite', fecha: HOY }],
    });
    expect(sinVenc(eventosDeSemana(LUNES)).map(e => [e.tipo, e.fecha, e.chofer])).toEqual([['entrega', '2026-12-22', 'Ana Prueba'], ['vtv', HOY, 'Ana Prueba'], ['service', HOY, 'Ana Prueba'], ['devolucion', '2026-12-24', 'Beto Prueba']]);
    // Seguro y VTV del auto, y licencia de Ana, vencen hoy: salen como vencimientos. La deuda de patente, el atraso y las multas, no.
    expect(eventosDeSemana(LUNES).filter(e => e.tipo === 'vencimiento').map(e => e.detalle.split(':')[0]).sort()).toEqual(['Licencia', 'Seguro', 'VTV']);
  });
  it('los services rechazados o cancelados y los turnos de VTV cancelados no salen; un pedido sin confirmar, sí y lo dice', () => {
    cargar({ cars: [auto({
      turnosService: [service({ estado: 'rechazado' }), service({ id: 't2', estado: 'cancelado' }), { id: 't3', estado: 'pedido', fecha: HOY, hora: '15:00' }, { id: 't4', estado: 'pedido', fecha: '' }],
      vtvHistorial: [{ id: 'v1', fecha: HOY, cancelado: true }, { id: 'v2', fecha: '2026-12-21', hora: '09:00' }],
    })] });
    expect(eventosDeSemana(LUNES).map(e => [e.tipo, e.hora, e.detalle])).toEqual([['vtv', '09:00', ''], ['service', '15:00', 'Lo pidió el chofer, sin confirmar']]);
  });
  it('los autos vendidos no salen', () => {
    cargar({ cars: [alquilado(HOY, { vendido: true, turnosService: [service()] })] });
    expect(semana()).toEqual([]);
  });
  it('ordena por hora, con los sin hora al final, y después por tipo', () => {
    cargar({ cars: [alquilado(HOY, { vtvTurno: { fecha: HOY }, turnosService: [service({ horaConfirmada: '14:00' }), service({ id: 't2', horaConfirmada: '9:05' })] })] });
    expect(sinVenc(eventosDeSemana(LUNES)).map(e => [e.tipo, e.hora])).toEqual([['service', '09:05'], ['service', '14:00'], ['entrega', ''], ['vtv', '']]);
  });
  it('una hora que no es una hora cuenta como sin hora', () => {
    expect(['9:30', '09:30:00', '25:00', '10:75', '$ 5000', 'a la tarde', '', null].map(horaValida)).toEqual(['09:30', '09:30', '', '', '', '', '', '']);
  });
});

describe('sin duplicados', () => {
  it('tramo, acta e inspección de la misma entrega son un solo evento, con la fecha del acta', () => {
    cargar({ cars: [alquilado('2026-12-22', { actas: [{ id: 'a1', tipo: 'entrega', fecha: HOY, choferId: 'd1' }] })], inspecciones: [{ id: 'i1', carId: 'c1', driverId: 'd1', tipo: 'entrega', fecha: HOY }] });
    expect(semana()).toEqual([['entrega', HOY, 'Ana Prueba']]);
  });
  it('al cambiar de chofer, el tramo cerrado el día antes y el acta de devolución son la misma', () => {
    cargar({ cars: [auto({ tipo: 'alquiler', choferId: 'd2', inicio: HOY, monto: 1,
      historialChoferes: [{ id: 'h1', choferId: 'd1', desde: '2026-10-01', hasta: '2026-12-22' }, { id: 'h2', choferId: 'd2', desde: HOY, hasta: null }],
      actas: [{ id: 'a1', tipo: 'devolucion', fecha: HOY, choferId: 'd1' }] })] });
    expect(semana()).toEqual([['entrega', HOY, 'Beto Prueba'], ['devolucion', HOY, 'Ana Prueba']]);
  });
  it('el aviso del portal no se repite cuando el auto ya volvió, aunque haya vuelto otro día', () => {
    const drivers = estado => [{ ...ANA, devolucion: { id: 'x', carId: 'c1', fecha: '2026-12-18', fechaDevolucion: '2026-12-26', estado } }];
    const cars = [auto({ historialChoferes: [{ id: 'h1', choferId: 'd1', desde: '2026-10-01', hasta: '2026-12-22' }] })];
    cargar({ cars, drivers: drivers('avisada') }); expect(semana()).toEqual([['devolucion', '2026-12-22', 'Ana Prueba']]);
    cargar({ cars: [auto()], drivers: drivers('recibida') }); expect(semana()).toEqual([['devolucion', '2026-12-26', 'Ana Prueba']]);
    cargar({ cars: [auto()], drivers: drivers('cancelada') }); expect(semana()).toEqual([]);
  });
  it('si el mismo chofer renovó, no hay devolución ni entrega; los cierres calculados o a revisar y las actas canceladas tampoco cuentan', () => {
    cargar({ cars: [alquilado('2026-12-22', { historialChoferes: [{ id: 'h0', choferId: 'd1', desde: '2026-10-01', hasta: '2026-12-21' }, { id: 'h1', choferId: 'd1', desde: '2026-12-22', hasta: null }] }),
      auto({ id: 'c2', historialChoferes: [{ choferId: 'd2', desde: '2026-10-01', hasta: HOY, cerradoAuto: true }, { choferId: 'd1', desde: '2026-10-01', hasta: HOY, revisar: true }],
        actas: [{ id: 'a1', tipo: 'entrega', fecha: HOY, choferId: 'd1', pedidoFirma: 'x', cancelada: 'x' }] })] });
    expect(semana()).toEqual([]);
  });
  it('un auto viejo, con chofer y sin historial, muestra su entrega', () => {
    cargar({ cars: [alquilado(HOY, { historialChoferes: undefined })] });
    expect(semana()).toEqual([['entrega', HOY, 'Ana Prueba']]);
  });
  it('el turno de VTV y su renglón del historial del mismo día son uno', () => {
    cargar({ cars: [auto({ vtvTurno: { fecha: HOY, hora: '08:00' }, vtvHistorial: [{ id: 'v1', fecha: HOY, hora: '08:00' }] })] });
    expect(sinVenc(eventosDeSemana(LUNES))).toHaveLength(1);
  });
});

describe('sin plata y con los textos escapados', () => {
  it('ningún monto ni texto libre llega a la pantalla', () => {
    const plata = 'Cobrar $ 99.999';
    cargar({
      cars: [alquilado(HOY, { notas: plata, deudaInicial: 99999, turnosService: [service({ motivo: plata, nota: plata })], vtvTurno: { fecha: HOY, hora: '08:00', lugar: plata },
        vtvHistorial: [{ id: 'v1', fecha: '2026-12-22', lugar: plata, nota: plata }], actas: [{ id: 'a1', tipo: 'entrega', fecha: HOY, choferId: 'd1', observaciones: plata }] }),
        auto({ id: 'c2', historialChoferes: [{ id: 'h2', choferId: 'd2', desde: '2026-10-01', hasta: '2026-12-22', notas: plata, deposito: 99999, saldoFinal: { neto: 99999 } }] }), auto({ id: 'c3' })],
      drivers: [{ ...ANA, devolucion: { id: 'x', carId: 'c3', fecha: HOY, fechaDevolucion: HOY, estado: 'avisada', motivo: plata } }, BETO],
      inspecciones: [{ id: 'i1', carId: 'c3', driverId: 'd2', tipo: 'entrega', fecha: HOY, notas: plata }],
    });
    agendaSemanalView();
    expect(modal().querySelectorAll('.agsem-ev')).toHaveLength(7);
    expect(modal().innerHTML).not.toMatch(/\$|99\.?999|Cobrar/);
    expect(modal().innerHTML).not.toContain('agendaAlCalendario');
    eventosDeSemana(LUNES).forEach(e => { agendaSemanalForm(e.id); expect(modal().innerHTML).not.toMatch(/\$|99\.?999|Cobrar/); });
  });
  it('escapa patente, chofer y responsable', () => {
    const malo = '"><img src=x onerror=alert(1)>';
    cargar({ cars: [alquilado(HOY, { patente: malo, turnosService: [service({ responsable: malo })] })], drivers: [{ id: 'd1', nombre: malo }] });
    agendaSemanalView(); expect(modal().querySelector('img')).toBeNull();
    agendaSemanalForm(eventosDeSemana(LUNES)[0].id); expect(modal().querySelector('img')).toBeNull();
    expect(el('ags_resp').value).toBe(malo);
  });
});

describe('hora y responsable', () => {
  it('si faltan, lo dice; mirar la agenda no guarda nada', () => {
    const viejo = alquilado(HOY);
    cargar({ cars: [viejo] });
    agendaSemanalView(); agendaSemanalForm(eventosDeSemana(LUNES)[0].id); agendaSemanalView();
    expect(modal().textContent).toContain('Sin hora'); expect(modal().textContent).toContain('Sin responsable');
    expect(guardado()).toEqual(viejo); expect(base.pedidos().filter(p => p.op !== 'select')).toEqual([]);
  });
  it('en una entrega van aparte, sin tocar el contrato', async () => {
    const c = alquilado(HOY); cargar({ cars: [c] });
    await completar(0, '11:30', 'Caro');
    expect(guardado()).toMatchObject({ ...c, agendaSemanal: { ['entrega:' + HOY + ':d1']: { hora: '11:30', responsable: 'Caro' } } });
    expect(eventosDeSemana(LUNES)[0]).toMatchObject({ hora: '11:30', responsable: 'Caro' });
    expect(modal().textContent).toContain('Responsable: Caro');
  });
  it('lo cargado sobre el aviso del chofer sigue valiendo cuando el auto vuelve', async () => {
    cargar({ cars: [auto()], drivers: [{ ...ANA, devolucion: { id: 'x', carId: 'c1', fecha: '2026-12-20', fechaDevolucion: HOY, estado: 'avisada' } }] });
    await completar(0, '17:00', 'Caro');
    S.cars[0] = { ...S.cars[0], historialChoferes: [{ id: 'h1', choferId: 'd1', desde: '2026-10-01', hasta: '2026-12-22' }] }; tocarDatos();
    expect(eventosDeSemana(LUNES)).toMatchObject([{ fecha: '2026-12-22', hora: '17:00', responsable: 'Caro', detalle: '' }]);
  });
  it('si el auto del aviso ya no está, se guarda en el chofer', async () => {
    cargar({ drivers: [{ ...ANA, devolucion: { id: 'x', carId: 'borrado', fecha: '2026-12-20', fechaDevolucion: HOY, estado: 'avisada' } }] });
    await completar(0, '17:00', 'Caro');
    expect(guardado('drivers', 'd1').agendaSemanal).toEqual({ ['devolucion:' + HOY + ':d1']: { hora: '17:00', responsable: 'Caro' } });
  });
  it('en un service van en el turno, y los demás turnos quedan igual', async () => {
    const otro = service({ id: 't2', fecha: '2026-12-01', fechaConfirmada: '2026-12-01' });
    cargar({ cars: [auto({ turnosService: [otro, service({ nota: 'Traer cédula' })] })] });
    await completar(0, '12:15', 'Caro');
    expect(guardado().turnosService).toEqual([otro, service({ nota: 'Traer cédula', hora: '12:15', horaConfirmada: '12:15', responsable: 'Caro' })]);
  });
  it('en un pedido sin confirmar no se toca la hora que pidió el chofer: se responde el pedido', async () => {
    const t = { id: 't3', estado: 'pedido', fecha: HOY, hora: '15:00' };
    cargar({ cars: [auto({ turnosService: [t] })] });
    agendaSemanalForm(eventosDeSemana(LUNES)[0].id);
    expect(el('ags_hora')).toBeNull(); expect(modal().innerHTML).toContain('turnoServiceForm(');
    await completar(0, null, 'Caro');
    expect(guardado().turnosService).toEqual([{ ...t, responsable: 'Caro' }]);
  });
  it('en la VTV van en el turno o en su renglón del historial, y el responsable no se pierde al corregir el turno', async () => {
    cargar({ cars: [auto({ vtvHistorial: [{ id: 'v1', fecha: '2026-12-21', hora: '', lugar: 'X' }], vtvTurno: { fecha: HOY, hora: '08:00', lugar: 'Y' } })] });
    await completar(0, '09:00', 'Dani'); await completar(1, '08:00', 'Caro');
    const c = guardado();
    expect(c.vtvHistorial).toEqual([{ id: 'v1', fecha: '2026-12-21', hora: '09:00', lugar: 'X', responsable: 'Dani' }]);
    expect(c.vtvTurno).toEqual({ fecha: HOY, hora: '08:00', lugar: 'Y', responsable: 'Caro' });
    expect(cambioDeTurnoVtv(c, { fecha: HOY, hora: '10:00', lugar: 'Y' }).vtvTurno.responsable).toBe('Caro');
    expect(historialConTurno(c)[1].responsable).toBe('Caro');
    const otro = cambioDeTurnoVtv(c, { fecha: '2027-02-01', hora: '', lugar: '' });
    expect(otro.vtvTurno).not.toHaveProperty('responsable'); expect(otro.vtvHistorial[1].responsable).toBe('Caro');
  });
  it('sin cambios no guarda, y si el evento ya no está avisa sin guardar', async () => {
    cargar({ cars: [auto({ turnosService: [service({ responsable: 'Caro' })] })] });
    await completar(0, '10:00', 'Caro');
    expect(base.pedidos().filter(p => p.op !== 'select')).toEqual([]);
    agendaSemanalForm(eventosDeSemana(LUNES)[0].id); el('ags_resp').value = 'Otro';
    S.cars[0] = { ...S.cars[0], turnosService: [] }; tocarDatos();
    await guardarAgendaSemanal();
    expect(base.pedidos().filter(p => p.op !== 'select')).toEqual([]);
    expect(modal().querySelector('h3').textContent).toBe('Agenda semanal');
  });
  it('sin conexión queda en la cola', async () => {
    cargar({ cars: [alquilado(HOY)] });
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    await completar(0, '11:30', 'Caro');
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
    expect(getQueue()).toHaveLength(1); expect(eventosDeSemana(LUNES)[0].responsable).toBe('Caro');
  });
});

describe('quién la ve', () => {
  const pantalla = () => { agendaSemanalView(); const d = modal().cloneNode(true); d.querySelectorAll('[data-ev]').forEach(b => b.remove()); return d.textContent; };
  it('todos los roles ven lo mismo y la encuentran en Más y en la Agenda', () => {
    cargar({ cars: [alquilado(HOY, { turnosService: [service()] })] });
    const vistas = ['admin', 'supervisor', 'empleado', 'lectura'].map(r => {
      rol(r);
      expect(viewMas()).toContain('agendaSemanalView()');
      agendaView(2); expect(modal().innerHTML).toContain('agendaSemanalView()');
      return pantalla();
    });
    expect(new Set(vistas).size).toBe(1);
  });
  it('administrador, supervisor y operador pueden completar; solo lectura y modo consulta solo miran', async () => {
    cargar({ cars: [alquilado(HOY)] });
    const id = eventosDeSemana(LUNES)[0].id, botones = () => { agendaSemanalView(); return modal().querySelectorAll('[data-ev]').length; };
    for (const r of ['admin', 'supervisor', 'empleado']) { rol(r); expect(botones()).toBe(1); }
    const intentar = async () => { // con la ventana ya abierta
      desactivarModoConsulta(); rol('empleado'); agendaSemanalForm(id); el('ags_resp').value = 'Caro';
    };
    await intentar(); rol('lectura'); await guardarAgendaSemanal(); expect(botones()).toBe(0);
    agendaSemanalForm(id); expect(el('ags_resp')).toBeNull();
    await intentar(); activarModoConsulta(1); await guardarAgendaSemanal(); expect(botones()).toBe(0);
    expect(guardado()).toEqual(alquilado(HOY));
  });
  it('el portal del chofer no la tiene', () => {
    const portal = readdirSync('src').filter(f => f.startsWith('portal') && f.endsWith('.js'));
    expect(portal).toContain('portal.js');
    portal.forEach(f => expect(readFileSync('src/' + f, 'utf8')).not.toMatch(/agendaSemanal|agenda-semanal/));
    expect(readFileSync('supabase/functions/portal-chofer/index.ts', 'utf8')).not.toMatch(/agendaSemanal|responsable: t\.|\.\.\.t\b/);
  });
});
