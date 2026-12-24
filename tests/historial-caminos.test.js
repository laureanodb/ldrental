// Cada camino que guarda un auto, un chofer, un cobro o una multa tiene que dejar su detalle en el historial de
// cambios: la app, el bot de WhatsApp y las funciones del servidor. Datos inventados y todo en memoria.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { save, remove, saveMany, guardarLote, guardarImportacion, flushQueue, load } from '../src/data.js';
import { getQueue, setQueue } from '../src/offline.js';
import { patchDoc, addLink, delFile } from '../src/files.js';
import { settings } from '../src/settings.js';
import { diferencias, TABLA_HISTORIAL } from '../src/historial-cambios.js';
import { historialCambiosView } from '../src/forms/historial-cambios-ui.js';
import { carForm } from '../src/forms/car.js';
import { driverForm, saveDriver } from '../src/forms/driver.js';
import { multaForm, saveMulta } from '../src/forms/multa.js';
import { toggleDepositado } from '../src/forms/payment.js';
import { restaurarPapelera } from '../src/forms/papelera.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';
import { cargarFuncion, whatsapp } from './helpers/funciones.js';

const esperar = () => new Promise(r => setTimeout(r, 5));
const conInternet = si => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => si });
const DATOS = {
  cars: [{ id: 'c1', patente: 'AB123CD', tipo: 'disponible', km: 1000, color: 'Blanco' }],
  drivers: [{ id: 'd1', nombre: 'Ana Prueba', tel: '+5491155550101', docs: { lic: false, dni: true } }],
  payments: [{ id: 'p1', carId: 'c1', choferId: 'd1', fecha: '2026-12-16', monto: 330000, tipo: 'alquiler', depositado: false }],
  multas: [{ id: 'm1', carId: 'c1', choferId: 'd1', numeroActa: 'Q1', fecha: '2026-12-01', monto: 85000, estado: 'pendiente' }],
};
let base;
const historial = async (tabla, id) => { await esperar(); return base.filas(TABLA_HISTORIAL).filter(h => (!tabla || h.tabla === tabla) && (!id || h.registro_id === id)); };
const texto = () => document.getElementById('hc_lista').textContent;

