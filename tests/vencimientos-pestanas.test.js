// Vencimientos por pestañas, Multas como sección propia y la barra de abajo del celular. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { S, ui } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { settings } from '../src/settings.js';
import { alerts } from '../src/calc.js';
import { pestanaDeAviso, semaforo, porUrgencia, contarVenc, resumenVenc, avisosPorPestana, pagosDeContratos, urgentesVenc } from '../src/vencimientos.js';
import { viewVenc } from '../src/views/venc.js';
import { viewMultas, listMultas, multasFiltradas, resumenMultas, multasPorAuto, pasaFiltroMulta, FILTROS_MULTA } from '../src/views/multas.js';
import { viewPanel } from '../src/views/panel.js';
import { viewMas } from '../src/views/mas.js';
import { go, renderNav } from '../src/nav.js';
import { aplicarRuta, rutaDePantalla } from '../src/rutas.js';

// La barra se dibuja solo con la app configurada: una dirección inventada (los tests no tienen red).
vi.mock('../src/config.js', async original => ({ ...await original(), SUPABASE_URL: 'https://ejemplo.invalid', SUPABASE_KEY: 'x' }));

const dom = html => { const d = document.createElement('div'); d.innerHTML = html; return d; };
const dia = n => { const d = new Date(2026, 11, 21 + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const VACIO = { cars: [], drivers: [], payments: [], depositos: [], multas: [], gastos: [], siniestros: [], mantenimientos: [], recordatorios: [], proveedores: [], repuestos: [], inspecciones: [] };
let antes;
function cargar(datos) { Object.assign(S, structuredClone(VACIO), datos); tocarDatos(); }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 21, 12)); // lunes
  antes = { permisosSecciones: settings.permisosSecciones, featuresMostradas: settings.featuresMostradas, dolarManual: settings.dolarManual };
  localStorage.clear();
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u1', email: 'admin@ejemplo.com' }; S.ready = true;
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
  Object.assign(ui, { tab: 'panel', masView: '', vencTab: 'docs', vTipo: '', vAuto: '', vChofer: '', muQ: '', muAuto: '', muEstado: '', muVieja: false, muOrden: 'fecha', multasLimite: 0 });
  window.scrollTo = () => {}; window.closeModal = () => {};
  history.replaceState(null, '', '/');
  cargar({});
});
afterEach(() => { Object.assign(settings, antes); S.user = null; S.ready = false; S.profilesEnabled = false; S.profile = null; history.replaceState(null, '', '/'); vi.useRealTimers(); });

describe('en qué pestaña va cada aviso', () => {
  it.each([
    ...['vtv', 'seguro', 'impuesto', 'cedula', 'gncOblea', 'gncHidraulica', 'habilitacion', 'contrato', 'cedulafalta', 'cedulabaja:x', 'cedulavence:x', 'seguroapps', 'vtvturno:2026-12-22'].map(k => ['car:c1:' + k, 'docs']),
    ['driver:d1:lic', 'docs'], ['driver:d1:antecedentes', 'docs'], ['patente:c1:2026-12-01', 'docs'], ['flota:sinseguro', 'docs'],
    ['pago:c1:debe', 'pagos'], ['driver:d1:seguro', 'pagos'], ['driver:d1:plan', 'pagos'], ['driver:d1:atrasoinc:a1', 'pagos'], ['proveedor:p1:deuda', 'pagos'],
    ['multa:m1', 'multas'], ['grupo:multas:c1|2026-12-01', 'multas'], ['driver:d1:multaumbral', 'multas'], ['sistema:consultamultas:2026-12:2', 'multas'],
    ['car:c1:mant:aceite', 'otros'], ['grupo:mant:c1', 'otros'], ['driver:d1:puntoslicencia', 'otros'], ['recordatorio:r1', 'otros'], ['repuesto:r1', 'otros'], ['aviso-nuevo', 'otros'],
  ])('%s → %s', (key, pestana) => expect(pestanaDeAviso({ key })).toBe(pestana));

  it('con datos reales de la app: cada papel en Documentación, y las multas en ninguna pestaña', () => {
    cargar({
      cars: [{ id: 'c1', patente: 'AA111AA', tipo: 'disponible', vtv: dia(-3), seguro: dia(10), impuesto: dia(60) }],
      drivers: [{ id: 'd1', nombre: 'Ana Prueba', licVenc: dia(5) }],
      multas: [{ id: 'm1', carId: 'c1', estado: 'pendiente', monto: 1000, fecha: dia(-20), fechaLimitePago: dia(2) }],
    });
    const P = avisosPorPestana();
    expect(P.docs.map(a => a.key)).toEqual(['car:c1:vtv', 'driver:d1:lic', 'car:c1:seguro', 'car:c1:impuesto']);
    expect(P.multas.some(a => a.kind === 'multa')).toBe(true);
    expect([...P.docs, ...P.pagos, ...P.otros].some(a => a.kind === 'multa')).toBe(false);
    // No se pierde ningún aviso: están todos en alguna pestaña o en Multas.
    expect(P.docs.length + P.pagos.length + P.otros.length + P.multas.length).toBe(alerts().length);
  });
});

