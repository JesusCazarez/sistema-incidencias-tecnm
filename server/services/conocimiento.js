import { all, get, run, siguiente } from '../db.js';
import { now } from '../clock.js';
import { badRequest, notFound } from '../http/errors.js';
import { uuid, auditar } from './comun.js';

/**
 * Base de conocimiento de errores conocidos (gestión de problemas).
 * Cada error conocido documenta: el error (síntoma), su causa raíz y la solución.
 * Se usa en la gestión de incidentes para COMPARAR una incidencia nueva contra lo ya
 * investigado y para sugerir a los técnicos que ya resolvieron ese mismo error.
 */

const RESUELTAS = "('Terminada','Liberada','Calificada')";

const SELECT_EC = `
  SELECT ec.*, s.nombre AS servicio_nombre, s.categoria AS servicio_categoria, te.nombre AS tipo_nombre,
         p.folio AS problema_folio,
         (SELECT COUNT(*) FROM incidencias i WHERE i.error_conocido_id = ec.id) AS incidencias_vinculadas,
         (SELECT COUNT(DISTINCT i.tecnico_id) FROM incidencias i WHERE i.error_conocido_id = ec.id AND i.estado IN ${RESUELTAS}) AS tecnicos_con_experiencia,
         (SELECT MAX(i.fecha_envio) FROM incidencias i WHERE i.error_conocido_id = ec.id) AS ultima_incidencia
  FROM errores_conocidos ec
  LEFT JOIN servicios s ON s.id = ec.servicio_id
  LEFT JOIN tipos_equipo te ON te.id = ec.tipo_equipo_id
  LEFT JOIN problemas p ON p.id = ec.problema_id`;

// ------------------------------ Similitud de textos ------------------------------
const VACIAS = new Set(('para como cuando donde desde hasta pero porque sobre entre esta este esto estos estas tiene tienen ' +
  'hace hacer muy mas sola solo cada otra otro otras otros que con sin los las del una unos unas por cual cuales ' +
  'todo toda todos todas favor necesito necesita solicito solicita equipo equipos aula salon laboratorio ' +
  'veces vez dias dia ayer hoy siempre nada algo ahora tambien despues antes mismo misma quedo queda esta estan').split(' '));

const normalizar = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ]+/g, ' ');

/** Raíces de las palabras significativas (prefijo de 5 letras: suficiente para variaciones en español). */
export function palabrasClave(texto) {
  const out = new Map();
  for (const p of normalizar(texto).split(' ')) {
    if (p.length < 4 || VACIAS.has(p) || /^\d+$/.test(p)) continue;
    const raiz = p.length > 5 ? p.slice(0, 5) : p;
    if (!out.has(raiz)) out.set(raiz, p);
  }
  return out; // raíz → palabra original (para explicar la coincidencia)
}

/**
 * Compara una incidencia contra los errores conocidos activos.
 * Puntaje: mismo servicio (+30), mismo tipo de equipo (+20), misma categoría (+10) y +14 por cada
 * palabra clave en común entre la descripción y el error conocido (título + síntomas).
 */
export function buscarCoincidencias(inc, limite = 5) {
  const texto = palabrasClave(`${inc.descripcion} ${inc.diagnostico ?? ''}`);
  const tipoId = inc.tipo_id ?? get('SELECT tipo_id FROM equipos WHERE id = ?', inc.equipo_id)?.tipo_id;
  const categoria = inc.servicio_categoria ?? get('SELECT categoria FROM servicios WHERE id = ?', inc.servicio_id)?.categoria;
  const salida = [];
  for (const ec of all(`${SELECT_EC} WHERE ec.activo = 1`)) {
    if (ec.tipo_equipo_id && tipoId && ec.tipo_equipo_id !== tipoId) continue; // otro tipo de equipo: no aplica
    const comunes = [];
    for (const [raiz, palabra] of palabrasClave(`${ec.titulo} ${ec.sintomas}`)) if (texto.has(raiz)) comunes.push(texto.get(raiz) ?? palabra);
    const mismoServicio = ec.servicio_id && ec.servicio_id === inc.servicio_id;
    const mismoTipo = ec.tipo_equipo_id && ec.tipo_equipo_id === tipoId;
    const mismaCategoria = ec.servicio_categoria && ec.servicio_categoria === categoria;
    if (!comunes.length && !mismoServicio) continue;
    const puntaje = Math.min(100, (mismoServicio ? 30 : 0) + (mismoTipo ? 20 : 0) + (mismaCategoria && !mismoServicio ? 10 : 0) + Math.min(56, comunes.length * 14));
    if (puntaje < 30) continue;
    const motivos = [];
    if (mismoServicio) motivos.push('mismo servicio');
    if (mismoTipo) motivos.push('mismo tipo de equipo');
    if (comunes.length) motivos.push(`palabras en común: ${comunes.join(', ')}`);
    salida.push({
      id: ec.id, clave: ec.clave, titulo: ec.titulo, sintomas: ec.sintomas, causa_raiz: ec.causa_raiz, solucion: ec.solucion,
      servicio_nombre: ec.servicio_nombre, tipo_nombre: ec.tipo_nombre, incidencias_vinculadas: ec.incidencias_vinculadas,
      puntaje, nivel: puntaje >= 65 ? 'Alta' : puntaje >= 45 ? 'Media' : 'Baja', motivos,
    });
  }
  return salida.sort((a, b) => b.puntaje - a.puntaje || b.incidencias_vinculadas - a.incidencias_vinculadas).slice(0, limite);
}