describe('la app', () => {
  beforeEach(async () => {
    document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div><div id="toast"></div>';
    localStorage.clear(); setQueue([]);
    S.profilesEnabled = false; S.profile = null; S.user = { id: 'u1', email: 'operador@ejemplo.com' };
    ['gastos', 'depositos', 'siniestros', 'mantenimientos', 'inspecciones', 'recordatorios', 'sanciones', 'encuestas', 'repuestos', 'proveedores'].forEach(c => { S[c] = []; });
    Object.keys(DATOS).forEach(c => { S[c] = []; });
    base = usarBaseFalsa(JSON.parse(JSON.stringify(DATOS)));
    settings.mesesCerrados = []; settings.papelera = [];
    window.render = () => {};
    for (const c of Object.keys(DATOS)) await load(c);
    tocarDatos();
  });
  afterEach(() => { settings.mesesCerrados = []; S.user = null; S.profilesEnabled = false; S.profile = null; setQueue([]); conInternet(true); });

  it('adjuntar y quitar un archivo o un link queda anotado en las cuatro tablas', async () => {
    for (const [col, id] of [['cars', 'c1'], ['drivers', 'd1'], ['payments', 'p1'], ['multas', 'm1']]) {
      expect(await patchDoc(col, id, { files: [{ id: 'f1', name: 'acta.pdf', link: 'https://ejemplo.com/a' }] })).toBe(true);
      await delFile(col, id, 'f1');
      const H = await historial(col, id);
      expect(H.map(h => [h.campo, h.origen, h.user_email])).toEqual([['files', 'manual', 'operador@ejemplo.com'], ['files', 'manual', 'operador@ejemplo.com']]);
      expect(H[0]).toMatchObject({ valor_anterior: null, valor_nuevo: [{ name: 'acta.pdf' }] });
      expect(H[1].valor_nuevo).toEqual([]);
    }
  });
  it('guardar un link desde la ficha del chofer tilda el documento y anota las dos cosas', async () => {
    document.getElementById('modal').innerHTML = '<div id="files"></div><select id="f_cat"><option value="lic" selected>Lic</option></select><input id="f_link" value="https://ejemplo.com/lic">';
    await addLink('drivers', 'd1');
    expect((await historial('drivers', 'd1')).map(h => h.campo)).toEqual(['docs', 'files']);
    expect(S.drivers[0].docs).toEqual({ lic: true, dni: true });
  });
  it('los archivos respetan solo lectura, mes cerrado y la cola sin conexión', async () => {
    S.profilesEnabled = true; S.profile = { rol: 'lectura', activo: true };
    expect(await patchDoc('cars', 'c1', { files: [{ id: 'f1' }] })).toBe(false);
    S.profile = { rol: 'empleado', activo: true }; settings.mesesCerrados = ['2026-12'];
    expect(await patchDoc('payments', 'p1', { files: [{ id: 'f1' }] })).toBe(false);
    expect(await historial()).toEqual([]);
    settings.mesesCerrados = []; conInternet(false);
    expect(await patchDoc('payments', 'p1', { files: [{ id: 'f1' }] })).toBe(true);
    expect(getQueue()).toHaveLength(1);
    conInternet(true); await flushQueue();
    expect(await historial()).toEqual([expect.objectContaining({ tabla: 'payments', campo: 'files', origen: 'sin_conexion' })]);
  });

  it('editar un chofer desde su ficha anota solo lo que cambió', async () => {
    driverForm('d1');
    document.getElementById('d_notas').value = 'Prefiere mensajes';
    await saveDriver('d1');
    const H = await historial('drivers', 'd1');
    expect(H.find(h => h.campo === 'notas')).toMatchObject({ accion: 'modificado', valor_nuevo: 'Prefiere mensajes' });
    expect(H.some(h => ['nombre', 'tel', 'files'].includes(h.campo))).toBe(false);
    await historialCambiosView('drivers', 'd1', 'Ana Prueba');
    expect(texto()).toContain('Prefiere mensajes');
  });
  it('editar una multa y marcar un cobro como depositado también', async () => {
    multaForm('c1', 'm1');
    document.getElementById('mu_monto').value = '90000';
    await saveMulta('m1');
    expect((await historial('multas', 'm1')).find(h => h.campo === 'monto')).toMatchObject({ valor_anterior: 85000, valor_nuevo: 90000 });
    await toggleDepositado('p1');
    expect(await historial('payments', 'p1')).toEqual([expect.objectContaining({ campo: 'depositado', valor_anterior: false, valor_nuevo: true })]);
  });
  it('un guardado que no cambia nada, o solo un dato reservado, igual queda anotado y lo explica', async () => {
    await save('drivers', Object.assign({}, S.drivers[0]));
    await save('drivers', Object.assign({}, S.drivers[0], { portalToken: 'secreto123' }));
    const H = await historial('drivers', 'd1');
    expect(H.map(h => [h.accion, h.campo, h.valor_nuevo.resumen])).toEqual([['modificado', null, 'Se guardó sin cambiar ningún dato'], ['modificado', null, 'Cambió un dato interno que no se muestra']]);
    expect(JSON.stringify(H)).not.toContain('secreto123');
    await historialCambiosView('drivers', 'd1', 'Ana');
    expect(texto()).toContain('Se guardó sin cambiar ningún dato');
    expect(texto()).not.toContain('sin detalle');
  });
  it('el orden de las claves que devuelve la base no cuenta como cambio', () => {
    expect(diferencias({ docs: { a: 1, bb: [{ x: 1, y: 2 }] } }, { docs: { bb: [{ y: 2, x: 1 }], a: 1 } })).toEqual([]);
  });

  it('importar: altas en lote y cambios, con origen importación y en un solo pedido', async () => {
    const antes = base.pedidos().length;
    await guardarLote('multas', Array.from({ length: 150 }, (_, i) => ({ id: 'n' + i, monto: 1000 + i })), 'importacion_csv_multas');
    const H = await historial('multas');
    expect(H).toHaveLength(150);
    expect(H.every(h => h.accion === 'creado' && h.origen === 'importacion')).toBe(true);
    expect(base.pedidos().slice(antes).filter(p => p.tabla === TABLA_HISTORIAL)).toHaveLength(1);
    await guardarImportacion('payments', Object.assign({}, S.payments[0], { monto: 300000 }));
    await save('multas', Object.assign({}, S.multas[0], { estado: 'pagada' }), { origen: 'importacion' });
    expect(await historial('payments')).toEqual([expect.objectContaining({ campo: 'monto', origen: 'importacion' })]);
    expect(await historial('multas', 'm1')).toEqual([expect.objectContaining({ campo: 'estado', origen: 'importacion' })]);
  });
  it('restaurar una copia: anota lo que cambió y no lo que quedó igual', async () => {
    await saveMany('cars', [Object.assign({}, S.cars[0], { color: 'Rojo' }), { id: 'c2', patente: 'AC456EF' }]);
    await saveMany('payments', [Object.assign({}, S.payments[0])]);
    expect((await historial()).map(h => [h.registro_id, h.accion, h.campo, h.origen])).toEqual([['c1', 'modificado', 'color', 'restauracion'], ['c2', 'creado', null, 'restauracion']]);
  });
  it('borrar y recuperar de la papelera', async () => {
    window.closeModal = () => {};
    await remove('multas', 'm1');
    await restaurarPapelera(settings.papelera[0].id);
    expect((await historial('multas', 'm1')).map(h => [h.accion, h.origen])).toEqual([['eliminado', 'manual'], ['creado', 'restauracion']]);
  });
  it('sin conexión: crear, cambiar y borrar se anotan al sincronizar; una cola vieja sin "antes" no inventa un alta', async () => {
    conInternet(false);
    await save('multas', { id: 'm9', carId: 'c1', monto: 1 });
    await save('multas', { id: 'm9', carId: 'c1', monto: 2 });
    await remove('multas', 'm9');
    setQueue(getQueue().concat([{ type: 'save', col: 'cars', obj: { id: 'c1', patente: 'AB123CD' } }]));
    conInternet(true); await flushQueue();
    const H = await historial();
    expect(H.map(h => [h.tabla, h.accion, h.campo])).toEqual([['multas', 'creado', null], ['multas', 'modificado', 'monto'], ['multas', 'eliminado', null]]);
    expect(H.every(h => h.origen === 'sin_conexion')).toBe(true);
  });
  it('si otra persona guardó en el medio, solo se anota a mi nombre lo que cambié yo', async () => {
    await base.cliente.from('cars').update({ data: { patente: 'AB123CD', tipo: 'disponible', km: 5000, color: 'Blanco' }, updated_at: '2027-01-01T00:00:00.000Z' }).eq('id', 'c1');
    await save('cars', Object.assign({}, S.cars[0], { color: 'Gris' }));
    expect(S.cars[0]).toMatchObject({ km: 5000, color: 'Gris' });
    expect((await historial('cars', 'c1')).map(h => h.campo)).toEqual(['color']);
  });
  it('si la base rechaza la anotación, el guardado queda y la pantalla lo avisa', async () => {
    base.fallar(TABLA_HISTORIAL, 'new row violates row-level security policy');
    expect(await save('cars', Object.assign({}, S.cars[0], { color: 'Gris' }))).toBe(true);
    await esperar();
    base.arreglar(TABLA_HISTORIAL);
    await historialCambiosView('cars', 'c1', 'AB123CD');
    expect(texto()).toContain('no se pudo anotar un cambio');
    expect(texto()).toContain('row-level security');
    await save('cars', Object.assign({}, S.cars[0], { color: 'Negro' })); await esperar();
    await historialCambiosView('cars', 'c1', 'AB123CD');
    expect(texto()).not.toContain('no se pudo anotar');
  });

  describe('una sola pantalla de historial', () => {
    const auditar = o => base.cliente.from('audit_log').insert(Object.assign({ tabla: 'cars', registro_id: 'c1', accion: 'guardado', user_email: 'operador@ejemplo.com' }, o));
    const anotar = o => base.cliente.from(TABLA_HISTORIAL).insert(Object.assign({ tabla: 'cars', registro_id: 'c1', accion: 'modificado', campo: 'color', valor_anterior: 'Blanco', valor_nuevo: 'Gris', origen: 'manual', user_email: 'operador@ejemplo.com' }, o));

    it('la ficha del auto tiene un solo botón, con nombre claro', () => {
      carForm('c1');
      const h = document.getElementById('modal').innerHTML;
      expect(h.match(/historialCambiosView\(/g)).toHaveLength(1);
      expect(h).toContain('Historial de cambios (quién cambió qué)');
      expect(h).not.toContain('Ver historial completo de cambios');
    });
    it('los guardados viejos se ven "sin detalle"; los que tienen detalle no se repiten', async () => {
      await auditar({ created_at: '2026-10-01T12:00:00.000Z' });
      await auditar({ created_at: '2026-10-02T12:00:00.000Z', accion: 'sensible:cambió el monto de AB123CD' });
      await auditar({ created_at: '2026-12-20T12:00:00.000Z' });
      await anotar({ created_at: '2026-12-20T12:00:01.000Z' });
      await historialCambiosView('cars', 'c1', 'AB123CD');
      const t = texto();
      expect(t.match(/Guardado \(sin detalle, registro anterior\)/g)).toHaveLength(1);
      expect(t).toContain('Aviso · cambió el monto de AB123CD');
      expect(t).toContain('Antes: BlancoDespués: Gris');
      expect(t.indexOf('Cambió · Color')).toBeLessThan(t.indexOf('sin detalle')); // lo más nuevo arriba
    });
    it('también en choferes, multas y la lista de cobros, en vez de "Todavía no hay cambios"', async () => {
      await auditar({ tabla: 'drivers', registro_id: 'd1', created_at: '2026-10-01T12:00:00.000Z' });
      await auditar({ tabla: 'payments', registro_id: 'p1', created_at: '2026-10-01T12:00:00.000Z' });
      await auditar({ tabla: 'payments', registro_id: null, accion: 'restauracion_masiva(3)', created_at: '2026-10-01T12:00:00.000Z' });
      await historialCambiosView('drivers', 'd1', 'Ana');
      expect(texto()).toContain('Guardado (sin detalle, registro anterior)');
      await historialCambiosView('payments', '', 'Cobros');
      expect(texto()).toContain('16/12/2026 · AB123CD · $ 330.000');
      expect(texto()).not.toContain('restauracion_masiva');
      await historialCambiosView('multas', 'm1', 'Multa');
      expect(texto()).toContain('Todavía no hay cambios registrados para este registro');
    });
    it('el operador no pide la auditoría, que es solo del administrador', async () => {
      await auditar({ created_at: '2026-10-01T12:00:00.000Z' });
      S.profilesEnabled = true; S.profile = { rol: 'empleado', activo: true };
      const antes = base.pedidos().length;
      await historialCambiosView('cars', 'c1', 'AB123CD');
      expect(base.pedidos().slice(antes).some(p => p.tabla === 'audit_log')).toBe(false);
      expect(texto()).toContain('Todavía no hay cambios registrados');
    });
    it('un alta muestra los datos principales, aunque el registro sea muy largo', async () => {
      await save('cars', { id: 'c9', patente: 'AC999ZZ', tipo: 'disponible', notas: 'n', kmHistorial: Array.from({ length: 300 }, (_, i) => ({ fecha: '2026-01-01', km: i })) });
      await esperar();
      await historialCambiosView('cars', 'c9', 'AC999ZZ');
      expect(texto()).toContain('Creado');
      expect(texto()).toContain('Patente: AC999ZZ');
    });
  });
});

describe('el bot y las funciones del servidor', () => {
  let db;
  const H = () => db.historial_cambios || [];
  const resumen = () => H().map(h => [h.tabla, h.registro_id, h.accion, h.campo]);
  const post = (nombre, body, o = {}, extra = {}) => cargarFuncion(nombre, db, o).pedir('http://f/?t=clave-gps', { method: 'POST', body, ...extra });
  const portal = (body, o) => post('portal-chofer', { id: 'd1', t: 'tok', ...body }, o);
  const FOTO = 'data:image/png;base64,' + btoa('foto');
  // Solo lo que acepta la tabla, sin tocar el esquema.
  const validas = () => H().every(h => ['cars', 'drivers', 'payments', 'multas'].includes(h.tabla) && ['creado', 'modificado', 'eliminado'].includes(h.accion) && ['manual', 'importacion', 'sin_conexion', 'restauracion'].includes(h.origen));

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-22T15:00:00Z'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    db = {
      app_settings: [], push_subscriptions: [], multas: [], depositos: [], gastos: [], mantenimientos: [], payments: [], profiles: [],
      cars: [{ id: 'c1', patente: 'AB123CD', tipo: 'alquiler', choferId: 'd1', inicio: '2026-12-01', monto: 300000, km: 1000, firmaRemota: { id: 'fr', choferId: 'd1', estado: 'pendiente' } }],
      drivers: [{ id: 'd1', nombre: 'Ana Prueba', portalToken: 'tok' }],
    };
  });
  afterEach(() => { expect(validas()).toBe(true); vi.restoreAllMocks(); vi.useRealTimers(); });

  it('WhatsApp, guardar: anota antes y después con el teléfono de quien escribió', async () => {
    await whatsapp(cargarFuncion('whatsapp-webhook', db), { accion: { a: 'km', c: 'c1', k: 1500 } });
    expect(db.cars[0].km).toBe(1500);
    expect(H().find(h => h.campo === 'km')).toMatchObject({ tabla: 'cars', registro_id: 'c1', accion: 'modificado', valor_anterior: 1000, valor_nuevo: 1500, origen: 'manual', user_id: null, user_email: 'WhatsApp +541100000000 (Prueba)' });
  });
  it('WhatsApp, modificar: el cambio de chofer anota el auto y la deuda del que se va', async () => {
    db.drivers.push({ id: 'd2', nombre: 'Beto Prueba' });
    await whatsapp(cargarFuncion('whatsapp-webhook', db), { accion: { a: 'asignar', c: 'c1', d: 'd2', m: 320000, f: '2026-12-22' } });
    expect(db.cars[0].choferId).toBe('d2');
    expect(H().find(h => h.campo === 'choferId')).toMatchObject({ tabla: 'cars', valor_anterior: 'd1', valor_nuevo: 'd2' });
    expect(H().find(h => h.campo === 'cargosOtros')).toMatchObject({ tabla: 'drivers', registro_id: 'd1' });
  });
  it('si no se pudo leer cómo estaba, no inventa un alta', async () => {
    let n = 0;
    // La primera lectura de autos es la carga general del bot; la segunda, la de "cómo estaba".
    await whatsapp(cargarFuncion('whatsapp-webhook', db, { errorAlLeer: (t, desde) => (t === 'cars' && !desde && ++n > 1 ? { message: 'se cortó' } : null) }), { accion: { a: 'km', c: 'c1', k: 1500 } });
    expect(db.cars[0].km).toBe(1500);
    expect(H()).toEqual([]);
  });
  Object.entries({ 'la base lo rechaza': () => ({ error: { message: 'no existe la tabla' } }), 'se corta': () => { throw new Error('sin red'); } }).forEach(([caso, historialFalla]) =>
    it('si falla el historial (' + caso + '), se guarda y se contesta igual', async () => {
      const t = await whatsapp(cargarFuncion('whatsapp-webhook', db, { historialFalla }), { accion: { a: 'km', c: 'c1', k: 1500 } });
      expect(db.cars[0].km).toBe(1500);
      expect(t).not.toContain('Tuve un problema');
      expect(await portal({ accion: 'reclamo', detalle: 'Ruido' }, { historialFalla })).toEqual({ ok: true });
      expect(db.drivers[0].reclamos).toHaveLength(1);
    }));

  it('portal del chofer: cada acción anota lo suyo, a nombre del chofer, y no el contador de usos', async () => {
    const casos = [
      [{ accion: 'service', carId: 'c1', motivo: 'Frenos' }, [['cars', 'turnosService']]],
      [{ accion: 'reclamo', detalle: 'Ruido' }, [['drivers', 'reclamos']]],
      [{ accion: 'actualizar_datos', tel: '1155550000' }, [['drivers', 'cambiosPendientes']]],
      [{ accion: 'foto', carId: 'c1', imagen: FOTO }, [['cars', 'files']]],
      [{ accion: 'comprobante', carId: 'c1', imagen: FOTO }, [['drivers', 'comprobantesPortal']]],
      [{ accion: 'documento', tipo: 'lic', imagen: FOTO }, [['drivers', 'docsPortal'], ['drivers', 'files']]],
      [{ accion: 'firmar_contrato', carId: 'c1', firmaId: 'fr', nombre: 'Ana Prueba', dni: '30111222', firma: FOTO, acepto: true }, [['cars', 'firmaRemota']]],
      [{ accion: 'km', carId: 'c1', km: 1200 }, [['cars', 'km'], ['cars', 'kmHistorial']]],
    ];
    for (const [body, espera] of casos) {
      db.historial_cambios = [];
      expect(await portal(body), body.accion).toEqual({ ok: true });
      expect(H().map(h => [h.tabla, h.campo]), body.accion).toEqual(espera);
      expect(H().every(h => h.user_email === 'Portal del chofer: Ana Prueba')).toBe(true);
    }
  });
  it('postulación: anota el alta del prospecto, sin la IP', async () => {
    expect(await post('postulacion', { nombre: 'Caro Prueba', tel: '1155550103' })).toMatchObject({ ok: true });
    expect(H()).toEqual([expect.objectContaining({ tabla: 'drivers', accion: 'creado', user_email: 'Formulario de postulación', valor_nuevo: expect.objectContaining({ nombre: 'Caro Prueba' }) })]);
    expect(H()[0].valor_nuevo).not.toHaveProperty('ip');
  });
  it('importar multas por API: altas, cambios y descuentos, con origen importación', async () => {
    db.multas = [{ id: 'm1', carId: 'c1', choferId: 'd1', numeroActa: 'Q1', fecha: '2026-12-05', monto: 1000, estado: 'pendiente', tipoInfraccion: 'otra' }];
    const secrets = { MULTAS_API_TOKEN: 'clave-inventada-para-el-test' };
    const r = await post('importar-multas', { multas: [
      { patente: 'AB123CD', numero_acta: 'Q1', fecha: '2026-12-05', monto: 2000 },
      { patente: 'AB123CD', numero_acta: 'Q2', fecha: '2026-12-06', monto: 3000, chofer: 'Ana Prueba', descontar: 'deuda' },
    ] }, { secrets }, { headers: { 'x-api-key': secrets.MULTAS_API_TOKEN } });
    expect(r).toMatchObject({ ok: true, creadas: 1, actualizadas: 1, descontadas: 1 });
    expect(H().find(h => h.registro_id === 'm1' && h.campo === 'monto')).toMatchObject({ valor_anterior: 1000, valor_nuevo: 2000 });
    expect(resumen()).toContainEqual(['cars', 'c1', 'modificado', 'ajustesDeuda']);
    expect(H().filter(h => h.tabla === 'multas' && h.accion === 'creado')).toHaveLength(1);
    expect(H().find(h => h.campo === 'descontada')).toMatchObject({ valor_nuevo: true });
    expect(H().every(h => h.origen === 'importacion' && h.user_email === 'api:importar-multas')).toBe(true);
  });
  it('GPS: anota los km una vez por día, no cada posición', async () => {
    db.app_settings = [{ id: 'main', gpsConfig: { token: 'clave-gps' } }];
    for (const odometro of [1010, 1020, 1030]) expect(await post('gps-webhook', { patente: 'AB123CD', lat: -34.6, lng: -58.4, odometro })).toMatchObject({ procesados: 1 });
    expect(db.cars[0].km).toBe(1030);
    expect(H()).toEqual([expect.objectContaining({ tabla: 'cars', campo: 'km', valor_anterior: 1000, valor_nuevo: 1010, user_email: 'GPS' })]);
  });
  it('ARCA: anota la factura en el cobro, a nombre del usuario', async () => {
    db.payments = [{ id: 'p1', carId: 'c1', choferId: 'd1', fecha: '2026-12-16', monto: 330000, tipo: 'alquiler' }];
    db.arca_config = [{ id: 'credenciales-homologacion', clave: 'x', certificado: 'x', cuit: '20111111112' }, { id: 'ta-homologacion', token: 't', sign: 's', vence: '2026-12-23T00:00:00Z' }];
    const arca = b => (b.includes('FECompUltimoAutorizado') ? '<CbteNro>7</CbteNro>' : '<FECAEDetResponse><Resultado>A</Resultado></FECAEDetResponse><CAE>123</CAE><CAEFchVto>20261231</CAEFchVto>');
    const r = await post('facturar-arca', { accion: 'facturar', paymentId: 'p1', ptoVta: 1 }, { usuario: { id: 'u1', email: 'admin@ejemplo.com' }, arca });
    expect(r).toMatchObject({ ok: true, factura: { numero: 8, cae: '123' } });
    expect(H()).toEqual([expect.objectContaining({ tabla: 'payments', registro_id: 'p1', campo: 'factura', user_id: 'u1', user_email: 'admin@ejemplo.com', valor_nuevo: expect.objectContaining({ numero: 8 }) })]);
  });
});
