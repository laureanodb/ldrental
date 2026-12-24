// Historial de cambios por registro. Todo contra una base falsa en memoria: nunca la real.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { S, setSb } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { save, remove, flushQueue } from '../src/data.js';
import { getQueue, setQueue } from '../src/offline.js';
import { marcarTabla } from '../src/tablas.js';
import { diferencias, filasHistorial, anotarCambios, leerHistorial, ultimoErrorHistorial, TABLA_HISTORIAL } from '../src/historial-cambios.js';
import { historialCambiosView, botonHistorialCambios, puedeVerHistorialCambios, valorLegible, nombreCampo, horaArgentina } from '../src/forms/historial-cambios-ui.js';
import { carForm } from '../src/forms/car.js';

// Base falsa mínima: lo que usan save(), remove(), flushQueue() y el historial.
function baseFalsa({ sinHistorial = false, historialFalla = false } = {}) {
  const T = {};
  const tabla = t => (T[t] = T[t] || []);
  let n = 0;
  const from = t => {
    const q = { t, op: 'select', filtros: [], payload: null, maybe: false };
    const correr = () => {
      if (t === TABLA_HISTORIAL && sinHistorial) return { data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.historial_cambios'" } };
      if (t === TABLA_HISTORIAL && historialFalla && q.op === 'insert') throw new Error('el historial se cayó');
      const L = tabla(t), ok = r => q.filtros.every(([k, v]) => (k in r ? r[k] : (r.data || {})[k]) === v);
      if (q.op === 'insert' || q.op === 'upsert') {
        const filas = (Array.isArray(q.payload) ? q.payload : [q.payload]).map(r => Object.assign({ updated_at: new Date(Date.UTC(2026, 0, 1, 0, 0, ++n)).toISOString(), created_at: '2026-12-22T15:30:00.000Z' }, JSON.parse(JSON.stringify(r))));
        filas.forEach(r => { const i = L.findIndex(x => x.id && x.id === r.id); if (i >= 0) L[i] = r; else L.push(r); });
        return { data: filas, error: null };
      }
      if (q.op === 'delete') { L.filter(ok).forEach(r => L.splice(L.indexOf(r), 1)); return { data: null, error: null }; }
      const out = L.filter(ok);
      return q.maybe ? { data: out[0] || null, error: null } : { data: out, error: null };
    };
    Object.assign(q, {
      select() { return q; }, insert(v) { q.op = 'insert'; q.payload = v; return q; }, upsert(v) { q.op = 'upsert'; q.payload = v; return q; },
      update(v) { q.op = 'update'; q.payload = v; return q; }, delete() { q.op = 'delete'; return q; },
      eq(k, v) { q.filtros.push([k, v]); return q; }, order() { return q; }, limit() { return q; }, maybeSingle() { q.maybe = true; return q; },
      then(a, b) { return Promise.resolve().then(correr).then(a, b); },
    });
    return q;
  };
  return { cliente: { from }, filas: t => tabla(t) };
}
const esperar = () => new Promise(r => setTimeout(r, 0));
let base;
function armar(opciones) {
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
  localStorage.clear();
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u1', email: 'operador@ejemplo.com' };
  Object.assign(S, { cars: [], drivers: [{ id: 'd1', nombre: 'Ana Pérez' }], payments: [], depositos: [], multas: [], gastos: [], siniestros: [], mantenimientos: [], inspecciones: [], recordatorios: [] });
  tocarDatos();
  base = baseFalsa(opciones);
  setSb(base.cliente);
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
  window.render = () => {};
}
afterEach(() => { setSb(null); S.user = null; S.profilesEnabled = false; S.profile = null; setQueue([]); });

describe('diferencias entre antes y después', () => {
  it('solo los campos que cambiaron, sin id ni marcas internas ni datos sensibles', () => {
    const antes = { id: 'c1', patente: 'AA199WE', monto: 350000, choferId: 'd1', notas: '', portalToken: 'viejo', updated_at: 'x' };
    const despues = { id: 'c1', patente: 'AA199WE', monto: 380000, choferId: 'd2', notas: null, portalToken: 'nuevo', updated_at: 'y', inicio: '2026-11-18' };
    expect(diferencias(antes, despues)).toEqual([
      { campo: 'choferId', anterior: 'd1', nuevo: 'd2' },
      { campo: 'inicio', anterior: null, nuevo: '2026-11-18' },
      { campo: 'monto', anterior: 350000, nuevo: 380000 },
    ]);
  });
  it('listas largas se guardan resumidas y sin claves sensibles adentro', () => {
    const larga = Array.from({ length: 200 }, (_, i) => ({ fecha: '2026-01-01', km: i, token: 'secreto' }));
    const [d] = diferencias({ kmHistorial: [] }, { kmHistorial: larga });
    expect(d.nuevo.resumen).toBe('200 elementos');
    expect(JSON.stringify(d)).not.toContain('secreto');
  });
  it('crear y borrar: una fila con el registro entero; tablas sin historial: nada', () => {
    S.user = { id: 'u1', email: 'a@b.c' };
    expect(filasHistorial('multas', null, { id: 'm1', monto: 1 }, 'importacion')[0]).toMatchObject({ accion: 'creado', campo: null, origen: 'importacion', valor_nuevo: { monto: 1 }, user_email: 'a@b.c' });
    expect(filasHistorial('multas', { id: 'm1', monto: 1 }, null)[0]).toMatchObject({ accion: 'eliminado', valor_anterior: { monto: 1 } });
    expect(filasHistorial('gastos', null, { id: 'g1' })).toEqual([]);
  });
});

describe('se anota al guardar, sin frenar nunca el guardado', () => {
  beforeEach(() => armar());

  it('save(): guarda el cobro y anota cada campo que cambió, con el usuario', async () => {
    expect(await save('payments', { id: 'p1', carId: 'c1', monto: 330000, fecha: '2026-12-16', tipo: 'alquiler' })).toBe(true);
    expect(await save('payments', { id: 'p1', carId: 'c1', monto: 300000, fecha: '2026-12-16', tipo: 'alquiler', nota: 'corregido' })).toBe(true);
    await esperar();
    const H = base.filas(TABLA_HISTORIAL);
    expect(H.map(h => [h.accion, h.campo])).toEqual([['creado', null], ['modificado', 'monto'], ['modificado', 'nota']]);
    expect(H[1]).toMatchObject({ tabla: 'payments', registro_id: 'p1', valor_anterior: 330000, valor_nuevo: 300000, user_id: 'u1', user_email: 'operador@ejemplo.com', origen: 'manual' });
  });

  it('remove(): anota el borrado', async () => {
    await save('multas', { id: 'm1', carId: 'c1', monto: 85000 });
    await remove('multas', 'm1');
    await esperar();
    expect(base.filas(TABLA_HISTORIAL).map(h => h.accion)).toEqual(['creado', 'eliminado']);
  });

  it('si el registro del historial falla, el guardado sigue funcionando', async () => {
    armar({ historialFalla: true });
    expect(await save('payments', { id: 'p1', carId: 'c1', monto: 330000 })).toBe(true);
    await esperar();
    expect(base.filas('payments')).toHaveLength(1);
    expect(S.payments).toHaveLength(1);
  });

  it('guardado sin conexión: se anota al sincronizarse, con origen "sin conexión"', async () => {
    S.payments = [{ id: 'p1', carId: 'c1', monto: 330000 }]; tocarDatos();
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    await save('payments', { id: 'p1', carId: 'c1', monto: 300000 });
    expect(getQueue()[0].antes).toMatchObject({ monto: 330000 });
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
    await flushQueue();
    await esperar();
    expect(base.filas(TABLA_HISTORIAL)).toEqual([expect.objectContaining({ campo: 'monto', valor_anterior: 330000, valor_nuevo: 300000, origen: 'sin_conexion' })]);
  });
});

describe('mientras la tabla no existe', () => {
  beforeEach(() => armar({ sinHistorial: true }));

  it('guardar anda igual y, apenas la tabla existe, se anota (no queda horas sin anotar)', async () => {
    expect(await save('cars', { id: 'c1', patente: 'AA199WE' })).toBe(true);
    await esperar();
    expect(base.filas('cars')).toHaveLength(1);
    expect(ultimoErrorHistorial()).toBe(null);
    // El mismo celular, después de crear la tabla. Ni siquiera una marca vieja de "falta la tabla" lo frena.
    marcarTabla(TABLA_HISTORIAL, true);
    base = baseFalsa(); setSb(base.cliente);
    await save('cars', { id: 'c1', patente: 'AA199WE', color: 'Gris' });
    await esperar();
    expect(base.filas(TABLA_HISTORIAL).map(h => h.campo)).toEqual(['color']);
    expect((await leerHistorial('cars', 'c1')).estado).toBe('ok');
  });

  it('la vista no falla y dice que no está habilitado', async () => {
    await historialCambiosView('cars', 'c1', 'AA199WE');
    expect(document.getElementById('hc_lista').textContent).toBe('El historial de cambios todavía no está habilitado.');
    expect((await leerHistorial('cars', 'c1')).estado).toBe('sin_tabla');
  });
});

describe('la vista', () => {
  beforeEach(() => armar());

  it('muestra fecha y hora de Argentina, usuario, campo legible, antes y después', async () => {
    S.drivers.push({ id: 'd2', nombre: 'Edwin Yriarte' }); tocarDatos();
    anotarCambios('cars', { id: 'c1', choferId: 'd1', monto: 350000 }, { id: 'c1', choferId: 'd2', monto: 380000 }, 'manual');
    await esperar();
    await historialCambiosView('cars', 'c1', 'AA199WE');
    const t = document.getElementById('hc_lista').textContent;
    expect(t).toContain('Cambió · Chofer');
    expect(t).toContain('Ana Pérez');
    expect(t).toContain('Edwin Yriarte');
    expect(t).toContain('$ 380.000');
    expect(t).toContain('operador@ejemplo.com');
    expect(t).toContain('22/12/2026, 12:30'); // 15:30 UTC = 12:30 en Argentina
  });

  it('cambios en los cobros: la lista general dice de qué cobro es cada cambio', async () => {
    S.cars = [{ id: 'ook', patente: 'OOK915', tipo: 'alquiler' }]; tocarDatos();
    await save('payments', { id: 'p1', carId: 'ook', monto: 330000, fecha: '2026-12-16', tipo: 'alquiler' });
    await save('payments', { id: 'p1', carId: 'ook', monto: 300000, fecha: '2026-12-16', tipo: 'alquiler' });
    await esperar();
    await historialCambiosView('payments', '', 'Cobros');
    const t = document.getElementById('hc_lista').textContent;
    expect(t).toContain('16/12/2026 · OOK915 · $ 300.000');
    expect(t).toContain('Cambió · Monto');
  });

  it('nombres y valores legibles', () => {
    expect(nombreCampo('numeroActa')).toBe('N° de acta');
    expect(nombreCampo('fechaUltimoService')).toBe('Fecha ultimo service');
    expect(valorLegible('inicio', '2026-11-18')).toBe('18/11/2026');
    expect(valorLegible('tarifas', [{ desde: '2026-11-18', monto: 380000 }])).toContain('1 elemento');
    expect(horaArgentina('2026-12-22T03:00:00Z')).toContain('22/12/2026, 00:00');
  });
});

describe('quién lo ve', () => {
  beforeEach(() => armar());
  const con = rol => { S.profilesEnabled = true; S.profile = { rol, activo: true }; };

  it('administrador y operador sí; supervisor, solo lectura y usuarios dados de baja no', () => {
    con('admin'); expect(puedeVerHistorialCambios()).toBe(true);
    con('empleado'); expect(botonHistorialCambios('cars', 'c1', 'AA')).toContain('Historial de cambios');
    con('supervisor'); expect(botonHistorialCambios('cars', 'c1', 'AA')).toBe('');
    con('lectura'); expect(botonHistorialCambios('cars', 'c1', 'AA')).toBe('');
    S.profile = { rol: 'empleado', activo: false }; expect(puedeVerHistorialCambios()).toBe(false);
  });

  it('en la ficha del auto: el operador ve el botón y el de solo lectura no', () => {
    S.cars = [{ id: 'c1', patente: 'AA199WE', tipo: 'disponible' }]; tocarDatos();
    window.carForm = carForm;
    con('empleado'); carForm('c1');
    expect(document.getElementById('modal').innerHTML).toContain('historialCambiosView(');
    con('lectura'); carForm('c1');
    expect(document.getElementById('modal').innerHTML).not.toContain('historialCambiosView(');
  });

  it('sin usuario (como el portal del chofer) no se anota nada', async () => {
    S.user = null;
    anotarCambios('drivers', { id: 'd1', nombre: 'A' }, { id: 'd1', nombre: 'B' });
    await esperar();
    expect(base.filas(TABLA_HISTORIAL)).toEqual([]);
  });
});

// Limpieza del aviso de tabla faltante entre archivos de tests.
afterEach(() => marcarTabla(TABLA_HISTORIAL, false));
