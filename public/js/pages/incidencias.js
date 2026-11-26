import { api } from '../api.js';
import { registrar, enlace, navegar, analizar } from '../router.js';
import { html, estadoBadge, prioBadge, tabla, paginador, fecha, fechaHora, enlazar, campo, leerFormulario, aviso, vacio, mensajeError, estrellas, crudo, esc, marcarErrores, alerta } from '../ui.js';
import { catalogo, esGestion } from '../state.js';
import { ApiError } from '../api.js';

export const ESTADOS = ['Enviada', 'Asignada', 'En proceso', 'Terminada', 'Liberada', 'Calificada', 'Cancelada'];
const PRIORIDADES = ['Crítica', 'Alta', 'Media', 'Baja'];

function titulo(vista, user) {
  if (vista === 'asignadas') return ['Mis asignaciones', 'Incidencias que tienes asignadas como técnico.'];
  if (vista === 'mias') return ['Mis solicitudes', 'Incidencias que enviaste o de equipos que tienes a tu cargo.'];
  return esGestion() ? ['Todas las incidencias', 'Seguimiento de todas las incidencias del servicio técnico.'] : ['Incidencias', 'Las incidencias que puedes consultar.'];
}

registrar('/incidencias', {
  titulo: 'Incidencias',
  async render({ query, user, pintar }) {
    const gestion = esGestion();
    const modo = query.modo === 'tablero' ? 'tablero' : 'tabla';
    const params = { estado: query.estado, q: query.q, prioridad: query.prioridad, tecnico_id: query.tecnico_id, departamento_id: query.departamento_id, desde: query.desde, hasta: query.hasta, equipo_id: query.equipo_id };
    if (query.vista === 'asignadas') params.mias = 1;
    if (query.vista === 'mias') params.mis_solicitudes = 1;
    if (modo === 'tablero') { params.limit = 500; params.page = 1; } else { params.limit = 15; params.page = query.page || 1; }
    const [r, tecnicos, deptos] = await Promise.all([
      api.get('/api/incidencias', params),
      gestion ? catalogo('tecnicos') : [],
      gestion ? catalogo('departamentos') : [],
    ]);
    const [h1, sub] = titulo(query.vista, user);
    const base = { vista: query.vista, q: query.q, prioridad: query.prioridad, tecnico_id: query.tecnico_id, departamento_id: query.departamento_id, desde: query.desde, hasta: query.hasta, equipo_id: query.equipo_id, modo: modo === 'tablero' ? 'tablero' : undefined };
    const estadosSel = (query.estado || '').split(',').filter(Boolean);
    const w = pintar(html`
      <div class="cab-pagina"><div><h1>${h1}</h1><p>${sub}</p></div>
        <div class="acciones">
          <a class="btn btn-sec" href="${enlace('/incidencias', { ...base, estado: query.estado, modo: modo === 'tabla' ? 'tablero' : undefined })}">${modo === 'tabla' ? 'Ver como tablero' : 'Ver como tabla'}</a>
          <a class="btn" href="#/incidencias/nueva">Nueva incidencia</a></div></div>
      <form class="filtros" data-envio="filtrar" role="search">
        <div class="campo campo-busca"><label for="q">Buscar</label><input id="q" name="q" value="${query.q || ''}" placeholder="Folio, equipo, serie o descripción"></div>
        <div class="campo"><label for="prioridad">Prioridad</label><select id="prioridad" name="prioridad"><option value="">Todas</option>${PRIORIDADES.map((p) => html`<option ${query.prioridad === p ? 'selected' : ''}>${p}</option>`)}</select></div>
        ${gestion ? html`
          <div class="campo"><label for="tecnico_id">Técnico</label><select id="tecnico_id" name="tecnico_id"><option value="">Todos</option>${tecnicos.map((t) => html`<option value="${t.usuario_id}" ${query.tecnico_id === t.usuario_id ? 'selected' : ''}>${t.nombre}</option>`)}</select></div>
          <div class="campo"><label for="departamento_id">Departamento</label><select id="departamento_id" name="departamento_id"><option value="">Todos</option>${deptos.map((d) => html`<option value="${d.id}" ${query.departamento_id === d.id ? 'selected' : ''}>${d.nombre}</option>`)}</select></div>` : ''}
        <div class="campo"><label for="desde">Desde</label><input id="desde" type="date" name="desde" value="${query.desde || ''}"></div>
        <div class="campo"><label for="hasta">Hasta</label><input id="hasta" type="date" name="hasta" value="${query.hasta || ''}"></div>
        <button class="btn" type="submit">Filtrar</button>
        <a class="btn btn-sec" href="${enlace('/incidencias', { vista: query.vista, modo: base.modo })}">Limpiar</a>
      </form>
      <div class="chips" role="group" aria-label="Filtrar por estado">
        <a class="chip ${!estadosSel.length ? 'activo' : ''}" href="${enlace('/incidencias', base)}">Todas</a>
        ${ESTADOS.map((e) => html`<a class="chip ${estadosSel.length === 1 && estadosSel[0] === e ? 'activo' : ''}" href="${enlace('/incidencias', { ...base, estado: e })}">${e}</a>`)}
      </div>
      ${modo === 'tablero' ? tablero(r.datos, estadosSel) : html`${tablaIncidencias(r.datos, gestion)}${paginador(r, (p) => enlace('/incidencias', { ...base, estado: query.estado, page: p }))}`}`);
    if (!w) return;
    enlazar(w, {
      filtrar: (f) => { const d = leerFormulario(f); navegar(enlace('/incidencias', { ...base, estado: query.estado, ...d })); },
    });
  },
});

