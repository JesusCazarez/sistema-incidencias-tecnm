import { api } from '../api.js';
import { registrar, navegar, enlace } from '../router.js';
import { html, estadoBadge, prioBadge, estrellas, fecha, fechaHora, hace, dinero, enlazar, formModal, confirmar, aviso, mensajeError, leerFormulario, marcarErrores, tabla, vacio, alerta, crudo, equipoBadge, duracion } from '../ui.js';
import { invalidar, NOMBRE_ROL } from '../state.js';
import { triada, abrirNuevoProblema, problemaBadge } from './problemas.js';

const PASOS = ['Enviada', 'Asignada', 'En proceso', 'Terminada', 'Liberada', 'Calificada'];
const ESPERANDO = {
  Enviada: 'Esperando que el jefe de taller asigne un técnico.',
  Asignada: 'Esperando que el técnico acuerde la hora con el responsable y comience.',
  'En proceso': 'El técnico está trabajando en la solución.',
  Terminada: 'Esperando que el responsable o el solicitante libere la incidencia.',
  Liberada: 'Esperando que el solicitante califique la atención.',
  Calificada: 'Incidencia cerrada.',
  Cancelada: 'Incidencia cancelada.',
};
const ESTADO_CONTACTO = { propuesta: 'b-asignada', confirmada: 'b-liberada', reprogramada: 'b-proceso', rechazada: 'b-cancelada', realizada: 'b-calificada' };

registrar('/incidencias/:id', {
  titulo: 'Detalle de incidencia',
  async render({ params, user, pintar }) {
    const inicial = await api.get(`/api/incidencias/${params.id}`);
    document.title = `${inicial.incidencia.folio} · Incidencias TecNM`;
    dibujar(inicial, false);

    function dibujar(d, conservar = true) {
      const w = pintar(vista(d, user), { conservarScroll: conservar });
      if (!w) return;
      enlazar(w, manejadores(d, user, dibujar, params.id));
      window.dispatchEvent(new CustomEvent('ruta', { detail: { path: location.hash } }));
    }
  },
});

// ---------------------------------------------------------------------------- Vista
function vista(d, user) {
  const { incidencia: i, equipo: e, acciones: a } = d;
  const idx = PASOS.indexOf(i.estado);
  const soyTec = user.id === i.tecnico_id;
  return html`
    <div class="cab-pagina">
      <div>
        <p class="peq"><a href="#/incidencias">Incidencias</a></p>
        <h1><span class="folio-tag">${i.folio}</span> ${estadoBadge(i.estado)}</h1>
        <p>${i.servicio_nombre} · ${prioBadge(i.prioridad)}${i.veces_reabierta ? html` · <span class="peq">Reabierta ${i.veces_reabierta} vez/veces</span>` : ''}</p>
      </div>
    </div>
    <div class="tarjeta">
      <ol class="pasos ${i.estado === 'Cancelada' ? 'cancelada' : ''}" aria-label="Avance de la incidencia">
        ${PASOS.map((p, n) => html`<li class="${i.estado !== 'Cancelada' && n < idx ? 'hecho' : ''} ${n === idx ? 'actual' : ''}" ${n === idx ? crudo('aria-current="step"') : ''}>${p}</li>`)}
      </ol>
      <p class="peq" style="margin:10px 0 0">${ESPERANDO[i.estado]}${i.estado === 'Cancelada' && i.motivo_cancelacion ? ` Motivo: ${i.motivo_cancelacion}` : ''}</p>
    </div>
    <div class="detalle-grid">
      <div style="display:grid;gap:18px">
        <section class="tarjeta" aria-labelledby="h-datos">
          <h2 id="h-datos">Datos de la incidencia</h2>
          <dl class="datos">
            <div class="ancho"><dt>Equipo (CI)</dt><dd><a href="#/equipos/${e.id}"><strong>${e.codigo_inventario}</strong> · ${e.marca_nombre} ${e.modelo}</a> ${equipoBadge(e.estado)}<span class="sub">${e.tipo_nombre} · Serie ${e.serie} · ${e.ubicacion_nombre ? `${e.ubicacion_nombre} (${e.ubicacion_edificio})` : 'Sin ubicación'}</span></dd></div>
            <div><dt>Solicitante</dt><dd>${i.solicitante_nombre}<span class="sub">${i.departamento_nombre || 'Sin departamento'}</span></dd></div>
            <div><dt>Responsable del equipo</dt><dd>${i.responsable_nombre || 'Sin responsable'}</dd></div>
            <div><dt>Técnico asignado</dt><dd>${i.tecnico_nombre || 'Sin asignar'}</dd></div>
            <div><dt>Tiempo estimado del servicio</dt><dd>${i.tiempo_estimado_min} min</dd></div>
            <div><dt>Enviada</dt><dd>${fechaHora(i.fecha_envio)}</dd></div>
            <div><dt>Asignada</dt><dd>${fechaHora(i.fecha_asignacion)}</dd></div>
            <div><dt>Inicio de atención</dt><dd>${fechaHora(i.fecha_inicio)}</dd></div>
            <div><dt>Terminada</dt><dd>${fechaHora(i.fecha_terminada)}</dd></div>
            <div><dt>Liberada</dt><dd>${fechaHora(i.fecha_liberada)}</dd></div>
            <div><dt>Calificación</dt><dd>${i.calificacion ? html`${estrellas(i.calificacion)}${i.comentario_calificacion ? html`<span class="sub">“${i.comentario_calificacion}”</span>` : ''}` : '—'}</dd></div>
            <div class="ancho"><dt>Descripción del problema</dt><dd><p class="texto-largo">${i.descripcion}</p></dd></div>
            ${d.problemas?.length ? html`<div class="ancho"><dt>Gestión de problemas</dt><dd>${d.problemas.map((p) => html`<a href="#/problemas/${p.id}" class="vinculo-prob"><strong>${p.folio}</strong> ${p.titulo} ${problemaBadge(p.estado)}</a>`)}</dd></div>` : ''}
          </dl>
        </section>
        ${panelConocimiento(d)}
        ${atencion(d, soyTec)}
        ${refacciones(d)}
        ${comentarios(d)}
      </div>
      <div style="display:grid;gap:18px">
        ${panelAcciones(d)}
        ${panelContacto(d, user)}
        ${panelAsignaciones(d)}
        <section class="tarjeta" aria-labelledby="h-hist"><h2 id="h-hist">Historial</h2>
          <ol class="linea">${[...d.historial].reverse().map((h) => html`<li><strong>${h.estado_anterior === h.estado_nuevo ? h.estado_nuevo : `${h.estado_anterior} → ${h.estado_nuevo}`}</strong><span class="cuando">${fechaHora(h.fecha)} · ${h.usuario_nombre}</span>${h.nota ? html`<span>${h.nota}</span>` : ''}</li>`)}</ol>
        </section>
      </div>
    </div>`;
}