describe('semáforo, orden y contadores', () => {
  const papel = (d, x) => ({ key: 'car:c' + d + ':vtv', who: 'A', d, cls: 'ok', ...x });
  it('rojo vencido, amarillo hoy y hasta 30 días, verde desde 31', () => {
    expect([-400, -1, 0, 1, 30, 31, 300].map(d => semaforo(papel(d)))).toEqual(['bad', 'bad', 'warn', 'warn', 'warn', 'ok', 'ok']);
  });
  it('no depende de los días de aviso de Ajustes, y lo que no tiene fecha sigue la gravedad', () => {
    expect(semaforo(papel(20, { cls: 'soft' }))).toBe('warn');
    expect(semaforo(papel(0, { cls: 'warn', dudosa: true }))).toBe('warn');
    expect(semaforo({ key: 'patente:c1:x', d: 10, cls: 'soft', sinFecha: true })).toBe('warn');
    expect(semaforo({ key: 'driver:d1:plan', d: 0, cls: 'bad' })).toBe('bad');
    expect(semaforo({ key: 'repuesto:r1:quieto', d: 30, cls: 'soft' })).toBe('ok');
  });
  it('lo más urgente primero', () => {
    expect(porUrgencia([papel(90), papel(3), papel(-2), papel(30), papel(-40)]).map(a => a.d)).toEqual([-40, -2, 3, 30, 90]);
  });
  it('contador y resumen', () => {
    const L = [papel(-40), papel(-2), papel(0), papel(3), papel(30), papel(31)];
    expect(contarVenc(L)).toEqual({ vencidos: 2, proximos: 3, revisar: 0, resto: 1, atender: 5 });
    expect(resumenVenc(L, 'docs')).toBe('2 vencidos · 3 en los próximos 30 días');
    expect(resumenVenc([papel(-1)], 'docs')).toBe('1 vencido · 0 en los próximos 30 días');
    expect(resumenVenc([{ key: 'flota:sinseguro', d: 0, cls: 'warn' }], 'docs')).toBe('0 vencidos · 0 en los próximos 30 días · 1 para revisar');
  });
});

