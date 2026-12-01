import { all, get, run, tx, siguiente } from '../db.js';
import { now } from '../clock.js';
import { badRequest, conflict, forbidden, notFound } from '../http/errors.js';
import { uuid, esPrivilegiado, notificar, idsPorRol, auditar } from './comun.js';
import { insertarError } from './conocimiento.js';

/**
 * Gestión de problemas.
 * El jefe de taller detecta incidencias repetitivas o que causan retrasos y las manda investigar.
 * Flujo: Registrado → En investigación (investigador asignado) → Por revisar (causa raíz y solución
 * propuestas) → Error conocido (aprobado y publicado en la base de conocimiento). También: Descartado.
 */

export const ESTADOS_PROBLEMA = ['Registrado', 'En investigación', 'Por revisar', 'Error conocido', 'Descartado'];
const ABIERTOS = ['Registrado', 'En investigación', 'Por revisar'];
const DIAS_VENTANA = 120;

const BASE = `
  SELECT p.*, inv.nombre AS investigador_nombre, cr.nombre AS creado_por_nombre,
         s.nombre AS servicio_nombre, s.categoria AS servicio_categoria, te.nombre AS tipo_nombre,
         ec.clave AS error_conocido_clave,
         (SELECT COUNT(*) FROM problema_incidencias pi WHERE pi.problema_id = p.id) AS total_incidencias
  FROM problemas p
  LEFT JOIN usuarios inv ON inv.id = p.investigador_id
  LEFT JOIN usuarios cr ON cr.id = p.creado_por
  LEFT JOIN servicios s ON s.id = p.servicio_id
  LEFT JOIN tipos_equipo te ON te.id = p.tipo_equipo_id
  LEFT JOIN errores_conocidos ec ON ec.id = p.error_conocido_id`;

const texto = (v, min, mensaje) => {
  const t = String(v ?? '').trim();
  if (t.length < min) throw badRequest(mensaje);
  return t;
};

function log(problemaId, anterior, nuevo, actor, nota = '') {
  run('INSERT INTO problema_historial (id, problema_id, estado_anterior, estado_nuevo, usuario_nombre, nota, fecha) VALUES (?,?,?,?,?,?,?)',
    uuid(), problemaId, anterior ?? '—', nuevo, actor.nombre, nota, now());
}

function logIncidencia(incidenciaId, estado, actor, nota) {
  run('INSERT INTO incidencia_historial (id, incidencia_id, estado_anterior, estado_nuevo, usuario_nombre, nota, fecha) VALUES (?,?,?,?,?,?,?)',
    uuid(), incidenciaId, estado, estado, actor.nombre, nota, now());
}

// --------------------------- Detección de candidatos ---------------------------
/** Motivos de retraso de una incidencia (para decidir si "causa retrasos"). */
function retrasos(i, ahora) {
  const m = [];
  if (i.veces_reabierta > 0) m.push(`reabierta ${i.veces_reabierta} vez/veces`);
  if (i.fecha_inicio && i.fecha_terminada) {
    const min = (Date.parse(i.fecha_terminada) - Date.parse(i.fecha_inicio)) / 60000;
    if (min > i.tiempo_estimado_min * 2) m.push(`atención de ${Math.round(min)} min (estimado ${i.tiempo_estimado_min})`);
  }
  if (['Enviada', 'Asignada', 'En proceso'].includes(i.estado)) {
    const dias = (ahora - Date.parse(i.fecha_envio)) / 86400000;
    if (dias > 5) m.push(`abierta desde hace ${Math.floor(dias)} días`);
  }
  return m;
}

/**
 * Patrones de incidencias que conviene investigar. Se agrupan por servicio + tipo de equipo y por
 * equipo reincidente. Se omiten las ya vinculadas a un problema activo o a un error conocido.
 */
