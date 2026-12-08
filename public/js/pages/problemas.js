import { api } from '../api.js';
import { registrar, navegar, enlace } from '../router.js';
import { html, tabla, vacio, alerta, fecha, fechaHora, hace, enlazar, formModal, confirmar, aviso, mensajeError, leerFormulario, marcarErrores, estadoBadge, prioBadge, estrellas, num, crudo, duracion } from '../ui.js';
import { catalogo, esGestion } from '../state.js';

const G = ['admin', 'jefe_taller'];
const TALLER = [...G, 'tecnico'];
const PASOS = ['Registrado', 'En investigación', 'Por revisar', 'Error conocido'];
const CLASE = { Registrado: 'enviada', 'En investigación': 'proceso', 'Por revisar': 'asignada', 'Error conocido': 'liberada', Descartado: 'cancelada' };
export const problemaBadge = (e) => html`<span class="badge b-${CLASE[e] || 'enviada'}">${e}</span>`;
const CRITERIO = { repetitiva: 'Repetitiva', retraso: 'Causa retrasos', ambos: 'Repetitiva y causa retrasos' };
const criterioBadge = (c) => html`<span class="etiqueta etq-${c}">${CRITERIO[c] || c}</span>`;

/** La tríada de un error conocido: error, causa raíz y solución. */
export function triada(e, { compacta = false } = {}) {
  return html`<div class="triada ${compacta ? 'compacta' : ''}">
    ${compacta ? (e.sintomas ? html`<p class="tri-sint">Se reconoce por: ${e.sintomas}</p>` : '') : html`<div class="tri-error"><span class="tri-et">Error conocido</span><p>${e.titulo}</p>${e.sintomas ? html`<small>Se reconoce por: ${e.sintomas}</small>` : ''}</div>`}
    <div class="tri-causa"><span class="tri-et">Causa raíz</span><p>${e.causa_raiz || '—'}</p></div>
    <div class="tri-sol"><span class="tri-et">Solución</span><p>${e.solucion || '—'}</p></div>
  </div>`;
}

