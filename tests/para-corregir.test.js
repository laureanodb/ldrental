// "Para corregir": junta los avisos de las pantallas de siempre sin repetirlos ni perder ninguno, ordenados por
// importancia, con un botón por fila, respetando los permisos y sin cambiar datos. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb, ui } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { settings } from '../src/settings.js';
import { saludDeDatos } from '../src/calc.js';
import { revisarDatos } from '../src/revisar-datos.js';
import { revisarTramos } from '../src/revisar-tramos.js';
import { revisarDepositos } from '../src/depositos-contrato.js';
import { camposAuto, camposChofer, datosFaltantesView } from '../src/forms/ficha-completa.js';
import { paraCorregir, NIVELES } from '../src/para-corregir.js';
import { viewParaCorregir, listaParaCorregir, resumenParaCorregir } from '../src/forms/para-corregir-ui.js';
import { revisarDatosView } from '../src/forms/revisar-datos-ui.js';
import { revisarTramosView } from '../src/forms/revisar-tramos-ui.js';
import { revisarDepositosView } from '../src/forms/depositos-contrato-ui.js';
import { viewMas, goMas, filtrarMas, ejecutarAccionMas, PAGINAS_MAS } from '../src/views/mas.js';
import { viewPanel } from '../src/views/panel.js';
import { aplicarRuta, rutaDePantalla } from '../src/rutas.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

const HOY = '2026-12-23';
const COLECCIONES = ['cars', 'drivers', 'payments', 'depositos', 'multas', 'gastos', 'mantenimientos'];
const poner = datos => { COLECCIONES.forEach(k => { S[k] = datos[k] || []; }); tocarDatos(); };
const conRol = rol => { S.profilesEnabled = true; S.profile = { rol, activo: true }; };
const TODO = { revisar: true, admin: true };
const lista = (datos, puede = TODO) => { poner(datos); return paraCorregir({ ...datos, hoy: HOY, puede }); };
const de = (L, tipo) => L.filter(x => x.tipo === tipo);
const dom = html => { const d = document.createElement('div'); d.innerHTML = html; return d; };
// Sin contar el "?", que solo despliega la explicación.
const acciones = el => [...el.querySelectorAll('[onclick]:not(.ayuda-btn)')].map(e => e.getAttribute('onclick'));
const modal = () => document.getElementById('modal');

const tarifa = desde => [{ desde, monto: 100000 }];
const activo = (id, choferId, desde, mas) => ({ id, choferId, desde, hasta: null, estado: 'activa', ...mas });
const cerrado = (id, choferId, desde, hasta, mas) => ({ id, choferId, desde, hasta, estado: 'cerrada', saldoFinal: { fecha: hasta, alquiler: 0 }, ...mas });

// Una flota con un problema de cada pantalla.
const flota = () => ({
  cars: [
    // Contrato sin fecha de inicio (Salud y Revisar datos) y marca mal escrita (Salud).
    { id: 'a', patente: 'AA111AA', marca: 'Volskwagen', tipo: 'alquiler', choferId: 'ana', inicio: '', monto: 100000 },
    // Contrato cerrado sin anotar la deuda y cambio de chofer en el mismo día (Revisar tramos).
    { id: 'b', patente: 'BB222BB', tipo: 'alquiler', choferId: 'beto', inicio: '2026-11-04', monto: 100000, tarifas: tarifa('2026-11-04'), tarifasInicio: '2026-11-04', historialChoferes: [
      cerrado('b1', 'carla', '2026-09-02', '2026-11-04', { tarifas: tarifa('2026-09-02'), inicioContrato: '2026-09-02', saldoFinal: null }),
      activo('b2', 'beto', '2026-11-04')] },
    // Alquilado sin chofer, con una multa reciente.
    { id: 'c', patente: 'CC333CC', tipo: 'alquiler', choferId: '', seguro: '2027-05-01', seguroMensual: 5, patenteMensual: 5 },
    // Tramo que se pisa con otro chofer.
    { id: 'd', patente: 'DD444DD', tipo: 'alquiler', choferId: 'dina', inicio: '2026-10-01', monto: 100000, historialChoferes: [
      cerrado('d1', 'carla', '2026-08-01', '2026-10-20'), activo('d2', 'dina', '2026-10-01')] },
    // Vendido que sigue con chofer: Datos que faltan no lo mira.
    { id: 'v', patente: 'VV999VV', tipo: 'financiado', vendido: true, choferId: 'carla' },
    // De baja: no se le piden los montos para la rentabilidad.
    { id: 'z', patente: 'ZZ000ZZ', tipo: 'baja', choferId: '', costoCompra: 1, fechaCompra: '2025-01-01' },
  ],
  drivers: [{ id: 'ana', nombre: 'Ana Prueba' }, { id: 'beto', nombre: 'Beto Prueba', licVenc: '2027-02-31' }, { id: 'carla', nombre: 'Carla Prueba' }, { id: 'dina', nombre: 'Dina Prueba' },
    { id: 'ina', nombre: 'Ina Inactiva', inactivo: true }],
  payments: [
    { id: 'p1', carId: 'borrado', choferId: 'ana', tipo: 'alquiler', monto: 100, fecha: '2026-12-02' },
    { id: 'p2', carId: 'borrado', choferId: 'borrado', tipo: 'alquiler', monto: 200, fecha: '2026-12-02' },
  ],
  depositos: [
    { id: 'g1', driverId: 'ina', fecha: '2026-12-01', monto: 50, tipo: 'garantia' }, { id: 'g2', driverId: 'ina', fecha: '2026-12-01', monto: 50, tipo: 'garantia' },
    { id: 'g3', driverId: 'borrado', fecha: '2026-12-01', monto: 70, tipo: 'garantia' },
  ],
  multas: [{ id: 'm1', carId: 'c', choferId: '', fecha: '2026-12-01', monto: 10, estado: 'pendiente' }, { id: 'm2', carId: 'borrado', choferId: 'borrado', fecha: '2026-12-01', monto: 10, estado: 'pendiente' }],
  gastos: [{ id: 's1', carId: 'c', categoria: 'seguro', fecha: '2026-10-05', costo: 5 }], mantenimientos: [],
});

