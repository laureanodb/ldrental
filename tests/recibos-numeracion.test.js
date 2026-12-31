// Número de los recibos: el guardado en el cobro, el que asigna la base (sql/fase_recibos_numeracion.sql) o, sin esa
// migración, el contador de los ajustes. Y el recibo del portal, que tiene que ser el mismo PDF. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { S } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { reciboPDF, reciboCompartir } from '../src/recibo.js';
import { descargarReciboPortal } from '../src/portal.js';
import { estadoParte, parteDeCambio } from '../supabase/functions/_shared/deshacer-carga.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';
import { cargarFuncion } from './helpers/funciones.js';

// PDF de mentira: anota todo lo que se dibuja.
const pdfs = vi.hoisted(() => []);
vi.mock('jspdf', () => ({ jsPDF: class {
  constructor() {
    const pdf = { pasos: [], archivo: '' }; pdfs.push(pdf);
    return new Proxy({}, { get: (_t, k) => k === 'internal' ? { pageSize: { getWidth: () => 148, getHeight: () => 210 } }
      : k === 'splitTextToSize' ? t => [t] : k === 'getNumberOfPages' ? () => 1 : k === 'getImageProperties' ? () => ({ width: 200, height: 100 })
      : k === 'save' ? n => { pdf.archivo = n; } : (...a) => { pdf.pasos.push([k, ...a]); } });
  }
} }));
const plano = s => String(s).replace(/\u00a0/g, ' ');
const textos = pdf => pdf.pasos.filter(x => x[0] === 'text').map(x => plano(x[1]));

const EMPRESA = { companyName: 'Flota Inventada', companyLogo: 'data:image/png;base64,AAAA', companyPhone: '1155550000', pagoCuit: '30111222339', colorPortal: '#112233', sitioEmpresa: { direccion: 'Calle Falsa 123' } };
const COBRO = { id: 'p1', carId: 'a1', choferId: 'ana', fecha: '2026-12-02', monto: 100000, tipo: 'alquiler', metodo: 'transferencia', nota: 'Semana 1' };
const PARTES = [
  { ...COBRO, id: 'g1', grupoCobro: 'G', monto: 50000, nota: '' },
  { ...COBRO, id: 'g2', grupoCobro: 'G', monto: 30000, tipo: 'multa', multaIds: ['m1', 'm2'], nota: '' },
  { ...COBRO, id: 'g3', grupoCobro: 'G', monto: 20000, tipo: 'cargo', imputadoACargo: { cargoId: 'x', monto: 20000, tipoAntes: 'alquiler' }, nota: '' },
];
let base;
// `enBase`: cómo está en la base, si es distinto de lo que tiene este celular.
function armar(payments, enBase = payments) {
  const d = { cars: [{ id: 'a1', patente: 'AA 111 AA', tipo: 'alquiler', choferId: 'ana' }], drivers: [{ id: 'ana', nombre: 'Ana Prueba', portalToken: 'tok' }] };
  Object.assign(S, d, { payments });
  tocarDatos();
  base = usarBaseFalsa({ ...d, payments: enBase, app_settings: [] });
}
const local = id => S.payments.find(p => p.id === id), guardado = id => base.filas('payments').find(p => p.id === id);
const guardados = () => base.pedidos().filter(x => x.tabla === 'payments' && x.op !== 'select').length;
const contador = () => (settings.docNumeros || {}).recibo;
const terminar = () => new Promise(ok => setTimeout(ok, 30)); // el número se guarda después de bajar el PDF
const sacar = async id => { await reciboPDF(id); await terminar(); return pdfs.at(-1); };
const sinInternet = () => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
const conNumero = (L, n) => L.map(p => ({ ...p, reciboNumero: n }));

let antes;
beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
  document.querySelectorAll('.toast').forEach(t => t.remove());
  localStorage.clear(); pdfs.length = 0;
  S.user = null; S.profilesEnabled = false; S.profile = null; window.render = () => {};
  antes = { ...settings };
  Object.assign(settings, EMPRESA, { docNumeros: { recibo: 40 }, mesesCerrados: [] });
});
afterEach(() => { Object.keys(settings).forEach(k => { if (!(k in antes)) delete settings[k]; }); Object.assign(settings, antes); vi.restoreAllMocks(); });