/**
 * Tiempo de atención de una incidencia resuelta, en minutos: desde que el técnico la inicia
 * hasta que la termina (si no se registró el inicio, desde la asignación). Es el mismo criterio
 * que usa la detección de problemas por retraso.
 */
const MINUTOS_ATENCION = `(julianday(i.fecha_terminada) - julianday(COALESCE(i.fecha_inicio, i.fecha_asignacion))) * 1440`;
const AGREGADOS = `i.tecnico_id AS usuario_id, COUNT(*) AS resueltas, ROUND(AVG(i.calificacion), 1) AS calificacion, MAX(i.fecha_terminada) AS ultima,
         ROUND(AVG(${MINUTOS_ATENCION})) AS tiempo_promedio_min, ROUND(MIN(${MINUTOS_ATENCION})) AS tiempo_mejor_min,
         SUM(i.veces_reabierta) AS reabiertas`;

/**
 * Técnicos que ya resolvieron "la misma incidencia", ordenados de quien la resuelve en MENOR TIEMPO
 * (promedio de atención) a quien tarda más:
 *  1) si la incidencia está vinculada a un error conocido: quienes resolvieron incidencias de ese error
 *     (y quien investigó su causa raíz);
 *  2) si no: quienes resolvieron el mismo servicio en el mismo tipo de equipo.
 * Empates: más resueltas, mejor calificación y menor carga actual. Quien solo investigó (sin tiempos)
 * queda al final. El primero con tiempo se marca como `mas_rapido`.
 */
export function tecnicosConExperiencia(inc) {
  const tipoId = get('SELECT tipo_id FROM equipos WHERE id = ?', inc.equipo_id)?.tipo_id;
  const porError = Boolean(inc.error_conocido_id);
  const filas = porError
    ? all(
        `SELECT ${AGREGADOS}
         FROM incidencias i WHERE i.error_conocido_id = ? AND i.id <> ? AND i.tecnico_id IS NOT NULL AND i.estado IN ${RESUELTAS}
           AND i.fecha_terminada IS NOT NULL
         GROUP BY i.tecnico_id`, inc.error_conocido_id, inc.id)
    : all(
        `SELECT ${AGREGADOS}
         FROM incidencias i JOIN equipos e ON e.id = i.equipo_id
         WHERE i.servicio_id = ? AND e.tipo_id = ? AND i.id <> ? AND i.tecnico_id IS NOT NULL AND i.estado IN ${RESUELTAS}
           AND i.fecha_terminada IS NOT NULL
         GROUP BY i.tecnico_id`, inc.servicio_id, tipoId, inc.id);
  const mapa = new Map(filas.map((f) => [f.usuario_id, { ...f, investigo: false }]));
  if (porError) {
    const inv = get('SELECT p.investigador_id FROM errores_conocidos ec JOIN problemas p ON p.id = ec.problema_id WHERE ec.id = ?', inc.error_conocido_id)?.investigador_id;
    const vacio = { usuario_id: inv, resueltas: 0, calificacion: null, ultima: null, tiempo_promedio_min: null, tiempo_mejor_min: null, reabiertas: 0 };
    if (inv) mapa.set(inv, { ...(mapa.get(inv) ?? vacio), investigo: true });
  }
  const estimado = get('SELECT tiempo_estimado_min FROM servicios WHERE id = ?', inc.servicio_id)?.tiempo_estimado_min ?? null;
  const base = porError ? 'error_conocido' : 'servicio';
  if (!mapa.size) return { base, tiempo_estimado_min: estimado, tecnicos: [] };
  const ids = [...mapa.keys()];
  const datos = all(
    `SELECT t.usuario_id, u.nombre, t.disponible, t.activo, t.orden_rotacion,
       (SELECT COUNT(*) FROM incidencias x WHERE x.tecnico_id = t.usuario_id AND x.estado IN ('Asignada','En proceso')) AS carga
     FROM tecnicos t JOIN usuarios u ON u.id = t.usuario_id
     WHERE u.rol = 'tecnico' AND u.activo = 1 AND t.activo = 1 AND t.usuario_id IN (${ids.map(() => '?').join(',')})`, ...ids);
  const sinTiempo = Number.POSITIVE_INFINITY;
  const tecnicos = datos
    .map((d) => ({ ...mapa.get(d.usuario_id), ...d, disponible: Boolean(d.disponible), mas_rapido: false }))
    .sort((a, b) =>
      (a.tiempo_promedio_min ?? sinTiempo) - (b.tiempo_promedio_min ?? sinTiempo) ||
      b.resueltas - a.resueltas || (b.calificacion ?? 0) - (a.calificacion ?? 0) || a.carga - b.carga);
  // El más rápido entre los que hoy pueden recibir trabajo (si el más rápido no está disponible, se sugiere el siguiente).
  const rapido = tecnicos.find((t) => t.disponible && t.tiempo_promedio_min !== null);
  if (rapido) rapido.mas_rapido = true;
  return { base, tiempo_estimado_min: estimado, tecnicos };
}

