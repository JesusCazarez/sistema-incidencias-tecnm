import { all, get, run, tx, siguiente } from '../db.js';
import { now } from '../clock.js';
import { badRequest, conflict, forbidden, notFound } from '../http/errors.js';
import { uuid, esPrivilegiado, notificar, idsPorRol, auditar, duracionTexto } from './comun.js';
import { obtenerEquipo, logEquipo } from './equipos.js';
import { sugerirTecnico, fijarUltimoOrden } from './rotacion.js';
import { buscarCoincidencias, tecnicosConExperiencia } from './conocimiento.js';
import { problemasDeIncidencia } from './problemas.js';

const ABIERTAS = ['Enviada', 'Asignada', 'En proceso', 'Terminada'];

const BASE = `
  SELECT i.*, e.codigo_inventario, e.modelo AS equipo_modelo, e.serie AS equipo_serie, e.responsable_id,
         mk.nombre AS marca_nombre, te.nombre AS tipo_nombre,
         s.nombre AS servicio_nombre, s.categoria AS servicio_categoria, s.tiempo_estimado_min,
         sol.nombre AS solicitante_nombre, d.nombre AS departamento_nombre,
         tec.nombre AS tecnico_nombre, resp.nombre AS responsable_nombre, ub.nombre AS ubicacion_nombre,
         e.tipo_id, ec.clave AS error_conocido_clave, ec.titulo AS error_conocido_titulo
  FROM incidencias i
  JOIN equipos e ON e.id = i.equipo_id
  JOIN marcas mk ON mk.id = e.marca_id
  JOIN tipos_equipo te ON te.id = e.tipo_id
  JOIN servicios s ON s.id = i.servicio_id
  JOIN usuarios sol ON sol.id = i.solicitante_id
  LEFT JOIN departamentos d ON d.id = i.departamento_id
  LEFT JOIN usuarios tec ON tec.id = i.tecnico_id
  LEFT JOIN usuarios resp ON resp.id = e.responsable_id
  LEFT JOIN instalaciones ub ON ub.id = e.ubicacion_id
  LEFT JOIN errores_conocidos ec ON ec.id = i.error_conocido_id`;

const PESO_PRIORIDAD = "CASE i.prioridad WHEN 'Crítica' THEN 0 WHEN 'Alta' THEN 1 WHEN 'Media' THEN 2 ELSE 3 END";

// ------------------------------- Consultas ----------------------------------
export function listarIncidencias(actor, f = {}) {
  const cond = [];
  const p = [];
  if (!esPrivilegiado(actor)) {
    cond.push('(i.solicitante_id = ? OR i.tecnico_id = ? OR e.responsable_id = ?)');
    p.push(actor.id, actor.id, actor.id);
  }
  if (f.estado) {
    const estados = String(f.estado).split(',').filter(Boolean);
    cond.push(`i.estado IN (${estados.map(() => '?').join(',')})`);
    p.push(...estados);
  }
  if (f.abiertas === '1') cond.push(`i.estado IN (${ABIERTAS.map((x) => `'${x}'`).join(',')})`);
  if (f.mias === '1') {
    cond.push('i.tecnico_id = ?');
    p.push(actor.id);
  }
  if (f.mis_solicitudes === '1') {
    cond.push('i.solicitante_id = ?');
    p.push(actor.id);
  }
  if (f.sin_tecnico === '1') cond.push('i.tecnico_id IS NULL');
  if (f.sin_comparar === '1') cond.push('i.fecha_comparacion IS NULL');
  if (f.error_conocido_id) {
    cond.push('i.error_conocido_id = ?');
    p.push(f.error_conocido_id);
  }
  for (const [campo, col] of [['tecnico_id', 'i.tecnico_id'], ['departamento_id', 'i.departamento_id'], ['servicio_id', 'i.servicio_id'], ['equipo_id', 'i.equipo_id'], ['prioridad', 'i.prioridad']]) {
    if (f[campo]) {
      cond.push(`${col} = ?`);
      p.push(f[campo]);
    }
  }
  if (f.desde) {
    cond.push('substr(i.fecha_envio, 1, 10) >= ?');
    p.push(f.desde);
  }
  if (f.hasta) {
    cond.push('substr(i.fecha_envio, 1, 10) <= ?');
    p.push(f.hasta);
  }
  if (f.q) {
    cond.push('(i.folio LIKE ? OR i.descripcion LIKE ? OR e.codigo_inventario LIKE ? OR e.serie LIKE ? OR e.modelo LIKE ?)');
    const like = `%${f.q}%`;
    p.push(like, like, like, like, like);
  }
  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
  const limite = Math.min(Math.max(Number(f.limit) || 25, 1), 500);
  const pagina = Math.max(Number(f.page) || 1, 1);
  const orden = f.orden === 'prioridad' ? `${PESO_PRIORIDAD}, i.fecha_envio ASC` : 'i.fecha_envio DESC';
  const total = get(`SELECT COUNT(*) AS n FROM incidencias i JOIN equipos e ON e.id = i.equipo_id ${where}`, ...p).n;
  const datos = all(`${BASE} ${where} ORDER BY ${orden} LIMIT ? OFFSET ?`, ...p, limite, (pagina - 1) * limite);
  return { datos, total, pagina, limite, paginas: Math.max(Math.ceil(total / limite), 1) };
}