describe('qué número lleva el recibo de la app', () => {
  it('el guardado en el cobro: no lee la base ni toca el contador', async () => {
    armar([{ ...COBRO, reciboNumero: 'REC-00000007' }]);
    expect((await sacar('p1')).archivo).toBe('recibo-REC-00000007-AA111AA.pdf');
    expect(base.pedidos().filter(x => x.tabla === 'payments')).toEqual([]);
    expect(contador()).toBe(40);
  });
  it('si este celular no lo tiene, el que asignó la base: no suma el contador ni vuelve a guardar el cobro', async () => {
    armar([COBRO], [{ ...COBRO, reciboNumero: 'REC-00000099' }]);
    expect((await sacar('p1')).archivo).toContain('REC-00000099');
    expect(contador()).toBe(40);
    expect(guardados()).toBe(0);
    expect(local('p1').reciboNumero).toBe('REC-00000099');
  });
  it('compartir usa el mismo número', async () => {
    armar([COBRO], [{ ...COBRO, reciboNumero: 'REC-00000099' }]);
    await reciboCompartir('p1'); await terminar();
    expect(pdfs.at(-1).archivo).toContain('REC-00000099');
    expect(contador()).toBe(40);
  });
  it('mes cerrado: el de la base se usa igual, sin guardar nada', async () => {
    settings.mesesCerrados = ['2026-12'];
    armar([COBRO], [{ ...COBRO, reciboNumero: 'REC-00000099' }]);
    expect((await sacar('p1')).archivo).toContain('REC-00000099');
    expect(guardados()).toBe(0);
  });
});

describe('sin la migración, como siempre', () => {
  it('suma el contador, guarda el número en el cobro y el próximo recibo sale igual', async () => {
    armar([COBRO]);
    expect((await sacar('p1')).archivo).toBe('recibo-REC-00000041-AA111AA.pdf');
    expect(contador()).toBe(41);
    expect(guardado('p1')).toEqual({ ...COBRO, reciboNumero: 'REC-00000041' });
    expect((await sacar('p1')).archivo).toContain('REC-00000041');
    expect(contador()).toBe(41);
  });
  it('mes cerrado: sale con número pero no lo guarda', async () => {
    settings.mesesCerrados = ['2026-12'];
    armar([COBRO]);
    expect((await sacar('p1')).archivo).toContain('REC-00000041');
    expect(guardado('p1').reciboNumero).toBeUndefined();
    expect(local('p1').reciboNumero).toBeUndefined();
  });
  it('sin conexión sale igual y el número queda en la cola', async () => {
    armar([COBRO], [{ ...COBRO, reciboNumero: 'REC-00000099' }]); sinInternet();
    expect((await sacar('p1')).archivo).toContain('REC-00000041');
    expect(local('p1').reciboNumero).toBe('REC-00000041');
    expect(base.pedidos().filter(x => x.tabla === 'payments')).toEqual([]);
  });
  it('si la base da error al leer, el recibo sale igual', async () => {
    armar([COBRO]); base.fallar('payments', 'se cayó');
    expect((await sacar('p1')).archivo).toContain('REC-00000041');
  });
  it('si la base ya tenía otro número, después de guardar queda el de la base y avisa', async () => {
    armar([COBRO]);
    // La primera lectura falla y, al guardar, la base conserva el suyo (como hace el trigger).
    const from = base.cliente.from; let lecturas = 0;
    base.cliente.from = t => {
      const q = from(t); if (t !== 'payments') return q;
      const uno = q.maybeSingle.bind(q);
      q.maybeSingle = () => (++lecturas === 1 ? Promise.reject(new Error('Failed to fetch')) : uno());
      const update = q.update.bind(q), upsert = q.upsert.bind(q), con = v => ({ ...v, data: { ...v.data, reciboNumero: 'REC-00000099' } });
      q.update = v => update(con(v)); q.upsert = (v, o) => upsert(con(v), o);
      return q;
    };
    await sacar('p1');
    expect(local('p1').reciboNumero).toBe('REC-00000099');
    expect(document.body.textContent).toContain('REC-00000099');
  });
});

