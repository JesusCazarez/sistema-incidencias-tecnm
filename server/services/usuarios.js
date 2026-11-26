import { correoPermitido, textoDominios } from '../config.js';
import { all, get, run, tx } from '../db.js';
import { now } from '../clock.js';
import { badRequest, conflict, notFound } from '../http/errors.js';
import { hashPassword, validarPolitica, verificarPassword } from '../http/auth.js';
import { uuid, auditar, parseJson } from './comun.js';
import { logEquipo } from './equipos.js';

const COLUMNAS = 'u.id, u.email, u.nombre, u.rol, u.departamento_id, u.telefono, u.activo, u.ultimo_login, u.created_at, u.debe_cambiar_password, u.proveedor, d.nombre AS departamento_nombre';

export function listarUsuarios({ q, rol, activo, page, limit } = {}) {
  const cond = [];
  const p = [];
  if (q) {
    cond.push('(u.nombre LIKE ? OR u.email LIKE ?)');
    p.push(`%${q}%`, `%${q}%`);
  }
  if (rol) {
    cond.push('u.rol = ?');
    p.push(rol);
  }
  if (activo !== undefined && activo !== '') {
    cond.push('u.activo = ?');
    p.push(activo === '1' ? 1 : 0);
  }
  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
  const lim = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const pag = Math.max(Number(page) || 1, 1);
  const total = get(`SELECT COUNT(*) AS n FROM usuarios u ${where}`, ...p).n;
  const datos = all(
    `SELECT ${COLUMNAS} FROM usuarios u LEFT JOIN departamentos d ON d.id = u.departamento_id ${where} ORDER BY u.nombre LIMIT ? OFFSET ?`,
    ...p, lim, (pag - 1) * lim
  );
  return { datos, total, pagina: pag, limite: lim, paginas: Math.max(Math.ceil(total / lim), 1) };
}

export function obtenerUsuario(id) {
  const u = get(`SELECT ${COLUMNAS} FROM usuarios u LEFT JOIN departamentos d ON d.id = u.departamento_id WHERE u.id = ?`, id);
  if (!u) throw notFound('El usuario no existe.');
  return u;
}

function validarCorreo(email) {
  if (!correoPermitido(email)) {
    const m = `Solo se permiten correos institucionales ${textoDominios()}.`;
    throw badRequest(m, { email: m });
  }
}

function validarDepartamento(id) {
  if (id && !get('SELECT id FROM departamentos WHERE id = ?', id)) throw badRequest('El departamento no existe.');
}

/** Garantiza la ficha de técnico cuando el usuario tiene ese rol. */
export function asegurarTecnico(usuarioId) {
  const t = get('SELECT usuario_id FROM tecnicos WHERE usuario_id = ?', usuarioId);
  if (t) {
    run('UPDATE tecnicos SET activo = 1 WHERE usuario_id = ?', usuarioId);
    return;
  }
  const max = get('SELECT COALESCE(MAX(orden_rotacion), 0) AS m FROM tecnicos').m;
  run('INSERT INTO tecnicos (usuario_id, especialidades, activo, disponible, orden_rotacion, observaciones) VALUES (?,?,1,1,?,?)', usuarioId, '[]', max + 1, '');
}

export function crearUsuario(actor, d, { publico = false } = {}) {
  const error = validarPolitica(d.password);
  if (error) throw badRequest(error, { password: error });
  validarCorreo(d.email);
  validarDepartamento(d.departamento_id);
  if (get('SELECT id FROM usuarios WHERE email = ?', d.email)) throw conflict('Ya existe un usuario con ese correo.');
  return tx(() => {
    const id = uuid();
    const rol = publico ? 'reportador' : d.rol;
    run(
      `INSERT INTO usuarios (id, email, nombre, password_hash, rol, departamento_id, telefono, activo, debe_cambiar_password, created_at)
       VALUES (?,?,?,?,?,?,?,1,?,?)`,
      id, d.email, d.nombre, hashPassword(d.password), rol, d.departamento_id, d.telefono ?? '', publico ? 0 : 1, now()
    );
    if (rol === 'tecnico') asegurarTecnico(id);
    auditar(actor ?? { id, nombre: d.nombre }, publico ? 'usuario.registro' : 'usuario.crear', 'usuarios', id, `${d.email} (${rol})`);
    return obtenerUsuario(id);
  });
}

