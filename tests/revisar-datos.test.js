// "Revisar datos": un caso por cada tipo de inconsistencia, datos sanos sin avisos y pantalla de solo lectura.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb, ui } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { revisarDatos, fechaValida, fechaInvertida } from '../src/revisar-datos.js';
import { revisarDatosView } from '../src/forms/revisar-datos-ui.js';
import { viewParaCorregir } from '../src/forms/para-corregir-ui.js';
import { asignacionesDeAuto } from '../src/asignaciones.js';
import { estadoDepositoTramo, textoEstadoDeposito } from '../src/depositos-contrato.js';
import { esperadoAlquiler } from '../supabase/functions/_shared/tarifas.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

const HOY = '2026-12-23';
const COLECCIONES = ['cars', 'drivers', 'payments', 'depositos', 'multas'];
const limpio = t => t.replace(/\u00a0/g, ' ');
const poner = datos => { COLECCIONES.forEach(k => { S[k] = datos[k] || []; }); tocarDatos(); };
const revisar = datos => { poner(datos); return revisarDatos({ ...datos, hoy: HOY }).map(x => ({ ...x, detalle: limpio(x.detalle) })); };
const de = (L, tipo) => L.filter(x => x.tipo === tipo);

const T350 = { desde: '2026-07-28', monto: 350000 }, T380 = { desde: '2026-11-18', monto: 380000 };
const rodman = { id: 'rodman', nombre: 'Rodman Liendo' }, ronny = { id: 'ronny', nombre: 'Ronny Velasquez' }, jesus = { id: 'jesus', nombre: 'Jesus Granadillo' };
const alquilado = (cambios = {}) => ({ id: 'ad', patente: 'AD059EO', tipo: 'alquiler', choferId: 'rodman', inicio: '2026-11-04', monto: 330000, tarifas: [{ desde: '2026-11-04', monto: 330000 }], tarifasInicio: '2026-11-04',
  historialChoferes: [{ id: 't-rodman', choferId: 'rodman', desde: '2026-11-04', hasta: null, estado: 'activa', depositoAcordado: 440000 }], ...cambios });
const cobro = (cambios = {}) => ({ id: 'p1', carId: 'ad', choferId: 'rodman', tipo: 'alquiler', monto: 330000, fecha: '2026-12-02', ...cambios });
// AA199WE como quedó en la base: cerrado con la versión anterior del cierre.
const saldoRonny = 604000;
const aa199we = (tramo = {}) => ({ id: 'aa', patente: 'AA199WE', tipo: 'alquiler', choferId: 'jesus', inicio: '2026-12-22', monto: 380000, historialChoferes: [
  { id: 't-ronny', choferId: 'ronny', desde: '2026-12-19', hasta: '2026-12-21', estado: 'cerrada', tarifas: [T350, T380], inicioContrato: '2026-07-28', saldoFinal: { fecha: '2026-12-22', alquiler: saldoRonny, alquilerPasadoAOtras: true }, ...tramo },
  { id: 't-jesus', choferId: 'jesus', desde: '2026-12-22', hasta: null, estado: 'activa' }] });
const ronnyConSaldo = { ...ronny, cargosOtros: [{ id: 'saldo', fecha: '2026-12-21', monto: saldoRonny, concepto: 'Saldo de alquiler', nota: 'Al cerrar AA199WE (contrato desde 28/07/2026)' }] };
const pagoRonny = (cambios = {}) => ({ id: 'suelto', carId: 'aa', choferId: 'ronny', fecha: '2026-12-16', monto: 380000, tipo: 'alquiler', ...cambios });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 23, 12));
  document.body.innerHTML = '<div id="app"></div><div id="modal"></div><div id="modal2"></div>';
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'operador@ejemplo.com' }; ui.masView = '';
  ['gastos', 'siniestros', 'mantenimientos', 'inspecciones', 'recordatorios'].forEach(k => { S[k] = []; });
  poner({});
});
afterEach(() => { vi.useRealTimers(); setSb(null); S.user = null; S.profilesEnabled = false; S.profile = null; });