describe('Pagos: cuotas y alquileres', () => {
  const drivers = [{ id: 'd1', nombre: 'Ana Prueba' }, { id: 'd2', nombre: 'Beto Prueba' }];
  it('alquiler con atraso: rojo, desde el primer miércoles impago; al día: el próximo miércoles', () => {
    cargar({
      drivers,
      cars: [
        { id: 'c1', patente: 'AA111AA', tipo: 'alquiler', choferId: 'd1', inicio: '2026-11-26', monto: 330000 },
        { id: 'c2', patente: 'BB222BB', tipo: 'alquiler', choferId: 'd2', inicio: '2026-12-10', monto: 100000 },
      ],
      payments: [
        { id: 'p1', carId: 'c1', choferId: 'd1', tipo: 'alquiler', monto: 330000, fecha: '2026-12-02' },
        { id: 'p2', carId: 'c2', choferId: 'd2', tipo: 'alquiler', monto: 100000, fecha: '2026-12-16' },
      ],
    });
    const [a, b] = porUrgencia(pagosDeContratos());
    expect(a).toMatchObject({ id: 'c1', d: -12 }); // vencieron el 9/12 y el 16/12
    expect(a.t).toContain('$ 660.000');
    expect(a.t).toContain('09/12/2026');
    expect(semaforo(a)).toBe('bad');
    expect(b).toMatchObject({ id: 'c2', d: 2 }); // miércoles 23/12
    expect(semaforo(b)).toBe('warn');
  });
  it('cuotas en dólares con los pesos al lado; las que se cobran en Kuotta no aparecen', () => {
    settings.dolarManual = 1000;
    const fin = { tipo: 'financiado', inicio: '2026-12-08', monto: 100, cuotas: 50 };
    cargar({ drivers, cars: [{ id: 'c1', patente: 'AA111AA', choferId: 'd1', registrarPagosEnApp: true, ...fin }, { id: 'c2', patente: 'BB222BB', choferId: 'd2', ...fin }] });
    const L = pagosDeContratos();
    expect(L.map(a => a.id)).toEqual(['c1']);
    expect(L[0].t).toMatch(/\$ 200\.000 \(US\$ 200\)/);
    expect(L[0].d).toBe(-13);
  });
  it('quien no ve Cobros no ve los montos de los contratos', () => {
    cargar({ drivers, cars: [{ id: 'c1', patente: 'AA111AA', tipo: 'alquiler', choferId: 'd1', inicio: '2026-11-26', monto: 330000 }] });
    S.profilesEnabled = true; S.profile = { rol: 'empleado', activo: true };
    settings.permisosSecciones = { empleado: { cobros: false } };
    expect(pagosDeContratos()).toEqual([]);
  });
});

describe('pantalla de Vencimientos', () => {
  beforeEach(() => cargar({
    cars: [{ id: 'c1', patente: 'AA111AA', tipo: 'disponible', vtv: dia(-3), seguro: dia(10) }, { id: 'c2', patente: 'BB222BB', tipo: 'disponible', vtv: dia(200), seguro: dia(200) }],
    multas: [{ id: 'm1', carId: 'c1', estado: 'pendiente', monto: 1000, fecha: dia(-20), fechaLimitePago: dia(-2), numeroActa: 'ACTA-77' }],
  }));
  it('abre en Documentación, con contadores, resumen y "Ver multas (N)"', () => {
    const d = dom(viewVenc());
    expect(d.querySelector('.tab.on').dataset.tab).toBe('docs');
    expect(d.querySelector('[data-tab=docs] .n').textContent).toBe('2');
    expect(d.querySelector('#venc_resumen').textContent).toBe('1 vencido · 1 en los próximos 30 días');
    expect(d.querySelector('#venc_multas').textContent).toBe('Ver multas (1)');
    expect(d.textContent).not.toContain('ACTA-77');
    expect(d.querySelectorAll('.badge.b-bad').length).toBe(1);
  });
  it('la pestaña queda en la dirección y Atrás vuelve a la anterior', () => {
    go('venc'); expect(location.pathname).toBe('/vencimientos');
    go('venc', 'pagos'); expect(location.pathname).toBe('/vencimientos/pagos');
    expect(rutaDePantalla()).toBe('/vencimientos/pagos');
    history.replaceState(null, '', '/vencimientos'); aplicarRuta();
    expect([ui.tab, ui.vencTab]).toEqual(['venc', 'docs']);
    history.replaceState(null, '', '/vencimientos/otros'); aplicarRuta(); expect(ui.vencTab).toBe('otros');
    history.replaceState(null, '', '/vencimientos/cualquiera'); aplicarRuta(); expect(ui.vencTab).toBe('docs');
  });
  it('sin permiso para Multas no aparece el acceso', () => {
    S.profilesEnabled = true; S.profile = { rol: 'empleado', activo: true };
    settings.permisosSecciones = { empleado: { multas: false } };
    expect(dom(viewVenc()).querySelector('#venc_multas')).toBeNull();
    expect(dom(viewPanel()).querySelector('#inicio_multas')).toBeNull();
  });
});