function atencion(d, soyTec) {
  const { incidencia: i, acciones: a } = d;
  if (a.trabajar) {
    return html`<section class="tarjeta" aria-labelledby="h-at"><h2 id="h-at">Atención técnica</h2>
      <form data-envio="avance" class="formulario" novalidate>
        <div class="campo"><label for="diagnostico">Diagnóstico</label><textarea id="diagnostico" name="diagnostico" rows="3" placeholder="¿Qué falla encontraste y cuál es su causa?">${i.diagnostico}</textarea></div>
        <div class="campo"><label for="solucion">Solución realizada</label><textarea id="solucion" name="solucion" rows="3" placeholder="¿Qué hiciste para resolverlo?">${i.solucion}</textarea></div>
        <p class="form-error" role="alert"></p>
        <div class="acciones"><button class="btn btn-sec" type="submit">Guardar avance</button>${d.error_conocido ? html`<button class="btn btn-sec" type="button" data-accion="usar-solucion">Usar la solución de ${d.error_conocido.clave}</button>` : ''}${a.terminar ? html`<button class="btn" type="button" data-accion="terminar">Terminar incidencia</button>` : ''}</div>
      </form></section>`;
  }
  if (!i.diagnostico && !i.solucion) return '';
  return html`<section class="tarjeta"><h2>Atención técnica</h2><dl class="datos"><div class="ancho"><dt>Diagnóstico</dt><dd><p class="texto-largo">${i.diagnostico || '—'}</p></dd></div><div class="ancho"><dt>Solución realizada</dt><dd><p class="texto-largo">${i.solucion || '—'}</p></dd></div></dl></section>`;
}

function refacciones(d) {
  const { refacciones: r, acciones: a } = d;
  if (!r.length && !a.trabajar) return '';
  const total = r.reduce((s, x) => s + x.cantidad * x.costo_unitario, 0);
  return html`<section class="tarjeta" aria-labelledby="h-ref"><div class="tarjeta-cab"><h2 id="h-ref">Refacciones utilizadas</h2>${a.trabajar ? html`<button class="btn btn-sec btn-s" data-accion="agregar-ref">Agregar refacción</button>` : ''}</div>
    ${r.length ? html`${tabla([
      { t: 'Refacción', f: (x) => html`${x.nombre}<span class="sub">${x.codigo}</span>` },
      { t: 'Cantidad', clase: 'num', f: (x) => `${x.cantidad} ${x.unidad}` },
      { t: 'Costo unit.', clase: 'num', f: (x) => dinero(x.costo_unitario) },
      { t: 'Subtotal', clase: 'num', f: (x) => dinero(x.cantidad * x.costo_unitario) },
      { t: '', clase: 'acc', f: (x) => (a.trabajar ? html`<button class="btn btn-sec btn-s" data-accion="quitar-ref" data-id="${x.id}">Quitar</button>` : '') },
    ], r, { clase: 'compacta' })}<p class="pie-tabla"><span>Costo de refacciones</span><strong>${dinero(total)}</strong></p>` : vacio('Sin refacciones registradas', 'Si usas alguna pieza, agrégala para descontarla del inventario.')}
  </section>`;
}