describe('datos sanos', () => {
  it('no dan ningún aviso', () => {
    expect(revisar({
      cars: [
        alquilado({ seguro: '2027-03-01' }),
        // Entrega el mismo día que se devuelve: no es superposición.
        { id: 'b', patente: 'AB123CD', tipo: 'alquiler', choferId: 'jesus', inicio: '2026-10-05', monto: 300000, historialChoferes: [
          { id: 'b1', choferId: 'ronny', desde: '2026-06-01', hasta: '2026-10-05', estado: 'cerrada', inicioContrato: '2026-06-01' },
          { id: 'b2', choferId: 'jesus', desde: '2026-10-05', hasta: null, estado: 'activa' }] },
        // Traspaso: el contrato sigue y el tramo empieza después.
        { id: 't', patente: 'AC456EF', tipo: 'alquiler', choferId: 'ana', inicio: '2026-05-01', monto: 300000, historialChoferes: [
          { id: 't1', choferId: 'ronny', desde: '2026-05-01', hasta: '2026-05-31', estado: 'cerrada', inicioContrato: '2026-05-01' },
          { id: 't2', choferId: 'ana', desde: '2026-06-01', hasta: null, estado: 'activa' }] },
        // Financiado de hace más de 3 años que sigue en curso.
        { id: 'f', patente: 'AF407KK', tipo: 'financiado', choferId: 'comprador', inicio: '2023-06-14', monto: 100, cuotas: 260, historialChoferes: [{ id: 'f1', choferId: 'comprador', desde: '2023-06-14', hasta: null, estado: 'activa' }] },
        { id: 'l', patente: 'AE111AA', tipo: 'disponible', choferId: '' },
      ],
      drivers: [{ ...rodman, licVenc: '2027-05-01', fechaNacimiento: '1985-02-03' }, ronny, jesus, { id: 'ana', nombre: 'Ana Paz' }, { id: 'comprador', nombre: 'Comprador' }],
      payments: [cobro(), cobro({ id: 'p2', asignacionId: 't-rodman', fecha: '2026-12-09' }), { id: 'p3', carId: 'b', choferId: 'ronny', tipo: 'alquiler', monto: 1, fecha: '2026-10-05' }],
      depositos: [{ id: 'd1', driverId: 'rodman', carId: 'ad', asignacionId: 't-rodman', fecha: '2026-11-04', monto: 440000, tipo: 'garantia' }],
      multas: [{ id: 'm1', carId: 'ad', choferId: 'rodman', fecha: '2026-11-20', fechaLimitePago: '2026-12-20', monto: 1000, estado: 'pendiente' }],
    })).toEqual([]);
  });
});

describe('1. inicio del tramo distinto del contrato', () => {
  it('AD059EO: tramo actual guardado desde el 19/12 con contrato del 04/11', () => {
    const c = alquilado(); c.historialChoferes[0].desde = '2026-12-19';
    const L = revisar({ cars: [c], drivers: [rodman] });
    expect(L).toEqual([expect.objectContaining({ tipo: 'tramos', entidad: 'car', id: 'ad', titulo: 'AD059EO · Rodman Liendo', corrige: 'tramos' })]);
    expect(L[0].detalle).toContain('19/12/2026'); expect(L[0].detalle).toContain('04/11/2026');
  });
  it('AA199WE: tramo cerrado 19/12 – 21/12 cuando empezó el 28/07', () => {
    const L = de(revisar({ cars: [aa199we()], drivers: [ronny, jesus] }), 'tramos');
    expect(L).toHaveLength(1);
    expect(L[0].detalle).toBe('El historial dice que tuvo el auto del 19/12/2026 al 21/12/2026, pero su contrato empezó el 28/07/2026. En Revisar tramos se corrige con "Usar el inicio del contrato"');
  });
});

describe('2. depósitos', () => {
  const dep = m => ({ id: 'd1', driverId: 'rodman', carId: 'ad', asignacionId: 't-rodman', fecha: '2026-11-04', monto: 440000, tipo: 'garantia', ...m });
  it('acordado 0 y pagado 440.000', () => {
    const c = alquilado(); delete c.historialChoferes[0].depositoAcordado;
    const L = revisar({ cars: [c], drivers: [rodman], depositos: [dep()] });
    expect(L).toEqual([expect.objectContaining({ tipo: 'depositos', entidad: 'car', id: 'ad' })]);
    expect(L[0].detalle).toContain('falta cargar el depósito acordado · pagado $440.000. Sin ese dato no se puede saber si pagó lo que correspondía');
    expect(L[0].detalle).not.toContain('pagado de más');
  });
  it('da lo mismo que estadoDepositoTramo (atados, por auto y fecha, y sin auto)', () => {
    const casos = [[dep(), dep({ id: 'd2', monto: 60000 })], [dep({ asignacionId: '', monto: 500000 })], [dep({ asignacionId: '', carId: '', monto: 450000 })], [dep({ monto: -20000 })], [dep()], [dep({ monto: 100 })]];
    casos.forEach(depositos => {
      const L = revisar({ cars: [alquilado()], drivers: [rodman], depositos }).filter(x => x.entidad === 'car');
      const e = estadoDepositoTramo(asignacionesDeAuto(S.cars[0])[0]);
      expect(L).toHaveLength(e.pagadoDeMas > 0 || e.pagado < 0 ? 1 : 0);
      if (L.length) expect(L[0].detalle).toContain(textoEstadoDeposito(e));
    });
  });
  it('movimiento atado a un tramo que ya no existe: se corrige en Revisar depósitos', () => {
    const L = revisar({ cars: [alquilado()], drivers: [rodman], depositos: [dep({ asignacionId: 'borrado' })] });
    expect(L).toEqual([expect.objectContaining({ tipo: 'depositos', entidad: 'deposito', id: 'd1', driverId: 'rodman', corrige: 'depositos' })]);
  });
});