describe('cobro repartido', () => {
  it('desde cualquiera de las partes sale el mismo recibo, con el mismo número y el total', async () => {
    armar(PARTES, conNumero(PARTES, 'REC-00000050'));
    const salidas = [];
    for (const p of PARTES) salidas.push(await sacar(p.id));
    salidas.forEach(x => expect(x.pasos).toEqual(salidas[0].pasos));
    expect(textos(salidas[0])).toEqual(['Flota Inventada', 'CUIT 30-11122233-9 · Tel. 1155550000 · Calle Falsa 123', 'Recibo de cobro', 'N° REC-00000050 · 02/12/2026',
      'Fecha:', '02/12/2026', 'Auto:', 'AA 111 AA', 'Chofer:', 'Ana Prueba', 'Concepto:', 'Cobro aplicado a:',
      '   Alquiler semanal', '$ 50.000', '   Multas (2)', '$ 30.000', '   Alquiler (saldo del contrato)', '$ 20.000', 'Método de pago:', 'Transferencia',
      'Monto: $ 100.000', 'Flota Inventada · N° REC-00000050', 'Página 1 de 1']);
    expect(contador()).toBe(40);
  });
});

describe('recibo del portal del chofer', () => {
  const pedirPortal = async (payments, cfg = EMPRESA) => {
    const db = { cars: JSON.parse(JSON.stringify(S.cars)), drivers: JSON.parse(JSON.stringify(S.drivers)), payments: JSON.parse(JSON.stringify(payments)), app_settings: [{ id: 'main', ...cfg }], gastos: [], depositos: [], multas: [], mantenimientos: [] };
    const j = await cargarFuncion('portal-chofer', db).pedir('http://f/?id=ana&t=tok');
    expect(j.ok).toBe(true);
    expect(db.payments).toEqual(payments); // el portal nunca escribe en los cobros
    return j;
  };
  const portal = async (j, id) => { await descargarReciboPortal(j, j.pagos.find(p => p.id === id)); return pdfs.at(-1); };
  // En el celular del chofer no hay ajustes de la empresa: todo tiene que venir de la función.
  const comoChofer = () => ['companyName', 'companyLogo', 'companyPhone', 'pagoCuit', 'colorPortal', 'sitioEmpresa'].forEach(k => { settings[k] = ''; });

  const CASOS = {
    'uno común': [{ ...COBRO }],
    'cuota en dólares pagada en pesos': [{ ...COBRO, tipo: 'cuota', monto: 250, pesos: 300000, cotizacion: 1200, parcial: true }],
    'con tarjeta de crédito, sin nota': [{ ...COBRO, metodo: 'credito', nota: '' }],
    'de un auto que ya no tiene': [{ ...COBRO, carId: 'otro' }],
    'saldo de un contrato cerrado': [{ ...COBRO, tipo: 'cargo', imputadoACargo: { cargoId: 'x', monto: 100000 } }],
    repartido: PARTES,
  };
  it.each(Object.keys(CASOS))('es el mismo PDF que el de la app: %s', async nombre => {
    const L = conNumero(CASOS[nombre], 'REC-00000012');
    armar(L);
    S.cars.push({ id: 'otro', patente: 'BB 222 BB', tipo: 'disponible', choferId: '' }); tocarDatos();
    const app = await sacar(L[0].id), j = await pedirPortal(L);
    comoChofer();
    const p = await portal(j, L[0].id);
    expect(p.pasos).toEqual(app.pasos);
    expect(p.archivo).toBe(app.archivo);
    expect(p.pasos.some(x => x[0] === 'addImage' && x[1] === EMPRESA.companyLogo)).toBe(true);
  });
  it('sin número: sale con logo, sin inventar uno ni tocar el contador', async () => {
    armar([COBRO]);
    const j = await pedirPortal([COBRO]);
    expect(j.pagos[0]).toMatchObject({ id: 'p1', reciboNumero: '', grupoCobro: '' });
    const p = await portal(j, 'p1');
    expect(textos(p).join('\n')).not.toMatch(/N°|REC-/);
    expect(p.pasos.some(x => x[0] === 'addImage')).toBe(true);
    expect(p.archivo).toBe('recibo-AA111AA-2026-12-02.pdf');
    expect(contador()).toBe(40);
    expect(base.pedidos()).toEqual([]);
  });
  it('repartido con número en una sola parte: vale para todas, porque es un solo recibo', async () => {
    const L = [PARTES[0], { ...PARTES[1], reciboNumero: 'REC-00000050' }, PARTES[2]];
    armar(L);
    const j = await pedirPortal(L);
    expect(j.pagos.map(p => p.reciboNumero)).toEqual(Array(3).fill('REC-00000050'));
  });
  it('con la función sin publicar (sin los campos nuevos) también sale', async () => {
    comoChofer();
    await descargarReciboPortal({ nombre: 'Ana Prueba', companyName: 'Flota Inventada', companyLogo: EMPRESA.companyLogo }, { fecha: '2026-12-02', monto: 100000, tipo: 'alquiler', metodoLabel: 'Efectivo', patente: 'AA 111 AA' });
    expect(textos(pdfs.at(-1))).toEqual(expect.arrayContaining(['Flota Inventada', 'AA 111 AA', 'Ana Prueba', 'Alquiler semanal', 'Efectivo', 'Monto: $ 100.000']));
    expect(textos(pdfs.at(-1)).join()).not.toContain('N°');
  });
  it('no muestra cobros de otro chofer aunque compartan el grupo', async () => {
    const L = [PARTES[0], { ...PARTES[1], choferId: 'beto' }];
    armar(L);
    const j = await pedirPortal(L);
    expect(j.pagos).toHaveLength(1);
    expect(j.pagos[0].partes).toEqual([]);
  });
});