function comentarios(d) {
  const { comentarios: c, acciones: a } = d;
  return html`<section class="tarjeta" aria-labelledby="h-com"><h2 id="h-com">Comentarios</h2>
    ${c.length ? c.map((x) => html`<div class="comentario"><strong>${x.usuario_nombre}</strong> <span class="peq">${fechaHora(x.fecha)}</span><p class="texto-largo" style="margin-top:4px;background:none;padding:0">${x.texto}</p></div>`) : html`<p class="peq">Aún no hay comentarios.</p>`}
    ${a.comentar ? html`<form data-envio="comentar" class="formulario" style="margin-top:12px" novalidate>
      <div class="campo"><label for="texto">Agregar comentario</label><textarea id="texto" name="texto" rows="2" required></textarea></div>
      <p class="form-error" role="alert"></p><button class="btn btn-sec" type="submit">Publicar comentario</button></form>` : ''}
  </section>`;
}

// ---------------------------------------------- Base de conocimiento (paso "Comparar")
function panelConocimiento(d) {
  const { incidencia: i, acciones: a, error_conocido: ec } = d;
  if (!a.comparar && !ec) return '';
  if (ec) {
    return html`<section class="tarjeta destacada" aria-labelledby="h-kb">
      <div class="tarjeta-cab"><h2 id="h-kb">Coincide con <a class="folio" href="#/conocimiento/${ec.id}">${ec.clave}</a></h2>
        ${a.comparar ? html`<button class="btn-enlace peq" data-accion="sin-ec">No corresponde</button>` : ''}</div>
      <p class="peq">Este error ya fue investigado. Sigue la solución documentada.</p>
      ${triada(ec)}</section>`;
  }
  const c = d.coincidencias || [];
  return html`<section class="tarjeta destacada" aria-labelledby="h-kb">
    <div class="tarjeta-cab"><h2 id="h-kb">Comparar con la base de conocimiento</h2><button class="btn btn-sec btn-s" data-accion="otro-ec">Buscar otro error conocido</button></div>
    <p class="peq">${i.fecha_comparacion ? `Se comparó ${hace(i.fecha_comparacion)} y no coincidió con ningún error conocido. Puedes volver a revisar.` : 'Compara el reporte con los errores ya investigados. Si uno coincide, selecciónalo: el técnico verá su causa raíz y solución, y se sugerirá a quien ya lo resolvió.'}</p>
    ${c.length ? html`<ul class="coincidencias">${c.map((x) => html`<li>
      <div class="coin-cab"><span class="nivel n-${x.nivel.toLowerCase()}" title="Puntaje ${x.puntaje} de 100">${x.nivel}</span>
        <span><strong class="folio">${x.clave}</strong> ${x.titulo}<span class="sub">${x.motivos.join(' · ')} · ${x.incidencias_vinculadas} incidencia(s) previas</span></span>
        <button class="btn btn-s" data-accion="elegir-ec" data-id="${x.id}">Seleccionar</button></div>
      <details><summary>Ver causa raíz y solución</summary>${triada({ ...x, titulo: null }, { compacta: true })}</details></li>`)}</ul>`
      : html`<p class="vacio-txt">No hay errores conocidos parecidos a este reporte.</p>`}
    ${!i.fecha_comparacion ? html`<div class="acciones" style="margin-top:10px"><button class="btn btn-sec btn-s" data-accion="sin-ec">Ninguno coincide</button></div>` : ''}
  </section>`;
}

/** Proceso de gestión de incidentes que sigue el jefe de taller antes de asignar. */
function procesoIncidente(i) {
  const pasos = [
    ['Registro', true, `Enviada ${hace(i.fecha_envio)}`],
    ['Clasificación', true, `${i.servicio_nombre} (${i.servicio_categoria})`],
    ['Priorización', true, `Prioridad ${i.prioridad}`],
    ['Comparación', Boolean(i.fecha_comparacion), i.error_conocido_clave ? `Coincide con ${i.error_conocido_clave}` : i.fecha_comparacion ? 'Sin coincidencias' : 'Pendiente: compara con la base de conocimiento'],
    ['Asignación', false, 'Elige al técnico'],
  ];
  return html`<ol class="proceso" aria-label="Proceso de la incidencia">${pasos.map(([t, ok, det]) => html`<li class="${ok ? 'hecho' : ''}"><strong>${t}</strong><span>${det}</span></li>`)}</ol>`;
}

