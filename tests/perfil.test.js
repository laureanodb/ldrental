import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { S, ui, setSb } from '../src/state.js';
import { loadOwnProfile, isAdmin, isSupervisor, canDelete, canVerFinanzas, puedeRevisarDatos, puedeVer, rolActual, puedeEditarCobro, puedeModificarCobro, esSoloLectura, etiquetaRol, faltaTablaPerfiles } from '../src/roles.js';
import { puedeVerHistorialCambios } from '../src/forms/historial-cambios-ui.js';
import { modoConsultaActivo } from '../src/consulta.js';
import { settings } from '../src/settings.js';
import { alertasCrudas } from '../src/calc.js';
import { reintentarPerfil, start, stop } from '../src/session.js';
import { render } from '../src/nav.js';
import { iso, today } from '../src/utils.js';
import { tocarDatos } from '../src/memo.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

// Con conexión configurada, para que render() dibuje la app y no la pantalla de instalación.
vi.mock('../src/config.js', async original => ({ ...await original(), SUPABASE_URL: 'https://ejemplo.invalid', SUPABASE_KEY: 'x' }));

// Con el cliente real de Supabase (y la red simulada): al entrar se tiene que pedir el perfil propio.
function clienteSimulado(respuestas) {
  const pedidos = [];
  const fetch = async (url, opt) => {
    const u = String(url); pedidos.push((opt && opt.method || 'GET') + ' ' + u.replace(/^https:\/\/[^/]+/, ''));
    const r = respuestas.find(([re]) => re.test(u));
    const [, status, body] = r || [null, 404, { message: 'no existe' }];
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  };
  return { sb: createClient('https://proyecto.supabase.co', 'clave-publica', { global: { fetch }, auth: { persistSession: false }, realtime: { transport: class { close() {} } } }), pedidos };
}
// Cliente mínimo: `leer` es lo que pasa al pedir el perfil.
const clienteCon = leer => ({
  rpc: async () => ({ data: null, error: null }), auth: { signOut: vi.fn(async () => {}) },
  from: () => { const q = { select: () => q, eq: () => q, like: () => q, gte: () => q, order: () => q, limit: () => q, maybeSingle: async () => leer(), then: (ok, mal) => Promise.resolve({ data: [], error: null }).then(ok, mal) }; return q; },
});
const conError = error => clienteCon(() => ({ data: null, error }));
const conPerfil = p => clienteCon(() => ({ data: p, error: null }));
const cobroDeHoy = () => ({ id: 'p1', fecha: iso(today()) });
const sinPermisos = () => {
  expect(isAdmin()).toBe(false); expect(isSupervisor()).toBe(false);
  expect(canDelete()).toBe(false); expect(canVerFinanzas()).toBe(false);
  expect(puedeRevisarDatos()).toBe(false); expect(puedeVerHistorialCambios()).toBe(false);
  expect(puedeEditarCobro(cobroDeHoy())).toBe(false); expect(puedeModificarCobro(cobroDeHoy())).toBe(false);
  expect(rolActual()).toBe('empleado'); expect(etiquetaRol()).not.toBe('Administrador');
};
const permisosAntes = settings.permisosSecciones;

beforeEach(() => {
  document.body.innerHTML = '<div id="nav"></div><div id="app"></div><div id="modal"></div>';
  Object.assign(S, { user: { id: 'u1', email: 'a@b.c' }, profile: null, profilesEnabled: false, perfilEstado: 'cargando', ready: true, recordatorios: [] });
  ui.tab = 'panel'; tocarDatos();
});
afterEach(() => {
  settings.permisosSecciones = permisosAntes; setSb(null);
  Object.assign(S, { user: null, profile: null, profilesEnabled: false, perfilEstado: 'sin-tabla', ready: false, recordatorios: [] });
});