function cargar(actor, id) {
  const inc = get(`${BASE} WHERE i.id = ?`, id);
  if (!inc) throw notFound('La incidencia no existe.');
  const r = {
    priv: esPrivilegiado(actor),
    admin: actor.rol === 'admin',
    tec: inc.tecnico_id === actor.id,
    sol: inc.solicitante_id === actor.id,
    resp: inc.responsable_id === actor.id,
  };
  r.participante = r.priv || r.tec || r.sol || r.resp;
  if (!r.participante) throw forbidden('No tienes acceso a esta incidencia.');
  return { inc, r };
}

function contactoConfirmado(incidenciaId) {
  return get("SELECT * FROM incidencia_contactos WHERE incidencia_id = ? AND estado = 'confirmada' ORDER BY actualizado_en DESC LIMIT 1", incidenciaId);
}

/** Acciones que el usuario puede ejecutar ahora (la interfaz solo muestra estas). */
function acciones(inc, r) {
  const trabaja = r.tec || r.admin;
  const a = {
    asignar: r.priv && inc.estado === 'Enviada',
    reasignar: r.priv && ['Asignada', 'En proceso'].includes(inc.estado),
    cancelar: (r.sol || r.priv) && ['Enviada', 'Asignada'].includes(inc.estado),
    proponer_contacto: (r.tec || r.priv) && ['Asignada', 'En proceso'].includes(inc.estado),
    responder_contacto: r.participante && ['Asignada', 'En proceso'].includes(inc.estado),
    iniciar: r.tec && inc.estado === 'Asignada',
    trabajar: trabaja && inc.estado === 'En proceso',
    terminar: r.tec && inc.estado === 'En proceso',
    liberar: (r.sol || r.resp || r.admin) && inc.estado === 'Terminada',
    reabrir: (r.sol || r.resp || r.admin) && inc.estado === 'Terminada',
    calificar: r.sol && inc.estado === 'Liberada',
    comentar: r.participante,
    // Gestión de problemas: comparar contra la base de conocimiento y mandar a investigar.
    comparar: (r.priv && ['Enviada', 'Asignada', 'En proceso'].includes(inc.estado)) || (r.tec && ['Asignada', 'En proceso'].includes(inc.estado)),
    investigar: r.priv && inc.estado !== 'Cancelada',
  };
  if (a.iniciar && !contactoConfirmado(inc.id)) a.iniciar_bloqueado = 'Primero acuerda y confirma con el responsable la hora de atención.';
  return a;
}