let antes;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 23, 12));
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="list"></div><div id="modal"></div><div id="modal2"></div>';
  antes = { featuresMostradas: settings.featuresMostradas, featuresOcultas: settings.featuresOcultas, permisosSecciones: settings.permisosSecciones };
  settings.featuresMostradas = []; settings.featuresOcultas = []; settings.permisosSecciones = {};
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'prueba@ejemplo.com' }; S.pendientes = { gastos: [], mantenimientos: [] };
  ['siniestros', 'inspecciones', 'recordatorios'].forEach(k => { S[k] = []; });
  Object.assign(ui, { tab: 'panel', masView: '', desdeMas: 0, pcGrupos: undefined });
  window.render = () => {};
  poner({});
});
afterEach(() => { Object.assign(settings, antes); vi.useRealTimers(); setSb(null); S.user = null; S.profilesEnabled = false; S.profile = null; history.replaceState(null, '', '/'); });

describe('la lista junta todo, sin repetir ni perder nada', () => {
  it('trae todos los avisos de Revisar datos', () => {
    const datos = flota(), L = lista(datos), R = revisarDatos({ ...datos, hoy: HOY });
    expect(R.length).toBeGreaterThan(8);
    R.forEach(x => expect(L).toContainEqual(expect.objectContaining(x)));
  });
  it('trae todos los avisos de Salud de los datos', () => {
    const L = lista(flota()), salud = saludDeDatos();
    // El caso de prueba tiene de todos los tipos y grupos que existen.
    expect(new Set(salud.map(x => x.grupo || x.tipo))).toEqual(new Set(['gastofijo', 'sinseguro', 'estado', 'texto', 'sistema', 'driver']));
    salud.forEach(x => {
      const mios = L.filter(y => y.id === x.id), detalle = x.texto.split(': ').slice(1).join(': ');
      if (x.grupo === 'gastofijo') expect(de(mios, 'faltaplata')[0].detalle).toMatch(/seguro|Patente/);
      else if (x.grupo === 'sinseguro') expect(de(mios, 'sinseguro')).toHaveLength(1);
      else if (x.tipo === 'sistema') expect(L.filter(y => y.detalle.includes('es de un auto que ya no existe'))).toHaveLength(2);
      else expect(mios.map(y => y.detalle)).toContain(detalle);
    });
  });
  it('trae cada dato de Datos que faltan cargar una sola vez', () => {
    const L = lista(flota());
    const dichos = id => L.filter(x => x.id === id).map(x => x.detalle).join(' | ');
    const enFicha = id => L.filter(x => x.id === id && /^Falta: /.test(x.detalle)).flatMap(x => x.detalle.slice(7).split(' · '));
    const faltan = campos => campos.filter(x => !x[1]).map(x => x[0]);
    S.cars.filter(c => !c.vendido).forEach(c => faltan(camposAuto(c)).forEach(n => {
      const veces = enFicha(c.id).filter(x => x === n).length;
      if (n === 'Vencimiento del seguro' && c.tipo !== 'baja') { expect(veces).toBe(0); expect(L.filter(x => x.id === c.id && x.tipo === 'sinseguro')).toHaveLength(1); }
      else if (n === 'Chofer') { expect(veces).toBe(0); expect(dichos(c.id)).toContain('no tiene chofer asignado'); }
      else if (n === 'Inicio del contrato' && c.choferId) { expect(veces).toBe(0); expect(dichos(c.id)).toContain('contrato sin fecha de inicio'); }
      else expect([c.id, n, veces]).toEqual([c.id, n, 1]);
    }));
    // La licencia va en su propio tema (la copia se llama "Foto de la licencia"): entre los dos avisos está todo, una sola vez.
    const nombre = n => (n === 'Licencia (copia)' ? 'Foto de la licencia' : n);
    S.drivers.filter(d => !d.inactivo).forEach(d => expect(enFicha(d.id).sort()).toEqual(faltan(camposChofer(d)).map(nombre).sort()));
    expect(enFicha('ina')).toEqual([]); expect(enFicha('v')).toEqual([]);
  });
  it('trae todo lo de Revisar tramos y Revisar depósitos, también lo que Revisar datos deja afuera', () => {
    const datos = flota();
    // Traspaso: el contrato sigue y el tramo empieza después.
    datos.cars.push({ id: 't', patente: 'TT555TT', tipo: 'alquiler', choferId: 'ana', inicio: '2026-05-01', monto: 1, historialChoferes: [cerrado('t1', 'beto', '2026-05-01', '2026-05-31', { inicioContrato: '2026-05-01' }), activo('t2', 'ana', '2026-06-01')] });
    const L = lista(datos), deTramos = id => L.filter(x => x.id === id && x.corrige === 'tramos');
    const R = revisarTramos({ ...datos, hoy: HOY });
    expect(R.map(r => r.car.id)).toEqual(expect.arrayContaining(['b', 'd', 't']));
    R.forEach(r => {
      const mios = deTramos(r.car.id);
      expect(de(mios, 'sindeuda')).toHaveLength(r.sinDeuda.length);
      expect(de(mios, 'tramos')).toHaveLength(r.tramos.length + r.iniciosCerrados.length + (r.inicioDistinto ? 1 : 0));
    });
    // El cambio en el mismo día y el traspaso suelen estar bien: van para confirmar, no como error de plata.
    [...de(deTramos('b'), 'tramos'), ...de(deTramos('t'), 'tramos')].forEach(x => expect([x.nivel, x.gravedad]).toEqual(['revisar', 'baja']));
    expect(de(deTramos('d'), 'tramos')[0]).toMatchObject({ nivel: 'plata', gravedad: 'alta' });
    const D = revisarDepositos({ cars: S.cars, depositos: S.depositos, drivers: S.drivers }).movimientos;
    expect(L.filter(x => x.corrige === 'depositos').map(x => x.id).sort()).toEqual(D.map(x => x.movimiento.id).sort());
  });
  it('no repite ningún aviso', () => {
    const claves = lista(flota()).map(x => [x.entidad, x.id, x.titulo, x.detalle].join('|'));
    expect(new Set(claves).size).toBe(claves.length);
  });
  it('sin datos no hay avisos, y los registros viejos sin campos no rompen', () => {
    expect(lista({})).toEqual([]);
    expect(() => lista({ cars: [{ id: 'x' }], drivers: [{ id: 'y' }], payments: [{ id: 'p' }], depositos: [{ id: 'q' }], multas: [{ id: 'm' }] })).not.toThrow();
  });
});

