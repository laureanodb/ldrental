// Lo que sube el chofer desde el portal no se pisa: cada guardado cambia la versión (updated_at) y se suma a lo
// último que haya en la base. Corre el código real de la función, con datos inventados.
import { describe, it, expect, beforeEach } from 'vitest';
import { cargarFuncion } from './helpers/funciones.js';

const FOTO = 'data:image/png;base64,' + btoa('foto');
const VIEJA = '2026-01-01T00:00:00.000Z';
let db;
beforeEach(() => {
  db = {
    app_settings: [], push_subscriptions: [], historial_cambios: [],
    cars: [{ id: 'c1', patente: 'AB123CD', choferId: 'd1', color: 'Blanco', files: [{ id: 'f0' }], firmaRemota: { id: 'fr', choferId: 'd1', estado: 'pendiente', titulo: 'Contrato' } }],
    drivers: [{ id: 'd1', nombre: 'Ana Prueba', portalToken: 'tok', tel: '1155550101', files: [{ id: 'f0' }], comprobantesPortal: [{ id: 'k0' }], docsPortal: [{ id: 'k0' }] }],
    mantenimientos: [{ id: 'm1', carId: 'c1', costo: 1000 }],
  };
});
const pedir = (f, body) => f.pedir('http://f/', { method: 'POST', body: { id: 'd1', t: 'tok', ...body } });
const leer = async (f, tabla, id) => (await f.base.from(tabla).select('id,data,updated_at').eq('id', id).maybeSingle()).data;
const ids = L => L.map(x => x.id);

// `campos`: lo que guarda cada acción; `suma`: los que son listas y crecen en uno.
const ACCIONES = [
  { body: { accion: 'foto', carId: 'c1', imagen: FOTO }, tabla: 'cars', id: 'c1', campos: ['files'] },
  { body: { accion: 'comprobante', carId: 'c1', imagen: FOTO }, tabla: 'drivers', id: 'd1', campos: ['comprobantesPortal'] },
  { body: { accion: 'documento', tipo: 'lic', imagen: FOTO }, tabla: 'drivers', id: 'd1', campos: ['docsPortal', 'files'] },
  { body: { accion: 'firmar_contrato', carId: 'c1', firmaId: 'fr', nombre: 'Ana Prueba', dni: '30111222', firma: FOTO, acepto: true }, tabla: 'cars', id: 'c1', campos: ['firmaRemota'] },
];
// ¿Este guardado es el de la acción? (y no el contador de usos, que también guarda en el chofer)
const esElDeLaAccion = (a, antes) => (t, cambio) => t === a.tabla && a.campos.some(k => JSON.stringify(cambio.data[k]) !== JSON.stringify(antes[k]));

describe.each(ACCIONES)('portal, $body.accion', a => {
  it('cambia updated_at en el mismo guardado', async () => {
    const antes = JSON.parse(JSON.stringify(db[a.tabla][0])), es = esElDeLaAccion(a, antes), previas = [], nuevas = [];
    const f = cargarFuncion('portal-chofer', db, { antesDeGuardar: async (t, cambio) => {
      if (es(t, cambio)) { previas.push((await leer(f, a.tabla, a.id)).updated_at); nuevas.push(cambio.updated_at); }
    } });
    await f.base.from(a.tabla).update({ data: antes, updated_at: VIEJA }).eq('id', a.id);
    previas.length = nuevas.length = 0;
    expect(await pedir(f, a.body)).toEqual({ ok: true });
    expect(nuevas).toHaveLength(1);
    expect(nuevas[0] > previas[0]).toBe(true);
    expect((await leer(f, a.tabla, a.id)).updated_at).toBe(nuevas[0]);
  });

  it('si otro guarda justo en el medio, suma lo del portal sin borrar ese cambio, y el historial anota solo lo suyo', async () => {
    const antes = JSON.parse(JSON.stringify(db[a.tabla][0])), es = esElDeLaAccion(a, antes);
    let otro = false;
    const f = cargarFuncion('portal-chofer', db, { antesDeGuardar: async (t, cambio) => {
      if (otro || !es(t, cambio)) return;
      otro = true;
      const fila = await leer(f, a.tabla, a.id), data = { ...fila.data, notas: 'De la oficina' };
      // La oficina suma algo a la misma lista que toca el portal (o cambia el título, en la firma).
      a.campos.forEach(k => { data[k] = Array.isArray(data[k]) ? data[k].concat([{ id: 'oficina' }]) : { ...data[k], titulo: 'Contrato nuevo' }; });
      await f.base.from(a.tabla).update({ data, updated_at: new Date(Date.parse(fila.updated_at || VIEJA) + 5).toISOString() }).eq('id', a.id);
    } });
    expect(await pedir(f, a.body)).toEqual({ ok: true });
    expect(otro).toBe(true);
    const r = db[a.tabla][0], h = db.historial_cambios;
    expect(r.notas).toBe('De la oficina');
    a.campos.forEach(k => {
      if (Array.isArray(r[k])) { expect(ids(r[k]).slice(0, 2)).toEqual([antes[k][0].id, 'oficina']); expect(r[k]).toHaveLength(3); }
      else expect(r[k]).toMatchObject({ titulo: 'Contrato nuevo', estado: 'firmado', nombreFirmante: 'Ana Prueba' });
    });
    expect(h.map(x => [x.tabla, x.registro_id, x.campo, x.user_email])).toEqual(a.campos.map(k => [a.tabla, a.id, k, 'Portal del chofer: Ana Prueba']));
    h.forEach(x => {
      if (Array.isArray(x.valor_nuevo)) { expect(ids(x.valor_anterior)).toEqual([antes[x.campo][0].id, 'oficina']); expect(x.valor_nuevo).toHaveLength(3); }
      else { expect(x.valor_anterior.estado).toBe('pendiente'); expect(x.valor_nuevo.estado).toBe('firmado'); }
    });
  });
});

