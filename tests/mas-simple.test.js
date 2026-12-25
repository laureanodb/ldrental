// Menú "Más" simple: lo de todos los días a la vista, las herramientas avanzadas escondidas (sin borrar nada)
// y las de ordenar datos juntas en un grupo plegado.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { S, ui } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { settings } from '../src/settings.js';
import { viewMas, PAGINAS_MAS, mostrarHerramientasAvanzadas, HERRAMIENTAS_AVANZADAS, filtrarMas, ejecutarAccionMas } from '../src/views/mas.js';
import { recordarGrupo } from '../src/forms/grupos.js';
import { ayudaPantalla, glosarioView } from '../src/ayuda.js';
import { entrarPractica } from '../src/practica.js';
import { mostrarNovedades } from '../src/changelog.js';

const textos = html => { const d = document.createElement('div'); d.innerHTML = html; return [...d.querySelectorAll('.mas-item')].map(x => x.textContent.replace('›', '').trim()); };

describe('Más: menú simple', () => {
  let antes;
  beforeEach(() => {
    antes = { featuresMostradas: settings.featuresMostradas, featuresOcultas: settings.featuresOcultas };
    settings.featuresMostradas = []; settings.featuresOcultas = [];
    S.profilesEnabled = false; S.profile = null; S.user = { id: 'u1', email: 'admin@ejemplo.com' };
    Object.assign(S, { cars: [], drivers: [], payments: [], multas: [], depositos: [], gastos: [] }); tocarDatos();
    ui.masView = ''; ui.tab = 'mas';
    document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="list"></div><div id="modal"></div><div id="modal2"></div>';
    window.render = () => {};
  });
  afterEach(() => { Object.assign(settings, antes); S.user = null; });

  it('lo diario queda a la vista y lo avanzado se esconde', () => {
    const L = textos(viewMas());
    for (const esencial of ['Mantenimiento', 'Siniestros', 'Reportes', 'Gastos generales', 'Ajustes', 'Copia de seguridad', 'Usuarios y permisos', 'Exportación para el contador (mensual)', 'Cruzar con el resumen de Mercado Pago o del banco', 'Mensaje a todos los choferes'])
      expect(L.some(t => t.startsWith(esencial))).toBe(true);
    for (const avanzada of ['Mapa de flota', 'Calculadora: financiar vs. alquilar', 'Pantalla para la oficina (TV)', 'Premio por referido', 'Pañol (repuestos, insumos y herramientas)', 'Metas de la flota'])
      expect(L).not.toContain(avanzada);
  });

  it('las escondidas siguen teniendo su dirección (/mas/…)', () => {
    viewMas();
    expect(PAGINAS_MAS.get('mapa-de-flota')).toBe('mapaFlotaView()');
    expect(PAGINAS_MAS.get('premio-por-referido')).toBe('referidosView()');
  });

  it('revisar y ordenar datos va en un grupo plegado', () => {
    const html = viewMas();
    const d = document.createElement('div'); d.innerHTML = html;
    const plegado = [...d.querySelectorAll('details.mas-grupo')].find(g => g.querySelector('summary').textContent.includes('Revisar y ordenar datos'));
    expect(plegado.open).toBe(false);
    const dentro = [...plegado.querySelectorAll('.mas-item')].map(x => x.textContent);
    expect(dentro.some(t => t.includes('Historial de choferes'))).toBe(true);
    expect(dentro.some(t => t.includes('Corregir montos'))).toBe(true);
  });

  it('el administrador puede mostrarlas y volver al menú simple', () => {
    const simple = textos(viewMas()).length;
    expect(viewMas()).toContain('herramientas avanzadas escondidas');
    mostrarHerramientasAvanzadas(true);
    const completo = textos(viewMas());
    expect(completo).toContain('Mapa de flota');
    expect(completo.length).toBeGreaterThan(simple + 20);
    mostrarHerramientasAvanzadas(false);
    expect(textos(viewMas()).length).toBe(simple);
  });

  it('el menú simple tiene menos de la mitad de opciones que el completo', () => {
    const simple = textos(viewMas()).length;
    mostrarHerramientasAvanzadas(true);
    const completo = textos(viewMas()).length;
    expect(simple).toBeLessThan(completo / 2 + 12); // contando el grupo plegado
    expect(HERRAMIENTAS_AVANZADAS.size).toBeGreaterThan(30);
  });

  const dibujar = () => { document.getElementById('app').innerHTML = viewMas(); };
  const nombre = x => x.querySelector('span').textContent;
  const plegados = () => [...document.querySelectorAll('details.mas-grupo')];
  const grupoDe = titulo => plegados().find(g => g.querySelector('summary').textContent.startsWith(titulo));

  it('a la vista queda solo lo de todos los días y la cuenta', () => {
    dibujar();
    const [diario, cuenta, ...otros] = [...document.querySelectorAll('div.mas-grupo')];
    expect(otros).toEqual([]);
    expect([...diario.querySelectorAll('.mas-item')].map(nombre)).toEqual(['Pagos y cobros', 'Gastos generales', 'Multas', 'Seguros de la flota', 'Para corregir', 'Reportes', 'Ajustes']);
    // En la compu, Cobros y Multas ya están en el menú de la izquierda.
    expect([...diario.querySelectorAll('.solo-celu')].map(nombre)).toEqual(['Pagos y cobros', 'Multas']);
    expect(cuenta.textContent).toContain('Cerrar sesión');
    expect(document.querySelector('.mas-pie').textContent).toContain('Cómo usar la app');
    expect(document.getElementById('app').textContent).toContain('Tamaño de letra');
    expect(document.querySelector('.moneda-vista')).not.toBeNull();
  });

  it('todo lo demás sigue estando, en grupos cerrados y sin repetirse', () => {
    dibujar();
    expect(plegados().map(g => nombre(g.querySelector('summary')))).toEqual(['Flota', 'Cobros y finanzas', 'Mensajes y herramientas', 'Administración', 'Revisar y ordenar datos']);
    expect(plegados().some(g => g.open)).toBe(false);
    // A la derecha del nombre, cuántos tiene.
    plegados().forEach(g => expect(+g.querySelector('.cant').textContent).toBe(g.querySelectorAll('.mas-item').length));
    const dentro = plegados().flatMap(g => [...g.querySelectorAll('.mas-item')]).map(x => x.getAttribute('onclick'));
    ["goMas('mantenimiento')", 'kmSemanaForm()', "goMas('siniestros')", 'importarSegurosForm()', 'autosParadosView()',
      "goMas('cruce')", 'contadorForm()', 'cargarDeudaForm()', 'arcaForm()', 'cierreMesView()', "goMas('resultadomes')", "goMas('depositos')",
      'protocoloEmergenciaForm()','mensajeATodosForm()', 'portalAjustesForm()',
      'aprobacionesView()', "goMas('backup')", 'usuariosView()', 'auditoriaView()', 'papeleraView()',
      'historialImportarView()', 'corregirMontosView()', 'erroresView()'].forEach(a => expect([a, dentro.filter(x => x.endsWith(a)).length]).toEqual([a, 1]));
    expect(PAGINAS_MAS.get('cierre-de-mes')).toBe('cierreMesView()');
    expect(PAGINAS_MAS.get('gastos-generales')).toBe('gastosGeneralesView()');
  });

  it('importar el seguro de los financiados está en "Revisar y ordenar datos", no en Flota', () => {
    const accion = 'importarSegurosForm()', slug = 'importar-el-seguro-de-los-autos-financiados';
    const en = titulo => [...grupoDe(titulo).querySelectorAll('.mas-item')].filter(x => x.getAttribute('onclick').endsWith(accion)).length;
    PAGINAS_MAS.clear(); dibujar();
    expect(en('Flota')).toBe(0);
    expect(en('Revisar y ordenar datos')).toBe(1);
    expect(PAGINAS_MAS.get(slug)).toBe(accion);
    filtrarMas('seguro de los autos');
    expect(grupoDe('Revisar y ordenar datos').open).toBe(true);
    expect([...document.querySelectorAll('.mas-item.coincide')].map(nombre)).toEqual(['Importar el seguro de los autos financiados (vista previa antes de cargar)']);
    filtrarMas('');
    // Sigue siendo solo para administradores.
    S.profilesEnabled = true; S.profile = { id: 'u', rol: 'supervisor', activo: true };
    PAGINAS_MAS.clear(); dibujar();
    expect(document.getElementById('app').innerHTML).not.toContain(accion);
    expect(PAGINAS_MAS.has(slug)).toBe(false);
  });

  it('Glosario, Modo práctica y Novedades no están en el menú, ni con todo a la vista ni buscando', () => {
    for (const todo of [false, true]) {
      mostrarHerramientasAvanzadas(todo); dibujar();
      const acciones = [...document.querySelectorAll('.mas-item')].map(x => x.getAttribute('onclick'));
      for (const f of ['glosarioView', 'entrarPractica', 'mostrarNovedades']) expect([f, acciones.filter(a => a.includes(f)).length]).toEqual([f, 0]);
      filtrarMas('glosario');
      expect([...document.querySelectorAll('.mas-item')].filter(x => x.style.display !== 'none')).toEqual([]);
      filtrarMas('');
      const pie = [...document.querySelectorAll('.mas-pie button')].find(b => b.textContent === 'Cómo usar la app');
      expect(pie.getAttribute('onclick')).toContain('recorridoApp(true)');
    }
  });

  it('las funciones siguen existiendo y las direcciones del glosario y las novedades abren su ventana', () => {
    [glosarioView, entrarPractica, mostrarNovedades].forEach(f => expect(typeof f).toBe('function'));
    const previas = { glosarioView: window.glosarioView, mostrarNovedades: window.mostrarNovedades };
    Object.assign(window, { glosarioView, mostrarNovedades });
    try {
      PAGINAS_MAS.clear(); dibujar();
      expect(ejecutarAccionMas(PAGINAS_MAS.get('glosario'))).toBe(true);
      expect(document.querySelector('#modal h3').textContent).toContain('Glosario');
      expect(ejecutarAccionMas(PAGINAS_MAS.get('novedades-de-la-app'))).toBe(true);
      expect(document.querySelector('#modal h3').textContent).toContain('Novedades');
    } finally { Object.assign(window, previas); }
  });

  it('el glosario se abre desde la ayuda ("?")', () => {
    ayudaPantalla();
    const b = [...document.querySelectorAll('#modal button')].find(x => x.textContent === 'Glosario');
    expect(b.getAttribute('onclick')).toBe('glosarioView()');
  });

  it('con todo a la vista, cada herramienta avanzada está en un grupo plegado', () => {
    mostrarHerramientasAvanzadas(true); dibujar();
    expect(document.querySelectorAll('div.mas-grupo').length).toBe(2);
    expect(grupoDe('Mensajes y herramientas').textContent).toContain('Metas de la flota');
    expect(grupoDe('Cobros y finanzas').textContent).toContain('Caja chica del equipo');
  });

  it('el buscador abre los grupos con coincidencias y al borrar quedan como estaban', () => {
    dibujar();
    const seVen = () => [...document.querySelectorAll('.mas-item')].filter(x => x.style.display !== 'none' && x.closest('.mas-grupo').style.display !== 'none').map(nombre);
    filtrarMas('papelera');
    expect(grupoDe('Administración').open).toBe(true);
    expect(grupoDe('Flota').open).toBe(false);
    expect(seVen()).toEqual(['Papelera (lo borrado en los últimos 30 días)']);
    filtrarMas('');
    expect(plegados().some(g => g.open)).toBe(false);
    filtrarMas('polizas'); expect(seVen()).toEqual(['Seguros de la flota']); // palabra que ya no está en el texto
    filtrarMas('comunicacion'); expect(seVen()).toContain('Mensaje a todos los choferes'); // nombre del grupo de antes
    filtrarMas('ordenar'); expect(grupoDe('Revisar y ordenar datos').open).toBe(true);
    filtrarMas('zzz'); expect(seVen()).toEqual([]);
    expect(document.getElementById('mas_vacio').style.display).toBe('');
    filtrarMas('');
  });

  it('lo pendiente se avisa en el nombre del grupo cerrado', () => {
    dibujar();
    expect(grupoDe('Administración').querySelector('summary').textContent).not.toContain('para aprobar');
    const previo = S.pendientes;
    S.pendientes = { gastos: [{ id: 'g1', fecha: '2026-12-01', monto: 1000 }] };
    S.cars = [{ id: 'c1', patente: 'AB123CD', estado: 'alquilado', km: 50000, mantenimientoPlan: [{ item: 'aceite', label: 'Aceite', intervaloKm: 10000, ultimoKm: 10000, ultimaFecha: '2025-01-01' }] }];
    S.mantenimientos = [{ id: 'm1', carId: 'c1', item: 'aceite', km: 10000, fecha: '2025-01-01' }]; tocarDatos();
    dibujar();
    expect(grupoDe('Administración').querySelector('summary').textContent).toContain('1 para aprobar');
    expect(grupoDe('Flota').querySelector('summary').textContent).toContain('1 de mantenimiento');
    const mant = [...grupoDe('Flota').querySelectorAll('.mas-item')].find(x => nombre(x) === 'Mantenimiento');
    expect(mant.querySelector('.badge').textContent).toBe('1 vencido');
    S.pendientes = previo; S.cars = []; S.mantenimientos = []; tocarDatos();
  });

  it('buscando, el título "Por tema" se va si ningún grupo tiene nada', () => {
    dibujar(); const temas = document.querySelector('.mas-temas');
    filtrarMas('polizas'); expect(temas.style.display).toBe('none');
    filtrarMas('papelera'); expect(temas.style.display).toBe('');
    filtrarMas(''); expect(temas.style.display).toBe('');
  });

  it('un grupo abierto sigue abierto cuando se vuelve a dibujar el menú', () => {
    dibujar();
    const g = grupoDe('Flota'); g.open = true; recordarGrupo(g);
    dibujar(); expect(grupoDe('Flota').open).toBe(true);
    const otra = grupoDe('Flota'); otra.open = false; recordarGrupo(otra);
    dibujar(); expect(grupoDe('Flota').open).toBe(false);
  });
});