describe('Multas', () => {
  beforeEach(() => cargar({
    cars: [{ id: 'c1', patente: 'AA111AA', tipo: 'disponible' }, { id: 'c2', patente: 'BB222BB', tipo: 'disponible' }],
    drivers: [{ id: 'd1', nombre: 'Ana Prueba' }],
    multas: [
      { id: 'm1', carId: 'c1', estado: 'pendiente', monto: 1000, fecha: dia(-20), choferId: 'd1', fechaLimitePago: dia(3), numeroActa: 'ACTA-77' },
      { id: 'm2', carId: 'c1', estado: 'pagada', monto: 5000, fecha: dia(-30), choferId: 'd1' },
      { id: 'm3', carId: 'c2', estado: 'vencida', monto: 20000, fecha: dia(-60) },
      { id: 'm4', carId: 'c2', estado: 'apelada', monto: 300, fecha: dia(-10) },
    ],
  }));
  it('total adeudado: pendientes y vencidas, sin pagadas ni en descargo', () => {
    expect(resumenMultas(S.multas)).toMatchObject({ adeudado: 21000, pendientes: 2, deChofer: 1000, sinChofer: 20000, enDescargo: 300 });
    expect(dom(viewMultas()).querySelector('#mu_total').textContent).toBe('$ 21.000');
  });
  it('filtros por estado y por auto, y el total no cambia al filtrar', () => {
    const ids = (estado, auto = '') => { ui.muEstado = estado; ui.muAuto = auto; return multasFiltradas().map(m => m.id).sort(); };
    expect(ids('pendiente')).toEqual(['m1', 'm3']);
    expect(ids('vencida')).toEqual(['m3']);
    expect(ids('pagada')).toEqual(['m2']);
    expect(ids('chofer')).toEqual(['m1', 'm2']);
    expect(ids('apelada')).toEqual(['m4']);
    expect(ids('pendiente', 'c1')).toEqual(['m1']);
    expect(dom(viewMultas()).querySelector('#mu_total').textContent).toBe('$ 21.000');
    // Toda multa entra en algún filtro.
    expect(S.multas.every(m => FILTROS_MULTA.some(([k]) => pasaFiltroMulta(m, k)))).toBe(true);
  });
  it('agrupadas por auto con subtotal, primero el que más debe', () => {
    expect(multasPorAuto(S.multas).map(g => [g.patente, g.adeudado, g.multas.length])).toEqual([['BB222BB', 20000, 2], ['AA111AA', 1000, 2]]);
    const G = [...dom(listMultas()).querySelectorAll('details.grupo')];
    expect(G.map(g => g.querySelector('.mu-subtotal').textContent)).toEqual(['Debe $ 20.000', 'Debe $ 1.000']);
    expect(G[1].querySelectorAll('.card').length).toBe(2);
  });
  it('"Cargar más" siempre suma autos, aunque el primero tenga muchas multas', () => {
    S.multas = [...Array.from({ length: 120 }, (_, i) => ({ id: 'x' + i, carId: 'c1', estado: 'pendiente', monto: 1000, fecha: dia(-20) })), { id: 'z', carId: 'c2', estado: 'pendiente', monto: 1, fecha: dia(-20) }];
    tocarDatos();
    const d = dom(listMultas());
    expect(d.querySelectorAll('details.grupo').length).toBe(1);
    const boton = [...d.querySelectorAll('button')].at(-1);
    expect(boton.textContent).toContain('quedan 1');
    ui.multasLimite = +/multasLimite=(\d+)/.exec(boton.getAttribute('onclick'))[1];
    expect(dom(listMultas()).querySelectorAll('details.grupo').length).toBe(2);
  });
  it('en Inicio queda solo la tarjeta con el total, y el aviso para cobrar está en Multas', () => {
    const d = dom(viewPanel());
    const t = d.querySelector('#inicio_multas');
    expect(t.textContent).toContain('$ 21.000');
    expect(t.getAttribute('onclick')).toBe("goMas('multas')");
    expect(d.textContent).not.toContain('ACTA-77');
    expect(d.innerHTML).not.toContain('multaForm(');
    expect(dom(viewMultas()).textContent).toContain('Cobráselas al chofer antes del recargo');
    expect(urgentesVenc().some(a => a.kind === 'multa')).toBe(false);
  });
  it('ver las pantallas no cambia ningún dato', () => {
    const copia = JSON.stringify([S.cars, S.drivers, S.multas]);
    viewVenc(); viewMultas(); listMultas(); viewPanel();
    expect(JSON.stringify([S.cars, S.drivers, S.multas])).toBe(copia);
  });
});