export function tablaIncidencias(filas, mostrarTecnico = true) {
  return tabla([
    { t: 'Folio', f: (i) => html`<a class="folio" href="#/incidencias/${i.id}">${i.folio}</a><span class="sub">${fecha(i.fecha_envio)}</span>` },
    { t: 'Equipo', f: (i) => html`${i.codigo_inventario} · ${i.marca_nombre} ${i.equipo_modelo}<span class="sub">${i.ubicacion_nombre || 'Sin ubicación'}</span>` },
    { t: 'Servicio', f: (i) => html`${i.servicio_nombre}<span class="sub">${i.servicio_categoria}</span>` },
    { t: 'Solicitante', f: (i) => html`${i.solicitante_nombre}<span class="sub">${i.departamento_nombre || ''}</span>` },
    { t: 'Técnico', f: (i) => i.tecnico_nombre || html`<span class="peq">Sin asignar</span>` },
    { t: 'Prioridad', f: (i) => prioBadge(i.prioridad) },
    { t: 'Estado', f: (i) => html`${estadoBadge(i.estado)}${i.calificacion ? html`<span class="sub">${estrellas(i.calificacion)}</span>` : ''}` },
  ], filas, { vacioTexto: 'No hay incidencias con estos filtros.' });
}

function tablero(filas, estadosSel) {
  const cols = (estadosSel.length ? estadosSel : ESTADOS.filter((e) => e !== 'Cancelada'));
  return html`<div class="tablero" role="list">${cols.map((e) => {
    const items = filas.filter((i) => i.estado === e);
    return html`<section class="col-tab" role="listitem" aria-label="${e}"><header><span>${estadoBadge(e)}</span><span class="peq">${items.length}</span></header>
      ${items.length ? items.map((i) => html`<a class="tarjeta-inc" href="#/incidencias/${i.id}"><b>${i.folio}</b> ${prioBadge(i.prioridad)}<span class="sub">${i.servicio_nombre}</span><span class="sub">${i.codigo_inventario} · ${i.tecnico_nombre || 'Sin asignar'}</span></a>`) : html`<p class="peq">Sin incidencias</p>`}</section>`;
  })}</div>`;
}

