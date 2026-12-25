// Una misma transferencia no entra dos veces, por ningún camino de la app ni por la importación. El bot se prueba en
// cobro-foto-whatsapp.test.js con la misma regla. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { aplicarLecturaComprobante, avisoDuplicadoCobro, avisoMontoCobro, cobrarComprobantePortal, onPayTipo, payForm, savePay } from '../src/forms/payment.js';
import { cobroRepartidoForm, guardarCobroRepartido, sumarCobroRepartido } from '../src/forms/cobro-repartido.js';
import { cruzar } from '../src/forms/cruce.js';
import { planificar } from '../src/importar-asignaciones.js';
import { buscarCobroDuplicado, cobrosCargados, refsDeCobro } from '../supabase/functions/_shared/cobro-duplicado.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

const HOY = '2026-12-22', OP = '98765432101';
const viejo = o => ({ id: 'p0', carId: 'a2', choferId: 'beto', tipo: 'alquiler', monto: 77000, fecha: '2026-12-10', metodo: 'transferencia', ...o });
let base;
function armar(o = {}) {
  const d = {
    cars: [['a1', 'AA111AA', 'ana'], ['a2', 'BB222BB', 'beto']].map(([id, patente, choferId]) => ({ id, patente, tipo: 'alquiler', choferId, inicio: '2026-12-01', monto: 100000 })),
    drivers: [{ id: 'ana', nombre: 'Ana Prueba', comprobantesPortal: [{ id: '2026/x.jpg', carId: 'a1', type: 'image/jpeg', size: 1, fecha: HOY }] }, { id: 'beto', nombre: 'Beto Ensayo' }],
    payments: [viejo({ comprobanteRef: OP })], depositos: [], multas: [], ...o,
  };
  Object.assign(S, d, { gastos: [], siniestros: [], mantenimientos: [], inspecciones: [], recordatorios: [] });
  tocarDatos();
  base = usarBaseFalsa(d);
}
const el = id => document.getElementById(id);
const poner = (id, v) => { el(id).value = v; };
const plano = s => s.replace(/\u00a0/g, ' ');
const pregunta = () => plano(el('modal2').textContent);
const espera = () => new Promise(r => setTimeout(r, 0));
const nuevos = () => base.filas('payments').filter(p => p.id !== 'p0');
const leido = o => ({ esComprobante: true, monto: 100000, moneda: 'ARS', fecha: HOY, metodo: 'transferencia', pagador: 'Ana Prueba', referencia: OP, ...o });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(HOY + 'T15:00:00Z'));
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="list"></div><div id="modal"></div><div id="modal2"></div>';
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'admin@ejemplo.com' };
  settings.mesesCerrados = [];
  window.render = () => {}; window.driverForm = () => {}; window.carForm = () => {};
  armar();
});
afterEach(() => { vi.useRealTimers(); setSb(null); S.user = null; S.profilesEnabled = false; S.profile = null; settings.mesesCerrados = []; });

