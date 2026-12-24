// Leer tablas enteras aunque Supabase corte cada pedido en 1000 filas (la base falsa imita ese corte).
import { describe, it, expect, beforeEach } from 'vitest';
import { leerTabla } from '../supabase/functions/_shared/leer-tabla.js';
import { cargarCajaChica, saldos } from '../src/forms/caja-chica.js';
import { usuariosView } from '../src/forms/usuarios.js';
import { S } from '../src/state.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

const filas = (n, f = () => ({})) => Array.from({ length: n }, (_, i) => ({ id: 'f' + String(i).padStart(5, '0'), ...f(i) }));

// Base mínima: `pagina(desde)` responde cada pedido.
const conPaginas = pagina => ({ from: () => ({ select: () => ({ order: k => { expect(k).toBe('id'); return { range: async desde => pagina(desde) }; } }) }) });

describe('leerTabla', () => {
  [0, 1, 999, 1000, 1001, 2000, 2001].forEach(n => it('trae todas: ' + n, async () => {
    const base = usarBaseFalsa({ cars: filas(n) });
    expect((await leerTabla(base.cliente, 'cars')).map(f => f.id)).toEqual(filas(n).map(f => f.id));
  }));
  it('si falla una página tira el error con su código, sin devolver una parte', async () => {
    const sb = conPaginas(desde => (desde ? { data: null, error: { code: 'X1', message: 'se cortó' } } : { data: filas(1000), error: null }));
    await expect(leerTabla(sb, 'cars')).rejects.toMatchObject({ message: 'No se pudo leer cars: se cortó', code: 'X1' });
    await expect(leerTabla(sb, 'cars', { opcional: true })).rejects.toThrow('se cortó');
  });
  it('opcional: solo perdona que la tabla no exista', async () => {
    const base = usarBaseFalsa(); base.faltan('multas');
    expect(await leerTabla(base.cliente, 'multas', { opcional: true })).toEqual([]);
    await expect(leerTabla(base.cliente, 'multas')).rejects.toMatchObject({ code: 'PGRST205' });
  });
  it('no repite una fila que se corrió de página, y sigue si el servidor corta en menos de 1000', async () => {
    const paginas = { 0: ['a', 'b'], 2: ['b', 'c'], 4: [] };
    const sb = conPaginas(desde => ({ data: paginas[desde].map(id => ({ id })), error: null }));
    expect((await leerTabla(sb, 'cars')).map(f => f.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('pantallas con más de 1000 filas', () => {
  beforeEach(() => { localStorage.clear(); document.body.innerHTML = '<div id="modal"></div>'; S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'admin@prueba.com' }; });
  it('la caja chica suma todos los movimientos', async () => {
    usarBaseFalsa({ cajachica: filas(1201, i => ({ persona: 'ana', tipo: i === 1200 ? 'gasto' : 'entrega', monto: i === 1200 ? 500 : 1, fecha: '2026-12-01' })) });
    await cargarCajaChica();
    expect(saldos()).toMatchObject([{ persona: 'ana', entregado: 1200, gastado: 500, saldo: 700 }]);
  });
  it('la actividad de los usuarios cuenta todas las acciones', async () => {
    const base = usarBaseFalsa();
    await base.cliente.from('audit_log').insert(filas(1201, () => ({ user_email: 'ana@prueba.com', created_at: new Date().toISOString() })));
    await usuariosView();
    expect(document.getElementById('us_actividad').textContent).toContain('ana@prueba.com1201 acci');
  });
});