// ------------------------------------------------------------------ Lista de problemas
registrar('/problemas', {
  titulo: 'Gestión de problemas', roles: TALLER,
  async render({ query, user, pintar }) {
    const gestion = esGestion();
    const filtro = query.estado || '';
    const [problemas, resumen, cand] = await Promise.all([
      api.get('/api/problemas', { estado: filtro }),
      gestion ? api.get('/api/problemas/resumen') : null,
      gestion ? api.get('/api/problemas/candidatos') : null,
    ]);
    const verEquipo = query.ver === 'equipo';
    const grupos = cand ? (verEquipo ? cand.por_equipo : cand.por_servicio) : [];

    const w = pintar(html`
      <div class="cab-pagina"><div>
        <h1>${gestion ? 'Gestión de problemas' : 'Mis investigaciones'}</h1>
        <p>${gestion ? 'Encuentra las incidencias que se repiten o que retrasan el servicio, asígnalas a un investigador y publica la causa raíz y la solución en la base de conocimiento.' : 'Problemas que el jefe de taller te asignó para encontrar su causa raíz y proponer una solución.'}</p></div>
        <a class="btn btn-sec" href="#/conocimiento">Base de conocimiento</a></div>

      ${gestion ? html`<ol class="flujo" aria-label="Problemas por etapa">
        ${[['Registrado', resumen.registrados, 'sin investigador'], ['En investigación', resumen.en_investigacion, 'buscando la causa raíz'], ['Por revisar', resumen.por_revisar, 'esperan tu aprobación'], ['Error conocido', resumen.errores_conocidos, 'en la base de conocimiento']].map(([e, n, t]) => html`
          <li><a href="${e === 'Error conocido' ? '#/conocimiento' : enlace('/problemas', { estado: e })}" class="${filtro === e ? 'activo' : ''} ${e === 'Por revisar' && n ? 'urgente' : ''}"><b>${n}</b><span>${e}</span><small>${t}</small></a></li>`)}
      </ol>` : ''}

      ${gestion ? html`<section class="tarjeta" aria-labelledby="h-cand">
        <div class="tarjeta-cab"><div><h2 id="h-cand">Patrones por investigar</h2>
          <p class="peq">Incidencias de los últimos ${cand.ventana_dias} días que se repiten, se reabrieron o tardaron más de lo estimado, y que aún no tienen error conocido ni investigación.</p></div>
          <div class="chips" role="group" aria-label="Agrupar">
            <a class="chip ${!verEquipo ? 'activo' : ''}" href="${enlace('/problemas', { estado: filtro })}">Por tipo de falla</a>
            <a class="chip ${verEquipo ? 'activo' : ''}" href="${enlace('/problemas', { estado: filtro, ver: 'equipo' })}">Por equipo</a></div></div>
        ${grupos.length ? html`<ul class="candidatos">${grupos.map((g, n) => html`<li>
          <div class="cand-cab">
            <div><strong>${g.titulo}</strong> ${criterioBadge(g.criterio)}
              <span class="sub">${g.total} incidencia(s)${g.reabiertas ? ` · ${g.reabiertas} reabierta(s)` : ''}${g.con_retraso ? ` · ${g.con_retraso} con retraso` : ''}${g.tipo === 'servicio' ? ` · ${g.equipos} equipo(s)` : ''}${g.investigador_sugerido ? ` · atendió más: ${g.investigador_sugerido.nombre}` : ''}</span></div>
            <button class="btn btn-s" data-accion="investigar" data-n="${n}">Mandar a investigar</button></div>
          <details><summary>Ver incidencias</summary><ul class="lista-simple">${g.incidencias.map((i) => html`<li><span><a class="folio" href="#/incidencias/${i.id}">${i.folio}</a> ${estadoBadge(i.estado)} <span class="peq">${i.codigo_inventario} · ${fecha(i.fecha_envio)}</span>
            <span class="sub">${i.descripcion}</span>${i.retrasos.length ? html`<span class="sub retraso">Retraso: ${i.retrasos.join('; ')}</span>` : ''}</span></li>`)}</ul></details>
        </li>`)}</ul>` : vacio('No hay patrones pendientes', 'Las incidencias recientes no se repiten o ya están investigadas.')}
      </section>` : ''}

      <section aria-labelledby="h-lista">
        <div class="tarjeta-cab" style="margin-bottom:10px"><h2 id="h-lista">${gestion ? 'Problemas' : 'Asignados a mí'}</h2>
          <div class="chips" role="group" aria-label="Filtrar por estado">
            <a class="chip ${!filtro ? 'activo' : ''}" href="${enlace('/problemas', { ver: query.ver })}">Todos</a>
            ${[...PASOS, 'Descartado'].map((e) => html`<a class="chip ${filtro === e ? 'activo' : ''}" href="${enlace('/problemas', { estado: e, ver: query.ver })}">${e}</a>`)}</div></div>
        ${tabla([
          { t: 'Folio', f: (p) => html`<a class="folio" href="#/problemas/${p.id}">${p.folio}</a><span class="sub">${fecha(p.fecha_registro)}</span>` },
          { t: 'Problema', f: (p) => html`${p.titulo}<span class="sub">${criterioBadge(p.criterio)} ${p.servicio_nombre || p.tipo_nombre || ''}</span>` },
          { t: 'Prioridad', f: (p) => prioBadge(p.prioridad) },
          { t: 'Investigador', f: (p) => p.investigador_nombre || html`<span class="peq">Sin asignar</span>` },
          { t: 'Incidencias', clase: 'num', f: (p) => p.total_incidencias },
          { t: 'Estado', f: (p) => html`${problemaBadge(p.estado)}${p.error_conocido_clave ? html`<span class="sub"><a href="#/conocimiento/${p.error_conocido_id}">${p.error_conocido_clave}</a></span>` : ''}` },
        ], problemas, { vacioTexto: gestion ? 'No hay problemas con este filtro.' : 'No tienes investigaciones asignadas.' })}
      </section>`);
    if (!w) return;
    enlazar(w, {
      investigar: (b) => {
        const g = grupos[Number(b.dataset.n)];
        abrirNuevoProblema({
          titulo: g.tipo === 'servicio' ? `Fallas recurrentes: ${g.titulo}` : `Equipo reincidente: ${g.titulo}`,
          descripcion: `${g.total} incidencia(s) en ${cand.ventana_dias} días${g.reabiertas ? `, ${g.reabiertas} reabierta(s)` : ''}${g.con_retraso ? `, ${g.con_retraso} con retraso` : ''}. Se requiere encontrar la causa raíz.`,
          criterio: g.criterio, servicio_id: g.servicio_id, tipo_equipo_id: g.tipo_equipo_id,
          investigador_id: g.investigador_sugerido?.usuario_id, incidencias: g.incidencias,
        });
      },
    });
  },
});