// ------------------------------------------------------------------ Nueva incidencia
registrar('/incidencias/nueva', {
  titulo: 'Nueva incidencia',
  async render({ query, pintar }) {
    const servicios = (await catalogo('servicios')).filter((s) => s.activo);
    let equipo = query.equipo ? await api.get(`/api/equipos/${query.equipo}`).catch(() => null) : null;
    const w = pintar(html`
      <div class="cab-pagina"><div><h1>Nueva incidencia</h1><p>Reporta una falla de un equipo. El taller la asignará a un técnico, quien acordará contigo la hora de atención.</p></div></div>
      <div class="tarjeta" style="max-width:820px">
        <form data-envio="enviar" novalidate class="formulario" id="form-inc">
          <div id="zona-equipo"></div>
          <div id="zona-resto"></div>
          <p class="form-error" role="alert"></p>
        </form>
      </div>`);
    if (!w) return;
    const zonaEquipo = w.querySelector('#zona-equipo');
    const zonaResto = w.querySelector('#zona-resto');
    const form = w.querySelector('form');

    function pintarEquipo() {
      if (equipo) {
        zonaEquipo.innerHTML = String(html`<div class="campo"><label>Equipo</label>
          <div class="tarjeta" style="padding:12px 14px"><strong>${equipo.codigo_inventario} · ${equipo.marca_nombre} ${equipo.modelo}</strong>
            <span class="sub">${equipo.tipo_nombre} · Serie ${equipo.serie} · ${equipo.ubicacion_nombre || 'Sin ubicación'} · Responsable: ${equipo.responsable_nombre || 'sin responsable'}</span>
            <button type="button" class="btn-enlace" data-accion="cambiar-equipo">Cambiar equipo</button></div>
          ${equipo.estado === 'Baja' ? alerta('Este equipo está dado de baja y no admite incidencias.', 'error') : ''}
          ${equipo.incidencias_abiertas > 0 ? html`<div style="margin-top:8px">${alerta(html`Este equipo ya tiene ${equipo.incidencias_abiertas} incidencia(s) abierta(s). <a href="${enlace('/incidencias', { equipo_id: equipo.id })}">Revísalas</a> antes de reportar otra.`, 'aviso')}</div>` : ''}</div>`);
        pintarResto();
      } else {
        zonaResto.innerHTML = '';
        zonaEquipo.innerHTML = String(html`<div class="campo"><label for="buscar-equipo">Busca el equipo por código, serie, modelo, marca o ubicación <span class="req">*</span></label>
          <input id="buscar-equipo" type="search" autocomplete="off" placeholder="Ej. EQ-000003, DL-8843, Laboratorio de Cómputo 1" aria-controls="resultados-equipo">
          <ul class="lista-simple" id="resultados-equipo" aria-live="polite"></ul></div>`);
        const entrada = zonaEquipo.querySelector('#buscar-equipo');
        const lista = zonaEquipo.querySelector('#resultados-equipo');
        let t;
        const buscar = async () => {
          const q = entrada.value.trim();
          if (q.length < 2) { lista.innerHTML = ''; return; }
          try {
            const r = await api.get('/api/equipos', { q, limit: 8, activos: 1 });
            lista.innerHTML = String(r.datos.length ? r.datos.map((e) => html`<li><span><strong>${e.codigo_inventario}</strong> · ${e.marca_nombre} ${e.modelo}<span class="sub">${e.tipo_nombre} · ${e.ubicacion_nombre || 'Sin ubicación'} · Serie ${e.serie}</span></span><button type="button" class="btn btn-s" data-accion="elegir" data-id="${e.id}">Elegir</button></li>`) : html`<li class="peq">No se encontraron equipos.</li>`);
          } catch (e) { lista.innerHTML = String(html`<li class="campo-error" style="display:block">${mensajeError(e)}</li>`); }
        };
        entrada.addEventListener('input', () => { clearTimeout(t); t = setTimeout(buscar, 250); });
        entrada.focus();
      }
    }

    function pintarResto() {
      if (!equipo || equipo.estado === 'Baja') { zonaResto.innerHTML = ''; return; }
      const aplicables = servicios.filter((s) => !s.tipo_equipo_id || s.tipo_equipo_id === equipo.tipo_id);
      zonaResto.innerHTML = String(html`
        ${campo({ nombre: 'servicio_id', etiqueta: 'Tipo de servicio', tipo: 'select', requerido: true, ancho: 'completo', opciones: aplicables.map((s) => ({ v: s.id, l: `${s.nombre} (${s.categoria})` })) })}
        <div id="info-servicio" class="peq" style="margin:-6px 0 14px"></div>
        ${campo({ nombre: 'descripcion', etiqueta: 'Describe el problema', tipo: 'textarea', filas: 5, requerido: true, ancho: 'completo', ayuda: '¿Qué ocurre, desde cuándo y qué estabas haciendo? Mínimo 10 caracteres.' })}
        <div class="acciones"><button class="btn" type="submit">Enviar incidencia</button><a class="btn btn-sec" href="#/incidencias">Cancelar</a></div>`);
      form.elements.servicio_id.addEventListener('change', (e) => {
        const s = servicios.find((x) => x.id === e.target.value);
        w.querySelector('#info-servicio').innerHTML = s ? String(html`${s.descripcion || ''} Prioridad inicial: <strong>${s.prioridad}</strong> · Tiempo estimado: ${s.tiempo_estimado_min} min.`) : '';
      });
    }

    enlazar(w, {
      'cambiar-equipo': () => { equipo = null; pintarEquipo(); },
      elegir: async (b) => { equipo = await api.get(`/api/equipos/${b.dataset.id}`); pintarEquipo(); },
      enviar: async (f) => {
        if (!equipo) return marcarErrores(f, { message: 'Elige primero el equipo.' });
        if (!f.checkValidity()) return f.reportValidity();
        const boton = f.querySelector('[type=submit]');
        boton.disabled = true;
        try {
          const r = await api.post('/api/incidencias', { equipo_id: equipo.id, ...leerFormulario(f) });
          aviso(`Incidencia ${r.incidencia.folio} enviada. El taller la asignará pronto.`);
          navegar(`#/incidencias/${r.incidencia.id}`);
        } catch (e) { boton.disabled = false; marcarErrores(f, e instanceof ApiError ? e : { message: 'No se pudo enviar.' }); }
      },
    });
    pintarEquipo();
  },
});
