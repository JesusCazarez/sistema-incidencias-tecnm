import { api } from '../api.js';
import { registrar, enlace } from '../router.js';
import { html, estadoBadge, prioBadge, barrasH, barrasV, tabla, fecha, num, vacio, crudo, estrellas } from '../ui.js';
import { NOMBRE_ROL } from '../state.js';

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const etiquetaMes = (m) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;

registrar('/', {
  titulo: 'Inicio',
  async render({ user, pintar }) {
    const d = await api.get('/api/dashboard');
    const A = d.alertas;
    const gestion = ['admin', 'jefe_taller'].includes(user.rol);

    // Tareas pendientes: lo primero que debe ver cada persona según su rol.
    const tareas = [];
    const t = (n, texto, href) => n > 0 && tareas.push({ n, texto, href });
    if (gestion) {
      t(A.sin_asignar, 'incidencias por asignar a un técnico', '#/asignacion');
      t(A.sin_comparar, 'incidencias por comparar con la base de conocimiento', '#/asignacion');
      t(A.problemas_por_revisar, 'investigaciones esperan tu aprobación', enlace('/problemas', { estado: 'Por revisar' }));
      t(A.problemas_sin_investigador, 'problemas sin investigador', enlace('/problemas', { estado: 'Registrado' }));
      t(A.candidatos_problema, 'patrones de incidencias por investigar', '#/problemas');
      t(A.stock_bajo, 'refacciones en o bajo su mínimo', '#/refacciones');
      t(A.equipos_sin_responsable, 'equipos sin responsable', enlace('/reportes', { r: 'inv_sin_asignar' }));
      t(A.garantias_por_vencer, 'garantías vencen en 60 días', enlace('/reportes', { r: 'inv_garantia' }));
    }
    if (user.rol === 'tecnico') {
      t(A.mis_sin_contacto, 'asignadas sin contactar al responsable', enlace('/incidencias', { vista: 'asignadas', estado: 'Asignada' }));
      t(A.mis_por_iniciar, 'asignadas por iniciar', enlace('/incidencias', { vista: 'asignadas', estado: 'Asignada' }));
      t(A.mis_en_proceso, 'en proceso (por terminar)', enlace('/incidencias', { vista: 'asignadas', estado: 'En proceso' }));
      t(A.mis_investigaciones, 'problemas por investigar (causa raíz)', '#/problemas');
    }
    t(A.contactos_por_confirmar, 'horas de atención por confirmar', enlace('/incidencias', { estado: 'Asignada,En proceso' }));
    t(A.por_liberar, 'incidencias terminadas esperan tu liberación', enlace('/incidencias', { estado: 'Terminada' }));
    t(A.por_calificar, 'incidencias liberadas por calificar', enlace('/incidencias', { estado: 'Liberada', vista: 'mias' }));

    const estados = ['Enviada', 'Asignada', 'En proceso', 'Terminada', 'Liberada', 'Calificada'];
    const w = pintar(html`
      <div class="cab-pagina">
        <div><h1>Hola, ${user.nombre.split(' ').slice(0, 2).join(' ')}</h1><p>${NOMBRE_ROL[user.rol]} · ${gestion ? 'Vista general del servicio técnico' : 'Resumen de tus incidencias'}</p></div>
        <a class="btn" href="#/incidencias/nueva">Nueva incidencia</a>
      </div>
      ${A.sin_tecnicos_disponibles ? html`<div class="alerta a-error" role="alert"><strong>No hay técnicos disponibles.</strong> Las incidencias nuevas no podrán asignarse. Revisa el <a href="#/tecnicos">catálogo de técnicos</a>.</div>` : ''}
      <section aria-labelledby="t-tareas">
        <h2 id="t-tareas" class="peq" style="font-weight:650">Pendientes</h2>
        ${tareas.length ? html`<div class="tareas">${tareas.map((x) => html`<a class="tarea" href="${x.href}"><b>${x.n}</b><span>${x.texto}</span></a>`)}</div>` : html`<div class="alerta a-ok">No tienes pendientes. Todo al día.</div>`}
      </section>
      <section aria-labelledby="t-est">
        <h2 id="t-est" class="peq" style="font-weight:650">${gestion ? 'Incidencias por estado' : 'Tus incidencias por estado'}</h2>
        <div class="metricas">${estados.map((e) => html`<a class="metrica" href="${enlace('/incidencias', { estado: e })}"><b>${d.por_estado[e]}</b><span>${estadoBadge(e)}</span></a>`)}</div>
      </section>
      ${gestion ? html`<section class="metricas">
        <div class="metrica"><b>${d.equipos.total}</b><span>Equipos activos (${d.equipos.en_reparacion} en reparación)</span></div>
        <div class="metrica"><b>${d.horas_resolucion_promedio === null ? '—' : num(d.horas_resolucion_promedio)}</b><span>Horas promedio de envío a terminada</span></div>
        <div class="metrica"><b>${d.calificacion_global === null ? '—' : num(d.calificacion_global, 2)}</b><span>Calificación promedio del servicio (de 5)</span></div>
        <a class="metrica" href="#/conocimiento"><b>${d.conocimiento.errores}</b><span>Errores conocidos · ${d.conocimiento.vinculadas} incidencias resueltas con ellos</span></a>
        <a class="metrica" href="#/problemas"><b>${d.conocimiento.problemas_abiertos}</b><span>Problemas en investigación o por revisar</span></a>
      </section>` : ''}
      ${user.rol === 'tecnico' && d.mi_calificacion ? html`<section class="metricas"><div class="metrica"><b>${d.mi_calificacion.promedio === null ? '—' : num(d.mi_calificacion.promedio, 2)}</b><span>Tu calificación promedio (${d.mi_calificacion.total} evaluaciones)</span></div></section>` : ''}
      <div class="cols-2">
        <section class="tarjeta"><h2>Incidencias enviadas por mes</h2>${barrasV(d.por_mes.map((m) => ({ etiqueta: etiquetaMes(m.mes), valor: m.total })))}</section>
        ${gestion
          ? html`<section class="tarjeta"><h2>Incidencias por departamento</h2>${barrasH(d.por_departamento.map((x) => ({ etiqueta: x.departamento, valor: x.total })))}</section>`
          : html`<section class="tarjeta"><h2>Actividad reciente</h2>${actividad(d.recientes)}</section>`}
      </div>
      ${gestion ? html`<div class="cols-2">
        <section class="tarjeta"><h2>Técnicos: carga y calificación</h2>${tabla([
          { t: 'Técnico', f: (x) => x.nombre },
          { t: 'Estado', f: (x) => (x.disponible ? 'Disponible' : 'No disponible') },
          { t: 'En atención', clase: 'num', f: (x) => x.carga },
          { t: 'Calificación', f: (x) => (x.calificacion ? html`${estrellas(Math.round(x.calificacion))} <span class="peq">${num(x.calificacion, 2)}</span>` : '—') },
        ], d.tecnicos, { clase: 'compacta' })}</section>
        <section class="tarjeta"><h2>Actividad reciente</h2>${actividad(d.recientes)}</section>
      </div>` : ''}`);
    return w;
  },
});

function actividad(items) {
  if (!items.length) return vacio('Aún no hay incidencias', 'Cuando se registre una, aparecerá aquí.');
  return html`<ul class="lista-simple">${items.map((i) => html`<li><span><a class="folio" href="#/incidencias/${i.id}"><strong>${i.folio}</strong></a><span class="sub">${i.servicio} · ${i.codigo_inventario} · ${fecha(i.fecha_envio)}</span></span>${estadoBadge(i.estado)}</li>`)}</ul>`;
}
