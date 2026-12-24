// Dos celulares cambian los ajustes compartidos: lo que guardó uno no se tiene que perder cuando guarda el otro.
// Cada "celular" es una copia aparte de los módulos de la app, contra la misma base falsa.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { crearBaseFalsa } from './helpers/base-falsa.js';
import { juntarAjuste } from '../src/settings-juntar.js';

const PEND = 'flota-settings-pendientes';
const entrada = id => ({ id, col: 'gastos', obj: { id: 'g-' + id }, extra: null, borrado: new Date().toISOString(), por: '' });
const conInternet = v => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => v });

describe('ajustes compartidos entre celulares', () => {
  let base;
  const celular = async (cliente = base.cliente, { cargar = true } = {}) => {
    vi.resetModules();
    const estado = await import('../src/state.js'), ajustes = await import('../src/settings.js');
    estado.setSb(cliente);
    if (cargar) await ajustes.cargarSettingsServidor();
    return { ...ajustes, S: estado.S };
  };
  const nuevoCelular = (...a) => { localStorage.clear(); return celular(...a); };
  const pasar = (ms = 500) => vi.advanceTimersByTimeAsync(ms);
  const enServidor = () => base.filas('app_settings').find(x => x.id === 'main');
  const aviso = () => (document.querySelector('.toast') || {}).textContent || '';
  const escrituras = () => base.pedidos().filter(p => p.tabla === 'app_settings' && p.op !== 'select').length;
  // Cliente que, justo antes de cada update, ejecuta algo (otro celular que guarda en el medio).
  const conAntesDeGuardar = f => ({ ...base.cliente, from: t => {
    const q = base.cliente.from(t), update = q.update.bind(q), correr = q.correr.bind(q);
    let guarda = false;
    q.update = v => { guarda = true; return update(v); };
    q.correr = () => { if (guarda) f(); return correr(); };
    return q;
  } });
  // Otro que escribe directo en la base, con versión nueva y sin anotar cuándo cambió cada clave (el bot).
  const otroGuarda = cambio => {
    const { id: _, ...data } = enServidor();
    base.cliente.from('app_settings').upsert({ id: 'main', data: { ...data, ...cambio(data) } }).correr();
  };

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2027-01-15T12:00:00Z') });
    localStorage.clear(); document.body.innerHTML = ''; conInternet(true);
    base = crearBaseFalsa({ app_settings: [{ id: 'main', notaInterna: 'vieja', pagoAlias: 'alias.viejo', papelera: [entrada('a')], mesesCerrados: ['2026-11'] }] });
  });
  afterEach(() => { vi.useRealTimers(); conInternet(true); localStorage.clear(); });

  it('cambian claves distintas: quedan las dos, y el segundo recibe la del primero', async () => {
    const a = await nuevoCelular(), b = await nuevoCelular();
    a.saveSettings({ notaInterna: 'de A' }); await pasar();
    b.saveSettings({ pagoAlias: 'alias.b' }); await pasar();
    expect(enServidor()).toMatchObject({ notaInterna: 'de A', pagoAlias: 'alias.b' });
    expect(b.settings.notaInterna).toBe('de A');
    expect(aviso()).toBe('');
  });

  it('los dos al mismo tiempo: tampoco se pierde nada', async () => {
    const a = await nuevoCelular(), b = await nuevoCelular();
    a.saveSettings({ notaInterna: 'de A' }); b.saveSettings({ pagoAlias: 'alias.b' });
    await pasar();
    expect(enServidor()).toMatchObject({ notaInterna: 'de A', pagoAlias: 'alias.b' });
  });

  it('una pantalla que manda todos sus datos no pisa los que no se tocaron', async () => {
    const a = await nuevoCelular(), b = await nuevoCelular();
    a.saveSettings({ notaInterna: 'de A' }); await pasar();
    b.saveSettings({ notaInterna: 'vieja', pagoAlias: 'alias.b' }); await pasar();
    expect(enServidor()).toMatchObject({ notaInterna: 'de A', pagoAlias: 'alias.b' });
  });

  it('la misma clave: gana el cambio más nuevo y se avisa', async () => {
    const a = await nuevoCelular(), b = await nuevoCelular();
    a.saveSettings({ notaInterna: 'de A' }); await pasar();
    b.saveSettings({ notaInterna: 'de B' }); await pasar();
    expect(enServidor().notaInterna).toBe('de B');
    expect(aviso()).toMatch(/nota interna.*quedó tu cambio/);
  });

  it('la misma clave, cambiada antes sin conexión: queda lo del otro, que es más nuevo, y se avisa', async () => {
    const a = await nuevoCelular(), b = await nuevoCelular();
    conInternet(false); a.saveSettings({ notaInterna: 'de A', pagoAlias: 'alias.a' }); await pasar(60000);
    conInternet(true); b.saveSettings({ notaInterna: 'de B' }); await pasar();
    await a.sincronizarAjustes();
    expect(enServidor()).toMatchObject({ notaInterna: 'de B', pagoAlias: 'alias.a' });
    expect(a.settings.notaInterna).toBe('de B');
    expect(aviso()).toMatch(/nota interna.*quedó lo de esa persona/);
  });

  it('la fecha es la de esa clave: otro ajuste guardado después no le gana', async () => {
    const a = await nuevoCelular(), b = await nuevoCelular();
    b.saveSettings({ notaInterna: 'de B' }); await pasar(1000);
    conInternet(false); a.saveSettings({ notaInterna: 'de A' }); await pasar(1000);
    conInternet(true); b.saveSettings({ pagoAlias: 'alias.b' }); await pasar(1000);
    await a.sincronizarAjustes();
    expect(enServidor()).toMatchObject({ notaInterna: 'de A', pagoAlias: 'alias.b' });
  });

  it('listas: se conserva lo que agregó cada uno y no vuelve lo que se sacó', async () => {
    const a = await nuevoCelular(), b = await nuevoCelular();
    a.saveSettings({ papelera: a.settings.papelera.concat([entrada('de-a')]), mesesCerrados: ['2026-11', '2026-12'] }); await pasar();
    b.saveSettings({ papelera: [entrada('de-b')], mesesCerrados: ['2026-10', '2026-11'] }); await pasar();
    expect(enServidor().papelera.map(x => x.id)).toEqual(['de-a', 'de-b']);
    expect(enServidor().mesesCerrados).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(aviso()).toBe('');
  });

  it('si alguien guarda justo en el medio, relee y vuelve a probar', async () => {
    let veces = 0;
    const a = await nuevoCelular(conAntesDeGuardar(() => { if (veces++ < 2) otroGuarda(d => ({ papelera: d.papelera.concat([entrada('bot' + veces)]) })); }));
    a.saveSettings({ notaInterna: 'de A' }); await pasar(2000);
    expect(enServidor().notaInterna).toBe('de A');
    expect(enServidor().papelera.map(x => x.id)).toEqual(['a', 'bot1', 'bot2']);
    expect(veces).toBe(3);
  });

  it('los reintentos tienen límite: avisa, no pisa nada y queda pendiente', async () => {
    let veces = 0;
    const a = await nuevoCelular(conAntesDeGuardar(() => { veces++; otroGuarda(() => ({ pagoAlias: 'otro' + veces })); }));
    a.saveSettings({ notaInterna: 'de A' }); await pasar(5000);
    expect(veces).toBe(5);
    expect(enServidor()).toMatchObject({ notaInterna: 'vieja', pagoAlias: 'otro5' });
    expect(aviso()).toMatch(/No se pudieron compartir los ajustes.*se vuelve a probar solo/);
    expect(a.settings.notaInterna).toBe('de A');
    expect(JSON.parse(localStorage.getItem(PEND))).toHaveProperty('notaInterna');
  });

  it('lo que se cambia mientras se está subiendo también se guarda', async () => {
    let a = null, veces = 0;
    a = await nuevoCelular(conAntesDeGuardar(() => { if (!veces++) a.saveSettings({ notaInterna: 'segunda' }); }));
    a.saveSettings({ notaInterna: 'primera' }); await pasar(2000);
    expect(enServidor().notaInterna).toBe('segunda');
    expect(localStorage.getItem(PEND)).toBe(null);
  });

  it('sin conexión no se rompe: queda en el celular, aunque se cierre la app, y se sube al volver', async () => {
    const a = await nuevoCelular();
    conInternet(false);
    a.saveSettings({ notaInterna: 'sin internet' }); await pasar();
    expect(a.settings.notaInterna).toBe('sin internet');
    expect([escrituras(), aviso()]).toEqual([0, '']);
    conInternet(true); otroGuarda(() => ({ pagoAlias: 'alias.otro' }));
    const reabierta = await celular(); await pasar();
    expect(reabierta.settings).toMatchObject({ notaInterna: 'sin internet', pagoAlias: 'alias.otro' });
    expect(enServidor()).toMatchObject({ notaInterna: 'sin internet', pagoAlias: 'alias.otro' });
    expect(localStorage.getItem(PEND)).toBe(null);
  });

  it('si se corta la conexión a mitad de camino no molesta y prueba después', async () => {
    const a = await nuevoCelular();
    base.fallar('app_settings', 'TypeError: Failed to fetch');
    a.saveSettings({ notaInterna: 'cortada' }); await pasar(2000);
    expect(aviso()).toBe('');
    base.arreglar('app_settings'); await a.sincronizarAjustes();
    expect(enServidor().notaInterna).toBe('cortada');
  });

  it('si la fila todavía no existe, la crea con todos los ajustes; si justo la creó otro, se juntan', async () => {
    base = crearBaseFalsa({ app_settings: [] });
    const a = await nuevoCelular(), b = await nuevoCelular();
    a.saveSettings({ notaInterna: 'de A' }); await pasar();
    expect(enServidor()).toMatchObject({ notaInterna: 'de A', companyName: 'LD Rental', papelera: [] });
    b.saveSettings({ pagoAlias: 'alias.b' }); await pasar();
    expect(enServidor()).toMatchObject({ notaInterna: 'de A', pagoAlias: 'alias.b' });
  });

  it('un ajuste que el servidor no tiene se guarda, y lo que la app no conoce no se borra', async () => {
    otroGuarda(() => ({ deUnaVersionNueva: 1 }));
    const a = await nuevoCelular();
    a.saveSettings({ valorHoraMecanico: 5000 }); await pasar();
    expect(enServidor()).toMatchObject({ valorHoraMecanico: 5000, panolMargenPct: 30, deUnaVersionNueva: 1 });
  });

  it('abrir la app no escribe nada, ni guardar algo igual a lo que ya estaba', async () => {
    const a = await nuevoCelular(); await pasar();
    a.saveSettings({ notaInterna: 'vieja' }); await pasar();
    expect(escrituras()).toBe(0);
  });

  it('modo consulta y solo lectura: no cambia ni sube nada', async () => {
    const a = await nuevoCelular();
    a.S.profilesEnabled = true; a.S.profile = { rol: 'lectura', activo: true };
    a.saveSettings({ notaInterna: 'no' }); await pasar();
    expect([a.settings.notaInterna, escrituras()]).toEqual(['vieja', 0]);
    a.S.profile = { rol: 'admin', activo: true };
    a.saveSettings({ notaInterna: 'sí' });
    a.S.profile = { rol: 'lectura', activo: true }; await pasar();
    expect(escrituras()).toBe(0);
  });

  it('avisa para redibujar solo cuando entraron cambios de otra persona', async () => {
    const a = await nuevoCelular(), redibujar = vi.fn(); a.alRecibirAjustes(redibujar);
    a.saveSettings({ notaInterna: 'uno' }); await pasar();
    expect(redibujar).not.toHaveBeenCalled();
    otroGuarda(() => ({ pagoAlias: 'otro' }));
    a.saveSettings({ notaInterna: 'dos' }); await pasar();
    expect(redibujar).toHaveBeenCalledTimes(1);
  });
});