describe('portal, pedidos al mismo tiempo', () => {
  it('dos comprobantes y un documento a la vez: quedan los tres y se cuentan los usos', async () => {
    const f = cargarFuncion('portal-chofer', db);
    const r = await Promise.all([ACCIONES[1], ACCIONES[1], ACCIONES[2]].map(a => pedir(f, a.body)));
    expect(r).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(db.drivers[0].comprobantesPortal).toHaveLength(3);
    expect(db.drivers[0].docsPortal).toHaveLength(2);
    expect(db.drivers[0].portalUso).toMatchObject({ total: 3, n: { comprobante: 2, documento: 1 } });
  });
  it('actualizar datos no borra un comprobante que entró en el medio', async () => {
    let otro = false;
    const f = cargarFuncion('portal-chofer', db, { antesDeGuardar: async (t, cambio) => {
      if (otro || !cambio.data.cambiosPendientes) return;
      otro = true; await pedir(f, ACCIONES[1].body);
    } });
    expect(await pedir(f, { accion: 'actualizar_datos', tel: '1155550999' })).toEqual({ ok: true });
    expect(db.drivers[0].comprobantesPortal).toHaveLength(2);
    expect(db.drivers[0].cambiosPendientes.tel).toBe('1155550999');
  });
  it('la opinión de un arreglo no borra lo que se cambió en el medio', async () => {
    let otro = false;
    const f = cargarFuncion('portal-chofer', db, { antesDeGuardar: async t => {
      if (otro || t !== 'mantenimientos') return;
      otro = true; await f.base.from(t).update({ data: { carId: 'c1', costo: 2000 }, updated_at: VIEJA }).eq('id', 'm1');
    } });
    expect(await pedir(f, { accion: 'opinion', mantId: 'm1', resultado: 'bien' })).toEqual({ ok: true });
    expect(db.mantenimientos[0]).toMatchObject({ costo: 2000, opinionChofer: { resultado: 'bien' } });
  });
});

describe('portal, las validaciones se vuelven a mirar al guardar', () => {
  // `cambio` es lo que guarda la oficina en el auto justo antes de que guarde el portal.
  const con = async (a, cambio) => {
    let otro = false;
    const f = cargarFuncion('portal-chofer', db, { antesDeGuardar: async t => {
      if (otro || t !== 'cars') return;
      otro = true; const fila = await leer(f, 'cars', 'c1');
      await f.base.from('cars').update({ data: { ...fila.data, ...cambio }, updated_at: VIEJA }).eq('id', 'c1');
    } });
    const r = await pedir(f, a.body);
    return { r, estado: f.estados[0] };
  };
  it('si le sacaron el auto mientras subía la foto, no la guarda', async () => {
    expect(await con(ACCIONES[0], { choferId: 'd2' })).toEqual({ r: { ok: false, error: 'Auto no asignado a este chofer' }, estado: 403 });
    expect(db.cars[0].files).toHaveLength(1);
    expect(db.historial_cambios).toEqual([]);
  });
  it('si la oficina anuló el contrato mientras firmaba, no lo revive', async () => {
    expect(await con(ACCIONES[3], { firmaRemota: null })).toEqual({ r: { ok: false, error: 'Este contrato ya no está para firmar' }, estado: 409 });
    expect(db.cars[0].firmaRemota).toBe(null);
  });
  it('si ya se firmó desde otra pestaña, queda la primera firma', async () => {
    const firmaRemota = { id: 'fr', choferId: 'd1', estado: 'firmado', nombreFirmante: 'Primera' };
    expect(await con(ACCIONES[3], { firmaRemota })).toEqual({ r: { ok: false, error: 'Este contrato ya fue firmado' }, estado: 409 });
    expect(db.cars[0].firmaRemota.nombreFirmante).toBe('Primera');
  });
});