/* ---------- La regla ---------- */
describe('número de operación', () => {
  it('se reconoce en la nota, escrito de distintas formas', () => {
    for (const nota of ['Op. 98765432101', 'op 98765432101', 'Operación nro 98765432101 de Juan', 'operación: 98765432101', 'Comprobante N° 987-654-32101', 'Cargado por WhatsApp · Op. 98765432101 · de Ana', 'Resumen: op. 98765432101 · Transferencia', 'Op. 9876 5432 101 · de Ana', 'Op. 98765432101 2 cuotas', '98765432101']) expect(refsDeCobro({ nota }), nota).toContain(OP);
    expect(refsDeCobro({ nota: 'Op. AB 1234' })).toContain('ab1234');
    expect(refsDeCobro({ comprobanteRef: 'ab-12.34' })).toEqual(['ab1234']);
  });
  it('no confunde palabras, fechas ni montos con un número de operación', () => {
    for (const nota of ['', 'transferencia del viernes', 'Comprobante enviado por WhatsApp', 'operación del 12/12/2026', 'comprobante 12/12/2026', 'comprobante $300.000', 'op 300.000', 'Op. 12', 'Opel 20081234', 'op 0000']) expect(refsDeCobro({ nota }), nota).toEqual([]);
  });
  it('"Op. 0001 5678" no coincide con otro que empieza igual', () => {
    expect(buscarCobroDuplicado([viejo({ nota: 'Op. 0001 5678 · de Ana' })], { nota: 'Op. 0001 9999' })).toBe(null);
  });
  it('un depósito también cuenta; uno devuelto o un cobro hecho con el depósito, no', () => {
    const x = { monto: 50000, fecha: HOY, choferId: 'ana', ref: '' };
    const dep = o => cobrosCargados([], [{ id: 'd', driverId: 'ana', monto: 50000, fecha: HOY, tipo: 'garantia', ...o }]);
    expect(buscarCobroDuplicado(dep(), x).porRef).toBe(false);
    expect(buscarCobroDuplicado(dep({ monto: -50000 }), x)).toBe(null);
    expect(buscarCobroDuplicado([viejo({ choferId: 'ana', monto: 50000, fecha: HOY, metodo: 'deposito' })], x)).toBe(null);
  });
  it('un cobro repartido se compara por el total', () => {
    const G = [viejo({ monto: 30000, grupoCobro: 'g' }), viejo({ id: 'p1', monto: 20000, tipo: 'cargo', grupoCobro: 'g' })];
    expect(buscarCobroDuplicado(G, { monto: 50000, fecha: '2026-12-10', choferId: 'beto' })).toMatchObject({ porRef: false, pago: { monto: 50000, partes: 2 } });
  });
});

/* ---------- La app ---------- */
const abrir = tipo => { payForm('a1'); if (tipo) { poner('p_tipo', tipo); onPayTipo(); } poner('p_monto', '100000'); };
const CAMINOS = {
  'Registrar cobro con la referencia leída': async () => { abrir(); aplicarLecturaComprobante(leido({ referencia: '9876-5432-101' })); poner('p_nota', ''); return savePay({}); },
  'Registrar cobro con el número escrito en la nota': async () => { abrir(); poner('p_nota', 'op 98765432101'); return savePay({}); },
  'Registrar cobro en automático': async () => { abrir('auto'); aplicarLecturaComprobante(leido()); return savePay({}); },
  'Cobro repartido': async () => { cobroRepartidoForm('a1'); poner('cr_alquiler', '100000'); poner('cr_nota', 'Op. 98765432101'); return guardarCobroRepartido('a1'); },
  'Comprobante del portal': async () => { cobrarComprobantePortal('ana', '2026/x.jpg'); aplicarLecturaComprobante(leido()); return savePay({}); },
};
describe('mismo número de operación: pide confirmar', () => {
  Object.entries(CAMINOS).forEach(([nombre, guardar]) => {
    it(nombre + ': cancelar no guarda; confirmar guarda', async () => {
      const antes = JSON.stringify(S.payments[0]);
      let fin = guardar(); await espera();
      expect(pregunta()).toContain('ya está cargada');
      expect(pregunta()).toContain('$ 77.000 del 10/12/2026 de Beto Ensayo (BB222BB)');
      expect(nuevos()).toEqual([]);
      el('dup_no').click(); await fin;
      expect(nuevos()).toEqual([]);
      expect(S.drivers[0].comprobantesPortal[0].revisado).toBeUndefined();
      expect(el('modal').innerHTML).not.toBe(''); // el formulario sigue abierto con lo cargado

      fin = guardar(); await espera();
      el('dup_si').click(); await fin;
      expect(nuevos()).toHaveLength(1);
      expect(nuevos()[0]).toMatchObject({ choferId: 'ana', monto: 100000 });
      expect(JSON.stringify(S.payments.find(p => p.id === 'p0'))).toBe(antes);
    });
  });
  it('el cobro viejo que solo lo tiene en la nota también se reconoce', async () => {
    armar({ payments: [viejo({ nota: 'Op. 98765432101 · de Beto' })] });
    const fin = CAMINOS['Registrar cobro con la referencia leída'](); await espera();
    expect(pregunta()).toContain('ya está cargada');
    el('dup_no').click(); await fin;
  });
  it('cargada antes como depósito: también pregunta, y como depósito nuevo igual', async () => {
    armar({ payments: [], depositos: [{ id: 'd1', driverId: 'beto', carId: 'a2', monto: 77000, fecha: '2026-12-10', tipo: 'garantia', nota: 'Op. 98765432101' }] });
    abrir('deposito'); poner('p_monto', '100000'); poner('p_nota', 'Op. 98765432101');
    const fin = savePay({}); await espera();
    expect(pregunta()).toContain('$ 77.000');
    el('dup_no').click(); await fin;
    expect(base.filas('depositos')).toHaveLength(1);
  });
  it('el archivo del portal ya usado en otro cobro pregunta aunque no se lea el número', async () => {
    armar({ payments: [viejo({ files: [{ id: '2026/x.jpg' }] })] });
    cobrarComprobantePortal('ana', '2026/x.jpg'); poner('p_monto', '100000');
    const fin = savePay({}); await espera();
    expect(pregunta()).toContain('ya está cargada');
    el('dup_no').click(); await fin;
  });
});