export function detalleIncidencia(actor, id) {
  const { inc, r } = cargar(actor, id);
  const equipo = obtenerEquipo(inc.equipo_id);
  const out = {
    incidencia: inc,
    equipo,
    historial: all('SELECT * FROM incidencia_historial WHERE incidencia_id = ? ORDER BY fecha, rowid', id),
    contactos: all(
      `SELECT c.*, t.nombre AS tecnico_nombre, r.nombre AS responsable_nombre FROM incidencia_contactos c
       JOIN usuarios t ON t.id = c.tecnico_id LEFT JOIN usuarios r ON r.id = c.responsable_id
       WHERE c.incidencia_id = ? ORDER BY c.fecha_contacto, c.rowid`, id),
    asignaciones: all('SELECT a.*, u.nombre AS tecnico_nombre FROM asignaciones_tecnico a JOIN usuarios u ON u.id = a.tecnico_id WHERE a.incidencia_id = ? ORDER BY a.fecha, a.rowid', id),
    refacciones: all(
      `SELECT x.*, f.codigo, f.nombre, f.unidad FROM incidencia_refacciones x JOIN refacciones f ON f.id = x.refaccion_id
       WHERE x.incidencia_id = ? ORDER BY x.fecha, x.rowid`, id),
    comentarios: all('SELECT * FROM incidencia_comentarios WHERE incidencia_id = ? ORDER BY fecha, rowid', id),
    acciones: acciones(inc, r),
  };
  const veConocimiento = r.priv || r.tec || actor.rol === 'tecnico';
  out.error_conocido = inc.error_conocido_id && veConocimiento ? get('SELECT * FROM errores_conocidos WHERE id = ?', inc.error_conocido_id) : null;
  out.problemas = veConocimiento ? problemasDeIncidencia(id) : [];
  if (out.acciones.comparar) out.coincidencias = buscarCoincidencias(inc);
  if (out.acciones.asignar || out.acciones.reasignar) {
    const sug = sugerirTecnico(inc.servicio_categoria);
    out.sugerencia = sug.tecnico ? { usuario_id: sug.tecnico.usuario_id, nombre: sug.tecnico.nombre, orden_rotacion: sug.tecnico.orden_rotacion, aviso: sug.motivo } : null;
    out.experiencia = tecnicosConExperiencia(inc);
  }
  return out;
}

// ------------------------------- Utilidades ---------------------------------
function log(incidenciaId, anterior, nuevo, actor, nota = '') {
  run(
    'INSERT INTO incidencia_historial (id, incidencia_id, estado_anterior, estado_nuevo, usuario_nombre, nota, fecha) VALUES (?,?,?,?,?,?,?)',
    uuid(), incidenciaId, anterior ?? '—', nuevo, actor.nombre, nota, now()
  );
}

function transicion(inc, nuevo, actor, nota, sets = {}) {
  const cols = Object.keys(sets);
  run(`UPDATE incidencias SET estado = ?${cols.map((c) => `, ${c} = ?`).join('')} WHERE id = ?`, nuevo, ...cols.map((c) => sets[c]), inc.id);
  log(inc.id, inc.estado, nuevo, actor, nota);
}

function exigirEstado(inc, permitidos, accion) {
  if (!permitidos.includes(inc.estado)) throw conflict(`No se puede ${accion} una incidencia en estado "${inc.estado}".`);
}

function texto(v, min, mensaje) {
  const t = String(v ?? '').trim();
  if (t.length < min) throw badRequest(mensaje);
  return t;
}

function estadoEquipo(equipoId, nuevo, actor, folio) {
  const e = get('SELECT estado FROM equipos WHERE id = ?', equipoId);
  if (!e || e.estado === 'Baja' || e.estado === nuevo) return;
  run('UPDATE equipos SET estado = ?, updated_at = ? WHERE id = ?', nuevo, now(), equipoId);
  logEquipo(equipoId, 'Estado', e.estado, nuevo, `${actor.nombre} (${folio})`);
}

const involucrados = (inc) => [inc.solicitante_id, inc.responsable_id, inc.tecnico_id];

// ------------------------------- Creación -----------------------------------
export function crearIncidencia(actor, d) {
  return tx(() => {
    const equipo = get('SELECT * FROM equipos WHERE id = ?', d.equipo_id);
    if (!equipo) throw badRequest('El equipo no existe.');
    if (equipo.estado === 'Baja') throw conflict('El equipo está dado de baja y no admite incidencias.');
    const servicio = get('SELECT * FROM servicios WHERE id = ? AND activo = 1', d.servicio_id);
    if (!servicio) throw badRequest('El servicio no existe o está inactivo.');
    if (servicio.tipo_equipo_id && servicio.tipo_equipo_id !== equipo.tipo_id) throw badRequest('Ese servicio no aplica al tipo de equipo seleccionado.');
    const dup = get(`SELECT folio FROM incidencias WHERE equipo_id = ? AND servicio_id = ? AND estado IN (${ABIERTAS.map((x) => `'${x}'`).join(',')})`, d.equipo_id, d.servicio_id);
    if (dup) throw conflict(`Ya existe una incidencia abierta para este equipo y servicio (${dup.folio}).`);
    const descripcion = texto(d.descripcion, 10, 'Describe el problema con al menos 10 caracteres.');

    const id = uuid();
    const anio = now().slice(0, 4);
    const folio = `INC-${anio}-${String(siguiente(`folio-${anio}`)).padStart(6, '0')}`;
    run(
      `INSERT INTO incidencias (id, folio, equipo_id, servicio_id, solicitante_id, departamento_id, estado, prioridad, descripcion, fecha_envio)
       VALUES (?,?,?,?,?,?, 'Enviada', ?,?,?)`,
      id, folio, d.equipo_id, d.servicio_id, actor.id, actor.departamento_id, servicio.prioridad, descripcion, now()
    );
    log(id, '—', 'Enviada', actor, 'Incidencia registrada.');
    const jefes = idsPorRol('jefe_taller');
    notificar(jefes.length ? jefes : idsPorRol('admin'), `Nueva incidencia ${folio} por asignar (${servicio.nombre}).`, id, actor.id);
    return detalleIncidencia(actor, id);
  });
}