export function candidatos() {
  const ahora = Date.parse(now());
  const desde = new Date(ahora - DIAS_VENTANA * 86400000).toISOString();
  const filas = all(
    `SELECT i.id, i.folio, i.estado, i.prioridad, i.descripcion, i.diagnostico, i.veces_reabierta, i.fecha_envio, i.fecha_inicio, i.fecha_terminada,
            i.servicio_id, s.nombre AS servicio_nombre, s.categoria, s.tiempo_estimado_min, i.equipo_id, e.codigo_inventario, e.tipo_id, te.nombre AS tipo_nombre,
            mk.nombre AS marca_nombre, e.modelo, i.tecnico_id, u.nombre AS tecnico_nombre
     FROM incidencias i JOIN servicios s ON s.id = i.servicio_id JOIN equipos e ON e.id = i.equipo_id
     JOIN tipos_equipo te ON te.id = e.tipo_id JOIN marcas mk ON mk.id = e.marca_id LEFT JOIN usuarios u ON u.id = i.tecnico_id
     WHERE i.estado <> 'Cancelada' AND i.fecha_envio >= ? AND i.error_conocido_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM problema_incidencias pi JOIN problemas p ON p.id = pi.problema_id
                       WHERE pi.incidencia_id = i.id AND p.estado <> 'Descartado')
     ORDER BY i.fecha_envio DESC`, desde
  ).map((i) => ({ ...i, retrasos: retrasos(i, ahora) }));

  const agrupar = (clave, describir) => {
    const grupos = new Map();
    for (const i of filas) {
      const k = clave(i);
      if (!grupos.has(k)) grupos.set(k, []);
      grupos.get(k).push(i);
    }
    const out = [];
    for (const [k, inc] of grupos) {
      const reabiertas = inc.filter((i) => i.veces_reabierta > 0).length;
      const conRetraso = inc.filter((i) => i.retrasos.length).length;
      if (inc.length < 2 && !reabiertas) continue;
      const repetitiva = inc.length >= 2;
      const criterio = repetitiva && conRetraso ? 'ambos' : repetitiva ? 'repetitiva' : 'retraso';
      const conteo = {};
      for (const i of inc) if (i.tecnico_id) conteo[i.tecnico_id] = (conteo[i.tecnico_id] ?? 0) + 1;
      const top = Object.entries(conteo).sort((a, b) => b[1] - a[1])[0];
      out.push({
        clave: k, ...describir(inc[0]), criterio,
        total: inc.length, reabiertas, con_retraso: conRetraso,
        equipos: new Set(inc.map((i) => i.equipo_id)).size,
        puntaje: inc.length * 10 + reabiertas * 15 + conRetraso * 5,
        investigador_sugerido: top ? { usuario_id: top[0], nombre: inc.find((i) => i.tecnico_id === top[0]).tecnico_nombre, atendidas: top[1] } : null,
        incidencias: inc.map((i) => ({ id: i.id, folio: i.folio, estado: i.estado, prioridad: i.prioridad, descripcion: i.descripcion, codigo_inventario: i.codigo_inventario, tecnico_nombre: i.tecnico_nombre, fecha_envio: i.fecha_envio, retrasos: i.retrasos })),
      });
    }
    return out.sort((a, b) => b.puntaje - a.puntaje);
  };

  return {
    ventana_dias: DIAS_VENTANA,
    por_servicio: agrupar((i) => `${i.servicio_id}|${i.tipo_id}`, (i) => ({
      tipo: 'servicio', titulo: `${i.servicio_nombre} · ${i.tipo_nombre}`, servicio_id: i.servicio_id, tipo_equipo_id: i.tipo_id, categoria: i.categoria,
    })),
    por_equipo: agrupar((i) => i.equipo_id, (i) => ({
      tipo: 'equipo', titulo: `${i.codigo_inventario} · ${i.marca_nombre} ${i.modelo}`, equipo_id: i.equipo_id, tipo_equipo_id: i.tipo_id, servicio_id: null, categoria: null,
    })),
  };
}

// ---------------------------------- Consultas ----------------------------------
export function listarProblemas(actor, f = {}) {
  const cond = [];
  const p = [];
  if (!esPrivilegiado(actor)) { cond.push('p.investigador_id = ?'); p.push(actor.id); }
  if (f.estado) {
    const estados = String(f.estado).split(',').filter((e) => ESTADOS_PROBLEMA.includes(e));
    if (estados.length) { cond.push(`p.estado IN (${estados.map(() => '?').join(',')})`); p.push(...estados); }
  }
  if (f.abiertos === '1') cond.push(`p.estado IN (${ABIERTOS.map((x) => `'${x}'`).join(',')})`);
  return all(`${BASE} ${cond.length ? `WHERE ${cond.join(' AND ')}` : ''}
    ORDER BY CASE p.estado WHEN 'Por revisar' THEN 0 WHEN 'Registrado' THEN 1 WHEN 'En investigación' THEN 2 ELSE 3 END,
             CASE p.prioridad WHEN 'Crítica' THEN 0 WHEN 'Alta' THEN 1 WHEN 'Media' THEN 2 ELSE 3 END, p.fecha_registro DESC`, ...p);
}

