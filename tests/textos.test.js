import { describe, it, expect } from 'vitest';
import { marcaCorregida, textoLimpio, erroresDeTexto } from '../src/textos.js';
describe('errores de tipeo en autos', () => {
  it('marcas mal escritas', () => {
    expect(marcaCorregida('Volskwagen')).toBe('Volkswagen');
    expect(marcaCorregida('volkswagem')).toBe('Volkswagen');
    expect(marcaCorregida('Chevrolett')).toBe('Chevrolet');
    expect(marcaCorregida('Peugot')).toBe('Peugeot');
    expect(marcaCorregida('Toyota')).toBe('');
    expect(marcaCorregida('VOLKSWAGEN')).toBe('');
    expect(marcaCorregida('Citroen')).toBe('');
    expect(marcaCorregida('VW')).toBe('');
    expect(marcaCorregida('Fiat')).toBe('');
    expect(marcaCorregida('Ford')).toBe('');
  });
  it('caracteres sueltos', () => {
    expect(textoLimpio('1.3 ¡')).toBe('1.3');
    expect(textoLimpio('Onix  LT 1.4')).toBe('Onix LT 1.4');
    expect(textoLimpio('208 Allure 1.6 (5 ptas)')).toBe('208 Allure 1.6 (5 ptas)');
    expect(textoLimpio('Gris plata')).toBe('Gris plata');
  });
  it('lista lo que hay para corregir', () => {
    expect(erroresDeTexto({ marca: 'Volskwagen', modelo: 'Gol Trend 1.6', color: 'Blanco' })).toEqual([{ campo: 'marca', antes: 'Volskwagen', despues: 'Volkswagen' }]);
    expect(erroresDeTexto({ marca: 'Fiat', modelo: 'Cronos 1.3 ¡' })).toEqual([{ campo: 'modelo', antes: 'Cronos 1.3 ¡', despues: 'Cronos 1.3' }]);
    expect(erroresDeTexto({ marca: 'Renault', modelo: 'Logan' })).toEqual([]);
  });
});