// ------------------------------- Asignación ---------------------------------
export function asignar(actor, id, d) {
  return tx(() => {
    const { inc, r } = cargar(actor, id);
    if (!r.priv) throw forbidden('Solo el jefe de taller puede asignar incidencias.');
    const reasigna = ['Asignada', 'En proceso'].includes(inc.estado);
    if (!reasigna) exigirEstado(inc, ['Enviada'], 'asignar');

    const sug = sugerirTecnico(inc.servicio_categoria);
    let tecnicoId = d.tecnico_id;
    if (!tecnicoId) {
      if (!sug.tecnico) throw conflict('No hay técnicos activos y disponibles para asignar.');
      tecnicoId = sug.tecnico.usuario_id;
    }
    const tec = get(
      `SELECT t.orden_rotacion, t.disponible, u.nombre FROM tecnicos t JOIN usuarios u ON u.id = t.usuario_id
       WHERE t.usuario_id = ? AND t.activo = 1 AND u.activo = 1 AND u.rol = 'tecnico'`, tecnicoId);
    if (!tec) throw badRequest('El técnico no existe o no está activo.');
    if (!tec.disponible) throw conflict(`${tec.nombre} está marcado como no disponible.`);

    let metodo;
    let motivo = String(d.motivo ?? '').trim();
    const exp = reasigna ? null : tecnicosConExperiencia(inc).tecnicos.find((t) => t.usuario_id === tecnicoId);
    if (reasigna) {
      if (tecnicoId === inc.tecnico_id) throw badRequest('La incidencia ya está asignada a ese técnico.');
      motivo = texto(motivo, 5, 'Indica el motivo de la reasignación.');
      metodo = 'reasignacion';
    } else if (sug.tecnico && tecnicoId === sug.tecnico.usuario_id) {
      metodo = 'rotacion';
    } else if (exp) {
      // Técnico que ya resolvió la misma incidencia (mismo error conocido o mismo servicio y tipo de equipo).
      const tiempo = exp.tiempo_promedio_min !== null ? ` en ${duracionTexto(exp.tiempo_promedio_min)} en promedio${exp.mas_rapido ? ' (el más rápido)' : ''}` : '';
      const base = inc.error_conocido_clave
        ? `${exp.investigo ? 'investigó la causa raíz y ' : ''}resolvió ${exp.resueltas} incidencia(s) del error conocido ${inc.error_conocido_clave}${tiempo}`
        : `resolvió ${exp.resueltas} incidencia(s) del mismo servicio en este tipo de equipo${tiempo}`;
      motivo = motivo ? `${base}. ${motivo}` : base;
      metodo = 'experiencia';
    } else {
      motivo = texto(motivo, 5, 'Estás saltando la rotación: indica el motivo de la asignación manual.');
      metodo = 'manual';
    }

    const prioridad = d.prioridad || inc.prioridad;
    run('UPDATE incidencias SET tecnico_id = ?, asignado_por = ?, fecha_asignacion = ?, prioridad = ? WHERE id = ?', tecnicoId, actor.id, now(), prioridad, id);
    run(
      'INSERT INTO asignaciones_tecnico (id, incidencia_id, tecnico_id, metodo, orden_rotacion, motivo, asignado_por, asignado_por_nombre, fecha) VALUES (?,?,?,?,?,?,?,?,?)',
      uuid(), id, tecnicoId, metodo, tec.orden_rotacion, motivo, actor.id, actor.nombre, now()
    );
    if (metodo === 'rotacion') fijarUltimoOrden(tec.orden_rotacion);

    const etiqueta = { rotacion: 'por rotación', manual: `manualmente (${motivo})`, reasignacion: `como reasignación (${motivo})`, experiencia: `por experiencia (${motivo})` }[metodo];
    if (reasigna) log(id, inc.estado, inc.estado, actor, `Reasignada de ${inc.tecnico_nombre ?? '—'} a ${tec.nombre} ${etiqueta}.`);
    else log(id, 'Enviada', 'Asignada', actor, `Asignada a ${tec.nombre} ${etiqueta}.`);
    if (!reasigna) run("UPDATE incidencias SET estado = 'Asignada' WHERE id = ?", id);

    notificar([tecnicoId], `Se te asignó la incidencia ${inc.folio} (${inc.servicio_nombre}). Contacta al responsable para acordar la hora de atención.`, id, actor.id);
    notificar([inc.solicitante_id, inc.responsable_id], `Tu incidencia ${inc.folio} fue asignada a ${tec.nombre}.`, id, actor.id);
    if (reasigna) notificar([inc.tecnico_id], `La incidencia ${inc.folio} fue reasignada a otro técnico.`, id, actor.id);
    auditar(actor, `incidencia.${metodo}`, 'incidencias', id, `${inc.folio} → ${tec.nombre}`);
    return detalleIncidencia(actor, id);
  });
}