describe('orden por importancia', () => {
  it('primero lo que cambia las cuentas, después lo que hay que revisar y al final lo que falta completar', () => {
    const L = lista(flota()), pos = L.map(x => NIVELES.findIndex(n => n[0] === x.nivel));
    expect(new Set(pos)).toEqual(new Set([0, 1, 2]));
    expect(pos).toEqual([...pos].sort());
    expect(de(L, 'sindeuda')[0].nivel).toBe('plata');
    expect(de(L, 'sinseguro')[0].nivel).toBe('revisar');
    expect([...de(L, 'fichas'), ...de(L, 'tipeo')].every(x => x.nivel === 'completar')).toBe(true);
  });
  it('los temas de un nivel quedan juntos y, dentro de cada uno, lo más grave primero', () => {
    const L = lista(flota()), grupos = [];
    L.forEach(x => { const k = x.nivel + x.tipo; if (grupos[grupos.length - 1] !== k) grupos.push(k); });
    expect(new Set(grupos).size).toBe(grupos.length);
    const G = { alta: 0, media: 1, baja: 2 };
    L.slice(1).forEach((x, i) => { if (x.nivel + x.tipo === L[i].nivel + L[i].tipo) expect(G[x.gravedad]).toBeGreaterThanOrEqual(G[L[i].gravedad]); });
  });
  it('una fecha mala del contrato o de la compra es de plata; un vencimiento, no', () => {
    const L = lista({ cars: [{ id: 'x', patente: 'XX111XX', tipo: 'alquiler', choferId: 'ana', inicio: '2026-02-31', monto: 1, fechaCompra: '2025-02-30', vtv: '2027-02-30' }], drivers: [{ id: 'ana', nombre: 'Ana', licVenc: '2027-02-31' }] });
    const nivel = t => de(L, 'fechas').find(x => x.detalle.startsWith(t)).nivel;
    expect([nivel('Inicio del contrato'), nivel('Fecha de compra')]).toEqual(['plata', 'plata']);
    expect(de(L, 'fechas').filter(x => x.nivel === 'revisar')).toHaveLength(2);
  });
});