describe('perfil al iniciar sesión', () => {
  it('lee profiles?id=eq.<uid> aunque fallen las funciones opcionales, y toma el rol', async () => {
    const { sb, pedidos } = clienteSimulado([
      [/rpc\/revisar_reactivacion/, 404, { message: 'function not found' }],
      [/rpc\/marcar_ultimo_ingreso/, 404, { message: 'function not found' }],
      [/profiles\?/, 200, { id: 'u1', email: 'a@b.c', rol: 'empleado', activo: true }],
    ]);
    setSb(sb); S.user = { id: 'u1', email: 'a@b.c' };
    await loadOwnProfile();
    expect(pedidos.some(p => /\/rest\/v1\/profiles\?.*id=eq\.u1/.test(p))).toBe(true);
    expect(S.profilesEnabled).toBe(true);
    expect(S.profile.rol).toBe('empleado');
    expect(isAdmin()).toBe(false);
  });
  it('sin tabla de perfiles, todos siguen siendo administradores', async () => {
    const { sb } = clienteSimulado([[/profiles\?/, 404, { code: 'PGRST205', message: 'Could not find the table' }]]);
    setSb(sb); S.user = { id: 'u1' };
    await loadOwnProfile();
    expect(S.profilesEnabled).toBe(false);
    expect(isAdmin()).toBe(true);
    expect(puedeVerHistorialCambios()).toBe(true);
    expect(etiquetaRol()).toBe('Administrador');
    render(); expect(document.getElementById('rolBar')).toBe(null);
  });
});

describe('si no se puede leer el rol, falla cerrado', () => {
  it.each([
    ['un corte de red', { code: '', message: 'TypeError: Failed to fetch' }],
    ['un tiempo agotado', { code: '57014', message: 'canceling statement due to statement timeout' }],
    ['la base reiniciando (habla de "schema cache", pero es pasajero)', { code: 'PGRST002', message: 'Could not query the database for the schema cache. Retrying.' }],
    ['la sesión vencida', { code: 'PGRST301', message: 'JWT expired' }],
    ['un 404 sin código', { message: 'not found', status: 404 }],
    ['otra tabla que falta', { code: '42P01', message: 'relation "public.otra" does not exist' }],
    ['sin permiso', { code: '42501', message: 'permission denied for table profiles' }],
  ])('%s no da permisos', async (_, error) => {
    setSb(conError(error));
    await loadOwnProfile();
    expect(S.perfilEstado).toBe('error');
    sinPermisos();
    expect(etiquetaRol()).toBe('Rol sin verificar');
  });
  it('una excepción tampoco, aunque antes fuera administrador', async () => {
    setSb(conPerfil({ id: 'u1', rol: 'admin', activo: true })); await loadOwnProfile();
    expect(isAdmin()).toBe(true);
    setSb(clienteCon(() => { throw new Error('se cortó'); })); await loadOwnProfile();
    expect(S.perfilEstado).toBe('error');
    sinPermisos();
  });
  it('mientras carga no hay permisos ni aviso', () => {
    sinPermisos();
    expect(etiquetaRol()).toBe('Verificando tu rol…');
    render(); expect(document.getElementById('rolBar')).toBe(null);
  });
  it('se ven las secciones de un operador, no las de un administrador', async () => {
    settings.permisosSecciones = { empleado: { reportes: false } };
    setSb(conError({ message: 'Failed to fetch' })); await loadOwnProfile();
    expect(puedeVer('reportes')).toBe(false);
    expect(puedeVer('cobros')).toBe(true);
  });
  it('no aparecen las tareas atrasadas de los demás', async () => {
    const ayer = today(); ayer.setDate(ayer.getDate() - 1);
    S.recordatorios = [{ id: 'r1', texto: 'Tarea ajena', fecha: iso(ayer), asignadoA: 'otra@b.c' }]; tocarDatos();
    const ajenas = () => alertasCrudas().filter(a => a.kind === 'recordatorio').length;
    setSb(conError({ message: 'Failed to fetch' })); await loadOwnProfile(); tocarDatos();
    expect(ajenas()).toBe(0);
    setSb(conPerfil({ id: 'u1', rol: 'admin', activo: true })); await loadOwnProfile(); tocarDatos();
    expect(ajenas()).toBe(1);
  });
  it('un usuario sin fila en profiles no tiene permisos, y se le avisa', async () => {
    setSb(conPerfil(null)); await loadOwnProfile();
    expect(S.perfilEstado).toBe('ok');
    sinPermisos();
    render(); expect(document.getElementById('rolBar').textContent).toContain('no tiene un rol asignado');
  });
  it('si cambia el usuario mientras se lee, no le queda el rol del anterior', async () => {
    let soltar; const espera = new Promise(r => { soltar = r; });
    setSb(clienteCon(() => espera));
    const leyendo = loadOwnProfile();
    S.user = { id: 'u2' };
    soltar({ data: { id: 'u1', rol: 'admin', activo: true }, error: null }); await leyendo;
    expect(S.profile).toBe(null); expect(isAdmin()).toBe(false);
  });
  it('un administrador desactivado no tiene permisos y se le cierra la sesión', async () => {
    const sb = conPerfil({ id: 'u1', rol: 'admin', activo: false }); setSb(sb);
    await loadOwnProfile();
    expect(isAdmin()).toBe(false); expect(sb.auth.signOut).toHaveBeenCalled();
  });
});

