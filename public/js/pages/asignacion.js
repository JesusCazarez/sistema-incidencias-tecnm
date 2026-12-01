import { api } from '../api.js';
import { registrar, enlace, navegar } from '../router.js';
import { html, estadoBadge, prioBadge, tabla, fecha, fechaHora, hace, enlazar, aviso, mensajeError, vacio, alerta, num, barrasH } from '../ui.js';
import { invalidar, esGestion } from '../state.js';
import { abrirAsignar } from './incidencia-detalle.js';

const G = ['admin', 'jefe_taller'];

// ----------------------------------------------------------------- Bandeja de asignación
registrar('/asignacion', {
  titulo: 'Por asignar', roles: G,
  async render({ pintar }) {
    const [r, rot] = await Promise.all([api.get('/api/incidencias', { estado: 'Enviada', orden: 'prioridad', limit: 100 }), api.get('/api/rotacion')]);
    const sig = rot.siguiente;
    const w = pintar(html`
      <div class="cab-pagina"><div><h1>Incidencias por asignar</h1><p>Las más urgentes y antiguas aparecen primero. Compara cada una con la base de conocimiento y asígnala: se sugiere a quien ya resolvió el mismo error o a quien sigue en la rotación.</p></div>
        <a class="btn btn-sec" href="#/rotacion">Ver rotación</a></div>
      ${!sig ? html`<div class="alerta a-error" role="alert"><strong>No hay técnicos activos y disponibles.</strong> No se pueden asignar incidencias. <a href="#/tecnicos">Revisa el catálogo de técnicos</a>.</div>`
        : html`<div class="sugerencia" style="margin:0"><strong>Siguiente en la rotación: ${sig.nombre}</strong> (turno #${sig.orden_rotacion}). Si el servicio requiere una especialidad, se sugerirá a quien la tenga.</div>`}
      ${r.datos.length ? tabla([
        { t: 'Incidencia', f: (i) => html`<a class="folio" href="#/incidencias/${i.id}">${i.folio}</a><span class="sub">${hace(i.fecha_envio)}</span>` },
        { t: 'Prioridad', f: (i) => prioBadge(i.prioridad) },
        { t: 'Servicio', f: (i) => html`${i.servicio_nombre}<span class="sub">${i.servicio_categoria}</span>` },
        { t: 'Equipo', f: (i) => html`${i.codigo_inventario} · ${i.marca_nombre} ${i.equipo_modelo}<span class="sub">${i.ubicacion_nombre || 'Sin ubicación'}</span>` },
        { t: 'Solicitante', f: (i) => html`${i.solicitante_nombre}<span class="sub">${i.departamento_nombre || ''}</span>` },
        { t: 'Base de conocimiento', f: (i) => (i.error_conocido_clave ? html`<a class="folio" href="#/conocimiento/${i.error_conocido_id}">${i.error_conocido_clave}</a><span class="sub">${i.error_conocido_titulo}</span>` : i.fecha_comparacion ? html`<span class="peq">Sin coincidencias</span>` : html`<span class="etiqueta etq-retraso">Sin comparar</span>`) },
        { t: '', clase: 'acc', f: (i) => (i.fecha_comparacion ? html`<button class="btn btn-s" data-accion="asignar" data-id="${i.id}">Asignar</button> <a class="btn btn-sec btn-s" href="#/incidencias/${i.id}">Ver</a>` : html`<a class="btn btn-s" href="#/incidencias/${i.id}">Comparar</a> <button class="btn btn-sec btn-s" data-accion="asignar" data-id="${i.id}">Asignar</button>`) },
      ], r.datos) : vacio('No hay incidencias por asignar', 'Cuando alguien reporte una falla, aparecerá aquí.')}`);
    if (!w) return;
    enlazar(w, {
      asignar: async (b) => {
        try {
          const d = await api.get(`/api/incidencias/${b.dataset.id}`);
          await abrirAsignar(d, () => navegar('#/asignacion'));
        } catch (e) { aviso(mensajeError(e), 'error'); }
      },
    });
  },
});

// -------------------------------------------------------------------- Rotación de técnicos
registrar('/rotacion', {
  titulo: 'Rotación de técnicos', roles: [...G, 'tecnico'],
  async render({ pintar }) {
    const r = await api.get('/api/rotacion');
    const total = r.tecnicos.reduce((s, t) => s + t.asignaciones_totales, 0);
    const METODO = { rotacion: 'Rotación', manual: 'Manual', reasignacion: 'Reasignación', experiencia: 'Por experiencia' };
    pintar(html`
      <div class="cab-pagina"><div><h1>Rotación de técnicos</h1><p>Las incidencias se reparten en turnos (round-robin) entre los técnicos activos y disponibles, para equilibrar la carga.</p></div></div>
      <section class="tarjeta"><div class="rotacion-hero">
        <div><span class="peq">Último turno asignado</span><b>${r.ultimo_orden ? `#${r.ultimo_orden}` : '—'}</b><span class="peq">${r.ultimo_tecnico || 'Aún no hay asignaciones'}</span></div>
        <div><span class="peq">Siguiente en turno</span><b>${r.siguiente ? r.siguiente.nombre : 'Nadie disponible'}</b>${r.siguiente ? html`<span class="peq">Turno #${r.siguiente.orden_rotacion}</span>` : ''}</div>
        <div><span class="peq">Asignaciones registradas</span><b>${total}</b></div>
      </div></section>
      <section class="tarjeta"><h2>Orden de rotación</h2>
        <div class="tabla-wrap" style="margin-top:12px"><table class="tabla"><thead><tr><th scope="col">Turno</th><th scope="col">Técnico</th><th scope="col">Estado</th><th scope="col">Especialidades</th><th scope="col" class="num">En atención</th><th scope="col" class="num">Asignaciones</th><th scope="col">Última asignación</th></tr></thead>
        <tbody>${r.tecnicos.map((t) => html`<tr class="${r.siguiente?.usuario_id === t.usuario_id ? 'siguiente' : ''}">
          <td data-label="Turno"><strong>#${t.orden_rotacion}</strong></td>
          <td data-label="Técnico">${t.nombre}${r.siguiente?.usuario_id === t.usuario_id ? html` <span class="badge b-proceso">Sigue</span>` : ''}</td>
          <td data-label="Estado">${!t.activo ? 'Inactivo' : t.disponible ? 'Disponible' : 'No disponible (se omite)'}</td>
          <td data-label="Especialidades"><span class="etiquetas">${t.especialidades.map((e) => html`<span class="etiqueta">${e}</span>`)}</span></td>
          <td data-label="En atención" class="num">${t.carga_actual}</td><td data-label="Asignaciones" class="num">${t.asignaciones_totales}</td><td data-label="Última asignación">${t.ultima_asignacion ? fechaHora(t.ultima_asignacion) : '—'}</td></tr>`)}</tbody></table></div>
      </section>
      <div class="cols-2">
        <section class="tarjeta"><h2>Reparto de asignaciones</h2><p class="peq">Cantidad de incidencias asignadas a cada técnico.</p>${barrasH(r.tecnicos.map((t) => ({ etiqueta: t.nombre, valor: t.asignaciones_totales })))}</section>
        <section class="tarjeta"><h2>Últimas asignaciones</h2>${r.recientes.length ? html`<ul class="lista-simple">${r.recientes.slice(0, 10).map((a) => html`<li><span><a href="#/incidencias/${a.incidencia_id}"><strong>${a.folio}</strong></a> → ${a.tecnico_nombre}<span class="sub">${METODO[a.metodo]}${a.orden_rotacion ? ` · turno #${a.orden_rotacion}` : ''} · ${fechaHora(a.fecha)}${a.motivo ? ` · ${a.motivo}` : ''}</span></span></li>`)}</ul>` : vacio('Todavía no hay asignaciones')}</section>
      </div>`);
  },
});