describe('barra de abajo y Más', () => {
  const barra = () => [...document.querySelectorAll('#nav [data-nav]')].filter(b => !b.classList.contains('solo-compu'));
  beforeEach(() => renderNav());
  it('cinco botones, con texto corto e íconos de línea', () => {
    expect(barra().map(b => b.querySelector('.nl').textContent)).toEqual(['Inicio', 'Flota', 'Choferes', 'Vencimientos', 'Más']);
    barra().forEach(b => { expect(b.querySelector('svg').innerHTML).not.toMatch(/stroke-width|fill=/); });
  });
  it('en la compu siguen Cobros y Multas', () => {
    expect([...document.querySelectorAll('#nav [data-nav]')].map(b => b.dataset.nav)).toEqual(['panel', 'autos', 'choferes', 'cobros', 'venc', 'multas', 'mas']);
  });
  it('el botón activo queda marcado; en Cobros y en Multas, en el celular se marca Más', () => {
    const marcados = () => { renderNav(); return barra().filter(b => b.classList.contains('on') || b.classList.contains('on-celu')).map(b => b.dataset.nav); };
    ui.tab = 'venc'; expect(marcados()).toEqual(['venc']);
    ui.tab = 'cobros'; expect(marcados()).toEqual(['mas']);
    ui.tab = 'mas'; ui.masView = 'multas'; expect(marcados()).toEqual(['mas']);
  });
  it('Más tiene arriba lo que no entra en la barra, una sola vez', () => {
    ui.tab = 'mas'; ui.masView = '';
    const d = dom(viewMas());
    const acciones = [...d.querySelector('.mas-grupo').querySelectorAll('.mas-item')].map(x => x.getAttribute('onclick'));
    ["go('cobros')", 'gastosGeneralesView()', "goMas('multas')", "goMas('segurosflota')", "goMas('paracorregir')", "goMas('reportes')", "goMas('ajustes')"].forEach((a, i) => {
      expect(acciones[i]).toContain(a);
      expect([...d.querySelectorAll('.mas-item')].filter(x => x.getAttribute('onclick').endsWith(a)).length).toBe(1);
    });
  });
  it('respeta los permisos por rol', () => {
    S.profilesEnabled = true; S.profile = { rol: 'empleado', activo: true };
    settings.permisosSecciones = { empleado: { cobros: false, multas: false } };
    renderNav();
    expect(barra().length).toBe(5);
    expect(document.querySelector('#nav [data-nav=cobros]')).toBeNull();
    ui.tab = 'mas'; ui.masView = '';
    const h = viewMas();
    expect(h).not.toContain("go('cobros')");
    expect(h).not.toContain("goMas('multas')");
  });
  it('las direcciones de siempre siguen andando', () => {
    [['/multas', 'mas', 'multas'], ['/cobros', 'cobros', ''], ['/choferes', 'choferes', ''], ['/autos', 'autos', ''], ['/mas/seguros-de-la-flota', 'mas', 'segurosflota'], ['/mas/ajustes', 'mas', 'ajustes']].forEach(([ruta, tab, mas]) => {
      history.replaceState(null, '', ruta); aplicarRuta();
      expect([ruta, ui.tab, ui.masView]).toEqual([ruta, tab, mas]);
      expect(rutaDePantalla()).toBe(ruta);
    });
  });
  it('estilos del celular: 44px o más, zona segura del iPhone y activo con acento y negrita', () => {
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'styles.css'), 'utf8');
    const m = css.slice(css.indexOf('/* Barra de abajo del celular'));
    expect(+/nav button\{[^}]*min-height:(\d+)px/.exec(m)[1]).toBeGreaterThanOrEqual(44);
    expect(m).toMatch(/nav\{[^}]*env\(safe-area-inset-bottom/);
    expect(m).toMatch(/nav button\.on,[^{]*\{color:var\(--accent\)/);
    expect(m).toMatch(/nav button\.on \.nl,[^{]*\{font-weight:700/);
  });
});