it('otro número de operación: guarda sin preguntar, con la referencia', async () => {
  abrir(); aplicarLecturaComprobante(leido({ referencia: '555666777' }));
  await savePay({});
  expect(pregunta()).toBe('');
  expect(nuevos()[0].comprobanteRef).toBe('555666777');
});
it('automático desde el portal: guarda la referencia y deja el comprobante revisado', async () => {
  cobrarComprobantePortal('ana', '2026/x.jpg'); poner('p_tipo', 'auto'); onPayTipo();
  aplicarLecturaComprobante(leido({ referencia: '555666777' }));
  await savePay({});
  expect(nuevos()[0]).toMatchObject({ comprobanteRef: '555666777', files: [{ id: '2026/x.jpg' }] });
  expect(S.drivers[0].comprobantesPortal[0]).toMatchObject({ revisado: true, pagoId: nuevos()[0].id });
});
it('solo mismo monto, fecha y chofer: avisa en el formulario y guarda sin preguntar', async () => {
  armar({ payments: [viejo({ carId: 'a1', choferId: 'ana', monto: 100000, fecha: HOY })] });
  abrir(); avisoMontoCobro();
  // El monto, la fecha y el chofer ya se ven en el formulario: el aviso no los repite.
  expect(el('p_duplicado').style.display).toBe('');
  expect(plano(el('p_duplicado').textContent)).toBe('Ya hay un cobro igual en esta fecha Si es otro pago, guardalo igual.');
  await savePay({});
  expect(pregunta()).toBe('');
  expect(nuevos()).toHaveLength(1);
  cobroRepartidoForm('a1'); poner('cr_alquiler', '100000'); sumarCobroRepartido();
  expect(el('cr_duplicado').textContent).toContain('Ya hay un cobro igual');
});
it('el aviso aparece al escribir el número y se va si no coincide', () => {
  abrir(); poner('p_nota', 'Op. 98765432101'); avisoDuplicadoCobro();
  expect(plano(el('p_duplicado').textContent)).toContain('ya está cargada $ 77.000 del 10/12/2026 de Beto Ensayo (BB222BB)');
  poner('p_nota', 'Op. 111222333'); avisoDuplicadoCobro();
  expect(el('p_duplicado').style.display).toBe('none');
});
it('de Registrar cobro a Cobro repartido no se pierde el número de operación', () => {
  abrir(); poner('p_nota', 'Op. 98765432101');
  cobroRepartidoForm('a1');
  expect(el('cr_nota').value).toBe('Op. 98765432101');
  expect(el('cr_duplicado').textContent).toContain('ya está cargada');
});
it('doble toque en Guardar: entra una sola vez', async () => {
  abrir(); poner('p_nota', 'Op. 111222333');
  await Promise.all([savePay({}), savePay({})]);
  expect(nuevos()).toHaveLength(1);
  cobroRepartidoForm('a1'); poner('cr_alquiler', '5000'); poner('cr_nota', 'Op. 444555666');
  await Promise.all([guardarCobroRepartido('a1'), guardarCobroRepartido('a1')]);
  expect(nuevos()).toHaveLength(2);
});
it('mes cerrado para un operador y usuario de solo lectura: no pregunta ni guarda', async () => {
  S.profilesEnabled = true;
  for (const [rol, meses] of [['empleado', ['2026-12']], ['lectura', []]]) {
    S.profile = { rol, activo: true }; settings.mesesCerrados = meses;
    abrir(); poner('p_nota', 'Op. 98765432101');
    if (rol === 'lectura') { const { rolSoloLectura } = await import('../src/consulta.js'); expect(rolSoloLectura()).toBe(true); }
    await savePay({});
    expect(pregunta()).toBe('');
    expect(nuevos()).toEqual([]);
  }
});
it('cruce con el banco: entre dos cobros iguales elige el del número de operación, aunque esté en la nota', () => {
  const P = [viejo({ id: 'x' }), viejo({ id: 'y', nota: 'Op. 987-654-32101' })];
  expect(cruzar([{ fecha: '2026-12-10', monto: 77000, descripcion: '', referencia: OP }], P).ok[0].p.id).toBe('y');
});