describe('3. fechas', () => {
  it('validez e inversión de día y mes', () => {
    expect(['2026-02-28', '2028-02-29', '2026-02-31', '2026-13-01', '31/02/2026', '2026-2-3', ''].map(fechaValida)).toEqual([true, true, false, false, false, false, false]);
    expect(['2024-10-04', '2024-10-10', '2024-10-25'].map(fechaInvertida)).toEqual(['2024-04-10', '', '']);
  });
  it('fecha que no existe, sin formato, y tramo que termina antes de empezar', () => {
    const c = alquilado({ seguro: '2027-02-31' });
    c.historialChoferes.unshift({ id: 'v', choferId: 'ronny', desde: '2026-10-20', hasta: '2026-10-01', estado: 'cerrada' });
    const L = de(revisar({ cars: [c], drivers: [rodman, ronny], payments: [cobro({ fecha: '02/12/2026' })] }), 'fechas');
    expect(L.map(x => [x.entidad, x.gravedad])).toEqual([['car', 'alta'], ['payment', 'alta'], ['car', 'alta']]);
    const T = L.map(x => x.detalle).join('\n');
    expect(T).toContain('31/02/2027 no existe en el calendario');
    expect(T).toContain('"02/12/2026" está mal escrita');
    expect(T).toContain('termina antes de empezar: 20/10/2026 – 01/10/2026');
  });
  it('fecha dudosa (año mal tipeado) y cobro con fecha futura', () => {
    const L = revisar({ cars: [alquilado({ seguro: '2062-03-01' })], drivers: [rodman], payments: [cobro({ fecha: '2027-12-02' })] });
    expect(L.map(x => [x.tipo, x.entidad])).toEqual([['fechas', 'payment'], ['fechas', 'car']]);
    expect(L[1].detalle).toContain('queda muy lejos de hoy');
  });
  it('dos fechas del mismo auto con día y mes al revés; una sola fecha (AF407KK) no se marca', () => {
    const f = { id: 'f', patente: 'AF407KK', tipo: 'financiado', choferId: 'x', inicio: '2024-10-04', monto: 100, cuotas: 260, historialChoferes: [{ id: 'f1', choferId: 'x', desde: '2024-10-04', hasta: null }] };
    const drivers = [{ id: 'x', nombre: 'Comprador' }];
    expect(revisar({ cars: [f], drivers })).toEqual([]);
    const L = revisar({ cars: [{ ...f, historialChoferes: [{ id: 'f1', choferId: 'x', desde: '2024-04-10', hasta: null }] }], drivers });
    expect(L).toHaveLength(1);
    expect(L[0].detalle).toContain('Posible día y mes al revés: Inicio del contrato 04/10/2024');
  });
  it('cobro muy anterior al tramo, con la pista del día y el mes al revés', () => {
    const L = revisar({ cars: [alquilado()], drivers: [rodman], payments: [cobro({ fecha: '2026-02-12' })] });
    expect(L).toEqual([expect.objectContaining({ tipo: 'fechas', entidad: 'payment', id: 'p1' })]);
    expect(L[0].detalle).toContain('días antes de que recibiera el auto (04/11/2026). Con el día y el mes al revés (02/12/2026) sí tenía el auto');
  });
});

