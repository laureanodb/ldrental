// "deshacer" por WhatsApp: reglas puras y el recorrido completo con el código real del bot (nada sale a la red).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { diceNo, diceSi, estadoParte, parteDeCambio, pideDeshacer, revertir } from '../supabase/functions/_shared/deshacer-carga.js';
import { papeleraVigente, sumarAPapelera } from '../supabase/functions/_shared/papelera.js';
import { mesCerradoDe } from '../supabase/functions/_shared/mes-cerrado.js';
import { cargarFuncion, whatsapp } from './helpers/funciones.js';

const HOY = '2026-12-23', OTRO = '5491100000001', EMPLEADO = '5491100000002';

describe('qué dice el texto', () => {
  it('reconoce el pedido y sus variantes', () => {
    ['deshacer', 'deshacer ultima', 'deshacer lo ultimo', 'deshacer la ultima carga', 'deshace lo ultimo', 'quiero deshacer'].forEach(t => expect(pideDeshacer(t)).toBe(true));
    ['ab123cd', 'gasto 500 deshacer nudo', 'hacer', 'si'].forEach(t => expect(pideDeshacer(t)).toBe(false));
  });
  it('sí y no, solo si es lo único que dice', () => {
    ['si', 'si.', 'si, deshacer', 'confirmo'].forEach(t => expect(diceSi(t)).toBe(true));
    ['no', 'si pago juan', 'sin chofer', 'siempre'].forEach(t => expect(diceSi(t)).toBe(false));
    ['no', 'no gracias', 'cancelar'].forEach(t => expect(diceNo(t)).toBe(true));
    ['no pago', 'nota'].forEach(t => expect(diceNo(t)).toBe(false));
  });
});

describe('qué cambió y cómo volver', () => {
  const antes = { km: 100, color: 'rojo', kmHistorial: [{ fecha: 'a', km: 100 }] };
  const despues = { ...antes, km: 200, kmHistorial: [...antes.kmHistorial, { fecha: 'b', km: 200 }] };
  const p = parteDeCambio({ col: 'cars', id: 'a1', antes, despues });
  it('de una lista guarda solo lo que se agregó', () => {
    expect(p.campos).toEqual([{ k: 'km', antes: 100, despues: 200 }, { k: 'kmHistorial', sumo: [{ fecha: 'b', km: 200 }] }]);
    expect(parteDeCambio({ col: 'cars', id: 'a1', antes, despues: { ...antes } })).toBeNull();
    expect(parteDeCambio({ col: 'cars', id: 'a1', antes: undefined, despues })).toEqual({ col: 'cars', id: 'a1', sinAntes: true });
  });
  it('vuelve lo suyo y respeta lo que otro cambió en otros campos', () => {
    const ahora = { ...despues, color: 'azul' };
    expect(estadoParte(p, ahora)).toBe('pendiente');
    expect(revertir(p, ahora)).toEqual({ ...antes, color: 'azul' });
    expect(estadoParte(p, antes)).toBe('hecha');
    expect(estadoParte(p, { ...despues, km: 300 })).toBe('cambiada');
    expect(estadoParte(p, null)).toBe('cambiada');
  });
  it('un campo que no existía vuelve a no estar', () => {
    const q = parteDeCambio({ col: 'cars', id: 'a1', antes: {}, despues: { vtv: '2027-03-15' } });
    expect(revertir(q, { vtv: '2027-03-15' })).toEqual({});
  });
  it('el monto de un contrato no vuelve si el auto cambió de chofer', () => {
    const q = parteDeCambio({ col: 'cars', id: 'a1', antes: { monto: 100, choferId: 'd1' }, despues: { monto: 120, choferId: 'd1' } });
    expect(estadoParte(q, { monto: 120, choferId: 'd1' })).toBe('pendiente');
    expect(estadoParte(q, { monto: 120, choferId: 'd2' })).toBe('cambiada');
  });
});