/* ---------- Importación ---------- */
describe('importación de pagos', () => {
  let n = 0;
  const fila = (_fila, o) => ({ _fila, patente: 'BB222BB', chofer: 'Beto Ensayo', fecha: '10/12/2026', monto: '77000', concepto: 'semana', medio_de_pago: 'transferencia', ...o });
  const plan = (...filas) => planificar('pagos', filas, { ...S, hoy: HOY, uid: () => 'u' + (++n) });
  it('mismo número con otro monto o fecha: queda como posible duplicado, sin tildar', () => {
    const p = plan(fila(2, { monto: '80000', fecha: '11/12/2026', observaciones: 'op 98765432101' }));
    expect(p.acciones).toEqual([]);
    expect(p.posiblesDuplicados).toHaveLength(1);
    expect(p.posiblesDuplicados[0].msg).toContain('ya hay un cobro con ese número de operación (77000 del 10/12/2026 de Beto Ensayo)');
  });
  it('igual en todo: ya estaba; con otro número de operación, decide el administrador', () => {
    expect(plan(fila(2, { observaciones: 'Op. 98765432101' })).avisos[0].ya).toBe(true);
    const p = plan(fila(2, { observaciones: 'Op. 111222333' }));
    expect([p.acciones.length, p.posiblesDuplicados.length, p.avisos.length]).toEqual([0, 1, 0]);
    // Si las dos transferencias están en el archivo, una ya estaba y la otra se carga.
    const q = plan(fila(2, { observaciones: 'Op. 111222333' }), fila(3, { observaciones: 'Op. 98765432101' }));
    expect(q.acciones.map(a => a.fila)).toEqual([2]);
  });
  it('mismo monto, fecha y chofer en otro concepto: avisa y se carga', () => {
    const p = plan(fila(2, { concepto: 'depósito' }));
    expect(p.acciones).toHaveLength(1);
    expect(p.avisos[0].msg).toContain('ya hay un cobro por el mismo monto');
    expect(p.avisos[0].ya).toBeUndefined();
  });
  it('una transferencia repartida en varias filas entra entera, también al reintentar la que faltó', () => {
    const F = [fila(2, { monto: '50000', concepto: 'depósito', observaciones: 'Op. 555666777' }), fila(3, { monto: '60000', observaciones: 'Op. 555666777' })];
    const p = plan(...F);
    expect(p.acciones.map(a => a.fila)).toEqual([2, 3]);
    S.payments = S.payments.concat(p.acciones[1].pago); tocarDatos();
    expect(plan(...F).acciones.map(a => a.fila)).toEqual([2]);
  });
  it('el mismo número en otra fila con otra fecha: posible duplicado', () => {
    const p = plan(fila(2, { monto: '60000', observaciones: 'Op. 555666777' }), fila(3, { monto: '60000', fecha: '11/12/2026', observaciones: 'op 555-666-777' }));
    expect(p.acciones.map(a => a.fila)).toEqual([2]);
    expect(p.posiblesDuplicados[0].msg).toContain('mismo número de operación que la fila 2');
  });
});