describe('pantalla', () => {
  const pantalla = () => dom(viewParaCorregir());
  // La fila de un aviso: el bloque más chico que tiene ese texto y es una fila.
  const fila = (d, texto) => [...d.querySelectorAll('details > div')].find(x => x.textContent.includes(texto));

  it('cada fila tiene un botón a donde se arregla o a la ficha', () => {
    poner(flota()); const d = pantalla();
    expect(acciones(fila(d, 'sin anotar lo que debía'))).toEqual(['revisarTramosView()', "carForm('b')"]);
    expect(acciones(fila(d, 'contrato sin fecha de inicio'))).toEqual(["carForm('a')"]);
    expect(acciones(fila(d, 'marca "Volskwagen"'))).toEqual(["goMas('saluddatos')", "carForm('a')"]);
    expect(acciones(fila(d, 'posible movimiento duplicado'))).toEqual(["driverForm('ina')"]);
    expect(acciones(fila(d, 'sin asignar a un contrato'))).toContain('revisarDepositosView()');
    expect(acciones(fila(d, 'Movimiento de depósito de'))).toEqual(['revisarDepositosView()']); // de un chofer borrado
    expect(acciones(fila(d, 'Multa del 01/12/2026 de un auto'))).toEqual(["goMas('multas')"]);
    const filas = [...d.querySelectorAll('details > div')].filter(x => x.querySelector('b'));
    expect(filas).toHaveLength(listaParaCorregir().length);
    filas.forEach(f => expect([f.textContent, f.querySelectorAll('button').length > 0]).toEqual([f.textContent, true]));
  });
  it('es solo lectura: no cambia datos ni pide nada a la base, y ningún botón guarda', () => {
    const datos = flota(), base = usarBaseFalsa(datos); poner(datos);
    const foto = () => JSON.stringify(COLECCIONES.map(k => S[k])), previo = foto(), d = pantalla();
    viewPanel();
    expect(foto()).toBe(previo); expect(base.pedidos()).toEqual([]);
    expect(d.querySelectorAll('input,select,textarea,form')).toHaveLength(0);
    // completarDato abre una ventanita encima; guarda recién cuando se toca Guardar en ella.
    acciones(d).forEach(a => expect(a).toMatch(/^(carForm|driverForm|multaForm|goMas|go|revisar(Datos|Tramos|Depositos)View|datosFaltantesView|cargaGuiadaForm|event\.stopPropagation\(\);completarDato)\(/));
  });
  it('escapa lo cargado por el usuario', () => {
    poner({ cars: [{ id: '1', patente: '<img src=x>', tipo: 'alquiler', choferId: '' }] });
    expect(pantalla().querySelector('img')).toBeNull();
  });
  it('se actualiza cuando se corrige un dato', () => {
    poner(flota()); expect(viewParaCorregir()).toContain('contrato sin fecha de inicio');
    S.cars[0] = { ...S.cars[0], inicio: '2026-12-01' }; tocarDatos();
    expect(viewParaCorregir()).not.toContain('contrato sin fecha de inicio');
  });
});

describe('cómo se llega', () => {
  const item = d => [...d.querySelectorAll('.mas-item')].filter(x => x.getAttribute('onclick').endsWith("goMas('paracorregir')"));
  it('desde Más, a la vista y con su dirección propia; las cinco de siempre ya no están en el menú', () => {
    ui.tab = 'mas';
    const menu = viewMas(), L = item(dom(menu));
    ["goMas('saluddatos')", 'revisarDatosView()', 'datosFaltantesView()', 'revisarTramosView()', 'revisarDepositosView()'].forEach(a => expect(menu).not.toContain(a));
    expect(L).toHaveLength(1);
    expect(L[0].closest('details')).toBeNull();
    expect(L[0].closest('.mas-grupo').querySelector('.sec-t').textContent).toBe('Todos los días');
    goMas('paracorregir');
    expect(rutaDePantalla()).toBe('/mas/para-corregir');
    expect(viewMas()).toContain('Las pantallas de siempre');
    ui.masView = ''; history.replaceState(null, '', '/mas/para-corregir'); aplicarRuta();
    expect([ui.tab, ui.masView]).toEqual(['mas', 'paracorregir']);
  });
  it('en Más muestra al lado cuántos hay, igual que el Panel y sin cambiar datos; si no hay nada, va sin número', () => {
    const fila = () => item(dom(viewMas()))[0], texto = () => fila().querySelector('span').textContent, etiqueta = () => (fila().querySelector('.badge') || { textContent: '' }).textContent;
    ui.tab = 'mas'; poner({}); expect([texto(), etiqueta()]).toEqual(['Para corregir', '']);
    poner(flota());
    const datos = () => JSON.stringify(COLECCIONES.map(k => S[k])), antes = datos();
    const n = listaParaCorregir().filter(x => x.tipo !== 'fichas').length;
    expect([texto(), etiqueta()]).toEqual(['Para corregir', String(n)]);
    expect(resumenParaCorregir().titulo).toBe(n + ' datos para corregir');
    expect(datos()).toBe(antes);
  });
  it('el buscador de Más la encuentra por el nombre de las pantallas que salieron del menú', () => {
    ui.tab = 'mas'; document.body.insertAdjacentHTML('beforeend', '<div id="menu_prueba">' + viewMas() + '</div>');
    ['revisar datos', 'datos que faltan cargar', 'revisar tramos', 'revisar depósitos', 'salud de los datos'].forEach(q => {
      filtrarMas(q); expect([q, item(document)[0].style.display]).toEqual([q, '']);
    });
    filtrarMas('zzz'); expect(item(document)[0].style.display).toBe('none');
    filtrarMas(''); document.getElementById('menu_prueba').remove();
  });
  it('las direcciones /mas/… de las cinco siguen andando', () => {
    poner(flota());
    const nuevas = { PAGINAS_MAS, ejecutarAccionMas, render: () => { viewMas(); }, closeModal: () => {}, revisarDatosView, revisarTramosView, revisarDepositosView, datosFaltantesView };
    const previo = Object.fromEntries(Object.keys(nuevas).map(k => [k, window[k]]));
    Object.assign(window, nuevas);
    try {
      // Como al abrir la app con el enlace: las ventanas se registran recién al dibujar el menú.
      PAGINAS_MAS.clear();
      Object.entries({ 'revisar-datos': 'Revisar datos', 'datos-que-faltan-cargar': 'Datos que faltan cargar', 'revisar-tramos-del-historial': 'Revisar tramos del historial', 'revisar-depositos': 'Revisar depósitos' }).forEach(([slug, titulo]) => {
        modal().innerHTML = ''; history.replaceState(null, '', '/mas/' + slug); aplicarRuta();
        expect(location.pathname).toBe('/mas/' + slug);
        expect(modal().querySelector('h3').firstChild.textContent).toBe(titulo);
      });
      history.replaceState(null, '', '/mas/salud-de-los-datos'); aplicarRuta();
      expect(ui.masView).toBe('saluddatos');
      expect(viewMas()).toContain('Tocá cada uno para corregirlo.');
    } finally { Object.assign(window, previo); ui.masView = ''; history.replaceState(null, '', '/'); }
  });
  it('desde la fila "Para completar" del Panel, con la misma cantidad que la lista', () => {
    poner(flota());
    const h = viewPanel(), n = listaParaCorregir().filter(x => x.tipo !== 'fichas').length;
    expect(h).toContain('Para completar'); expect(h).toContain(n + ' datos para corregir');
    expect(h).toContain("goMas('paracorregir')"); expect(h).not.toContain("goMas('saluddatos')");
  });
  it('si solo faltan datos sueltos de las fichas, el Panel no muestra la fila (igual que antes)', () => {
    poner({ drivers: [{ id: 'ana', nombre: 'Ana', licVenc: '2028-01-01', docs: { lic: 'lic.jpg' } }] });
    expect(listaParaCorregir()).toHaveLength(1);
    expect(resumenParaCorregir()).toBeNull();
    expect(viewPanel()).not.toContain('Para completar');
  });
});

describe('permisos', () => {
  const ve = rol => { conRol(rol); return { L: listaParaCorregir(), d: dom(viewParaCorregir()) }; };
  it('el operador ve los avisos de Revisar datos, sin lo que es solo del administrador', () => {
    poner(flota()); const { L, d } = ve('empleado');
    expect(de(L, 'contratos').length).toBeGreaterThan(0);
    expect([...de(L, 'sindeuda'), ...de(L, 'tipeo')]).toEqual([]);
    acciones(d).forEach(a => expect(a).not.toMatch(/revisarTramosView|revisarDepositosView|saluddatos/));
    expect(acciones(d)).toContain('revisarDatosView()');
    expect(d.textContent).toContain('Se corrige en Revisar tramos (lo hace un administrador)');
  });
  it('supervisor y solo lectura ven solo lo que falta en las fichas', () => {
    poner(flota());
    ['supervisor', 'lectura'].forEach(rol => {
      const { L, d } = ve(rol);
      expect(new Set(L.map(x => x.tipo))).toEqual(new Set(['faltaplata', 'sinseguro', 'licencia', 'fichas']));
      // Como no ven el aviso de contrato incompleto, el dato que falta aparece con los de la ficha.
      expect(L.find(x => x.id === 'c' && x.tipo === 'faltaplata').detalle).toContain('Chofer');
      // El supervisor ve las finanzas y edita autos: además puede abrir la carga guiada.
      // Solo lectura no tiene los botones para cargar el dato ahí mismo.
      acciones(d).forEach(a => expect(a).toMatch(rol === 'supervisor' ? /^(carForm|driverForm|datosFaltantesView|cargaGuiadaForm|event\.stopPropagation\(\);completarDato)\(/ : /^(carForm|driverForm|datosFaltantesView)\(/));
    });
  });
  it('al pie, cada rol tiene las pantallas que puede abrir, y ninguna está en el menú', () => {
    poner(flota());
    const pie = rol => [...ve(rol).d.lastElementChild.querySelectorAll('button')].map(b => b.textContent);
    expect(pie('admin')).toEqual(['Revisar datos', 'Salud de los datos', 'Revisar tramos', 'Revisar depósitos', 'Datos que faltan cargar']);
    expect(pie('empleado')).toEqual(['Revisar datos', 'Datos que faltan cargar']);
    ['supervisor', 'lectura'].forEach(rol => expect(pie(rol)).toEqual(['Datos que faltan cargar']));
    ui.tab = 'mas';
    ['admin', 'empleado', 'supervisor', 'lectura'].forEach(rol => {
      conRol(rol); ui.masView = ''; const menu = viewMas();
      expect(menu).toContain("goMas('paracorregir')");
      expect(menu).not.toMatch(/revisarDatosView|datosFaltantesView|revisarTramosView|revisarDepositosView|saluddatos/);
    });
  });
  it('al cambiar de rol no queda guardada la lista del anterior', () => {
    poner(flota());
    expect(de(ve('admin').L, 'sindeuda')).toHaveLength(1);
    expect(de(ve('lectura').L, 'sindeuda')).toHaveLength(0);
  });
});

describe('las pantallas de siempre siguen abriendo', () => {
  it('desde los botones del pie', () => {
    poner(flota());
    const pie = acciones(dom(viewParaCorregir())).slice(-5);
    expect(pie).toEqual(['revisarDatosView()', "goMas('saluddatos')", 'revisarTramosView()', 'revisarDepositosView()', 'datosFaltantesView()']);
    [[revisarDatosView, 'Revisar datos'], [revisarTramosView, 'Revisar tramos del historial'], [revisarDepositosView, 'Revisar depósitos'], [datosFaltantesView, 'Datos que faltan cargar']].forEach(([abrir, titulo]) => {
      abrir(); expect(modal().querySelector('h3').firstChild.textContent).toBe(titulo); // al lado puede ir el "?"
    });
    goMas('saluddatos'); expect(viewMas()).toContain('Datos que faltan o no cierran. Tocá cada uno para corregirlo.');
  });
});