/** Modal para registrar un problema a partir de incidencias seleccionadas. */
export async function abrirNuevoProblema(p) {
  let tecnicos;
  try { tecnicos = (await catalogo('tecnicos')).filter((t) => t.activo && t.usuario_activo); } catch (e) { return aviso(mensajeError(e), 'error'); }
  const r = await formModal({
    titulo: 'Mandar a investigar',
    ancho: 'ancho',
    antes: html`<p class="peq">El investigador buscará la causa raíz y propondrá una solución. Al aprobarla, se publica como error conocido.</p>`,
    campos: [
      { nombre: 'titulo', etiqueta: 'Problema', requerido: true, ancho: 'completo', valor: p.titulo },
      { nombre: 'descripcion', etiqueta: 'Por qué se investiga', tipo: 'textarea', requerido: true, ancho: 'completo', valor: p.descripcion },
      { nombre: 'criterio', etiqueta: 'Criterio', tipo: 'select', requerido: true, opciones: Object.entries(CRITERIO).map(([v, l]) => ({ v, l })), valor: p.criterio || 'repetitiva' },
      { nombre: 'prioridad', etiqueta: 'Prioridad', tipo: 'select', requerido: true, opciones: ['Crítica', 'Alta', 'Media', 'Baja'].map((x) => ({ v: x, l: x })), valor: p.prioridad || 'Media' },
      { nombre: 'investigador_id', etiqueta: 'Investigador', tipo: 'select', ancho: 'completo', vacio: 'Asignar después', opciones: tecnicos.map((t) => ({ v: t.usuario_id, l: `${t.nombre}${t.usuario_id === p.investigador_id ? ' · atendió la mayoría' : ''}` })), valor: p.investigador_id || '' },
    ],
    despues: html`<fieldset class="incs-sel"><legend>Incidencias a investigar</legend>${p.incidencias.map((i) => html`<label class="check"><input type="checkbox" name="inc" value="${i.id}" checked> <span><strong class="folio">${i.folio}</strong> ${i.descripcion ? html`<span class="peq">${i.descripcion}</span>` : ''}</span></label>`)}</fieldset>`,
    textoEnviar: 'Mandar a investigar',
    enviar: (datos, form) => {
      const incidencia_ids = [...form.querySelectorAll('input[name=inc]:checked')].map((x) => x.value);
      return api.post('/api/problemas', { ...datos, inc: undefined, incidencia_ids, servicio_id: p.servicio_id, tipo_equipo_id: p.tipo_equipo_id });
    },
  });
  if (r && r !== true) { aviso(`Problema ${r.problema.folio} registrado.`); navegar(`#/problemas/${r.problema.id}`); }
}

// --------------------------------------------------------------- Detalle de problema
registrar('/problemas/:id', {
  titulo: 'Problema', roles: TALLER,
  async render({ params, pintar }) {
    const inicial = await api.get(`/api/problemas/${params.id}`);
    dibujar(inicial, false);
    function dibujar(d, conservar = true) {
      document.title = `${d.problema.folio} · Incidencias TecNM`;
      const w = pintar(vistaProblema(d), { conservarScroll: conservar });
      if (w) enlazar(w, manejadoresProblema(d, dibujar));
    }
  },
});

