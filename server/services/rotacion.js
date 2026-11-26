import { all, get, getConfig, setConfig } from '../db.js';
import { parseJson } from './comun.js';

/** Técnicos que pueden recibir trabajo, en el orden de la rotación. */
function tecnicosElegibles() {
  return all(
    `SELECT t.usuario_id, t.orden_rotacion, t.especialidades, u.nombre
     FROM tecnicos t JOIN usuarios u ON u.id = t.usuario_id
     WHERE t.activo = 1 AND t.disponible = 1 AND u.activo = 1 AND u.rol = 'tecnico'
     ORDER BY t.orden_rotacion`
  ).map((t) => ({ ...t, especialidades: parseJson(t.especialidades, []) }));
}

export const ultimoOrden = () => Number(getConfig('ultimo_orden_rotacion', '0'));
export const fijarUltimoOrden = (n) => setConfig('ultimo_orden_rotacion', n);

/**
 * Round-robin: el siguiente técnico es el primero con turno posterior al último asignado
 * (o el primero de la lista al dar la vuelta). Si el servicio tiene categoría y hay técnicos
 * con esa especialidad, solo rotan ellos; si no hay ninguno, rotan todos los disponibles.
 */
export function sugerirTecnico(categoria) {
  const todos = tecnicosElegibles();
  if (!todos.length) return { tecnico: null, motivo: 'No hay técnicos activos y disponibles.', pool: [] };
  const especialistas = categoria ? todos.filter((t) => t.especialidades.includes(categoria)) : todos;
  const pool = especialistas.length ? especialistas : todos;
  const ultimo = ultimoOrden();
  const elegido = pool.find((t) => t.orden_rotacion > ultimo) ?? pool[0];
  return {
    tecnico: elegido,
    pool,
    motivo: especialistas.length || !categoria ? '' : `Ningún técnico declara la especialidad "${categoria}"; se rota entre todos.`,
  };
}

/** Datos de la pantalla "Rotación de técnicos". */
export function estadoRotacion() {
  const ultimo = ultimoOrden();
  const tecnicos = all(
    `SELECT t.usuario_id, t.orden_rotacion, t.activo, t.disponible, t.especialidades, u.nombre,
       (SELECT COUNT(*) FROM incidencias i WHERE i.tecnico_id = t.usuario_id AND i.estado IN ('Asignada','En proceso')) AS carga_actual,
       (SELECT COUNT(*) FROM asignaciones_tecnico a WHERE a.tecnico_id = t.usuario_id) AS asignaciones_totales,
       (SELECT MAX(a.fecha) FROM asignaciones_tecnico a WHERE a.tecnico_id = t.usuario_id) AS ultima_asignacion
     FROM tecnicos t JOIN usuarios u ON u.id = t.usuario_id AND u.rol = 'tecnico'
     ORDER BY t.orden_rotacion`
  ).map((t) => ({ ...t, especialidades: parseJson(t.especialidades, []) }));
  const sig = sugerirTecnico(null);
  const ultimoTec = get('SELECT u.nombre FROM tecnicos t JOIN usuarios u ON u.id = t.usuario_id WHERE t.orden_rotacion = ?', ultimo);
  const recientes = all(
    `SELECT a.*, i.folio, u.nombre AS tecnico_nombre FROM asignaciones_tecnico a
     JOIN incidencias i ON i.id = a.incidencia_id JOIN usuarios u ON u.id = a.tecnico_id
     ORDER BY a.fecha DESC LIMIT 20`
  );
  return {
    ultimo_orden: ultimo,
    ultimo_tecnico: ultimoTec?.nombre ?? null,
    siguiente: sig.tecnico ? { usuario_id: sig.tecnico.usuario_id, nombre: sig.tecnico.nombre, orden_rotacion: sig.tecnico.orden_rotacion } : null,
    tecnicos,
    recientes,
  };
}
