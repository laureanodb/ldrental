import { describe, it, expect, beforeEach } from 'vitest';
import { S, setSb } from '../src/state.js';
import { revisarCopias, alertaPruebaCopia, estadoCopias } from '../src/forms/prueba-copia.js';

const ms = Date.now() - 2 * 3600e3;
const nombre = 'copia-2026-12-14-' + ms + '.json';
function sbFalso(archivos, contenido) {
  const pedidos = [];
  return { pedidos, storage: { from: () => ({
    list: async () => { pedidos.push('list'); return { data: archivos.map(name => ({ name })) }; },
    download: async n => { pedidos.push('download ' + n); return { data: new Blob([JSON.stringify(contenido)]) }; },
    upload: async () => { throw new Error('la prueba no debe escribir'); },
    remove: async () => { throw new Error('la prueba no debe borrar'); },
  }) } };
}
describe('estado de las copias (una sola fuente para Ajustes, Vencimientos y Revisar instalación)', () => {
  beforeEach(() => {
    localStorage.clear(); sessionStorage.clear();
    S.profilesEnabled = true; S.profile = { rol: 'admin', activo: true }; S.user = { id: 'u1' };
    S.cars = [{ id: 'c1' }, { id: 'c2' }]; S.drivers = [{ id: 'd1' }];
  });
  it('una prueba vieja que falló ("no hay copias") no queda colgada: se vuelve a probar con la copia nueva', async () => {
    localStorage.setItem('ld-prueba-copia', JSON.stringify({ fecha: '2026-11-20', archivo: '', ok: false, problemas: ['No hay copias automáticas guardadas.'] }));
    const sb = sbFalso([nombre], { app: 'mi-flota', fecha: new Date(ms).toISOString(), cars: [{ id: 'c1' }, { id: 'c2' }], drivers: [{ id: 'd1' }] });
    setSb(sb);
    const e = await revisarCopias();
    expect(e.ultima.nombre).toBe(nombre);
    expect(e.prueba.ok).toBe(true);
    expect(e.prueba.archivo).toBe(nombre);
    expect(alertaPruebaCopia()).toEqual([]);
    expect(sb.pedidos).toEqual(['list', 'download backups/' + nombre]);
  });
  it('si la prueba falla, el aviso dice el motivo concreto', async () => {
    setSb(sbFalso([nombre], { app: 'mi-flota', fecha: new Date(ms).toISOString(), drivers: [{ id: 'd1' }] }));
    await revisarCopias();
    const A = alertaPruebaCopia();
    expect(A.length).toBe(1);
    expect(A[0].t).toContain('Falta la tabla cars en la copia (hoy hay 2)');
  });
  it('sin copias: lo dice igual en todos lados', async () => {
    setSb(sbFalso([], null));
    await revisarCopias();
    expect(estadoCopias().ultima).toBe(null);
    expect(alertaPruebaCopia()[0].t).toBe('No hay copias automáticas guardadas');
  });
  it('una copia ya probada bien no se vuelve a bajar', async () => {
    const sb1 = sbFalso([nombre], { app: 'mi-flota', fecha: new Date(ms).toISOString(), cars: [{ id: 'c1' }, { id: 'c2' }], drivers: [{ id: 'd1' }] });
    setSb(sb1); await revisarCopias();
    const sb2 = sbFalso([nombre], null); setSb(sb2); await revisarCopias();
    expect(sb2.pedidos).toEqual(['list']);
  });
});