function vistaProblema(d) {
  const { problema: p, acciones: a } = d;
  const idx = PASOS.indexOf(p.estado);
  return html`
    <div class="cab-pagina"><div>
      <p class="peq"><a href="#/problemas">Gestión de problemas</a></p>
      <h1><span class="folio-tag">${p.folio}</span> ${problemaBadge(p.estado)}</h1>
      <p class="titulo-sec">${p.titulo}</p></div></div>
    <div class="tarjeta">
      <ol class="pasos ${p.estado === 'Descartado' ? 'cancelada' : ''}" aria-label="Avance del problema">
        ${PASOS.map((s, n) => html`<li class="${p.estado !== 'Descartado' && n < idx ? 'hecho' : ''} ${n === idx ? 'actual' : ''}" ${n === idx ? crudo('aria-current="step"') : ''}>${s}</li>`)}</ol>
      ${p.estado === 'Descartado' ? html`<p class="peq" style="margin:10px 0 0">Descartado: ${p.motivo_cierre}</p>` : ''}
    </div>
    <div class="detalle-grid">
      <div class="pila">
        ${investigacion(d)}
        <section class="tarjeta" aria-labelledby="h-incs">
          <div class="tarjeta-cab"><h2 id="h-incs">Incidencias vinculadas (${d.incidencias.length})</h2>${a.editar_incidencias ? html`<button class="btn btn-sec btn-s" data-accion="agregar-inc">Agregar incidencia</button>` : ''}</div>
          <p class="peq">Revisa el diagnóstico y la solución que dio cada técnico: son la evidencia para encontrar la causa raíz.</p>
          <ul class="evidencias">${d.incidencias.map((i) => html`<li>
            <div class="ev-cab"><span><a class="folio" href="#/incidencias/${i.id}">${i.folio}</a> ${estadoBadge(i.estado)}${i.veces_reabierta ? html` <span class="etiqueta etq-retraso">Reabierta ${i.veces_reabierta}</span>` : ''}</span>
              ${a.editar_incidencias && d.incidencias.length > 1 ? html`<button class="btn-enlace peq" data-accion="quitar-inc" data-id="${i.id}">Quitar</button>` : ''}</div>
            <span class="sub">${i.codigo_inventario} · ${i.marca_nombre} ${i.equipo_modelo} · ${i.ubicacion_nombre || 'Sin ubicación'} · ${fecha(i.fecha_envio)} · ${i.tecnico_nombre || 'sin técnico'}</span>
            <p class="ev-desc">${i.descripcion}</p>
            ${i.diagnostico || i.solucion ? html`<dl class="ev-dl">${i.diagnostico ? html`<div><dt>Diagnóstico</dt><dd>${i.diagnostico}</dd></div>` : ''}${i.solucion ? html`<div><dt>Solución aplicada</dt><dd>${i.solucion}</dd></div>` : ''}</dl>` : ''}
          </li>`)}</ul>
        </section>
      </div>
      <div class="pila">
        ${panelAccionesProblema(d)}
        <section class="tarjeta"><h2>Datos</h2><dl class="datos">
          <div><dt>Criterio</dt><dd>${criterioBadge(p.criterio)}</dd></div>
          <div><dt>Prioridad</dt><dd>${prioBadge(p.prioridad)}</dd></div>
          <div><dt>Investigador</dt><dd>${p.investigador_nombre || 'Sin asignar'}</dd></div>
          <div><dt>Registró</dt><dd>${p.creado_por_nombre || '—'}</dd></div>
          <div><dt>Servicio</dt><dd>${p.servicio_nombre || '—'}</dd></div>
          <div><dt>Tipo de equipo</dt><dd>${p.tipo_nombre || '—'}</dd></div>
          <div><dt>Registrado</dt><dd>${fechaHora(p.fecha_registro)}</dd></div>
          <div><dt>Propuesta</dt><dd>${fechaHora(p.fecha_propuesta)}</dd></div>
          <div class="ancho"><dt>Por qué se investiga</dt><dd><p class="texto-largo">${p.descripcion}</p></dd></div>
        </dl></section>
        <section class="tarjeta"><h2>Historial</h2>
          <ol class="linea">${[...d.historial].reverse().map((h) => html`<li><strong>${h.estado_anterior === h.estado_nuevo ? h.estado_nuevo : `${h.estado_anterior} → ${h.estado_nuevo}`}</strong><span class="cuando">${fechaHora(h.fecha)} · ${h.usuario_nombre}</span>${h.nota ? html`<span>${h.nota}</span>` : ''}</li>`)}</ol>
        </section>
      </div>
    </div>`;
}

