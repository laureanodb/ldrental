// Exportar los listados (autos, choferes, multas) tal como se ven, con los filtros puestos.
import { iso, today, esc } from './utils.js';
import { openModal, closeModal, toast } from './modal.js';
import { saveFile } from './backup.js';

const listas = {};
// Cada listado registra una función que devuelve { nombre, columnas, filas } con lo filtrado.
export function registrarExportable(clave, fn) { listas[clave] = fn; }

export function exportarListaForm(clave) {
  const fn = listas[clave]; if (!fn) return;
  const { titulo, filas } = fn();
  if (!filas.length) { toast('No hay nada para exportar con estos filtros', 'error'); return; }
  openModal('<h3>Exportar ' + esc(titulo) + '</h3>' +
    '<div class="small muted" style="margin-bottom:12px">Se exportan los ' + filas.length + ' que se ven ahora, con los filtros y la búsqueda que tengas puestos.</div>' +
    '<div class="row"><button class="btn grow" onclick="exportarLista(\'' + clave + '\',\'xlsx\')">Excel</button><button class="btn sec grow" onclick="exportarLista(\'' + clave + '\',\'csv\')">CSV</button><button class="btn sec" onclick="closeModal()">Cancelar</button></div>');
}

export function textoCSV(columnas, filas) {
  const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  // Punto y coma y coma decimal: así lo abre bien Excel en castellano.
  const celda = v => typeof v === 'number' ? String(v).replace('.', ',') : q(v);
  return '﻿' + [columnas.map(q).join(';')].concat(filas.map(f => f.map(celda).join(';'))).join('\r\n');
}

export async function exportarLista(clave, formato) {
  const fn = listas[clave]; if (!fn) return;
  const { nombre, columnas, filas } = fn();
  const base = nombre + '-' + iso(today());
  try {
    if (formato === 'csv') await saveFile(base + '.csv', textoCSV(columnas, filas), 'text/csv');
    else {
      const XLSX = await import('xlsx');
      const ws = XLSX.utils.aoa_to_sheet([columnas].concat(filas));
      ws['!cols'] = columnas.map((c, i) => ({ wch: Math.min(40, Math.max(String(c).length, ...filas.slice(0, 200).map(f => String(f[i] == null ? '' : f[i]).length)) + 2) }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, nombre.slice(0, 31));
      const data = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      await saveFile(base + '.xlsx', data, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    }
    closeModal();
    toast(filas.length + ' filas exportadas');
  } catch (e) { if (!e || e.code !== 'declined') toast('No se pudo exportar', 'error'); }
}