// ----------------- Comparar con la base de conocimiento (errores conocidos) -----------------
/** Paso "Comparar" del proceso: selecciona el error conocido que coincide (o registra que ninguno coincide). */
export function comparar(actor, id, d) {
  return tx(() => {
    const { inc, r } = cargar(actor, id);
    if (!acciones(inc, r).comparar) throw forbidden('No puedes comparar esta incidencia en su estado actual.');
    let nota;
    if (d.error_conocido_id) {
      const ec = get('SELECT id, clave, titulo FROM errores_conocidos WHERE id = ? AND activo = 1', d.error_conocido_id);
      if (!ec) throw badRequest('El error conocido no existe o está inactivo.');
      if (ec.id === inc.error_conocido_id) throw badRequest(`La incidencia ya está vinculada a ${ec.clave}.`);
      run('UPDATE incidencias SET error_conocido_id = ?, fecha_comparacion = ? WHERE id = ?', ec.id, now(), id);
      nota = `Comparada con la base de conocimiento: coincide con el error conocido ${ec.clave} (${ec.titulo}).`;
      if (inc.tecnico_id && !r.tec) notificar([inc.tecnico_id], `${inc.folio} coincide con el error conocido ${ec.clave}: revisa la causa raíz y la solución documentadas.`, id, actor.id);
    } else {
      run('UPDATE incidencias SET error_conocido_id = NULL, fecha_comparacion = ? WHERE id = ?', now(), id);
      nota = inc.error_conocido_id
        ? `Se desvinculó del error conocido ${inc.error_conocido_clave}: no corresponde.`
        : 'Comparada con la base de conocimiento: no coincide con ningún error conocido.';
    }
    log(id, inc.estado, inc.estado, actor, nota);
    return detalleIncidencia(actor, id);
  });
}

// --------------------- Contacto técnico ↔ responsable del CI ----------------
export function proponerContacto(actor, id, d) {
  return tx(() => {
    const { inc, r } = cargar(actor, id);
    if (!(r.tec || r.priv)) throw forbidden('Solo el técnico asignado puede contactar al responsable.');
    exigirEstado(inc, ['Asignada', 'En proceso'], 'registrar contacto en');
    if (!inc.tecnico_id) throw conflict('La incidencia aún no tiene técnico asignado.');
    const destino = inc.responsable_id ?? inc.solicitante_id;
    run("UPDATE incidencia_contactos SET estado = 'rechazada', actualizado_en = ?, notas = notas || char(10) || 'Sustituida por una nueva propuesta.' WHERE incidencia_id = ? AND estado IN ('propuesta','reprogramada')", now(), id);
    run(
      `INSERT INTO incidencia_contactos (id, incidencia_id, tecnico_id, responsable_id, medio, fecha_contacto, hora_atencion_propuesta, estado, notas, actualizado_por, actualizado_en)
       VALUES (?,?,?,?,?,?,?, 'propuesta', ?,?,?)`,
      uuid(), id, inc.tecnico_id, destino, d.medio, now(), d.hora_atencion_propuesta, d.notas ?? '', actor.nombre, now()
    );
    log(id, inc.estado, inc.estado, actor, `Contacto (${d.medio}): se propone atender el ${d.hora_atencion_propuesta.replace('T', ' ')}.`);
    notificar([destino, inc.solicitante_id], `El técnico propone atender ${inc.folio} el ${d.hora_atencion_propuesta.replace('T', ' ')}. Confirma o propón otra hora.`, id, actor.id);
    return detalleIncidencia(actor, id);
  });
}