function investigacion(d) {
  const { problema: p, acciones: a } = d;
  if (a.investigar) {
    return html`<section class="tarjeta destacada" aria-labelledby="h-inv"><h2 id="h-inv">Investigación</h2>
      <p class="peq">Documenta lo que encontraste. Al enviarlo, el jefe de taller lo revisa y lo publica como error conocido.</p>
      <form data-envio="guardar" class="formulario" novalidate>
        <div class="campo"><label for="error_titulo">Error conocido <span class="req">*</span></label><input id="error_titulo" name="error_titulo" value="${p.error_titulo}" placeholder="Cómo se manifiesta la falla. Ej. «Proyector se apaga solo a los pocos minutos»"></div>
        <div class="campo"><label for="sintomas">Síntomas para reconocerlo</label><textarea id="sintomas" name="sintomas" rows="2" placeholder="Palabras que usan los usuarios al reportarlo; ayudan a encontrar coincidencias.">${p.sintomas}</textarea></div>
        <div class="campo"><label for="causa_raiz">Causa raíz <span class="req">*</span></label><textarea id="causa_raiz" name="causa_raiz" rows="3" placeholder="El origen de fondo, no el síntoma.">${p.causa_raiz}</textarea></div>
        <div class="campo"><label for="solucion">Solución <span class="req">*</span></label><textarea id="solucion" name="solucion" rows="3" placeholder="Pasos para resolverlo y, si aplica, cómo prevenirlo.">${p.solucion}</textarea></div>
        <p class="form-error" role="alert"></p>
        <div class="acciones"><button class="btn btn-sec" type="submit">Guardar avance</button><button class="btn" type="button" data-accion="enviar">Enviar a revisión</button></div>
      </form></section>`;
  }
  if (d.error_conocido) {
    return html`<section class="tarjeta destacada"><div class="tarjeta-cab"><h2>Publicado como <a class="folio" href="#/conocimiento/${d.error_conocido.id}">${d.error_conocido.clave}</a></h2></div>${triada(d.error_conocido)}</section>`;
  }
  if (p.error_titulo || p.causa_raiz) {
    return html`<section class="tarjeta ${p.estado === 'Por revisar' ? 'destacada' : ''}"><h2>${p.estado === 'Por revisar' ? 'Propuesta del investigador' : 'Avance de la investigación'}</h2>${triada({ titulo: p.error_titulo || '—', sintomas: p.sintomas, causa_raiz: p.causa_raiz, solucion: p.solucion })}</section>`;
  }
  return html`<section class="tarjeta"><h2>Investigación</h2>${vacio(p.investigador_nombre ? `${p.investigador_nombre} aún no registra avances` : 'Asigna un investigador para empezar', 'La causa raíz y la solución aparecerán aquí.')}</section>`;
}

function panelAccionesProblema(d) {
  const { problema: p, acciones: a } = d;
  const b = [];
  if (a.asignar_investigador) b.push(html`<button class="btn ${p.investigador_id ? 'btn-sec' : ''}" data-accion="investigador">${p.investigador_id ? 'Cambiar investigador' : 'Asignar investigador'}</button>`);
  if (a.aprobar) b.push(html`<button class="btn btn-ok" data-accion="aprobar">Aprobar y publicar error conocido</button>`);
  if (a.devolver) b.push(html`<button class="btn btn-sec" data-accion="devolver">Devolver al investigador</button>`);
  if (a.descartar) b.push(html`<button class="btn btn-sec" data-accion="descartar">Descartar problema</button>`);
  const espera = { Registrado: 'Falta asignar un investigador.', 'En investigación': a.investigar ? 'Registra la causa raíz y la solución en el formulario y envíalas a revisión.' : `${p.investigador_nombre} está buscando la causa raíz.`, 'Por revisar': 'La propuesta espera la aprobación del jefe de taller.', 'Error conocido': 'Problema resuelto y documentado.', Descartado: 'Problema descartado.' }[p.estado];
  return html`<section class="tarjeta"><h2>Acciones</h2><p class="peq">${espera}</p>
    ${b.length ? html`<div class="acciones apiladas">${b}</div>` : ''}
    ${d.investigador_sugerido && !p.investigador_id ? html`<div class="sugerencia" style="margin:12px 0 0">Sugerencia: <strong>${d.investigador_sugerido.nombre}</strong> atendió ${d.investigador_sugerido.atendidas} de estas incidencias.</div>` : ''}
  </section>`;
}