describe('con el perfil leído, cada rol conserva lo suyo', () => {
  it.each([
    //  rol          admin  superv borrar finanz revisar historial lectura
    ['admin', true, false, true, true, true, true, false],
    ['supervisor', false, true, true, true, false, false, false],
    ['empleado', false, false, false, false, true, true, false],
    ['lectura', false, false, false, false, false, false, true],
  ])('%s', async (rol, admin, superv, borrar, finanzas, revisar, historial, lectura) => {
    setSb(conPerfil({ id: 'u1', rol, activo: true })); await loadOwnProfile();
    expect([isAdmin(), isSupervisor(), canDelete(), canVerFinanzas(), puedeRevisarDatos(), puedeVerHistorialCambios(), esSoloLectura()])
      .toEqual([admin, superv, borrar, finanzas, revisar, historial, lectura]);
    expect(modoConsultaActivo()).toBe(lectura);
    expect(puedeEditarCobro(cobroDeHoy())).toBe(borrar);
    expect(rolActual()).toBe(rol);
    render(); expect(document.getElementById('rolBar')).toBe(null);
  });
});

describe('instalación vieja sin la tabla de roles', () => {
  it('la reconoce solo por el código exacto de la base', () => {
    expect(faltaTablaPerfiles({ code: 'PGRST205', message: "Could not find the table 'public.profiles' in the schema cache" })).toBe(true);
    expect(faltaTablaPerfiles({ code: '42P01', message: 'relation "public.profiles" does not exist' })).toBe(true);
    expect(faltaTablaPerfiles({ message: "Could not find the table 'public.profiles'" })).toBe(false);
    expect(faltaTablaPerfiles(null)).toBe(false);
  });
});

describe('aviso y Reintentar', () => {
  it('avisa, y al reintentar vuelve a leer el rol y redibuja', async () => {
    setSb(conError({ message: 'Failed to fetch' })); await loadOwnProfile(); render();
    const aviso = document.getElementById('rolBar');
    expect(aviso.textContent).toContain('No pudimos verificar tu rol. Por seguridad no mostramos las opciones de administración.');
    expect(aviso.querySelector('button').getAttribute('onclick')).toBe('reintentarPerfil()');
    expect(document.getElementById('nav').textContent).toContain('Rol sin verificar');

    await reintentarPerfil(); // sigue fallando
    expect(document.getElementById('rolBar')).not.toBe(null);
    expect(isAdmin()).toBe(false);

    setSb(conPerfil({ id: 'u1', rol: 'admin', activo: true }));
    await reintentarPerfil();
    expect(isAdmin()).toBe(true);
    expect(document.getElementById('rolBar')).toBe(null);
    expect(document.getElementById('nav').textContent).toContain('Administrador');
  });
  it('dos toques seguidos hacen una sola lectura', async () => {
    let lecturas = 0;
    setSb(clienteCon(() => { lecturas++; return { data: { id: 'u1', rol: 'empleado', activo: true }, error: null }; }));
    await Promise.all([reintentarPerfil(), reintentarPerfil()]);
    expect(lecturas).toBe(1);
  });
  it('al cerrar la sesión se olvida el rol', async () => {
    setSb(conPerfil({ id: 'u1', rol: 'admin', activo: true })); await loadOwnProfile();
    stop();
    expect(S.perfilEstado).toBe('cargando'); expect(isAdmin()).toBe(false);
  });
});

describe('al abrir la app', () => {
  it('si falla la lectura del perfil, abre igual, con el aviso y sin permisos', async () => {
    const base = usarBaseFalsa({}); base.fallar('profiles', 'Failed to fetch');
    S.profile = { id: 'otro', rol: 'admin', activo: true }; S.profilesEnabled = true; // quedó de otro usuario
    const abriendo = start();
    expect(isAdmin()).toBe(false);
    await abriendo;
    expect(S.ready).toBe(true);
    sinPermisos();
    expect(document.getElementById('rolBar')).not.toBe(null);
    stop();
  });
});