describe('papelera y mes cerrado compartidos', () => {
  it('saca lo de más de 30 días y no repite una entrada', () => {
    const L = [{ id: 'viejo', borrado: '2026-11-22T10:00:00Z' }, { id: 'justo', borrado: '2026-11-23T10:00:00Z' }];
    expect(papeleraVigente(L, HOY).map(x => x.id)).toEqual(['justo']);
    const e = { id: 'e', borrado: HOY + 'T10:00:00Z' };
    expect(sumarAPapelera(sumarAPapelera(L, e, HOY), e, HOY).map(x => x.id)).toEqual(['justo', 'e']);
  });
  it('un recibo cierra por cualquiera de los meses que cubre', () => {
    const g = { carId: 'a1', categoria: 'seguro', costo: 1, fecha: '2026-12-02', mesCorresponde: '2026-11', mesesCubre: 2 };
    expect(mesCerradoDe(['2026-11'], 'gastos', g)).toBe('2026-11');
    expect(mesCerradoDe(['2026-10'], 'gastos', g)).toBe('');
    expect(mesCerradoDe(['2026-12'], 'cars', { fecha: HOY })).toBe('');
  });
});

describe('deshacer con el bot', () => {
  let db, f;
  const armar = (o = {}) => cargarFuncion('whatsapp-webhook', db, { puedeBorrar: ['payments', 'gastos', 'mantenimientos', 'recordatorios'], secrets: { WHATSAPP_OWNER_NUMBERS: '5491100000000:admin:Prueba,' + OTRO + ':admin:Otra,' + EMPLEADO + ':empleado:Pedro' }, ...o });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(HOY + 'T15:00:00Z'));
    vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'warn').mockImplementation(() => {});
    db = {
      cars: [{ id: 'a1', patente: 'AB123CD', tipo: 'alquiler', choferId: 'd1', inicio: '2026-12-01', monto: 100000, km: 101000, mantenimientoPlan: [{ item: 'aceite', label: 'Aceite', intervaloKm: 10000, ultimoKm: 95000 }] },
        { id: 'a2', patente: 'AC456EF', tipo: 'disponible', valorSemanal: 90000 }],
      drivers: [{ id: 'd1', nombre: 'Juan Gómez' }, { id: 'd2', nombre: 'Luis Paz' }],
      payments: [], gastos: [], depositos: [], mantenimientos: [], recordatorios: [],
      app_settings: [{ id: 'main', companyName: 'Prueba', mesesCerrados: [] }],
    };
    f = armar();
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  const pasan = min => vi.setSystemTime(new Date(Date.now() + min * 60000));
  const idBoton = (i = 0) => JSON.parse(f.mensajes.at(-1)).interactive.action.buttons[i].reply.id;
  const manda = (texto, de) => whatsapp(f, { texto, de });
  const cargarDato = async (texto, de) => { await manda(texto, de); const r = await whatsapp(f, { boton: idBoton(), de }); pasan(1); return r; };
  const papelera = () => db.app_settings.find(x => x.id === 'main').papelera || [];
  const foto = () => JSON.parse(JSON.stringify({ cars: db.cars, drivers: db.drivers, payments: db.payments, gastos: db.gastos, mantenimientos: db.mantenimientos, papelera: papelera() }));

  it('una creación: muestra qué es, y va a la papelera solo después de confirmar', async () => {
    await cargarDato('cobré 100000 AB123CD efectivo');
    const cobro = { ...db.payments[0] }, antes = foto();
    const r = await manda('Deshacer lo último');
    ['Deshago tu última carga', 'Cobro de $ 100.000', 'efectivo', '23/12/2026', 'AB123CD', 'Juan Gómez', 'Sí, deshacer', 'papelera'].forEach(t => expect(r).toContain(t));
    expect(foto()).toEqual(antes);
    expect(await whatsapp(f, { boton: idBoton() })).toContain('Listo, deshice');
    expect(db.payments).toEqual([]);
    expect(papelera()).toHaveLength(1);
    expect(papelera()[0]).toMatchObject({ col: 'payments', obj: cobro, extra: null, por: 'WhatsApp +541100000000 (Prueba)' });
    expect(db.app_settings.find(x => x.id === 'main').companyName).toBe('Prueba');
    expect(db.historial_cambios.at(-1)).toMatchObject({ tabla: 'payments', accion: 'eliminado', registro_id: cobro.id, user_email: 'WhatsApp +541100000000 (Prueba)', valor_anterior: { monto: 100000 } });
    expect(f.auditoria.some(x => x.accion === 'eliminado' && x.registro_id === cobro.id)).toBe(true);
    expect(f.auditoria.at(-1).accion).toMatch(/^sensible:deshizo su última carga por WhatsApp: .*Cobro de \$\s100\.000/);
  });
  it('se puede contestar "sí" escrito; tocar el botón otra vez no hace nada más', async () => {
    await cargarDato('gasto 25000 aceite AB123CD');
    expect(await manda('deshacer')).toContain('Gasto de $ 25.000 (Repuestos y consumibles)');
    const boton = idBoton();
    expect(await manda('Sí')).toContain('Listo, deshice');
    expect(db.gastos).toEqual([]);
    expect(await whatsapp(f, { boton })).toContain('ya estaba deshecha');
    expect(papelera()).toHaveLength(1);
    expect(await manda('deshacer')).toContain('No hay nada para deshacer');
  });
  it('"no", con el botón o escrito, no cambia nada', async () => {
    await cargarDato('gasto 25000 aceite AB123CD');
    const antes = foto();
    await manda('deshacer');
    expect(await whatsapp(f, { boton: idBoton(1) })).toContain('No deshice nada');
    await manda('deshacer');
    expect(await manda('no')).toContain('No deshice nada');
    expect(await manda('sí')).not.toContain('deshice');
    expect(foto()).toEqual(antes);
  });
  it('un "sí" escrito después de otro mensaje, o mucho después, no deshace', async () => {
    await cargarDato('gasto 25000 aceite AB123CD');
    await manda('deshacer'); await manda('km AB123CD 105000'); await manda('sí');
    await manda('deshacer'); pasan(11); await manda('sí');
    expect(db.gastos).toHaveLength(1);
  });
  it('una modificación vuelve al valor anterior y respeta otros campos cambiados después', async () => {
    const antes = JSON.parse(JSON.stringify(db.cars[0]));
    await cargarDato('km AB123CD 107000');
    db.cars[0].color = 'azul';
    const r = await manda('deshacer última');
    expect(r).toContain('Kilometraje: 107.000 km → vuelve a 101.000 km');
    expect(r).not.toContain('papelera');
    await whatsapp(f, { boton: idBoton() });
    expect(db.cars[0]).toEqual({ ...antes, color: 'azul', kmHistorial: [] });
    expect(papelera()).toEqual([]);
    expect(db.historial_cambios.filter(x => x.campo === 'km').at(-1)).toMatchObject({ valor_anterior: 107000, valor_nuevo: 101000, user_email: 'WhatsApp +541100000000 (Prueba)' });
    expect(f.auditoria.at(-1).accion).toMatch(/^deshizo su última carga/);
  });
  it('si otro lo cambió después no se toca: antes de preguntar y también entre la pregunta y el sí', async () => {
    await cargarDato('km AB123CD 107000');
    await manda('deshacer');
    const boton = idBoton();
    db.cars[0].km = 108000;
    const antes = foto();
    expect(await whatsapp(f, { boton })).toContain('Alguien lo cambió después');
    expect(await manda('deshacer')).toContain('Alguien lo cambió después');
    expect(foto()).toEqual(antes);
  });
  it('un cobro que alguien editó después tampoco se saca, ni uno usado para pagar una multa', async () => {
    await cargarDato('cobré 100000 AB123CD');
    db.payments[0].depositado = true;
    expect(await manda('deshacer')).toContain('Alguien lo cambió después');
    db.payments[0].depositado = false; db.multas = [{ id: 'm1', pagadaConCobro: db.payments[0].id }];
    expect(await manda('deshacer')).toContain('ya se usó para pagar');
    expect(db.payments).toHaveLength(1);
  });
  it('si lo cambian justo al borrar, queda como estaba y no aparece en la papelera', async () => {
    let tocar = false;
    f = armar({ antesDeGuardar: async (t, c) => { if (tocar && t === 'app_settings' && c.data.papelera && c.data.papelera.length) { tocar = false; await f.base.from('gastos').upsert({ id: db.gastos[0].id, data: { ...db.gastos[0], costo: 1 }, updated_at: 'otra' }); } } });
    await cargarDato('gasto 25000 aceite AB123CD');
    await manda('deshacer'); tocar = true;
    expect(await whatsapp(f, { boton: idBoton() })).toContain('No pude deshacer');
    expect(db.gastos[0].costo).toBe(1);
    expect(papelera()).toEqual([]);
  });
  it('sin poder guardar en la papelera no borra nada', async () => {
    await cargarDato('gasto 25000 aceite AB123CD');
    await manda('deshacer');
    const boton = idBoton();
    let lecturas = 0;
    f = armar({ errorAlLeer: t => (t === 'app_settings' && ++lecturas >= 4 ? { message: 'caída' } : null) });
    expect(await whatsapp(f, { boton })).toContain('No pude deshacer');
    expect(db.gastos).toHaveLength(1);
  });
  it('un service saca el registro y devuelve el plan y los km', async () => {
    const auto = JSON.parse(JSON.stringify(db.cars[0]));
    await cargarDato('service AB123CD aceite km 102000 45000');
    expect(db.cars[0].mantenimientoPlan[0].ultimoKm).toBe(102000);
    expect(await manda('deshacer')).toContain('Service: Aceite por $ 45.000');
    await whatsapp(f, { boton: idBoton() });
    expect(db.mantenimientos).toEqual([]);
    expect(db.cars[0]).toEqual({ ...auto, kmHistorial: [] });
    expect(papelera().map(x => x.col)).toEqual(['mantenimientos']);
  });
  it('una asignación devuelve el auto, el chofer y su deuda; con un cobro posterior no se toca', async () => {
    const antes = foto();
    await cargarDato('asignar AB123CD Luis 120000');
    expect(db.cars[0].choferId).toBe('d2');
    expect(db.drivers[0].cargosOtros).toHaveLength(1);
    expect(await manda('deshacer')).toContain('Chofer: Luis Paz → vuelve a Juan Gómez');
    const boton = idBoton();
    await f.base.from('payments').upsert({ id: 'p1', data: { carId: 'a1', choferId: 'd2', monto: 5, fecha: HOY }, updated_at: new Date().toISOString() });
    expect(await whatsapp(f, { boton })).toContain('se cargaron o cambiaron cobros');
    expect(db.cars[0].choferId).toBe('d2');
    db.payments.length = 0;
    await whatsapp(f, { boton });
    expect(db.cars[0]).toMatchObject(antes.cars[0]);
    expect(db.drivers[0].cargosOtros).toEqual([]);
  });
  it('después de deshacer una, la anterior pasa a ser la última', async () => {
    await cargarDato('gasto 25000 aceite AB123CD'); await cargarDato('km AB123CD 107000');
    await manda('deshacer');
    const vieja = idBoton();
    await cargarDato('gasto 700 lavado AB123CD');
    expect(await whatsapp(f, { boton: vieja })).toContain('Después de esa hiciste otra carga');
    await manda('deshacer'); await manda('sí');
    expect(db.gastos.map(g => g.costo)).toEqual([25000]);
    expect(await manda('deshacer')).toContain('Kilometraje');
  });
  it('solo la carga del mismo número y de las últimas 24 horas', async () => {
    await cargarDato('gasto 25000 aceite AB123CD');
    await manda('deshacer');
    const boton = idBoton();
    expect(await manda('deshacer', OTRO)).toContain('No hay nada para deshacer');
    expect(await whatsapp(f, { boton, de: OTRO })).toContain('ya no se puede deshacer');
    pasan(24 * 60);
    expect(await whatsapp(f, { boton })).toContain('ya no se puede deshacer');
    expect(await manda('deshacer')).toContain('No hay nada para deshacer');
    expect(db.gastos).toHaveLength(1);
  });
  it('un rol sin permiso de borrado no puede, ni tocando el botón; la ayuda no se lo ofrece', async () => {
    await cargarDato('gasto 25000 aceite AB123CD', EMPLEADO);
    expect(await manda('deshacer', EMPLEADO)).toContain('no tiene permiso');
    expect(await whatsapp(f, { accion: { a: 'deshacer', i: 'x' }, de: EMPLEADO })).toContain('no tiene permiso');
    expect(db.gastos).toHaveLength(1);
    expect(await manda('ayuda cargar', EMPLEADO)).not.toContain('Deshacer');
    expect(await manda('ayuda cargar')).toContain('*Deshacer:* deshacer');
  });
  it('mes cerrado: avisa antes y queda anotado, como en la app', async () => {
    await cargarDato('gasto 25000 aceite AB123CD');
    db.app_settings.find(x => x.id === 'main').mesesCerrados = ['2026-12'];
    expect(await manda('deshacer')).toContain('Diciembre de 2026 está cerrado');
    await manda('sí');
    expect(db.gastos).toEqual([]);
    expect(f.auditoria.at(-1).accion).toMatch(/^sensible:.*diciembre de 2026, que estaba cerrado/);
  });
});