function manejadoresProblema(d, dibujar) {
  const { problema: p } = d;
  const id = p.id;
  const post = (ruta, cuerpo = {}) => api.post(`/api/problemas/${id}/${ruta}`, cuerpo);
  const modal = async (opciones, mensaje) => {
    const r = await formModal(opciones);
    if (r && r !== true) { aviso(mensaje); dibujar(r); }
  };
  return {
    investigador: async () => {
      const tecnicos = (await catalogo('tecnicos')).filter((t) => t.activo && t.usuario_activo && t.usuario_id !== p.investigador_id);
      const sug = d.investigador_sugerido?.usuario_id;
      modal({
        titulo: p.investigador_id ? 'Cambiar investigador' : 'Asignar investigador',
        campos: [
          { nombre: 'investigador_id', etiqueta: 'Técnico investigador', tipo: 'select', requerido: true, ancho: 'completo', valor: sug, opciones: tecnicos.map((t) => ({ v: t.usuario_id, l: `${t.nombre}${t.usuario_id === sug ? ' · atendió más incidencias' : ''}` })) },
          { nombre: 'nota', etiqueta: 'Indicaciones (opcional)', tipo: 'textarea', ancho: 'completo' },
        ],
        textoEnviar: 'Asignar', enviar: (x) => post('investigador', x),
      }, 'Investigador asignado.');
    },
    guardar: async (f) => {
      const boton = f.querySelector('[type=submit]');
      boton.disabled = true;
      try { dibujar(await api.put(`/api/problemas/${id}/investigacion`, leerFormulario(f))); aviso('Avance guardado.'); }
      catch (e) { boton.disabled = false; marcarErrores(f, e); }
    },
    enviar: async (b) => {
      const f = b.closest('form');
      if (!(await confirmar({ titulo: 'Enviar a revisión', mensaje: 'El jefe de taller revisará la causa raíz y la solución. Mientras tanto no podrás editarlas.', textoConfirmar: 'Enviar a revisión' }))) return;
      try { dibujar(await post('enviar', leerFormulario(f))); aviso('Propuesta enviada a revisión.'); } catch (e) { marcarErrores(f, e); }
    },
    aprobar: () => modal({
      titulo: 'Aprobar y publicar error conocido', ancho: 'ancho',
      antes: html`<p class="peq">Puedes ajustar la redacción antes de publicarlo. Las incidencias del problema quedarán vinculadas al nuevo error conocido.</p>`,
      campos: [
        { nombre: 'error_titulo', etiqueta: 'Error conocido', requerido: true, ancho: 'completo', valor: p.error_titulo },
        { nombre: 'sintomas', etiqueta: 'Síntomas', tipo: 'textarea', filas: 2, ancho: 'completo', valor: p.sintomas },
        { nombre: 'causa_raiz', etiqueta: 'Causa raíz', tipo: 'textarea', requerido: true, ancho: 'completo', valor: p.causa_raiz },
        { nombre: 'solucion', etiqueta: 'Solución', tipo: 'textarea', requerido: true, ancho: 'completo', valor: p.solucion },
      ],
      textoEnviar: 'Publicar error conocido', enviar: (x) => post('aprobar', x),
    }, 'Publicado en la base de conocimiento.'),
    devolver: () => modal({ titulo: 'Devolver al investigador', campos: [{ nombre: 'motivo', etiqueta: '¿Qué falta o qué hay que corregir?', tipo: 'textarea', requerido: true, ancho: 'completo' }], textoEnviar: 'Devolver', enviar: (x) => post('devolver', x) }, 'Devuelto al investigador.'),
    descartar: () => modal({ titulo: 'Descartar problema', campos: [{ nombre: 'motivo', etiqueta: 'Motivo', tipo: 'textarea', requerido: true, ancho: 'completo' }], textoEnviar: 'Descartar', peligro: true, enviar: (x) => post('descartar', x) }, 'Problema descartado.'),
    'agregar-inc': () => modal({ titulo: 'Agregar incidencia', campos: [{ nombre: 'folio', etiqueta: 'Folio de la incidencia', requerido: true, ancho: 'completo', placeholder: 'INC-2026-000012' }], textoEnviar: 'Agregar', enviar: (x) => post('incidencias', x) }, 'Incidencia agregada.'),
    'quitar-inc': async (b) => {
      if (!(await confirmar({ titulo: 'Quitar incidencia', mensaje: 'La incidencia dejará de formar parte de esta investigación.', textoConfirmar: 'Quitar' }))) return;
      try { dibujar(await api.del(`/api/problemas/${id}/incidencias/${b.dataset.id}`)); aviso('Incidencia quitada.'); } catch (e) { aviso(mensajeError(e), 'error'); }
    },
  };
}

