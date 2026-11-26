import { api } from '../api.js';
import { registrar, enlace, navegar } from '../router.js';
import { html, crudo, tabla, fecha, num, dinero, enlazar, descargarCSV, vacio, hoyISO } from '../ui.js';
import { catalogo } from '../state.js';

const formato = (c, v) => {
  if (v === null || v === undefined || v === '') return '—';
  if (c.tipo === 'fecha') return fecha(v);
  if (c.tipo === 'moneda') return dinero(v);
  if (c.tipo === 'numero') return num(v, 2);
  return v;
};

registrar('/reportes', {
  titulo: 'Reportes', roles: ['admin', 'jefe_taller'],
  async render({ query, pintar }) {
    const cat = await api.get('/api/reportes');
    const grupos = [...new Set(cat.map((r) => r.grupo))];
    const actual = cat.find((r) => r.clave === query.r);
    let res = null; let cuerpo = '';
    const [deptos, tecnicos, servicios] = await Promise.all([catalogo('departamentos'), catalogo('tecnicos').catch(() => []), catalogo('servicios')]);
    if (actual) {
      const filtros = { desde: query.desde, hasta: query.hasta, departamento_id: query.departamento_id, tecnico_id: query.tecnico_id, servicio_id: query.servicio_id };
      res = await api.get(`/api/reportes/${actual.clave}`, filtros);
      cuerpo = res.filas.length ? tabla(res.columnas.map((c) => ({ t: c.etiqueta, clase: ['numero', 'moneda'].includes(c.tipo) ? 'num' : '', f: (f) => formato(c, f[c.clave]) })), res.filas) : vacio('Sin resultados', 'No hay información para los filtros elegidos.');
    }
    const sel = (n, et, lista, v, l, val) => html`<div class="campo"><label for="${n}">${et}</label><select id="${n}" name="${n}"><option value="">Todos</option>${lista.map((x) => html`<option value="${val(x)}" ${query[n] === val(x) ? 'selected' : ''}>${l(x)}</option>`)}</select></div>`;
    const F = actual?.filtros || [];
    const raiz = pintar(html`
      <div class="cab-pagina no-imprimir"><div><h1>Reportes</h1><p>Inventario, incidencias y refacciones. Exporta a CSV o imprime cualquier reporte.</p></div></div>
      <div class="cols-reportes">
        <nav class="tarjeta no-imprimir" aria-label="Lista de reportes">${grupos.map((g) => html`<h3 style="margin:8px 0 4px">${g}</h3><ul class="lista-simple">${cat.filter((r) => r.grupo === g).map((r) => html`<li><a href="${enlace('/reportes', { r: r.clave })}" ${r.clave === query.r ? crudo('aria-current="page" style="font-weight:700"') : ''}>${r.titulo}</a></li>`)}</ul>`)}</nav>
        <section class="tarjeta">${actual ? html`
          <h2>${actual.titulo}</h2>
          ${F.length ? html`<form class="filtros no-imprimir" data-envio="filtrar"><input type="hidden" name="r" value="${actual.clave}">
            ${F.includes('fecha') ? html`<div class="campo"><label for="desde">Desde</label><input type="date" id="desde" name="desde" value="${query.desde || ''}" max="${hoyISO()}"></div><div class="campo"><label for="hasta">Hasta</label><input type="date" id="hasta" name="hasta" value="${query.hasta || ''}" max="${hoyISO()}"></div>` : ''}
            ${F.includes('departamento') ? sel('departamento_id', 'Departamento', deptos, query.departamento_id, (x) => x.nombre, (x) => x.id) : ''}
            ${F.includes('tecnico') ? sel('tecnico_id', 'Técnico', tecnicos, query.tecnico_id, (x) => x.nombre, (x) => x.usuario_id) : ''}
            ${F.includes('servicio') ? sel('servicio_id', 'Servicio', servicios, query.servicio_id, (x) => x.nombre, (x) => x.id) : ''}
            <button class="btn" type="submit">Aplicar</button><a class="btn btn-sec" href="${enlace('/reportes', { r: actual.clave })}">Limpiar</a></form>` : ''}
          <div class="acciones no-imprimir" style="margin:8px 0"><span class="peq">${res.total} registro(s) · generado ${new Date(res.generado).toLocaleString('es-MX')}</span> <button class="btn btn-sec btn-s" data-accion="csv" ${res.filas.length ? '' : 'disabled'}>Exportar CSV</button> <button class="btn btn-sec btn-s" data-accion="imprimir">Imprimir</button></div>
          ${cuerpo}` : vacio('Elige un reporte', 'Selecciona uno de la lista para ver su información.')}</section>
      </div>`);
    if (!raiz) return;
    enlazar(raiz, {
      filtrar: (f) => navegar(enlace('/reportes', Object.fromEntries([...new FormData(f)].filter(([, v]) => v)))),
      csv: () => descargarCSV(actual.clave, res.columnas, res.filas),
      imprimir: () => window.print(),
    });
  },
});