describe('deshacer del bot con el número que agrega la base', () => {
  const p = parteDeCambio({ col: 'payments', id: 'p1', antes: null, despues: COBRO });
  it('el número solo no cuenta como un cambio de otra persona; un monto distinto sí', () => {
    expect(estadoParte(p, { ...COBRO, reciboNumero: 'REC-00000001' })).toBe('pendiente');
    expect(estadoParte(p, { ...COBRO, reciboNumero: 'REC-00000001', monto: 1 })).toBe('cambiada');
  });
});

describe('sql/fase_recibos_numeracion.sql', () => {
  const crudo = readFileSync('sql/fase_recibos_numeracion.sql', 'utf8');
  const sql = crudo.replace(/--.*$/gm, '').toLowerCase().replace(/\s+/g, ' ');
  it('solo agrega: no borra, no cambia tablas ni permisos', () => {
    expect(sql).not.toMatch(/\b(delete|drop|truncate|alter|policy|grant|cascade)\b/);
    // Lo único que se restringe es lo que crea este mismo archivo.
    (sql.match(/revoke all on \w+ public\.\w+/g)).forEach(x => expect(x).toMatch(/asignar_numero_recibo|recibo_numero_seq/));
    expect(sql.match(/\bupdate public\.\w+ set [^;]+/g)).toEqual(['update public.payments set data = data where id = r.id']);
  });
  it('se puede volver a correr y corre todo junto', () => {
    (sql.match(/create (sequence|index|function|trigger|or replace \w+|unique)( if not exists)?/g)).forEach(x => expect(x).toMatch(/if not exists|or replace/));
    expect(sql).not.toContain('unique');
    expect(sql.trim().startsWith('begin;')).toBe(true);
    expect(sql).toContain('commit;');
  });
  it('la función tiene search_path fijo, mira altas y cambios, y usa el formato de siempre', () => {
    expect(sql).toContain('security definer set search_path = public, pg_temp');
    expect(sql).toContain('before insert or update on public.payments');
    expect(crudo).toContain("'REC-' || lpad(");
  });
});