describe('4. cobros sin chofer o sin tramo', () => {
  const uno = (p, otros = []) => { const L = revisar({ cars: [alquilado()].concat(otros), drivers: [rodman, ronny], payments: [cobro(p)] }); expect(L).toHaveLength(1); expect(L[0]).toMatchObject({ tipo: 'pagos', entidad: 'payment', id: 'p1' }); return L[0]; };
  it('sin chofer, con chofer, auto o tramo que no existen', () => {
    expect(uno({ choferId: '' }).detalle).toContain('no tiene chofer');
    const x = uno({ choferId: 'borrado' });
    expect(x.detalle).toContain('de un chofer que ya no existe'); expect(x.carId).toBe('ad'); expect(x.driverId).toBeUndefined();
    expect(uno({ carId: 'borrado' }).detalle).toContain('de un auto que ya no existe');
    expect(uno({ asignacionId: 'borrado' }).detalle).toContain('está anotado en un contrato que ya no está en el historial del auto');
    expect(uno({ asignacionId: 'z1' }, [{ id: 'z', patente: 'ZZ999ZZ', tipo: 'disponible', historialChoferes: [{ id: 'z1', choferId: 'rodman', desde: '2026-01-01', hasta: '2026-02-01' }] }]).detalle).toContain('está anotado en un contrato de otro auto (ZZ999ZZ)');
  });
  it('en ningún tramo de su chofer, y unos días antes del inicio (para confirmar)', () => {
    const c = { id: 'ad', patente: 'AD059EO', tipo: 'disponible', choferId: '', historialChoferes: [{ id: 'v', choferId: 'ronny', desde: '2026-08-01', hasta: '2026-09-01', estado: 'cerrada' }] };
    const L = revisar({ cars: [c], drivers: [rodman, ronny], payments: [cobro({ id: 'a', choferId: 'ronny' }), cobro({ id: 'b', choferId: 'rodman' }), cobro({ id: 'c', choferId: 'ronny', fecha: '2026-07-30' })] });
    expect(L.map(x => [x.id, x.tipo, x.gravedad])).toEqual(expect.arrayContaining([['a', 'pagos', 'media'], ['b', 'pagos', 'media'], ['c', 'pagos', 'baja']]));
    expect(L).toHaveLength(3);
  });
  it('en el tramo de otro chofer: sale de Revisar tramos y no se repite', () => {
    const c = alquilado(); c.historialChoferes.unshift({ id: 'v', choferId: 'ronny', desde: '2026-08-01', hasta: '2026-09-01', estado: 'cerrada' });
    const L = revisar({ cars: [c], drivers: [rodman, ronny], payments: [cobro({ asignacionId: 'v' })] });
    expect(L).toEqual([expect.objectContaining({ tipo: 'pagos', corrige: 'tramos' })]);
  });
});

describe('5. pago de un chofer anterior que no bajó el saldo pasado a otras deudas (AA199WE)', () => {
  const cierre = payments => de(revisar({ cars: [aa199we()], drivers: [ronnyConSaldo, jesus], payments }), 'cierre');
  it('importado después del cierre', () => {
    const L = cierre([pagoRonny({ loteImportacion: 'imp-20261223-0900-bbbb' })]);
    expect(L).toEqual([expect.objectContaining({ gravedad: 'alta', entidad: 'payment', id: 'suelto', driverId: 'ronny', corrige: 'tramos' })]);
    expect(L[0].detalle).toContain('16/12/2026 por $ 380.000');
    expect(L[0].detalle).toContain('Debería quedar en $ 224.000');
  });
  it('cargado a mano: se detecta porque la cuenta del cierre no lo descontó', () => {
    const esperado = esperadoAlquiler({ inicio: '2026-07-28', tarifas: [T350, T380], tarifasInicio: '2026-07-28' }, '2026-12-22');
    const antes = pagoRonny({ id: 'antes', fecha: '2026-11-25', monto: esperado - saldoRonny });
    expect(cierre([antes])).toEqual([]); // todo estaba descontado
    expect(cierre([antes, pagoRonny()]).map(x => [x.id, x.gravedad])).toEqual([['suelto', 'media']]);
    // Ya imputado: no se avisa más.
    expect(cierre([antes, pagoRonny({ tipo: 'cargo', imputadoACargo: { driverId: 'ronny', cargoId: 'saldo', monto: 380000, tipoAntes: 'alquiler' } })])).toEqual([]);
  });
});