function cargar(actor, id) {
  const pr = get(`${BASE} WHERE p.id = ?`, id);
  if (!pr) throw notFound('El problema no existe.');
  const r = { priv: esPrivilegiado(actor), inv: pr.investigador_id === actor.id, admin: actor.rol === 'admin' };
  if (!r.priv && !r.inv) throw forbidden('Solo el jefe de taller y el investigador asignado pueden ver este problema.');
  return { pr, r };
}

function acciones(pr, r) {
  const abierto = ABIERTOS.includes(pr.estado);
  return {
    asignar_investigador: r.priv && ['Registrado', 'En investigación'].includes(pr.estado),
    investigar: (r.inv || r.admin) && pr.estado === 'En investigación',
    enviar_revision: (r.inv || r.admin) && pr.estado === 'En investigación',
    aprobar: r.priv && pr.estado === 'Por revisar',
    devolver: r.priv && pr.estado === 'Por revisar',
    descartar: r.priv && abierto,
    editar_incidencias: r.priv && abierto,
  };
}

export function detalleProblema(actor, id) {
  const { pr, r } = cargar(actor, id);
  const out = {
    problema: pr,
    incidencias: all(
      `SELECT i.id, i.folio, i.estado, i.prioridad, i.descripcion, i.diagnostico, i.solucion, i.veces_reabierta, i.fecha_envio, i.fecha_terminada, i.calificacion,
              e.codigo_inventario, mk.nombre AS marca_nombre, e.modelo AS equipo_modelo, ub.nombre AS ubicacion_nombre,
              s.nombre AS servicio_nombre, u.nombre AS tecnico_nombre, pi.agregado_por, pi.fecha AS fecha_vinculo
       FROM problema_incidencias pi JOIN incidencias i ON i.id = pi.incidencia_id JOIN equipos e ON e.id = i.equipo_id
       JOIN marcas mk ON mk.id = e.marca_id JOIN servicios s ON s.id = i.servicio_id
       LEFT JOIN usuarios u ON u.id = i.tecnico_id LEFT JOIN instalaciones ub ON ub.id = e.ubicacion_id
       WHERE pi.problema_id = ? ORDER BY i.fecha_envio`, id),
    historial: all('SELECT * FROM problema_historial WHERE problema_id = ? ORDER BY fecha, rowid', id),
    error_conocido: pr.error_conocido_id ? get('SELECT * FROM errores_conocidos WHERE id = ?', pr.error_conocido_id) : null,
    acciones: acciones(pr, r),
  };
  if (out.acciones.asignar_investigador) {
    // Sugerencia: el técnico que más incidencias vinculadas ha atendido.
    out.investigador_sugerido = get(
      `SELECT i.tecnico_id AS usuario_id, u.nombre, COUNT(*) AS atendidas FROM problema_incidencias pi JOIN incidencias i ON i.id = pi.incidencia_id
       JOIN usuarios u ON u.id = i.tecnico_id JOIN tecnicos t ON t.usuario_id = u.id
       WHERE pi.problema_id = ? AND u.activo = 1 AND t.activo = 1 GROUP BY i.tecnico_id ORDER BY atendidas DESC LIMIT 1`, id);
  }
  return out;
}

// ---------------------------------- Operación ----------------------------------
function validarInvestigador(investigadorId) {
  const t = get(
    `SELECT u.id, u.nombre FROM usuarios u JOIN tecnicos t ON t.usuario_id = u.id
     WHERE u.id = ? AND u.activo = 1 AND u.rol = 'tecnico' AND t.activo = 1`, investigadorId);
  if (!t) throw badRequest('El investigador debe ser un técnico activo.');
  return t;
}