const TRANSICIONES_CONTACTO = {
  propuesta: ['confirmar', 'reprogramar', 'rechazar'],
  reprogramada: ['confirmar', 'reprogramar', 'rechazar'],
  confirmada: ['reprogramar', 'rechazar'],
};
const RESULTADO_CONTACTO = { confirmar: 'confirmada', reprogramar: 'reprogramada', rechazar: 'rechazada' };

export function responderContacto(actor, id, contactoId, d) {
  return tx(() => {
    const { inc, r } = cargar(actor, id);
    exigirEstado(inc, ['Asignada', 'En proceso'], 'gestionar contactos de');
    const c = get('SELECT * FROM incidencia_contactos WHERE id = ? AND incidencia_id = ?', contactoId, id);
    if (!c) throw notFound('El contacto no existe.');
    if (!TRANSICIONES_CONTACTO[c.estado]?.includes(d.accion)) throw conflict(`El contacto está "${c.estado}"; no se puede ${d.accion}.`);
    const notas = String(d.notas ?? '').trim();
    if (d.accion === 'confirmar') {
      if (c.estado === 'reprogramada' && !(r.tec || r.priv)) throw forbidden('El técnico debe aceptar la nueva hora propuesta.');
      if (c.estado === 'propuesta' && r.tec && !r.resp && !notas) throw badRequest('Anota con quién y por qué medio confirmaste la hora (por ejemplo: "confirmó por llamada").');
    }
    let hora = c.hora_atencion_propuesta;
    if (d.accion === 'reprogramar') {
      if (!d.hora_atencion_propuesta) throw badRequest('Indica la nueva hora de atención.');
      hora = d.hora_atencion_propuesta;
    }
    const nuevo = RESULTADO_CONTACTO[d.accion];
    const nuevasNotas = notas ? `${c.notas ? `${c.notas}\n` : ''}[${actor.nombre}] ${notas}` : c.notas;
    run('UPDATE incidencia_contactos SET estado = ?, hora_atencion_propuesta = ?, notas = ?, actualizado_por = ?, actualizado_en = ? WHERE id = ?', nuevo, hora, nuevasNotas, actor.nombre, now(), contactoId);
    const verbo = { confirmar: 'confirmó', reprogramar: 'propuso otra hora para', rechazar: 'rechazó' }[d.accion];
    log(id, inc.estado, inc.estado, actor, `${actor.nombre} ${verbo} la atención (${hora.replace('T', ' ')})${notas ? `: ${notas}` : '.'}`);
    const otros = r.tec ? [inc.responsable_id, inc.solicitante_id] : [inc.tecnico_id];
    notificar(otros, `${inc.folio}: ${actor.nombre} ${verbo} la hora de atención (${hora.replace('T', ' ')}).`, id, actor.id);
    return detalleIncidencia(actor, id);
  });
}

// ------------------------------ Atención técnica ----------------------------
export function iniciar(actor, id) {
  return tx(() => {
    const { inc, r } = cargar(actor, id);
    if (!r.tec) throw forbidden('Solo el técnico asignado puede iniciar la atención.');
    exigirEstado(inc, ['Asignada'], 'iniciar');
    const c = contactoConfirmado(id);
    if (!c) throw conflict('Antes de iniciar debes acordar y confirmar la hora de atención con el responsable del equipo.');
    run("UPDATE incidencia_contactos SET estado = 'realizada', actualizado_en = ? WHERE id = ?", now(), c.id);
    transicion(inc, 'En proceso', actor, `Atención iniciada (hora acordada: ${c.hora_atencion_propuesta.replace('T', ' ')}).`, { fecha_inicio: now() });
    estadoEquipo(inc.equipo_id, 'En reparación', actor, inc.folio);
    notificar([inc.solicitante_id, inc.responsable_id], `El técnico ${actor.nombre} inició la atención de ${inc.folio}.`, id, actor.id);
    return detalleIncidencia(actor, id);
  });
}

