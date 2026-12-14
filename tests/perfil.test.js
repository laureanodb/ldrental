import { describe, it, expect } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { S, setSb } from '../src/state.js';
import { loadOwnProfile, isAdmin } from '../src/roles.js';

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
  });
});
