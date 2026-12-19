import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, ui } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { money, moneyUSD } from '../src/utils.js';
import { estadoPlanItem, textoRestante, alerts, alertasTendencia, multasPendientesCount, multasSinChoferAsignado, multasSinAtribuir, multasDelAuto, montosHistorialVisibles, autosEnLaCalle, sinContratoRevisar } from '../src/calc.js';
import { actualizarHistorialMonto } from '../src/forms/car.js';
import { saludDatosCard } from '../src/views/shared.js';
import { htmlSegurosFlota, numeroPoliza } from '../src/forms/seguros.js';

describe('correcciones del recorrido', () => {
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 17, 12));
    localStorage.clear();
    S.profilesEnabled = false; S.profile = null;
    S.payments = []; S.depositos = []; S.gastos = []; S.mantenimientos = []; S.multas = [];
    S.siniestros = []; S.drivers = []; S.recordatorios = []; S.proveedores = []; S.repuestos = [];
    S.cars = [];
    tocarDatos();
  });
  afterEach(() => vi.useRealTimers());

  it('el signo del monto va antes del peso', () => {
    expect(money(-335616).startsWith('-$ ')).toBe(true);
    expect(money(335616).startsWith('$ ')).toBe(true);
    expect(moneyUSD(-10).startsWith('-US$ ')).toBe(true);
    expect(money(-335616)).not.toContain('$ -');
  });

  it('sin un service cargado el ítem es Sin cargar, no Vencido', () => {
    const c = { id: 'c1', patente: 'AF127DW', km: 80000, mantenimientoPlan: [
      { item: 'aceite', label: 'Aceite', intervaloKm: 10000, intervaloMeses: 6, ultimoKm: 0, ultimaFecha: '2024-01-01' },
      { item: 'frenos', label: 'Frenos', intervaloKm: 20000, intervaloMeses: 12, ultimoKm: 70000, ultimaFecha: '2026-11-01' },
    ] };
    S.cars = [c];
    S.mantenimientos = [{ id: 'm1', carId: 'c1', item: 'frenos', fecha: '2026-11-01', km: 70000 }];
    tocarDatos();
    const aceite = estadoPlanItem(c, c.mantenimientoPlan[0]);
    const frenos = estadoPlanItem(c, c.mantenimientoPlan[1]);
    expect(aceite.sinDatos).toBe(true);
    expect(textoRestante(aceite)).toBe('Sin cargar');
    expect(frenos.sinDatos).toBeFalsy();
    expect(textoRestante(frenos)).not.toBe('Vencido');
    const avisos = alerts().filter(a => String(a.key).includes(':mant:'));
    expect(avisos.some(a => /aceite/i.test(a.sub + a.t) && /vencid/i.test(a.t))).toBe(false);
  });

  it('Km imposible y Sobrekilometraje del mismo auto quedan en un aviso', () => {
    S.cars = [{ id: 'c1', patente: 'AF127DW', tipo: 'alquiler', choferId: 'd1', km: 30000, kmHistorial: [
      { fecha: '2026-12-01', km: 10000 }, { fecha: '2026-12-10', km: 30000 },
    ] }];
    S.drivers = [{ id: 'd1', nombre: 'Ana' }];
    tocarDatos();
    const A = alerts().filter(a => a.id === 'c1' && (a.sub === 'Km imposible' || a.sub === 'Sobrekilometraje'));
    expect(A.map(a => a.sub)).toEqual(['Km imposible']);
  });

  it('financiado sin chofer no está al día', () => {
    const c = { id: 'c1', patente: 'KYN450', tipo: 'financiado', choferId: '', monto: 0 };
    expect(sinContratoRevisar(c)).toBe(true);
    expect(autosEnLaCalle([c, { id: 'c2', tipo: 'alquiler', choferId: 'd1' }, { id: 'c3', tipo: 'disponible' }]).map(x => x.id)).toEqual(['c1', 'c2']);
  });

  it('Salud de los datos cuenta autos, no líneas repetidas', () => {
    S.drivers = [{ id: 'd1', nombre: 'Ana' }];
    S.cars = [
      { id: 'c1', patente: 'KYN450', tipo: 'financiado', choferId: '' },
      { id: 'c2', patente: 'AA137EV', tipo: 'disponible', choferId: 'd1' },
    ];
    S.multas = [{ id: 'm1', carId: 'c1', fecha: '2026-11-20', monto: 1, estado: 'pendiente' }];
    tocarDatos();
    const html = saludDatosCard();
    expect(html).toContain('2 autos con estado y chofer que no cierran');
    const estado = html.split('autos con estado')[1].split('</details>')[0];
    expect(estado.split('KYN450').length - 1).toBe(1);
    expect(estado).toContain('no tiene comprador asignado');
    expect(estado).toContain('multa');
  });

  it('las cuentas de multas salen de las mismas funciones', () => {
    S.cars = [{ id: 'c1', patente: 'AA137EV', historialChoferes: [{ choferId: 'd1', desde: '2026-01-01', hasta: '2026-06-01' }] }];
    S.drivers = [{ id: 'd1', nombre: 'Ana' }];
    S.multas = [
      { id: 'm1', carId: 'c1', estado: 'pendiente', choferId: '' , fecha: '2026-03-01' },
      { id: 'm2', carId: 'c1', estado: 'pagada', choferId: '' },
      { id: 'm3', carId: 'c1', estado: 'vencida', choferId: 'd1', fecha: '2026-12-01' },
      { id: 'm4', carId: 'c1', estado: 'pendiente', choferId: '', fecha: '2026-12-01' },
    ];
    tocarDatos();
    expect(multasPendientesCount()).toBe(3);
    expect(multasSinChoferAsignado()).toHaveLength(3);
    expect(multasSinAtribuir().map(m => m.id).sort()).toEqual(['m4']);
    expect(multasDelAuto(S.cars[0]).map(m => m.id).sort()).toEqual(['m1', 'm2', 'm3', 'm4']);
  });

  it('no se anota un monto que ya estaba', () => {
    const hist = [{ fecha: '2026-10-30', monto: 320000 }, { fecha: '2026-10-31', monto: 320000 }];
    expect(montosHistorialVisibles(hist)).toHaveLength(1);
    expect(actualizarHistorialMonto({ monto: 300000, montoHistorial: hist }, 320000)).toHaveLength(2);
    expect(actualizarHistorialMonto({ monto: 320000, montoHistorial: hist }, 320000)).toBe(hist);
  });

  it('sin gastos en el trimestre anterior no hay un porcentaje', () => {
    S.gastos = [{ id: 'g1', fecha: '2026-12-01', costo: 100000 }];
    S.mantenimientos = [];
    const t = alertasTendencia().map(a => a.t).join(' ');
    expect(t).toContain('sin datos para comparar');
    expect(t).not.toMatch(/\d+%/);
  });

  it('la póliza vacía no queda en blanco y los filtros separan vencidos', () => {
    S.cars = [
      { id: 'c1', patente: 'AF127DW', tipo: 'disponible', seguro: '2026-11-28', polizaNumero: 'POL-1', aseguradora: 'Federación' },
      { id: 'c2', patente: 'AA137EV', tipo: 'disponible', files: [{ cat: 'seguro', name: 'poliza-aa.pdf' }] },
      { id: 'c3', patente: 'LNS037', tipo: 'disponible', seguro: '2027-06-01' },
    ];
    tocarDatos();
    expect(numeroPoliza(S.cars[0])).toBe('POL-1');
    expect(numeroPoliza(S.cars[1])).toBe('');
    ui.segFiltro = '';
    const todos = htmlSegurosFlota();
    expect(todos).toContain('POL-1');
    expect(todos).toContain('Sin número');
    expect(todos).toContain('Adjunta');
    ui.segFiltro = 'vencido';
    const venc = htmlSegurosFlota();
    expect(venc).toContain('AF127DW');
    expect(venc).not.toContain('AA137EV');
    expect(venc).not.toContain('LNS037');
    ui.segFiltro = '';
  });
});