export function guardarAvance(actor, id, d) {
  const { inc, r } = cargar(actor, id);
  if (!(r.tec || r.admin)) throw forbidden('Solo el técnico asignado puede registrar el avance.');
  exigirEstado(inc, ['En proceso'], 'registrar avance en');
  run('UPDATE incidencias SET diagnostico = ?, solucion = ? WHERE id = ?', String(d.diagnostico ?? '').trim(), String(d.solucion ?? '').trim(), id);
  return detalleIncidencia(actor, id);
}

export function usarRefaccion(actor, id, d) {
  return tx(() => {
    const { inc, r } = cargar(actor, id);
    if (!(r.tec || r.admin)) throw forbidden('Solo el técnico asignado puede registrar refacciones.');
    exigirEstado(inc, ['En proceso'], 'registrar refacciones en');
    const f = get('SELECT * FROM refacciones WHERE id = ? AND activo = 1', d.refaccion_id);
    if (!f) throw badRequest('La refacción no existe o está inactiva.');
    if (f.stock_actual < d.cantidad) throw conflict(`Stock insuficiente de "${f.nombre}": hay ${f.stock_actual} ${f.unidad}(s).`);
    const resultante = f.stock_actual - d.cantidad;
    run('UPDATE refacciones SET stock_actual = ? WHERE id = ?', resultante, f.id);
    run('INSERT INTO incidencia_refacciones (id, incidencia_id, refaccion_id, cantidad, costo_unitario, usuario_nombre, fecha) VALUES (?,?,?,?,?,?,?)', uuid(), id, f.id, d.cantidad, f.costo_unitario, actor.nombre, now());
    run('INSERT INTO movimientos_refaccion (id, refaccion_id, tipo, cantidad, stock_resultante, incidencia_id, usuario_nombre, nota, fecha) VALUES (?,?,?,?,?,?,?,?,?)', uuid(), f.id, 'salida', d.cantidad, resultante, id, actor.nombre, `Usada en ${inc.folio}`, now());
    if (resultante <= f.stock_minimo) notificar([...idsPorRol('jefe_taller'), ...idsPorRol('admin')], `Stock bajo de "${f.nombre}": quedan ${resultante} ${f.unidad}(s).`, null, actor.id);
    return detalleIncidencia(actor, id);
  });
}

export function quitarRefaccion(actor, id, usoId) {
  return tx(() => {
    const { inc, r } = cargar(actor, id);
    if (!(r.tec || r.admin)) throw forbidden('Solo el técnico asignado puede corregir las refacciones.');
    exigirEstado(inc, ['En proceso'], 'corregir refacciones en');
    const uso = get('SELECT * FROM incidencia_refacciones WHERE id = ? AND incidencia_id = ?', usoId, id);
    if (!uso) throw notFound('El registro de refacción no existe.');
    const f = get('SELECT stock_actual FROM refacciones WHERE id = ?', uso.refaccion_id);
    const resultante = f.stock_actual + uso.cantidad;
    run('UPDATE refacciones SET stock_actual = ? WHERE id = ?', resultante, uso.refaccion_id);
    run('DELETE FROM incidencia_refacciones WHERE id = ?', usoId);
    run('INSERT INTO movimientos_refaccion (id, refaccion_id, tipo, cantidad, stock_resultante, incidencia_id, usuario_nombre, nota, fecha) VALUES (?,?,?,?,?,?,?,?,?)', uuid(), uso.refaccion_id, 'entrada', uso.cantidad, resultante, id, actor.nombre, `Devolución por corrección en ${inc.folio}`, now());
    return detalleIncidencia(actor, id);
  });
}

export function terminar(actor, id, d) {
  return tx(() => {
    const { inc, r } = cargar(actor, id);
    if (!r.tec) throw forbidden('Solo el técnico asignado puede terminar la incidencia.');
    exigirEstado(inc, ['En proceso'], 'terminar');
    const diagnostico = texto(d.diagnostico ?? inc.diagnostico, 5, 'Registra el diagnóstico antes de terminar.');
    const solucion = texto(d.solucion ?? inc.solucion, 5, 'Describe la solución realizada antes de terminar.');
    transicion(inc, 'Terminada', actor, 'Trabajo terminado. Pendiente de liberación por el responsable.', { diagnostico, solucion, fecha_terminada: now() });
    estadoEquipo(inc.equipo_id, 'Operativo', actor, inc.folio);
    notificar([inc.solicitante_id, inc.responsable_id], `${inc.folio} fue terminada. Revisa el equipo y libera la incidencia (o reábrela si el problema sigue).`, id, actor.id);
    return detalleIncidencia(actor, id);
  });
}

