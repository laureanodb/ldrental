// La app sube los ajustes enteros: lo que otro mandó a la papelera (el bot, otro celular) no se tiene que perder.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { usarBaseFalsa } from './helpers/base-falsa.js';
import { cargarSettingsServidor, saveSettings, settings } from '../src/settings.js';

const entrada = id => ({ id, col: 'gastos', obj: { id: 'g-' + id }, extra: null, borrado: new Date().toISOString(), por: '' });

describe('papelera compartida', () => {
  let base;
  const enServidor = () => base.filas('app_settings')[0].papelera.map(x => x.id);
  const guardar = async patch => { saveSettings(patch); await vi.advanceTimersByTimeAsync(500); };
  const otroSuma = async id => { const { id: _, ...data } = base.filas('app_settings')[0]; await base.cliente.from('app_settings').upsert({ id: 'main', data: { ...data, papelera: data.papelera.concat([entrada(id)]) } }); };
  beforeEach(async () => {
    vi.useFakeTimers();
    base = usarBaseFalsa({ app_settings: [{ id: 'main', papelera: [entrada('a')] }] });
    await cargarSettingsServidor();
  });
  afterEach(() => { vi.useRealTimers(); settings.papelera = []; });

  it('guardar otro ajuste con la app abierta no pisa lo que sumó el bot', async () => {
    await otroSuma('bot');
    await guardar({ notaInterna: 'hola' });
    expect(enServidor()).toEqual(['a', 'bot']);
    expect(settings.papelera.map(x => x.id)).toEqual(['a', 'bot']);
  });
  it('lo que se recuperó acá no vuelve a aparecer', async () => {
    await guardar({ papelera: [] });
    expect(enServidor()).toEqual([]);
  });
  it('si no se puede leer la papelera, se guarda igual', async () => {
    const leer = vi.spyOn(base.cliente, 'from').mockImplementationOnce(() => { throw new Error('sin red'); });
    await guardar({ notaInterna: 'chau' });
    leer.mockRestore();
    expect(base.filas('app_settings')[0].notaInterna).toBe('chau');
  });
});