function vincular(actor, problemaId, folioProblema, incidenciaId) {
  const inc = get('SELECT id, folio, estado FROM incidencias WHERE id = ?', incidenciaId);
  if (!inc) throw badRequest('Una de las incidencias no existe.');
  if (inc.estado === 'Cancelada') throw conflict(`${inc.folio} está cancelada y no se puede investigar.`);
  const otro = get(
    `SELECT p.folio FROM problema_incidencias pi JOIN problemas p ON p.id = pi.problema_id
     WHERE pi.incidencia_id = ? AND p.id <> ? AND p.estado IN (${ABIERTOS.map((x) => `'${x}'`).join(',')})`, incidenciaId, problemaId);
  if (otro) throw conflict(`${inc.folio} ya está en investigación en el problema ${otro.folio}.`);
  if (get('SELECT 1 AS x FROM problema_incidencias WHERE problema_id = ? AND incidencia_id = ?', problemaId, incidenciaId)) return inc;
  run('INSERT INTO problema_incidencias (problema_id, incidencia_id, agregado_por, fecha) VALUES (?,?,?,?)', problemaId, incidenciaId, actor.nombre, now());
  logIncidencia(incidenciaId, inc.estado, actor, `Enviada a gestión de problemas (${folioProblema}) para investigar su causa raíz.`);
  return inc;
}

export function crearProblema(actor, d) {
  return tx(() => {
    const ids = [...new Set(d.incidencia_ids ?? [])];
    if (!ids.length) throw badRequest('Selecciona al menos una incidencia para investigar.');
    const titulo = texto(d.titulo, 5, 'Escribe un título de al menos 5 caracteres.');
    const descripcion = texto(d.descripcion, 10, 'Describe el problema con al menos 10 caracteres.');
    if (d.servicio_id && !get('SELECT id FROM servicios WHERE id = ?', d.servicio_id)) throw badRequest('El servicio no existe.');
    if (d.tipo_equipo_id && !get('SELECT id FROM tipos_equipo WHERE id = ?', d.tipo_equipo_id)) throw badRequest('El tipo de equipo no existe.');
    const id = uuid();
    const anio = now().slice(0, 4);
    const folio = `PRB-${anio}-${String(siguiente(`problema-${anio}`)).padStart(6, '0')}`;
    run(
      `INSERT INTO problemas (id, folio, titulo, descripcion, criterio, prioridad, estado, servicio_id, tipo_equipo_id, creado_por, fecha_registro)
       VALUES (?,?,?,?,?,?, 'Registrado', ?,?,?,?)`,
      id, folio, titulo, descripcion, d.criterio || 'repetitiva', d.prioridad || 'Media', d.servicio_id || null, d.tipo_equipo_id || null, actor.id, now()
    );
    log(id, '—', 'Registrado', actor, `Problema registrado con ${ids.length} incidencia(s).`);
    for (const incId of ids) vincular(actor, id, folio, incId);
    auditar(actor, 'problema.crear', 'problemas', id, `${folio} ${titulo}`);
    if (d.investigador_id) return asignarInvestigador(actor, id, { investigador_id: d.investigador_id });
    return detalleProblema(actor, id);
  });
}

export function asignarInvestigador(actor, id, d) {
  return tx(() => {
    const { pr, r } = cargar(actor, id);
    if (!r.priv) throw forbidden('Solo el jefe de taller asigna investigadores.');
    if (!['Registrado', 'En investigación'].includes(pr.estado)) throw conflict(`No se puede asignar investigador a un problema "${pr.estado}".`);
    const t = validarInvestigador(d.investigador_id);
    if (t.id === pr.investigador_id) throw badRequest('Ese técnico ya es el investigador del problema.');
    run("UPDATE problemas SET investigador_id = ?, estado = 'En investigación', fecha_asignacion = ? WHERE id = ?", t.id, now(), id);
    const nota = pr.investigador_id ? `Investigador cambiado de ${pr.investigador_nombre} a ${t.nombre}.` : `Asignado a ${t.nombre} para investigar la causa raíz.`;
    log(id, pr.estado, 'En investigación', actor, `${nota}${d.nota ? ` ${d.nota}` : ''}`);
    notificar([t.id], `Se te asignó investigar el problema ${pr.folio}: ${pr.titulo}. Busca la causa raíz y propón una solución.`, null, actor.id);
    if (pr.investigador_id) notificar([pr.investigador_id], `El problema ${pr.folio} fue asignado a otro investigador.`, null, actor.id);
    auditar(actor, 'problema.investigador', 'problemas', id, `${pr.folio} → ${t.nombre}`);
    return detalleProblema(actor, id);
  });
}

export function guardarInvestigacion(actor, id, d) {
  const { pr, r } = cargar(actor, id);
  if (!(r.inv || r.admin)) throw forbidden('Solo el investigador asignado registra la investigación.');
  if (pr.estado !== 'En investigación') throw conflict(`El problema está "${pr.estado}"; no se puede editar la investigación.`);
  run('UPDATE problemas SET error_titulo = ?, sintomas = ?, causa_raiz = ?, solucion = ? WHERE id = ?',
    String(d.error_titulo ?? '').trim(), String(d.sintomas ?? '').trim(), String(d.causa_raiz ?? '').trim(), String(d.solucion ?? '').trim(), id);
  return detalleProblema(actor, id);
}