function panelAcciones(d) {
  const { incidencia: i, acciones: a } = d;
  const botones = [];
  if (a.asignar) botones.push(html`<button class="btn" data-accion="asignar">Asignar técnico</button>`);
  if (a.reasignar) botones.push(html`<button class="btn btn-sec" data-accion="asignar">Reasignar técnico</button>`);
  if (a.iniciar) botones.push(html`<button class="btn" data-accion="iniciar" ${a.iniciar_bloqueado ? crudo('aria-disabled="true"') : ''}>Iniciar atención</button>`);
  if (a.liberar) botones.push(html`<button class="btn btn-ok" data-accion="liberar">Liberar: el equipo quedó funcionando</button>`);
  if (a.reabrir) botones.push(html`<button class="btn btn-sec" data-accion="reabrir">Reabrir: el problema continúa</button>`);
  if (a.calificar) botones.push(html`<button class="btn" data-accion="calificar">Calificar la atención</button>`);
  if (a.cancelar) botones.push(html`<button class="btn btn-sec" data-accion="cancelar">Cancelar incidencia</button>`);
  if (a.investigar) botones.push(html`<button class="btn btn-sec" data-accion="investigar">Mandar a investigar (gestión de problemas)</button>`);
  return html`<section class="tarjeta" aria-labelledby="h-acc"><h2 id="h-acc">Acciones</h2>
    ${a.asignar ? procesoIncidente(i) : ''}
    ${botones.length ? html`<div class="acciones" style="flex-direction:column;align-items:stretch">${botones}</div>` : html`<p class="peq" style="margin:0">${i.estado === 'En proceso' && a.trabajar ? 'Registra tu avance y termina la incidencia desde el formulario de atención técnica.' : 'No tienes acciones pendientes en esta incidencia.'}</p>`}
    ${a.iniciar && a.iniciar_bloqueado ? html`<p class="peq" style="margin:10px 0 0">${a.iniciar_bloqueado}</p>` : ''}
  </section>`;
}

function panelContacto(d, user) {
  const { incidencia: i, contactos, acciones: a } = d;
  const soyTec = user.id === i.tecnico_id;
  const priv = ['admin', 'jefe_taller'].includes(user.rol);
  const lista = [...contactos].reverse();
  const botonesDe = (c) => {
    if (!a.responder_contacto) return '';
    const b = [];
    if (c.estado === 'propuesta' || (c.estado === 'reprogramada' && (soyTec || priv))) b.push(html`<button class="btn btn-s" data-accion="resp-contacto" data-cid="${c.id}" data-op="confirmar" data-estado="${c.estado}">${c.estado === 'reprogramada' ? 'Aceptar nueva hora' : 'Confirmar hora'}</button>`);
    if (['propuesta', 'reprogramada', 'confirmada'].includes(c.estado)) b.push(html`<button class="btn btn-sec btn-s" data-accion="resp-contacto" data-cid="${c.id}" data-op="reprogramar">Proponer otra hora</button>`);
    if (['propuesta', 'reprogramada', 'confirmada'].includes(c.estado)) b.push(html`<button class="btn btn-sec btn-s" data-accion="resp-contacto" data-cid="${c.id}" data-op="rechazar">${c.estado === 'confirmada' ? 'Cancelar acuerdo' : 'Rechazar'}</button>`);
    return b.length ? html`<div class="acciones">${b}</div>` : '';
  };
  return html`<section class="tarjeta" aria-labelledby="h-con"><div class="tarjeta-cab"><h2 id="h-con">Hora de atención</h2>${a.proponer_contacto ? html`<button class="btn btn-sec btn-s" data-accion="proponer">${contactos.length ? 'Nueva propuesta' : 'Contactar al responsable'}</button>` : ''}</div>
    <p class="peq">El técnico acuerda con el responsable del equipo (${i.responsable_nombre || i.solicitante_nombre}) cuándo atenderlo. No se puede iniciar sin una hora confirmada.</p>
    ${lista.length ? lista.map((c, n) => html`<div class="contacto ${n === 0 && !['rechazada'].includes(c.estado) ? 'vigente' : ''}">
        <div><span class="badge ${ESTADO_CONTACTO[c.estado]}">${c.estado}</span> <strong>${fechaHora(c.hora_atencion_propuesta)}</strong></div>
        <span class="peq">${c.medio} · propuesto por ${c.tecnico_nombre} ${hace(c.fecha_contacto)}</span>
        ${c.notas ? html`<p class="texto-largo peq" style="margin:0">${c.notas}</p>` : ''}
        ${botonesDe(c)}</div>`) : vacio(i.estado === 'Asignada' || i.estado === 'En proceso' ? 'Aún no hay contacto registrado' : 'Se habilita cuando se asigna un técnico')}
  </section>`;
}

function panelAsignaciones(d) {
  if (!d.asignaciones.length) return '';
  const ETQ = { rotacion: 'Rotación', manual: 'Manual', reasignacion: 'Reasignación', experiencia: 'Por experiencia' };
  return html`<section class="tarjeta"><h2>Asignación</h2><ul class="lista-simple">${[...d.asignaciones].reverse().map((x) => html`<li><span><strong>${x.tecnico_nombre}</strong><span class="sub">${ETQ[x.metodo]}${x.orden_rotacion ? ` · turno #${x.orden_rotacion}` : ''} · por ${x.asignado_por_nombre} · ${fechaHora(x.fecha)}${x.motivo ? ` · ${x.motivo}` : ''}</span></span></li>`)}</ul></section>`;
}