// ------------------------------------ Consultas ------------------------------------
export function listarErrores(f = {}) {
  const cond = [];
  const p = [];
  if (f.activos !== '0') cond.push('ec.activo = 1');
  if (f.servicio_id) { cond.push('ec.servicio_id = ?'); p.push(f.servicio_id); }
  if (f.tipo_equipo_id) { cond.push('ec.tipo_equipo_id = ?'); p.push(f.tipo_equipo_id); }
  let filas = all(`${SELECT_EC} ${cond.length ? `WHERE ${cond.join(' AND ')}` : ''} ORDER BY ec.clave`, ...p);
  if (f.q) {
    // Búsqueda tolerante (sin acentos, por raíz de palabra) en clave, error, síntomas, causa y solución.
    const buscadas = [...palabrasClave(f.q).keys()];
    const q = normalizar(f.q).trim();
    filas = filas.filter((ec) => {
      const texto = `${ec.clave} ${ec.titulo} ${ec.sintomas} ${ec.causa_raiz} ${ec.solucion} ${ec.servicio_nombre ?? ''} ${ec.tipo_nombre ?? ''}`;
      if (normalizar(texto).includes(q)) return true;
      const raices = palabrasClave(texto);
      return buscadas.length && buscadas.every((r) => raices.has(r));
    });
  }
  return filas;
}

export function obtenerError(id) {
  const ec = get(`${SELECT_EC} WHERE ec.id = ?`, id);
  if (!ec) throw notFound('El error conocido no existe.');
  ec.incidencias = all(
    `SELECT i.id, i.folio, i.estado, i.fecha_envio, i.calificacion, u.nombre AS tecnico_nombre, e.codigo_inventario, ub.nombre AS ubicacion_nombre
     FROM incidencias i JOIN equipos e ON e.id = i.equipo_id LEFT JOIN usuarios u ON u.id = i.tecnico_id LEFT JOIN instalaciones ub ON ub.id = e.ubicacion_id
     WHERE i.error_conocido_id = ? ORDER BY i.fecha_envio DESC`, id);
  ec.tecnicos = tecnicosConExperiencia({ id: '', error_conocido_id: id, equipo_id: null, servicio_id: ec.servicio_id }).tecnicos;
  ec.problema = ec.problema_id ? get('SELECT p.id, p.folio, p.titulo, p.estado, u.nombre AS investigador_nombre FROM problemas p LEFT JOIN usuarios u ON u.id = p.investigador_id WHERE p.id = ?', ec.problema_id) : null;
  return ec;
}

/** Inserta un error conocido (desde la aprobación de un problema o capturado manualmente). */
export function insertarError(actor, d) {
  const id = uuid();
  const clave = `EC-${String(siguiente('error-conocido')).padStart(4, '0')}`;
  run(
    `INSERT INTO errores_conocidos (id, clave, titulo, sintomas, causa_raiz, solucion, servicio_id, tipo_equipo_id, problema_id, activo, creado_por_nombre, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,1,?,?,?)`,
    id, clave, d.titulo, d.sintomas ?? '', d.causa_raiz, d.solucion, d.servicio_id || null, d.tipo_equipo_id || null, d.problema_id ?? null, actor.nombre, now(), now()
  );
  auditar(actor, 'errores_conocidos.crear', 'errores_conocidos', id, `${clave} ${d.titulo}`);
  return get('SELECT * FROM errores_conocidos WHERE id = ?', id);
}

function validarReferencias(d) {
  if (d.servicio_id && !get('SELECT id FROM servicios WHERE id = ?', d.servicio_id)) throw badRequest('El servicio no existe.');
  if (d.tipo_equipo_id && !get('SELECT id FROM tipos_equipo WHERE id = ?', d.tipo_equipo_id)) throw badRequest('El tipo de equipo no existe.');
}

export function crearError(actor, d) {
  validarReferencias(d);
  return obtenerError(insertarError(actor, d).id);
}

export function actualizarError(actor, id, d) {
  if (!get('SELECT id FROM errores_conocidos WHERE id = ?', id)) throw notFound('El error conocido no existe.');
  validarReferencias(d);
  run(
    'UPDATE errores_conocidos SET titulo = ?, sintomas = ?, causa_raiz = ?, solucion = ?, servicio_id = ?, tipo_equipo_id = ?, activo = ?, updated_at = ? WHERE id = ?',
    d.titulo, d.sintomas ?? '', d.causa_raiz, d.solucion, d.servicio_id || null, d.tipo_equipo_id || null, d.activo, now(), id
  );
  auditar(actor, 'errores_conocidos.actualizar', 'errores_conocidos', id, d.titulo);
  return obtenerError(id);
}