export function enviarRevision(actor, id, d) {
  return tx(() => {
    const { pr, r } = cargar(actor, id);
    if (!(r.inv || r.admin)) throw forbidden('Solo el investigador asignado envía la propuesta.');
    if (pr.estado !== 'En investigación') throw conflict(`El problema está "${pr.estado}".`);
    const error_titulo = texto(d.error_titulo ?? pr.error_titulo, 5, 'Escribe el error conocido (cómo se manifiesta), mínimo 5 caracteres.');
    const causa_raiz = texto(d.causa_raiz ?? pr.causa_raiz, 10, 'Describe la causa raíz con al menos 10 caracteres.');
    const solucion = texto(d.solucion ?? pr.solucion, 10, 'Describe la solución con al menos 10 caracteres.');
    const sintomas = String(d.sintomas ?? pr.sintomas ?? '').trim();
    run("UPDATE problemas SET error_titulo = ?, sintomas = ?, causa_raiz = ?, solucion = ?, estado = 'Por revisar', fecha_propuesta = ? WHERE id = ?",
      error_titulo, sintomas, causa_raiz, solucion, now(), id);
    log(id, pr.estado, 'Por revisar', actor, 'Causa raíz y solución propuestas. Pendiente de aprobación del jefe de taller.');
    const jefes = idsPorRol('jefe_taller');
    notificar(jefes.length ? jefes : idsPorRol('admin'), `${pr.folio}: ${actor.nombre} propuso la causa raíz y la solución. Revisa y aprueba el error conocido.`, null, actor.id);
    return detalleProblema(actor, id);
  });
}

/** Aprueba la propuesta: crea el error conocido y lo vincula a las incidencias del problema. */
export function aprobar(actor, id, d = {}) {
  return tx(() => {
    const { pr, r } = cargar(actor, id);
    if (!r.priv) throw forbidden('Solo el jefe de taller aprueba errores conocidos.');
    if (pr.estado !== 'Por revisar') throw conflict(`El problema está "${pr.estado}"; no hay propuesta que aprobar.`);
    const ec = insertarError(actor, {
      titulo: String(d.error_titulo || pr.error_titulo).trim(), sintomas: String(d.sintomas ?? pr.sintomas).trim(),
      causa_raiz: String(d.causa_raiz || pr.causa_raiz).trim(), solucion: String(d.solucion || pr.solucion).trim(),
      servicio_id: d.servicio_id ?? pr.servicio_id, tipo_equipo_id: d.tipo_equipo_id ?? pr.tipo_equipo_id, problema_id: id,
    });
    run("UPDATE problemas SET estado = 'Error conocido', error_conocido_id = ?, fecha_cierre = ? WHERE id = ?", ec.id, now(), id);
    log(id, pr.estado, 'Error conocido', actor, `Aprobado y publicado en la base de conocimiento como ${ec.clave}.${d.nota ? ` ${d.nota}` : ''}`);
    for (const i of all('SELECT i.id, i.estado FROM problema_incidencias pi JOIN incidencias i ON i.id = pi.incidencia_id WHERE pi.problema_id = ? AND i.error_conocido_id IS NULL', id)) {
      run('UPDATE incidencias SET error_conocido_id = ?, fecha_comparacion = COALESCE(fecha_comparacion, ?) WHERE id = ?', ec.id, now(), i.id);
      logIncidencia(i.id, i.estado, actor, `Vinculada al error conocido ${ec.clave} (resultado del problema ${pr.folio}).`);
    }
    notificar([pr.investigador_id], `Tu investigación ${pr.folio} fue aprobada y publicada como ${ec.clave} en la base de conocimiento.`, null, actor.id);
    auditar(actor, 'problema.aprobar', 'problemas', id, `${pr.folio} → ${ec.clave}`);
    return detalleProblema(actor, id);
  });
}