// ------------------------------------------------------------------------ Acciones
function manejadores(d, user, dibujar, id) {
  const { incidencia: i } = d;
  const ejecutar = async (llamada, mensaje) => {
    try {
      const nuevo = await llamada();
      aviso(mensaje);
      dibujar(nuevo);
      return nuevo;
    } catch (e) { aviso(mensajeError(e), 'error'); return null; }
  };
  const post = (ruta, cuerpo = {}) => api.post(`/api/incidencias/${id}/${ruta}`, cuerpo);

  const compararCon = (ecId) => ejecutar(() => post('comparar', ecId ? { error_conocido_id: ecId } : {}), ecId ? 'Error conocido seleccionado.' : 'Comparación registrada.');
  return {
    'elegir-ec': (b) => compararCon(b.dataset.id),
    'sin-ec': () => compararCon(null),
    'otro-ec': async () => {
      let lista;
      try { lista = await api.get('/api/conocimiento'); } catch (e) { return aviso(mensajeError(e), 'error'); }
      if (!lista.length) return aviso('La base de conocimiento está vacía.', 'error');
      const r = await formModal({
        titulo: 'Elegir error conocido',
        campos: [{ nombre: 'error_conocido_id', etiqueta: 'Error conocido', tipo: 'select', requerido: true, ancho: 'completo', opciones: lista.map((x) => ({ v: x.id, l: `${x.clave} · ${x.titulo}` })) }],
        textoEnviar: 'Seleccionar', enviar: (datos) => post('comparar', datos),
      });
      if (r && r !== true) { aviso('Error conocido seleccionado.'); dibujar(r); }
    },
    'usar-solucion': (b) => {
      const f = b.closest('form');
      const ec = d.error_conocido;
      if (!f.elements.diagnostico.value.trim()) f.elements.diagnostico.value = `${ec.clave}: ${ec.causa_raiz}`;
      if (!f.elements.solucion.value.trim()) f.elements.solucion.value = ec.solucion;
      aviso('Se copiaron la causa raíz y la solución. Ajústalas a lo que hiciste y guarda.');
    },
    investigar: async () => {
      let abiertos = [];
      try { abiertos = (await api.get('/api/problemas/abiertos')).filter((p) => !(d.problemas || []).some((x) => x.id === p.id)); } catch { /* sin problemas abiertos */ }
      const nuevo = () => abrirNuevoProblema({ titulo: `Investigar: ${i.servicio_nombre} en ${i.codigo_inventario}`, descripcion: `A partir de ${i.folio}: ${i.descripcion}`, criterio: i.veces_reabierta ? 'ambos' : 'repetitiva', prioridad: i.prioridad, servicio_id: i.servicio_id, tipo_equipo_id: i.tipo_id, incidencias: [{ id: i.id, folio: i.folio, descripcion: i.descripcion }] });
      if (!abiertos.length) return nuevo();
      const r = await formModal({
        titulo: 'Mandar a investigar',
        antes: html`<p class="peq">Agrega ${i.folio} a un problema que ya se investiga o registra uno nuevo.</p>`,
        campos: [{ nombre: 'problema_id', etiqueta: 'Problema', tipo: 'select', ancho: 'completo', vacio: 'Registrar un problema nuevo…', opciones: abiertos.map((p) => ({ v: p.id, l: `${p.folio} · ${p.titulo} (${p.estado})` })) }],
        textoEnviar: 'Continuar',
        enviar: async (datos) => (datos.problema_id ? api.post(`/api/problemas/${datos.problema_id}/incidencias`, { incidencia_id: i.id }) : 'nuevo'),
      });
      if (r === 'nuevo') nuevo();
      else if (r && r !== true) { aviso(`Agregada a ${r.problema.folio}.`); navegar(`#/problemas/${r.problema.id}`); }
    },
    asignar: () => abrirAsignar(d, dibujar),
    iniciar: async (b) => {
      if (b.getAttribute('aria-disabled') === 'true') return aviso(d.acciones.iniciar_bloqueado, 'error');
      if (await confirmar({ titulo: 'Iniciar atención', mensaje: 'El equipo pasará a estado "En reparación" y se notificará al solicitante.', textoConfirmar: 'Iniciar atención' })) ejecutar(() => post('iniciar'), 'Atención iniciada.');
    },
    proponer: async () => {
      const mañana = new Date(Date.now() + 86400000);
      mañana.setHours(10, 0, 0, 0);
      const local = new Date(mañana.getTime() - mañana.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
      const r = await formModal({
        titulo: 'Contactar al responsable del equipo',
        antes: html`<p class="peq">Comunícate con ${i.responsable_nombre || i.solicitante_nombre} y propón cuándo atender el equipo. Quedará registrado el medio que usaste.</p>`,
        campos: [
          { nombre: 'medio', etiqueta: 'Medio de contacto', tipo: 'select', requerido: true, opciones: ['llamada', 'WhatsApp', 'correo', 'presencial'].map((m) => ({ v: m, l: m })) },
          { nombre: 'hora_atencion_propuesta', etiqueta: 'Hora de atención propuesta', tipo: 'fechahora', requerido: true, valor: local },
          { nombre: 'notas', etiqueta: 'Notas', tipo: 'textarea', ancho: 'completo', ayuda: 'Por ejemplo: lugar exacto o qué debe tener listo el responsable.' },
        ],
        textoEnviar: 'Registrar propuesta',
        enviar: (datos) => post('contactos', datos),
      });
      if (r && r !== true) { aviso('Propuesta registrada y notificada.'); dibujar(r); }
    },
    'resp-contacto': async (b) => {
      const { op, cid, estado } = b.dataset;
      const soyTec = user.id === i.tecnico_id;
      const titulo = { confirmar: 'Confirmar hora de atención', reprogramar: 'Proponer otra hora', rechazar: 'Rechazar la propuesta' }[op];
      const exigeNota = (op === 'confirmar' && soyTec && estado === 'propuesta') || op === 'rechazar';
      const campos = [];
      if (op === 'reprogramar') campos.push({ nombre: 'hora_atencion_propuesta', etiqueta: 'Nueva hora de atención', tipo: 'fechahora', requerido: true, ancho: 'completo' });
      campos.push({ nombre: 'notas', etiqueta: op === 'confirmar' && soyTec ? 'Cómo se confirmó' : 'Comentario', tipo: 'textarea', ancho: 'completo', requerido: exigeNota, ayuda: op === 'confirmar' && soyTec && estado === 'propuesta' ? 'Como técnico, anota con quién y por qué medio confirmaste (por ejemplo: “confirmó por llamada”).' : '' });
      const r = await formModal({ titulo, campos, textoEnviar: titulo.split(' ')[0] === 'Confirmar' ? 'Confirmar' : 'Enviar', enviar: (datos) => api.put(`/api/incidencias/${id}/contactos/${cid}`, { accion: op, ...datos }) });
      if (r && r !== true) { aviso('Respuesta registrada.'); dibujar(r); }
    },
    avance: async (f) => {
      const boton = f.querySelector('[type=submit]');
      boton.disabled = true;
      try { const nuevo = await api.put(`/api/incidencias/${id}/avance`, leerFormulario(f)); aviso('Avance guardado.'); dibujar(nuevo); }
      catch (e) { boton.disabled = false; marcarErrores(f, e); }
    },
    terminar: async (b) => {
      const f = b.closest('form');
      const datos = leerFormulario(f);
      if (datos.diagnostico.length < 5 || datos.solucion.length < 5) return marcarErrores(f, { message: 'Escribe el diagnóstico y la solución realizada antes de terminar.' });
      if (!(await confirmar({ titulo: 'Terminar incidencia', mensaje: 'El equipo volverá a estado "Operativo" y se pedirá al responsable que la libere.', textoConfirmar: 'Terminar' }))) return;
      try { const nuevo = await post('terminar', datos); aviso('Incidencia terminada.'); dibujar(nuevo); } catch (e) { marcarErrores(f, e); }
    },
    'agregar-ref': async () => {
      const refs = (await api.get('/api/refacciones')).filter((x) => x.activo);
      const r = await formModal({
        titulo: 'Agregar refacción',
        antes: html`<p class="peq">Al agregarla se descuenta del inventario.</p>`,
        campos: [
          { nombre: 'refaccion_id', etiqueta: 'Refacción', tipo: 'select', requerido: true, ancho: 'completo', opciones: refs.map((x) => ({ v: x.id, l: `${x.nombre} (existencia: ${x.stock_actual})` })) },
          { nombre: 'cantidad', etiqueta: 'Cantidad', tipo: 'numero', min: 1, requerido: true, valor: 1 },
        ],
        textoEnviar: 'Agregar',
        enviar: (datos) => post('refacciones', datos),
      });
      if (r && r !== true) { aviso('Refacción registrada.'); invalidar('refacciones'); dibujar(r); }
    },
    'quitar-ref': async (b) => {
      if (await confirmar({ titulo: 'Quitar refacción', mensaje: 'Se devolverá la cantidad al inventario.', textoConfirmar: 'Quitar', peligro: true })) {
        try { const nuevo = await api.del(`/api/incidencias/${id}/refacciones/${b.dataset.id}`); aviso('Refacción devuelta al inventario.'); invalidar('refacciones'); dibujar(nuevo); } catch (e) { aviso(mensajeError(e), 'error'); }
      }
    },
    comentar: async (f) => {
      const datos = leerFormulario(f);
      if (!datos.texto) return marcarErrores(f, { message: 'Escribe un comentario.' });
      try { const nuevo = await post('comentarios', datos); dibujar(nuevo); } catch (e) { marcarErrores(f, e); }
    },
    liberar: async () => {
      const r = await formModal({ titulo: 'Liberar incidencia', antes: html`<p>Confirma que revisaste el equipo y quedó funcionando. Después se podrá calificar la atención.</p>`, campos: [{ nombre: 'nota', etiqueta: 'Comentario (opcional)', tipo: 'textarea', ancho: 'completo' }], textoEnviar: 'Liberar', enviar: (datos) => post('liberar', datos) });
      if (r && r !== true) { aviso('Incidencia liberada.'); dibujar(r); }
    },
    reabrir: async () => {
      const r = await formModal({ titulo: 'Reabrir incidencia', antes: html`<p>El técnico volverá a atenderla y el equipo regresará a "En reparación".</p>`, campos: [{ nombre: 'motivo', etiqueta: '¿Por qué el problema continúa?', tipo: 'textarea', requerido: true, ancho: 'completo' }], textoEnviar: 'Reabrir', enviar: (datos) => post('reabrir', datos) });
      if (r && r !== true) { aviso('Incidencia reabierta.'); dibujar(r); }
    },
    calificar: async () => {
      const r = await formModal({
        titulo: 'Calificar la atención',
        antes: html`<p>¿Qué tal fue la atención de ${i.tecnico_nombre}?</p><fieldset style="border:0;padding:0;margin:0 0 12px"><legend class="peq">Calificación <span class="req">*</span></legend><div class="estrellas-sel">${[5, 4, 3, 2, 1].map((n) => html`<input type="radio" name="calificacion" id="cal-${n}" value="${n}" ${n === 5 ? 'required' : ''}><label for="cal-${n}" title="${n} de 5"><span class="peq" style="position:absolute;left:-9999px">${n} estrellas</span>★</label>`)}</div></fieldset>`,
        campos: [{ nombre: 'comentario', etiqueta: 'Comentario (opcional)', tipo: 'textarea', ancho: 'completo' }],
        textoEnviar: 'Enviar calificación',
        enviar: (datos) => { if (!datos.calificacion) throw Object.assign(new Error('Elige de 1 a 5 estrellas.'), { campos: {} }); return post('calificar', datos); },
      });
      if (r && r !== true) { aviso('¡Gracias por calificar!'); dibujar(r); }
    },
    cancelar: async () => {
      const r = await formModal({ titulo: 'Cancelar incidencia', antes: html`<p>Solo se puede cancelar antes de que el técnico inicie la atención.</p>`, campos: [{ nombre: 'motivo', etiqueta: 'Motivo de la cancelación', tipo: 'textarea', requerido: true, ancho: 'completo' }], textoEnviar: 'Cancelar incidencia', peligro: true, enviar: (datos) => post('cancelar', datos) });
      if (r && r !== true) { aviso('Incidencia cancelada.'); dibujar(r); }
    },
  };
}

// --------------------------------------------------------- Asignar / reasignar técnico
export async function abrirAsignar(d, alTerminar) {
  const i = d.incidencia;
  const reasigna = ['Asignada', 'En proceso'].includes(i.estado);
  let tecnicos;
  try { tecnicos = (await api.get('/api/tecnicos')).filter((t) => t.activo && t.usuario_activo && t.disponible); } catch (e) { return aviso(mensajeError(e), 'error'); }
  const sug = d.sugerencia ?? (await api.get('/api/rotacion/sugerencia', { categoria: i.servicio_categoria })).tecnico;
  if (!tecnicos.length) return aviso('No hay técnicos disponibles. Revisa el catálogo de técnicos.', 'error');
  const sugId = sug?.usuario_id ?? null;
  const exp = (d.experiencia?.tecnicos || []).filter((t) => t.disponible && (!reasigna || t.usuario_id !== i.tecnico_id));
  const expIds = new Set(exp.map((t) => t.usuario_id));
  const opciones = tecnicos.filter((t) => !reasigna || t.usuario_id !== i.tecnico_id).map((t) => {
    const x = exp.find((e) => e.usuario_id === t.usuario_id);
    return { v: t.usuario_id, l: `${t.nombre} · turno ${t.orden_rotacion} · ${t.pendientes + t.en_proceso} en atención${t.usuario_id === sugId ? ' · sigue en la rotación' : ''}${x ? ` · experiencia: ${x.resueltas} resuelta(s)${x.tiempo_promedio_min !== null ? ` en ${duracion(x.tiempo_promedio_min)} prom.` : ''}${x.mas_rapido ? ' (más rápido)' : ''}${x.investigo ? ', investigó la causa' : ''}` : ''}` };
  });
  // Sugerencia por experiencia: quien resolvió el mismo problema en el menor tiempo promedio.
  const rapido = exp.find((t) => t.mas_rapido) ?? null;
  const estimado = d.experiencia?.tiempo_estimado_min ?? null;
  const maxMin = Math.max(...exp.map((t) => t.tiempo_promedio_min ?? 0), estimado ?? 0, 1);
  const baseExp = d.experiencia?.base === 'error_conocido' ? html`ya resolvieron <strong>${i.error_conocido_clave}</strong>` : html`ya resolvieron este servicio en este tipo de equipo`;
  const tarjetaExp = (t) => html`<button type="button" class="exp-op${t.mas_rapido ? ' exp-rapido' : ''}" data-tec="${t.usuario_id}">
      <b>${t.nombre}${t.mas_rapido ? html` <span class="exp-insignia">Más rápido</span>` : ''}</b>
      ${t.tiempo_promedio_min !== null
        ? html`<span class="exp-tiempo"><strong>${duracion(t.tiempo_promedio_min)}</strong> en promedio · mejor ${duracion(t.tiempo_mejor_min)}</span>
            <span class="exp-barra" aria-hidden="true"><i style="width:${Math.max(4, Math.round((t.tiempo_promedio_min / maxMin) * 100))}%"></i></span>`
        : html`<span class="exp-tiempo">Sin tiempos registrados</span>`}
      <span>${t.resueltas} resuelta(s)${t.reabiertas ? ` · ${t.reabiertas} reabierta(s)` : ''}${t.investigo ? ' · investigó la causa raíz' : ''}${t.calificacion ? ` · ${t.calificacion}★` : ''} · ${t.carga} en atención</span></button>`;
  const bloqueExp = exp.length ? html`<div class="experiencia"><p><strong>Técnicos que ${baseExp}</strong>, del más rápido al más lento${estimado ? html` <span class="peq">(tiempo estimado del servicio: ${duracion(estimado)})</span>` : ''}</p>
      ${rapido ? html`<p class="peq" style="margin:0 0 8px">Se sugiere a <strong>${rapido.nombre}</strong>: lo resolvió en el menor tiempo promedio (${duracion(rapido.tiempo_promedio_min)}).</p>` : ''}
      <div class="exp-lista">${exp.map(tarjetaExp)}</div>
      <p class="peq" style="margin:6px 0 0">Tiempo de atención: desde que el técnico inicia hasta que termina. Asignar a alguien con experiencia no requiere motivo.</p></div>` : '';
  const preseleccion = reasigna ? '' : (rapido?.usuario_id ?? sugId);
  const r = await formModal({
    titulo: reasigna ? `Reasignar ${i.folio}` : `Asignar ${i.folio}`,
    antes: html`${!reasigna && !i.fecha_comparacion ? html`<div class="alerta a-aviso" style="margin-bottom:12px">Esta incidencia aún no se compara con la base de conocimiento. Hazlo antes de asignar para aprovechar soluciones ya probadas.</div>` : ''}${!reasigna ? bloqueExp : ''}${sug && !reasigna ? html`<div class="sugerencia"><strong>Siguiente en la rotación: ${sug.nombre}</strong> (turno #${sug.orden_rotacion}).${sug.aviso ? html`<br><span class="peq">${sug.aviso}</span>` : ''}<br><span class="peq">Si eliges a alguien que no está en la rotación ni tiene experiencia, deberás explicar el motivo.</span></div>` : ''}
      <p class="peq">${i.servicio_nombre} (${i.servicio_categoria}) · ${i.codigo_inventario} · ${i.ubicacion_nombre || 'sin ubicación'}</p>`,
    campos: [
      { nombre: 'tecnico_id', etiqueta: reasigna ? 'Nuevo técnico' : 'Técnico', tipo: 'select', requerido: true, ancho: 'completo', opciones, valor: preseleccion },
      { nombre: 'prioridad', etiqueta: 'Prioridad', tipo: 'select', requerido: true, opciones: ['Crítica', 'Alta', 'Media', 'Baja'].map((p) => ({ v: p, l: p })), valor: i.prioridad },
      { nombre: 'motivo', etiqueta: reasigna ? 'Motivo de la reasignación' : 'Motivo (si no sigues la rotación)', tipo: 'textarea', ancho: 'completo', requerido: reasigna },
    ],
    textoEnviar: reasigna ? 'Reasignar' : 'Asignar técnico',
    alMontar: (form) => {
      if (reasigna) return;
      const motivo = form.elements.motivo.closest('.campo');
      form.querySelectorAll('.exp-op').forEach((b) => b.addEventListener('click', () => { form.elements.tecnico_id.value = b.dataset.tec; ajustar(); }));
      const ajustar = () => {
        form.querySelectorAll('.exp-op').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tec === form.elements.tecnico_id.value)));
        const distinto = form.elements.tecnico_id.value !== sugId && !expIds.has(form.elements.tecnico_id.value);
        motivo.hidden = !distinto;
        form.elements.motivo.required = distinto;
      };
      form.elements.tecnico_id.addEventListener('change', ajustar);
      ajustar();
    },
    enviar: (datos) => api.post(`/api/incidencias/${i.id}/asignar`, datos),
  });
  if (r && r !== true) {
    aviso(reasigna ? 'Incidencia reasignada.' : 'Técnico asignado.');
    alTerminar?.(r);
  }
}