// ------------------------------------------------------------ Base de conocimiento
registrar('/conocimiento', {
  titulo: 'Base de conocimiento', roles: TALLER,
  async render({ query, pintar }) {
    const gestion = esGestion();
    const [lista, servicios] = await Promise.all([api.get('/api/conocimiento', { q: query.q, servicio_id: query.servicio_id }), catalogo('servicios')]);
    const w = pintar(html`
      <div class="cab-pagina"><div><h1>Base de conocimiento</h1>
        <p>Errores conocidos que el taller ya investigó: cómo se reconocen, su causa raíz y la solución probada. Se consultan al comparar cada incidencia nueva.</p></div>
        <div class="acciones"><a class="btn btn-sec" href="#/problemas">${gestion ? 'Gestión de problemas' : 'Mis investigaciones'}</a>${gestion ? html`<button class="btn" data-accion="nuevo">Nuevo error conocido</button>` : ''}</div></div>
      <form class="filtros" data-envio="buscar" role="search">
        <div class="campo campo-busca"><label for="q">Buscar</label><input id="q" name="q" value="${query.q || ''}" placeholder="Síntoma, causa o solución. Ej. «se apaga», «rayas», «red»"></div>
        <div class="campo"><label for="servicio_id">Servicio</label><select id="servicio_id" name="servicio_id"><option value="">Todos</option>${servicios.map((s) => html`<option value="${s.id}" ${query.servicio_id === s.id ? 'selected' : ''}>${s.nombre}</option>`)}</select></div>
        <button class="btn" type="submit">Buscar</button>${query.q || query.servicio_id ? html`<a class="btn btn-sec" href="#/conocimiento">Limpiar</a>` : ''}
      </form>
      ${lista.length ? html`<div class="kb-lista">${lista.map((e) => html`<article class="kb">
        <header><a class="folio-tag" href="#/conocimiento/${e.id}">${e.clave}</a><h2><a href="#/conocimiento/${e.id}">${e.titulo}</a></h2></header>
        ${triada({ ...e, titulo: null }, { compacta: true })}
        <footer class="peq">${e.servicio_nombre || 'Cualquier servicio'}${e.tipo_nombre ? ` · ${e.tipo_nombre}` : ''} · ${e.incidencias_vinculadas} incidencia(s) · ${e.tecnicos_con_experiencia} técnico(s) con experiencia · ${e.problema_folio ? `investigado en ${e.problema_folio}` : 'captura directa'}</footer>
      </article>`)}</div>` : vacio(query.q ? 'Ningún error conocido coincide con la búsqueda' : 'Aún no hay errores conocidos', query.q ? 'Prueba con otras palabras o con el síntoma que reporta el usuario.' : 'Se agregan al aprobar la investigación de un problema.')}`);
    if (!w) return;
    enlazar(w, {
      buscar: (f) => navegar(enlace('/conocimiento', leerFormulario(f))),
      nuevo: () => editarError(null),
    });
  },
});

