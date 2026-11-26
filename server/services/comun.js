import crypto from 'node:crypto';
import { all, get, run } from '../db.js';
import { now } from '../clock.js';

export const uuid = () => crypto.randomUUID();

export const ROLES = ['admin', 'jefe_taller', 'tecnico', 'reportador'];
export const ESTADOS_INC = ['Enviada', 'Asignada', 'En proceso', 'Terminada', 'Liberada', 'Calificada', 'Cancelada'];
export const ESTADOS_EQUIPO = ['Operativo', 'En reparación', 'Fuera de servicio', 'Baja'];
export const CATEGORIAS = ['hardware', 'software', 'red', 'eléctrico', 'mantenimiento preventivo', 'otro'];
export const PRIORIDADES = ['Baja', 'Media', 'Alta', 'Crítica'];

export const esPrivilegiado = (u) => u.rol === 'admin' || u.rol === 'jefe_taller';

export function auditar(actor, accion, entidad = '', entidadId = '', detalle = '', ip = '') {
  run(
    'INSERT INTO auditoria (id, usuario_id, usuario_nombre, accion, entidad, entidad_id, detalle, ip, fecha) VALUES (?,?,?,?,?,?,?,?,?)',
    uuid(), actor?.id ?? null, actor?.nombre ?? '', accion, entidad, String(entidadId), detalle, ip, now()
  );
}

// Crea notificaciones internas (sin duplicar destinatarios ni notificar al propio autor).
export function notificar(destinatarios, mensaje, incidenciaId = null, excluirId = null) {
  const ids = [...new Set(destinatarios.filter(Boolean))].filter((id) => id !== excluirId);
  for (const id of ids) {
    const u = get('SELECT id FROM usuarios WHERE id = ? AND activo = 1', id);
    if (u) run('INSERT INTO notificaciones (id, usuario_id, mensaje, incidencia_id, leida, fecha) VALUES (?,?,?,?,0,?)', uuid(), id, mensaje, incidenciaId, now());
  }
}

export const idsPorRol = (rol) => all('SELECT id FROM usuarios WHERE rol = ? AND activo = 1', rol).map((r) => r.id);

export function parseJson(texto, defecto) {
  try {
    return JSON.parse(texto);
  } catch {
    return defecto;
  }
}
