import { describe, it, expect } from 'vitest';
import { leerCSV, planificarImportacion, filasDesdeJSON, faltanColumnas, leerMonto, fechaValida, csvDeErrores, TIPOS, ESTADOS } from '../supabase/functions/_shared/multas-csv.js';
import { TIPOS_INFRACCION, MULTA_ESTADOS } from '../src/constants.js';

const cars = [{ id: 'c1', patente: 'AA 199 WE' }, { id: 'c2', patente: 'LHD404' }];
const drivers = [{ id: 'd1', nombre: 'Ana Pérez', dni: '30111222', tel: '+5491155551234' }];
let n = 0;
const ctx = extra => Object.assign({ cars, drivers, multas: [], hoy: '2026-12-14', nuevoId: () => 'n' + (++n), recargoPct: 10 }, extra);

describe('importar multas: CSV', () => {
  it('usa los mismos tipos y estados que la app', () => {
    expect(TIPOS).toEqual(TIPOS_INFRACCION);
    expect(ESTADOS).toEqual(MULTA_ESTADOS);
  });
  it('lee comillas, comas dentro de comillas, BOM y fin de línea de Windows', () => {
    const r = leerCSV('﻿patente,numero_acta,descripcion\r\nAA199WE,Q1,"Av. Rivadavia, 5200 ""frente"""\r\n\r\n');
    expect(r.cabeceras).toEqual(['patente', 'numero_acta', 'descripcion']);
    expect(r.filas).toEqual([{ _fila: 2, patente: 'AA199WE', numero_acta: 'Q1', descripcion: 'Av. Rivadavia, 5200 "frente"' }]);
  });
  it('acepta punto y coma (Excel en castellano) y cabeceras con mayúsculas', () => {
    const r = leerCSV('Patente;Número acta\nLHD404;X9');
    expect(r.cabeceras).toEqual(['patente', 'numero_acta']);
    expect(r.filas[0].numero_acta).toBe('X9');
  });
  it('avisa si faltan columnas obligatorias', () => {
    expect(faltanColumnas(['patente', 'monto'])).toEqual(['numero_acta']);
  });
  it('montos: punto decimal sí, punto de miles no', () => {
    expect(leerMonto('120000').valor).toBe(120000);
    expect(leerMonto('1500.50').valor).toBe(1500.5);
    expect(leerMonto('120.000').error).toMatch(/miles/);
    expect(leerMonto('0').error).toBeTruthy();
    expect(leerMonto('abc').error).toBeTruthy();
  });
  it('fechas reales', () => {
    expect(fechaValida('2026-02-28')).toBe(true);
    expect(fechaValida('2026-02-30')).toBe(false);
    expect(fechaValida('14/12/2026')).toBe(false);
  });
});

describe('importar multas: plan', () => {
  const csv = [
    'patente,numero_acta,fecha,hora,tipo_infraccion,jurisdiccion,lugar,descripcion,monto,fecha_limite_pago,estado,puntos,notas',
    'aa 199 we,Q-100,2026-11-02,14:35,Exceso de velocidad,CABA,Av. Lugones,Radar 98 km/h,120000,2026-12-02,,3,',
    'LHD404,Q200,2026-11-03,,Mal giro,Provincia de Buenos Aires,,,80000,,Pagada,,',
    'ZZZ999,Q300,2026-11-04,,,,,,5000,,,,',
    'LHD404,Q400,2026-13-01,,,,,,5000,,,,',
    'LHD404,Q500,2026-11-05,,,,,,120.000,,,,',
    'LHD404,Q600,2026-11-05,,,,,,5000,,Cobrada,,',
    'LHD404,Q-100,2026-11-05,,,,,,5000,,,,',
  ].join('\n');
  const { filas } = leerCSV(csv);
  const existente = { id: 'm1', carId: 'c2', numeroActa: 'Q200', fecha: '2026-11-03', monto: 70000, estado: 'pendiente', choferId: 'd1', notas: 'llamar', files: [{ id: 'f' }] };
  const plan = planificarImportacion(filas, ctx({ multas: [existente] }));

  it('crea las nuevas con chofer sin asignar y sin descontar', () => {
    expect(plan.crear).toHaveLength(1);
    const m = plan.crear[0];
    expect(m).toMatchObject({ carId: 'c1', numeroActa: 'Q-100', fecha: '2026-11-02', tipoInfraccion: 'velocidad', organismo: 'CABA', monto: 120000, fechaLimitePago: '2026-12-02', estado: 'pendiente', puntos: 3, choferId: '', descontada: false, descontadaDeposito: false });
    expect(m.notas).toBe('Hora: 14:35 · Lugar: Av. Lugones · Radar 98 km/h');
  });
  it('actualiza por número de acta sin perder chofer ni archivos', () => {
    expect(plan.actualizar).toHaveLength(1);
    const u = plan.actualizar[0];
    expect(u.despues).toMatchObject({ id: 'm1', monto: 80000, estado: 'pagada', choferId: 'd1', files: [{ id: 'f' }], tipoInfraccion: 'otro' });
    expect(u.despues.notas).toBe('llamar · Tipo según el archivo: Mal giro');
    expect(u.cambios).toEqual(expect.arrayContaining(['monto', 'estado', 'organismo']));
  });
  it('lista los errores con su motivo y sigue con el resto', () => {
    const m = Object.fromEntries(plan.errores.map(e => [e.fila, e.motivo]));
    expect(m[4]).toMatch(/no está en la flota/);
    expect(m[5]).toMatch(/fecha inválida/);
    expect(m[6]).toMatch(/miles/);
    expect(m[7]).toMatch(/estado desconocido/);
    expect(m[8]).toMatch(/repetida.*fila 2/);
    expect(plan.avisos.some(a => a.fila === 3 && /no reconocido/.test(a.texto))).toBe(true);
  });
  it('arma el CSV de errores', () => {
    const t = csvDeErrores(plan.errores);
    expect(t.split('\r\n')[0]).toMatch(/^﻿fila,motivo,patente,numero_acta/);
    expect(t.split('\r\n')).toHaveLength(plan.errores.length + 1);
  });
  it('chofer y descuento solo si el archivo lo pide', () => {
    const p2 = planificarImportacion(filasDesdeJSON([{ patente: 'LHD404', numero_acta: 'Z1', fecha: '2026-11-01', monto: 1000, chofer: '30.111.222', descontar: 'deposito' }]), ctx());
    expect(p2.crear[0].choferId).toBe('d1');
    expect(p2.descuentos).toEqual([{ multaId: p2.crear[0].id, tipo: 'deposito' }]);
    const p3 = planificarImportacion(filasDesdeJSON([{ patente: 'LHD404', numero_acta: 'Z2', fecha: '2026-11-01', monto: 1000, descontar: 'deuda' }]), ctx());
    expect(p3.errores[0].motivo).toMatch(/hace falta el chofer/);
  });
  it('recargo si se pagó después del vencimiento', () => {
    const p = planificarImportacion(filasDesdeJSON([{ patente: 'LHD404', numero_acta: 'R1', fecha: '2026-10-01', monto: 1000, estado: 'pagada', fecha_limite_pago: '2026-10-10', fecha_pago: '2026-10-20' }]), ctx());
    expect(p.crear[0].recargo).toBe(100);
  });
});