describe('6. autos y contratos', () => {
  it('chofer sin contrato, contrato sin inicio ni monto, contrato sin chofer y chofer que no existe', () => {
    const L = de(revisar({ drivers: [rodman, ronny], cars: [
      { id: '1', patente: 'AA111AA', tipo: 'disponible', choferId: 'rodman' }, { id: '2', patente: 'BB222BB', tipo: 'alquiler', choferId: 'ronny', inicio: '', monto: 0 },
      { id: '3', patente: 'CC333CC', tipo: 'financiado', choferId: '' }, { id: '4', patente: 'DD444DD', tipo: 'alquiler', choferId: 'borrado', inicio: '2026-11-04', monto: 1 },
    ] }), 'contratos');
    expect(L.map(x => x.titulo + ': ' + x.detalle)).toEqual([
      'AA111AA: figura Disponible pero tiene chofer asignado (Rodman Liendo)', 'BB222BB: contrato sin monto ni fecha de inicio',
      'CC333CC: figura Financiado pero no tiene comprador asignado', 'DD444DD: Tiene asignado un chofer que ya no existe en la app. Elegí quién lo tiene ahora']);
  });
});

describe('7. otros', () => {
  it('tramos superpuestos y tramo abierto de un chofer que no es el actual', () => {
    const c = alquilado(); c.historialChoferes.unshift({ id: 'v', choferId: 'ronny', desde: '2026-08-01', hasta: null });
    const L = revisar({ cars: [c], drivers: [rodman, ronny] });
    expect(L).toEqual([expect.objectContaining({ tipo: 'tramos', gravedad: 'alta', corrige: 'tramos' })]);
    expect(L[0].detalle).toContain('el auto también figura con otro chofer'); expect(L[0].detalle).toContain('ya no es su chofer actual');
  });
});

describe('pantalla (solo lectura)', () => {
  const conRol = rol => { S.profilesEnabled = true; S.profile = { rol, activo: true }; };
  const datos = () => ({ cars: [aa199we(), alquilado({ inicio: '' })], drivers: [ronnyConSaldo, jesus, rodman], payments: [pagoRonny({ loteImportacion: 'imp-20261223-0900-bbbb' })],
    depositos: [{ id: 'd1', driverId: 'rodman', fecha: '2020-01-01', monto: 5, tipo: 'garantia' }], multas: [{ id: 'm1', carId: 'ad', choferId: 'borrado', fecha: '2026-11-20' }] });
  const modal = () => document.getElementById('modal');

  it('lista agrupada, con links a las fichas y sin nada que guarde', () => {
    const d = datos(), base = usarBaseFalsa(d); poner(d);
    const antes = JSON.stringify(COLECCIONES.map(k => S[k]));
    conRol('empleado'); revisarDatosView();
    // El "?" solo despliega la explicación.
    const acciones = [...modal().querySelectorAll('[onclick]:not(.ayuda-btn)')].map(e => e.getAttribute('onclick'));
    expect(acciones).toEqual(expect.arrayContaining(["carForm('aa')", "driverForm('ronny')", "multaForm('ad','m1')"]));
    acciones.forEach(a => expect(a).toMatch(/^(carForm|driverForm|multaForm)\('[^']+'(,'[^']+')?\)$|^closeModal\(\)$/));
    expect([...modal().querySelectorAll('button:not(.ayuda-btn)')].map(b => b.textContent.trim())).toEqual(['Cerrar']);
    expect(modal().querySelectorAll('input,select,textarea,form')).toHaveLength(0);
    expect(modal().textContent).toContain('Se corrige en Revisar tramos (lo hace un administrador)');
    expect(JSON.stringify(COLECCIONES.map(k => S[k]))).toBe(antes);
    expect(base.pedidos()).toEqual([]);
  });
  it('el administrador además puede ir a la pantalla donde se corrige', () => {
    poner(datos()); conRol('admin'); revisarDatosView();
    const acciones = [...modal().querySelectorAll('a[onclick]')].map(e => e.getAttribute('onclick'));
    expect(acciones).toEqual(expect.arrayContaining(['revisarTramosView()', 'revisarDepositosView()']));
  });
  it('escapa los textos cargados', () => {
    poner({ cars: [{ id: '1', patente: '<img src=x>', tipo: 'financiado', choferId: '' }] }); revisarDatosView();
    expect(modal().querySelector('img')).toBeNull();
  });
  it('en Para corregir la ven administrador y operador, no supervisor ni solo lectura', () => {
    const ve = rol => { conRol(rol); modal().innerHTML = ''; revisarDatosView(); const abre = modal().textContent.includes('Revisar datos'); expect(viewParaCorregir().includes('revisarDatosView()')).toBe(abre); return abre; };
    expect(['admin', 'empleado', 'supervisor', 'lectura'].map(ve)).toEqual([true, true, false, false]);
  });
});