// ------------------------- Liberación y calificación ------------------------
export function liberar(actor, id, d) {
  return tx(() => {
    const { inc, r } = cargar(actor, id);
    if (!(r.sol || r.resp || r.admin)) throw forbidden('Solo el solicitante o el responsable del equipo pueden liberar la incidencia.');
    exigirEstado(inc, ['Terminada'], 'liberar');
    const nota = String(d.nota ?? '').trim();
    transicion(inc, 'Liberada', actor, `Recibida de conformidad${nota ? `: ${nota}` : '.'}`, { fecha_liberada: now() });
    notificar([inc.tecnico_id], `${inc.folio} fue liberada por ${actor.nombre}.`, id, actor.id);
    notificar([inc.solicitante_id], `${inc.folio} fue liberada. Ya puedes calificar la atención.`, id, actor.id);
    return detalleIncidencia(actor, id);
  });
}

export function reabrir(actor, id, d) {
  return tx(() => {
    const { inc, r } = cargar(actor, id);
    if (!(r.sol || r.resp || r.admin)) throw forbidden('Solo el solicitante o el responsable del equipo pueden reabrir la incidencia.');
    exigirEstado(inc, ['Terminada'], 'reabrir');
    const motivo = texto(d.motivo, 5, 'Explica por qué el problema persiste.');
    transicion(inc, 'En proceso', actor, `Reabierta: ${motivo}`, { fecha_terminada: null, veces_reabierta: inc.veces_reabierta + 1 });
    estadoEquipo(inc.equipo_id, 'En reparación', actor, inc.folio);
    notificar([inc.tecnico_id, ...idsPorRol('jefe_taller')], `${inc.folio} fue reabierta: ${motivo}`, id, actor.id);
    return detalleIncidencia(actor, id);
  });
}

export function calificar(actor, id, d) {
  return tx(() => {
    const { inc, r } = cargar(actor, id);
    if (!r.sol) throw forbidden('Solo quien envió la incidencia puede calificar la atención.');
    exigirEstado(inc, ['Liberada'], 'calificar');
    transicion(inc, 'Calificada', actor, `Calificada con ${d.calificacion} de 5.`, {
      calificacion: d.calificacion, comentario_calificacion: String(d.comentario ?? '').trim(), fecha_calificada: now(),
    });
    notificar([inc.tecnico_id], `${actor.nombre} calificó ${inc.folio} con ${d.calificacion} de 5.`, id, actor.id);
    return detalleIncidencia(actor, id);
  });
}

export function cancelar(actor, id, d) {
  return tx(() => {
    const { inc, r } = cargar(actor, id);
    if (!(r.sol || r.priv)) throw forbidden('No puedes cancelar esta incidencia.');
    exigirEstado(inc, ['Enviada', 'Asignada'], 'cancelar');
    const motivo = texto(d.motivo, 5, 'Indica el motivo de la cancelación.');
    transicion(inc, 'Cancelada', actor, `Cancelada: ${motivo}`, { motivo_cancelacion: motivo });
    notificar([inc.tecnico_id, inc.solicitante_id, ...idsPorRol('jefe_taller')], `${inc.folio} fue cancelada: ${motivo}`, id, actor.id);
    return detalleIncidencia(actor, id);
  });
}

export function comentar(actor, id, d) {
  return tx(() => {
    const { inc, r } = cargar(actor, id);
    if (!r.participante) throw forbidden();
    const t = texto(d.texto, 1, 'Escribe un comentario.');
    run('INSERT INTO incidencia_comentarios (id, incidencia_id, usuario_id, usuario_nombre, texto, fecha) VALUES (?,?,?,?,?,?)', uuid(), id, actor.id, actor.nombre, t, now());
    notificar(involucrados(inc), `Nuevo comentario de ${actor.nombre} en ${inc.folio}.`, id, actor.id);
    return detalleIncidencia(actor, id);
  });
}