describe('juntar un ajuste', () => {
  const juntar = (k, antes, servidor, mio, ganaMio = true) => juntarAjuste(k, antes, servidor, mio, ganaMio);

  it('el orden de los datos adentro de un objeto no cuenta como cambio (la base los reordena)', () => {
    expect(juntar('kitsPanol', [{ id: 'k', nombre: 'x' }], [{ nombre: 'x', id: 'k' }], [{ id: 'k', nombre: 'mío' }])).toEqual({ valor: [{ id: 'k', nombre: 'mío' }], choque: false });
  });
  it('el mismo elemento cambiado por los dos: queda entero el más nuevo, y el resto se junta', () => {
    const antes = [{ id: '1', n: 'a', c: 1 }, { id: '2', n: 'b' }];
    const servidor = [{ id: '1', n: 'suyo', c: 1 }, { id: '2', n: 'b' }, { id: '3' }], mio = [{ id: '1', n: 'a', c: 9 }];
    expect(juntar('candidatosCompra', antes, servidor, mio)).toEqual({ valor: [{ id: '1', n: 'a', c: 9 }, { id: '3' }], choque: true });
    expect(juntar('candidatosCompra', antes, servidor, mio, false)).toEqual({ valor: [{ id: '1', n: 'suyo', c: 1 }, { id: '3' }], choque: true });
  });
  it('lo nuevo respeta el lugar: adelante en las que ponen lo último primero', () => {
    expect(juntar('bitacoraDecisiones', [{ id: '1' }], [{ id: 's' }, { id: '1' }], [{ id: 'm' }, { id: '1' }]).valor.map(x => x.id)).toEqual(['m', 's', '1']);
    expect(juntar('patrimonioHistorial', [{ mes: '2026-11' }], [{ mes: '2026-11' }, { mes: '2027-01' }], [{ mes: '2026-11' }, { mes: '2026-12' }]).valor.map(x => x.mes)).toEqual(['2026-11', '2026-12', '2027-01']);
  });
  it('mensajes programados: se juntan los choferes a los que les mandó cada uno', () => {
    const m = enviados => [{ id: 'm1', texto: 'hola', enviados }];
    expect(juntar('mensajesProgramados', m({}), m({ d1: 'x' }), m({ d2: 'x' }))).toEqual({ valor: m({ d1: 'x', d2: 'x' }), choque: false });
  });
  it('numeración de documentos: queda la más alta, sin aviso', () => {
    expect(juntar('docNumeros', { recibo: 10, acta: 1 }, { recibo: 13, acta: 1 }, { recibo: 11, acta: 2 })).toEqual({ valor: { recibo: 13, acta: 2 }, choque: false });
  });
  it('permisos: se juntan los de cada rol', () => {
    expect(juntar('permisosSecciones', { empleado: { a: false } }, { empleado: { a: false, b: false } }, { supervisor: { c: false }, empleado: {} }))
      .toEqual({ valor: { empleado: { b: false }, supervisor: { c: false } }, choque: false });
  });
  it('el modelo de contrato no se mezcla: queda uno entero', () => {
    const v = (version, clausulas, revisadoPor) => ({ version, clausulas, revisadoPor });
    const r = juntar('contratoModelo', v(1, ['a'], 'X'), v(1, ['a'], 'Y'), v(2, ['b'], 'X'));
    expect(r).toEqual({ valor: v(2, ['b'], 'X'), choque: true });
  });
  it('una lista con elementos sin identificar no se junta a medias: queda una entera y se avisa', () => {
    expect(juntar('anuncios', [], [{ texto: 'suyo' }], [{ texto: 'mío' }])).toEqual({ valor: [{ texto: 'mío' }], choque: true });
  });
});