export function actualizarUsuario(actor, id, d) {
  return tx(() => {
    const actual = obtenerUsuario(id);
    if (d.email.toLowerCase() !== actual.email.toLowerCase()) validarCorreo(d.email);
    validarDepartamento(d.departamento_id);
    const otro = get('SELECT id FROM usuarios WHERE email = ? AND id <> ?', d.email, id);
    if (otro) throw conflict('Ya existe otro usuario con ese correo.');

    const sigueAdmin = d.rol === 'admin' && d.activo;
    if (actual.rol === 'admin' && actual.activo && !sigueAdmin) {
      const otros = get("SELECT COUNT(*) AS n FROM usuarios WHERE rol = 'admin' AND activo = 1 AND id <> ?", id).n;
      if (otros === 0) throw conflict('Debe existir al menos un administrador activo.');
    }
    if (id === actor.id && !d.activo) throw conflict('No puedes desactivar tu propio usuario.');

    if (actual.activo && !d.activo) {
      const abiertas = get("SELECT COUNT(*) AS n FROM incidencias WHERE tecnico_id = ? AND estado IN ('Asignada','En proceso')", id).n;
      if (abiertas) throw conflict(`No se puede desactivar: tiene ${abiertas} incidencia(s) asignada(s) sin terminar. Reasígnalas primero.`);
      // RN-04: los equipos a su cargo quedan sin responsable y se registra en su historial.
      for (const e of all('SELECT id FROM equipos WHERE responsable_id = ?', id)) {
        run('UPDATE equipos SET responsable_id = NULL, updated_at = ? WHERE id = ?', now(), e.id);
        logEquipo(e.id, 'Responsable', actual.nombre, '— (usuario desactivado)', actor.nombre);
      }
    }

    run('UPDATE usuarios SET email=?, nombre=?, rol=?, departamento_id=?, telefono=?, activo=? WHERE id=?', d.email, d.nombre, d.rol, d.departamento_id, d.telefono ?? '', d.activo, id);
    if (d.rol === 'tecnico') asegurarTecnico(id);
    else run('UPDATE tecnicos SET activo = 0 WHERE usuario_id = ?', id);
    if (d.password) {
      const error = validarPolitica(d.password);
      if (error) throw badRequest(error, { password: error });
      run('UPDATE usuarios SET password_hash = ?, debe_cambiar_password = 1, intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id = ?', hashPassword(d.password), id);
      auditar(actor, 'usuario.reset_password', 'usuarios', id, actual.email);
    }
    if (actual.rol !== d.rol) auditar(actor, 'usuario.cambio_rol', 'usuarios', id, `${actual.rol} → ${d.rol}`);
    if (actual.activo !== (d.activo ? 1 : 0)) auditar(actor, d.activo ? 'usuario.activar' : 'usuario.desactivar', 'usuarios', id, actual.email);
    return obtenerUsuario(id);
  });
}

export function cambiarPassword(actor, { actual, nueva }) {
  const u = get('SELECT password_hash FROM usuarios WHERE id = ?', actor.id);
  if (!verificarPassword(actual, u.password_hash)) throw badRequest('La contraseña actual no es correcta.', { actual: 'La contraseña actual no es correcta.' });
  const error = validarPolitica(nueva);
  if (error) throw badRequest(error, { nueva: error });
  if (actual === nueva) throw badRequest('La nueva contraseña debe ser distinta de la actual.');
  run('UPDATE usuarios SET password_hash = ?, debe_cambiar_password = 0 WHERE id = ?', hashPassword(nueva), actor.id);
  auditar(actor, 'usuario.cambio_password', 'usuarios', actor.id);
  return { ok: true };
}

// ---------------------------- Catálogo de técnicos ---------------------------
export function listarTecnicos() {
  return all(
    `SELECT t.*, u.nombre, u.email, u.telefono, u.activo AS usuario_activo,
       (SELECT COUNT(*) FROM incidencias i WHERE i.tecnico_id = t.usuario_id) AS total_asignadas,
       (SELECT COUNT(*) FROM incidencias i WHERE i.tecnico_id = t.usuario_id AND i.estado = 'Asignada') AS pendientes,
       (SELECT COUNT(*) FROM incidencias i WHERE i.tecnico_id = t.usuario_id AND i.estado = 'En proceso') AS en_proceso,
       (SELECT COUNT(*) FROM incidencias i WHERE i.tecnico_id = t.usuario_id AND i.fecha_terminada IS NOT NULL) AS terminadas,
       (SELECT COUNT(*) FROM incidencias i WHERE i.tecnico_id = t.usuario_id AND i.calificacion IS NOT NULL) AS calificadas,
       (SELECT ROUND(AVG(i.calificacion), 2) FROM incidencias i WHERE i.tecnico_id = t.usuario_id AND i.calificacion IS NOT NULL) AS calificacion_promedio
     FROM tecnicos t JOIN usuarios u ON u.id = t.usuario_id AND u.rol = 'tecnico'
     ORDER BY t.orden_rotacion`
  ).map((t) => ({ ...t, especialidades: parseJson(t.especialidades, []) }));
}

export function actualizarTecnico(actor, usuarioId, d) {
  const t = get('SELECT usuario_id FROM tecnicos WHERE usuario_id = ?', usuarioId);
  if (!t) throw notFound('El técnico no existe.');
  const choque = get('SELECT usuario_id FROM tecnicos WHERE orden_rotacion = ? AND usuario_id <> ?', d.orden_rotacion, usuarioId);
  if (choque) throw conflict('Otro técnico ya tiene ese turno de rotación. Usa un número distinto.');
  run('UPDATE tecnicos SET especialidades=?, activo=?, disponible=?, orden_rotacion=?, observaciones=? WHERE usuario_id=?', JSON.stringify(d.especialidades), d.activo, d.disponible, d.orden_rotacion, d.observaciones ?? '', usuarioId);
  auditar(actor, 'tecnico.actualizar', 'tecnicos', usuarioId);
  return listarTecnicos().find((x) => x.usuario_id === usuarioId);
}

// -------------------- Catálogo de responsables de CIs -----------------------
export function listarResponsables() {
  return all(
    `SELECT u.id, u.nombre, u.email, u.telefono, u.activo, d.nombre AS departamento_nombre,
       (SELECT COUNT(*) FROM equipos e WHERE e.responsable_id = u.id) AS total_equipos,
       (SELECT COUNT(*) FROM equipos e WHERE e.responsable_id = u.id AND e.estado = 'En reparación') AS en_reparacion,
       (SELECT COUNT(*) FROM incidencias i JOIN equipos e ON e.id = i.equipo_id WHERE e.responsable_id = u.id AND i.estado IN ('Enviada','Asignada','En proceso','Terminada')) AS incidencias_abiertas
     FROM usuarios u LEFT JOIN departamentos d ON d.id = u.departamento_id
     WHERE u.activo = 1 OR EXISTS (SELECT 1 FROM equipos e WHERE e.responsable_id = u.id)
     ORDER BY total_equipos DESC, u.nombre`
  );
}