describe('importar multas: link al acta', () => {
  const LINK = 'https://infraccionesba.gba.gob.ar/consulta/acta/Q36670435/ni-original.pdf';
  const existente = () => ({ id: 'm1', carId: 'c1', numeroActa: 'Q36670435', fecha: '2026-01-10', monto: 85000, estado: 'pendiente', choferId: 'd1', descontada: true, descontadaDeposito: false, linkActa: 'https://ejemplo.com/viejo.pdf', notas: 'nota' });

  it('crea la multa con link_acta', () => {
    const p = planificarImportacion([{ _fila: 2, patente: 'AA199WE', numero_acta: 'Q1', fecha: '2026-12-01', monto: '120000', link_acta: LINK }], ctx());
    expect(p.errores).toEqual([]);
    expect(p.crear[0].linkActa).toBe(LINK);
  });

  it('actualiza solo link_acta y fecha de una multa existente por acta, sin tocar monto, chofer ni descuentos', () => {
    const ex = existente();
    const p = planificarImportacion([{ _fila: 2, patente: 'AA199WE', numero_acta: 'Q36670435', fecha: '2026-01-12', link_acta: LINK }], ctx({ multas: [ex] }));
    expect(p.errores).toEqual([]);
    expect(p.crear).toEqual([]);
    const u = p.actualizar[0];
    expect(u.cambios.sort()).toEqual(['fecha', 'linkActa']);
    expect(u.despues).toMatchObject({ linkActa: LINK, fecha: '2026-01-12', monto: 85000, choferId: 'd1', descontada: true, descontadaDeposito: false });
    expect(p.descuentos).toEqual([]);
  });

  it('un link que no empieza con http:// o https:// es un error de la fila', () => {
    const p = planificarImportacion([
      { _fila: 2, patente: 'AA199WE', numero_acta: 'Q2', fecha: '2026-12-01', monto: '1000', link_acta: 'infraccionesba.gba.gob.ar/acta.pdf' },
      { _fila: 3, patente: 'AA199WE', numero_acta: 'Q3', fecha: '2026-12-01', monto: '1000', link_acta: 'javascript:alert(1)' },
    ], ctx());
    expect(p.crear).toEqual([]);
    expect(p.errores.map(e => e.fila)).toEqual([2, 3]);
    expect(p.errores[0].motivo).toContain('link al acta inválido');
    expect(p.errores[0].motivo).toContain('http:// o https://');
  });

  it('vacío conserva el link que ya tenía', () => {
    const ex = existente();
    const p = planificarImportacion([{ _fila: 2, patente: 'AA199WE', numero_acta: 'Q36670435', link_acta: '', estado: 'pagada', fecha_pago: '2026-01-15' }], ctx({ multas: [ex] }));
    expect(p.errores).toEqual([]);
    expect(p.actualizar[0].despues.linkActa).toBe('https://ejemplo.com/viejo.pdf');
    expect(p.actualizar[0].cambios).not.toContain('linkActa');
  });

  it('link_acta es opcional: no se exige como columna y viaja por la API', () => {
    expect(faltanColumnas(['patente', 'numero_acta'])).toEqual([]);
    const filas = filasDesdeJSON([{ patente: 'AA199WE', numero_acta: 'Q4', fecha: '2026-12-01', monto: 500, link_acta: LINK }]);
    expect(planificarImportacion(filas, ctx()).crear[0].linkActa).toBe(LINK);
  });
});