export function devolver(actor, id, d) {
  return tx(() => {
    const { pr, r } = cargar(actor, id);
    if (!r.priv) throw forbidden();
    if (pr.estado !== 'Por revisar') throw conflict(`El problema está "${pr.estado}".`);
    const motivo = texto(d.motivo, 5, 'Indica qué falta o qué se debe corregir.');
    run("UPDATE problemas SET estado = 'En investigación' WHERE id = ?", id);
    log(id, pr.estado, 'En investigación', actor, `Devuelto al investigador: ${motivo}`);
    notificar([pr.investigador_id], `${pr.folio} fue devuelto para completar la investigación: ${motivo}`, null, actor.id);
    return detalleProblema(actor, id);
  });
}

export function descartar(actor, id, d) {
  return tx(() => {
    const { pr, r } = cargar(actor, id);
    if (!r.priv) throw forbidden();
    if (!ABIERTOS.includes(pr.estado)) throw conflict(`El problema ya está "${pr.estado}".`);
    const motivo = texto(d.motivo, 5, 'Indica el motivo para descartar el problema.');
    run("UPDATE problemas SET estado = 'Descartado', motivo_cierre = ?, fecha_cierre = ? WHERE id = ?", motivo, now(), id);
    log(id, pr.estado, 'Descartado', actor, `Descartado: ${motivo}`);
    notificar([pr.investigador_id], `${pr.folio} fue descartado: ${motivo}`, null, actor.id);
    return detalleProblema(actor, id);
  });
}

export function agregarIncidencia(actor, id, d) {
  return tx(() => {
    const { pr, r } = cargar(actor, id);
    if (!r.priv) throw forbidden();
    if (!ABIERTOS.includes(pr.estado)) throw conflict(`El problema está "${pr.estado}".`);
    let incId = d.incidencia_id;
    if (!incId && d.folio) incId = get('SELECT id FROM incidencias WHERE folio = ? COLLATE NOCASE', String(d.folio).trim())?.id;
    if (!incId) throw badRequest('No se encontró la incidencia indicada.');
    const inc = vincular(actor, id, pr.folio, incId);
    log(id, pr.estado, pr.estado, actor, `Se agregó la incidencia ${inc.folio}.`);
    return detalleProblema(actor, id);
  });
}

export function quitarIncidencia(actor, id, incidenciaId) {
  return tx(() => {
    const { pr, r } = cargar(actor, id);
    if (!r.priv) throw forbidden();
    if (!ABIERTOS.includes(pr.estado)) throw conflict(`El problema está "${pr.estado}".`);
    const inc = get('SELECT i.folio FROM problema_incidencias pi JOIN incidencias i ON i.id = pi.incidencia_id WHERE pi.problema_id = ? AND pi.incidencia_id = ?', id, incidenciaId);
    if (!inc) throw notFound('La incidencia no está vinculada a este problema.');
    if (pr.total_incidencias <= 1) throw conflict('El problema debe conservar al menos una incidencia. Si ya no aplica, descártalo.');
    run('DELETE FROM problema_incidencias WHERE problema_id = ? AND incidencia_id = ?', id, incidenciaId);
    log(id, pr.estado, pr.estado, actor, `Se quitó la incidencia ${inc.folio}.`);
    return detalleProblema(actor, id);
  });
}

/** Problemas (activos o resueltos) en los que participa una incidencia. */
export const problemasDeIncidencia = (incidenciaId) =>
  all(`SELECT p.id, p.folio, p.titulo, p.estado FROM problema_incidencias pi JOIN problemas p ON p.id = pi.problema_id
       WHERE pi.incidencia_id = ? ORDER BY p.fecha_registro DESC`, incidenciaId);

export const problemasAbiertos = () => all(`SELECT p.id, p.folio, p.titulo, p.estado FROM problemas p WHERE p.estado IN (${ABIERTOS.map((x) => `'${x}'`).join(',')}) ORDER BY p.fecha_registro DESC`);

export function resumenProblemas() {
  const n = (sql, ...p) => get(sql, ...p).n;
  const c = candidatos();
  return {
    registrados: n("SELECT COUNT(*) AS n FROM problemas WHERE estado = 'Registrado'"),
    en_investigacion: n("SELECT COUNT(*) AS n FROM problemas WHERE estado = 'En investigación'"),
    por_revisar: n("SELECT COUNT(*) AS n FROM problemas WHERE estado = 'Por revisar'"),
    errores_conocidos: n('SELECT COUNT(*) AS n FROM errores_conocidos WHERE activo = 1'),
    incidencias_vinculadas: n('SELECT COUNT(*) AS n FROM incidencias WHERE error_conocido_id IS NOT NULL'),
    candidatos: c.por_servicio.length,
  };
}