registrar('/conocimiento/:id', {
  titulo: 'Error conocido', roles: TALLER,
  async render({ params, pintar }) {
    const e = await api.get(`/api/conocimiento/${params.id}`);
    document.title = `${e.clave} · Incidencias TecNM`;
    const w = pintar(html`
      <div class="cab-pagina"><div><p class="peq"><a href="#/conocimiento">Base de conocimiento</a></p>
        <h1><span class="folio-tag">${e.clave}</span> ${e.activo ? '' : html`<span class="badge b-cancelada">Inactivo</span>`}</h1>
        <p class="titulo-sec">${e.titulo}</p></div>
        ${esGestion() ? html`<button class="btn btn-sec" data-accion="editar">Editar</button>` : ''}</div>
      <section class="tarjeta destacada">${triada(e)}
        <p class="peq" style="margin:14px 0 0">${e.servicio_nombre || 'Cualquier servicio'}${e.tipo_nombre ? ` · ${e.tipo_nombre}` : ''} · Registrado por ${e.creado_por_nombre} el ${fecha(e.created_at)}${e.problema ? html` · Origen: <a href="#/problemas/${e.problema.id}">${e.problema.folio}</a> (investigó ${e.problema.investigador_nombre || '—'})` : ''}</p></section>
      <div class="cols-2">
        <section class="tarjeta"><h2>Técnicos con experiencia</h2><p class="peq">Quienes ya resolvieron este error, del menor al mayor tiempo de atención: al asignar incidencias que coinciden se sugiere al más rápido.</p>
          ${tabla([
            { t: 'Técnico', f: (t) => html`${t.nombre}${t.investigo ? html`<span class="sub">Investigó la causa raíz</span>` : ''}` },
            { t: 'Resueltas', clase: 'num', f: (t) => t.resueltas },
            { t: 'Tiempo prom.', clase: 'num', f: (t) => html`${duracion(t.tiempo_promedio_min)}${t.mas_rapido ? html`<span class="sub">Más rápido</span>` : ''}` },
            { t: 'Mejor', clase: 'num', f: (t) => duracion(t.tiempo_mejor_min) },
            { t: 'Calificación', f: (t) => (t.calificacion ? html`${estrellas(Math.round(t.calificacion))} <span class="peq">${num(t.calificacion)}</span>` : '—') },
            { t: 'Disponible', f: (t) => (t.disponible ? 'Sí' : 'No') },
          ], e.tecnicos, { vacioTexto: 'Nadie lo ha resuelto todavía.', clase: 'compacta' })}</section>
        <section class="tarjeta"><h2>Incidencias vinculadas (${e.incidencias.length})</h2>
          ${e.incidencias.length ? html`<ul class="lista-simple">${e.incidencias.map((i) => html`<li><span><a class="folio" href="#/incidencias/${i.id}">${i.folio}</a><span class="sub">${i.codigo_inventario} · ${i.ubicacion_nombre || 'Sin ubicación'} · ${i.tecnico_nombre || 'sin técnico'} · ${hace(i.fecha_envio)}</span></span>${estadoBadge(i.estado)}</li>`)}</ul>` : vacio('Sin incidencias vinculadas')}</section>
      </div>`);
    if (w) enlazar(w, { editar: () => editarError(e) });
  },
});

async function editarError(e) {
  const [servicios, tipos] = await Promise.all([catalogo('servicios'), catalogo('tipos')]);
  const r = await formModal({
    titulo: e ? `Editar ${e.clave}` : 'Nuevo error conocido', ancho: 'ancho', valores: e ?? { activo: true },
    antes: e ? '' : html`<p class="peq">Úsalo para documentar algo ya resuelto. Lo habitual es que nazca de la investigación de un problema.</p>`,
    campos: [
      { nombre: 'titulo', etiqueta: 'Error conocido', requerido: true, ancho: 'completo', placeholder: 'Cómo se manifiesta la falla' },
      { nombre: 'sintomas', etiqueta: 'Síntomas para reconocerlo', tipo: 'textarea', filas: 2, ancho: 'completo' },
      { nombre: 'causa_raiz', etiqueta: 'Causa raíz', tipo: 'textarea', requerido: true, ancho: 'completo' },
      { nombre: 'solucion', etiqueta: 'Solución', tipo: 'textarea', requerido: true, ancho: 'completo' },
      { nombre: 'servicio_id', etiqueta: 'Servicio', tipo: 'select', vacio: 'Cualquiera', opciones: servicios.map((s) => ({ v: s.id, l: s.nombre })) },
      { nombre: 'tipo_equipo_id', etiqueta: 'Tipo de equipo', tipo: 'select', vacio: 'Cualquiera', opciones: tipos.map((t) => ({ v: t.id, l: t.nombre })) },
      { nombre: 'activo', etiqueta: 'Activo (se usa al comparar incidencias)', tipo: 'checkbox', ancho: 'completo' },
    ],
    textoEnviar: e ? 'Guardar cambios' : 'Publicar error conocido',
    enviar: (x) => (e ? api.put(`/api/conocimiento/${e.id}`, x) : api.post('/api/conocimiento', x)),
  });
  if (r && r !== true) { aviso(e ? 'Cambios guardados.' : `Publicado como ${r.clave}.`); navegar(`#/conocimiento/${r.id}`); }
}
