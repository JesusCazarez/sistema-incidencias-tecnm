import { all, get, run, tx, siguiente } from '../db.js';
import { now, hoy } from '../clock.js';
import { badRequest, conflict, notFound } from '../http/errors.js';
import { uuid, parseJson, auditar } from './comun.js';
import { validarEspecificaciones } from './plantilla.js';

const SELECT_EQUIPO = `
  SELECT e.*, t.nombre AS tipo_nombre, t.plantilla_json, m.nombre AS marca_nombre,
         i.nombre AS ubicacion_nombre, i.edificio AS ubicacion_edificio, u.nombre AS responsable_nombre,
         (SELECT COUNT(*) FROM incidencias x WHERE x.equipo_id = e.id) AS total_incidencias,
         (SELECT COUNT(*) FROM incidencias x WHERE x.equipo_id = e.id AND x.estado IN ('Enviada','Asignada','En proceso','Terminada')) AS incidencias_abiertas
  FROM equipos e
  JOIN tipos_equipo t ON t.id = e.tipo_id
  JOIN marcas m ON m.id = e.marca_id
  LEFT JOIN instalaciones i ON i.id = e.ubicacion_id
  LEFT JOIN usuarios u ON u.id = e.responsable_id`;

export function formatear(e) {
  if (!e) return e;
  const { plantilla_json, ...resto } = e;
  return { ...resto, especificaciones: parseJson(e.especificaciones, {}), plantilla: parseJson(plantilla_json, { campos: [] }) };
}

export function obtenerEquipo(id) {
  const e = get(`${SELECT_EQUIPO} WHERE e.id = ?`, id);
  if (!e) throw notFound('El equipo no existe.');
  return formatear(e);
}

export function listarEquipos(f = {}) {
  const cond = [];
  const p = [];
  if (f.q) {
    cond.push('(e.codigo_inventario LIKE ? OR e.serie LIKE ? OR e.modelo LIKE ? OR m.nombre LIKE ? OR i.nombre LIKE ?)');
    const like = `%${f.q}%`;
    p.push(like, like, like, like, like);
  }
  for (const [campo, col] of [['tipo_id', 'e.tipo_id'], ['marca_id', 'e.marca_id'], ['ubicacion_id', 'e.ubicacion_id'], ['responsable_id', 'e.responsable_id'], ['estado', 'e.estado']]) {
    if (f[campo]) {
      cond.push(`${col} = ?`);
      p.push(f[campo]);
    }
  }
  if (f.sin_responsable === '1') cond.push('e.responsable_id IS NULL');
  if (f.activos === '1') cond.push("e.estado <> 'Baja'");
  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
  const limite = Math.min(Math.max(Number(f.limit) || 25, 1), 200);
  const pagina = Math.max(Number(f.page) || 1, 1);
  const total = get(`SELECT COUNT(*) AS n FROM equipos e JOIN marcas m ON m.id = e.marca_id LEFT JOIN instalaciones i ON i.id = e.ubicacion_id ${where}`, ...p).n;
  const filas = all(`${SELECT_EQUIPO} ${where} ORDER BY e.codigo_inventario LIMIT ? OFFSET ?`, ...p, limite, (pagina - 1) * limite).map(formatear);
  return { datos: filas, total, pagina, limite, paginas: Math.max(Math.ceil(total / limite), 1) };
}

export function logEquipo(equipoId, campo, anterior, nuevo, usuarioNombre) {
  run(
    'INSERT INTO equipo_historial (id, equipo_id, campo, anterior, nuevo, usuario_nombre, fecha) VALUES (?,?,?,?,?,?,?)',
    uuid(), equipoId, campo, String(anterior ?? '—') || '—', String(nuevo ?? '—') || '—', usuarioNombre, now()
  );
}

function validarDatos(d, idActual = null) {
  const tipo = get('SELECT * FROM tipos_equipo WHERE id = ?', d.tipo_id);
  if (!tipo) throw badRequest('El tipo de equipo no existe.');
  if (!get('SELECT id FROM marcas WHERE id = ?', d.marca_id)) throw badRequest('La marca no existe.');
  if (d.ubicacion_id && !get('SELECT id FROM instalaciones WHERE id = ?', d.ubicacion_id)) throw badRequest('La ubicación no existe.');
  if (d.responsable_id && !get('SELECT id FROM usuarios WHERE id = ? AND activo = 1', d.responsable_id)) throw badRequest('El responsable no existe o está desactivado.');
  if (d.fecha_compra && d.fecha_compra > hoy()) throw badRequest('La fecha de compra no puede ser futura.', { fecha_compra: 'La fecha de compra no puede ser futura.' });
  if (d.fecha_compra && d.garantia_hasta && d.garantia_hasta < d.fecha_compra) throw badRequest('La garantía no puede terminar antes de la fecha de compra.');
  const dup = get('SELECT id FROM equipos WHERE serie = ? AND id <> ?', d.serie, idActual ?? '');
  if (dup) throw conflict('La serie ya está registrada en otro equipo.');
  return validarEspecificaciones(parseJson(tipo.plantilla_json, { campos: [] }), d.especificaciones);
}

export function crearEquipo(actor, d) {
  return tx(() => {
    const specs = validarDatos(d);
    const id = uuid();
    const codigo = `EQ-${String(siguiente('equipo')).padStart(6, '0')}`;
    const t = now();
    run(
      `INSERT INTO equipos (id, codigo_inventario, tipo_id, marca_id, modelo, serie, fecha_compra, garantia_hasta, ubicacion_id, responsable_id, estado, especificaciones, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, codigo, d.tipo_id, d.marca_id, d.modelo, d.serie, d.fecha_compra, d.garantia_hasta, d.ubicacion_id, d.responsable_id, d.estado, JSON.stringify(specs), t, t
    );
    logEquipo(id, 'Registro', '—', `Alta del equipo ${codigo}`, actor.nombre);
    auditar(actor, 'equipo.crear', 'equipos', id, codigo);
    return obtenerEquipo(id);
  });
}

const ETIQUETAS = {
  tipo_id: 'Tipo', marca_id: 'Marca', modelo: 'Modelo', serie: 'Serie', fecha_compra: 'Fecha de compra',
  garantia_hasta: 'Garantía hasta', ubicacion_id: 'Ubicación', responsable_id: 'Responsable', estado: 'Estado',
};

function legible(campo, valor) {
  if (valor === null || valor === undefined || valor === '') return '—';
  if (campo === 'tipo_id') return get('SELECT nombre FROM tipos_equipo WHERE id = ?', valor)?.nombre ?? valor;
  if (campo === 'marca_id') return get('SELECT nombre FROM marcas WHERE id = ?', valor)?.nombre ?? valor;
  if (campo === 'ubicacion_id') return get('SELECT nombre FROM instalaciones WHERE id = ?', valor)?.nombre ?? valor;
  if (campo === 'responsable_id') return get('SELECT nombre FROM usuarios WHERE id = ?', valor)?.nombre ?? valor;
  return valor;
}

/** RN-06: cada cambio en un CI queda registrado (quién, cuándo, valor anterior y nuevo). */
export function actualizarEquipo(actor, id, d) {
  return tx(() => {
    const actual = obtenerEquipo(id);
    const specs = validarDatos(d, id);
    run(
      `UPDATE equipos SET tipo_id=?, marca_id=?, modelo=?, serie=?, fecha_compra=?, garantia_hasta=?, ubicacion_id=?, responsable_id=?, estado=?, especificaciones=?, updated_at=? WHERE id=?`,
      d.tipo_id, d.marca_id, d.modelo, d.serie, d.fecha_compra, d.garantia_hasta, d.ubicacion_id, d.responsable_id, d.estado, JSON.stringify(specs), now(), id
    );
    for (const campo of Object.keys(ETIQUETAS)) {
      const a = actual[campo] ?? null;
      const n = d[campo] ?? null;
      if (a !== n) logEquipo(id, ETIQUETAS[campo], legible(campo, a), legible(campo, n), actor.nombre);
    }
    for (const k of new Set([...Object.keys(actual.especificaciones), ...Object.keys(specs)])) {
      if ((actual.especificaciones[k] ?? '') !== (specs[k] ?? '')) logEquipo(id, k, actual.especificaciones[k] ?? '—', specs[k] ?? '—', actor.nombre);
    }
    auditar(actor, 'equipo.actualizar', 'equipos', id, actual.codigo_inventario);
    return obtenerEquipo(id);
  });
}

export function eliminarEquipo(actor, id) {
  const e = obtenerEquipo(id);
  if (e.total_incidencias > 0) throw conflict('No se puede eliminar: el equipo tiene incidencias en su historial. Cámbialo a estado "Baja".');
  run('DELETE FROM equipos WHERE id = ?', id);
  auditar(actor, 'equipo.eliminar', 'equipos', id, e.codigo_inventario);
  return { ok: true };
}

/** Reasignación masiva de responsable (catálogo de responsables de CIs). */
export function reasignarResponsable(actor, { de_usuario_id, a_usuario_id, equipo_ids }) {
  return tx(() => {
    const destino = a_usuario_id ? get('SELECT id, nombre FROM usuarios WHERE id = ? AND activo = 1', a_usuario_id) : null;
    if (a_usuario_id && !destino) throw badRequest('El nuevo responsable no existe o está desactivado.');
    const origen = get('SELECT nombre FROM usuarios WHERE id = ?', de_usuario_id);
    if (!origen) throw badRequest('El responsable actual no existe.');
    let equipos = all('SELECT id, codigo_inventario FROM equipos WHERE responsable_id = ?', de_usuario_id);
    if (Array.isArray(equipo_ids) && equipo_ids.length) equipos = equipos.filter((e) => equipo_ids.includes(e.id));
    for (const e of equipos) {
      run('UPDATE equipos SET responsable_id = ?, updated_at = ? WHERE id = ?', destino?.id ?? null, now(), e.id);
      logEquipo(e.id, 'Responsable', origen.nombre, destino?.nombre ?? '—', actor.nombre);
    }
    auditar(actor, 'equipo.reasignar_responsable', 'usuarios', de_usuario_id, `${equipos.length} equipos → ${destino?.nombre ?? 'sin responsable'}`);
    return { reasignados: equipos.length };
  });
}

/** Bitácora (hoja de vida) del CI: configuración + incidencias + refacciones, en una sola línea de tiempo. */
export function bitacoraEquipo(equipoId) {
  obtenerEquipo(equipoId);
  const cambios = all('SELECT * FROM equipo_historial WHERE equipo_id = ?', equipoId).map((h) => ({
    fecha: h.fecha, tipo: 'configuracion', titulo: `Cambio de ${h.campo}`,
    detalle: h.campo === 'Registro' ? h.nuevo : `${h.anterior} → ${h.nuevo}`, usuario: h.usuario_nombre,
  }));
  const eventos = all(
    `SELECT h.*, i.folio, i.id AS inc_id FROM incidencia_historial h JOIN incidencias i ON i.id = h.incidencia_id WHERE i.equipo_id = ?`,
    equipoId
  ).map((h) => ({
    fecha: h.fecha, tipo: 'incidencia', titulo: `${h.folio}: ${h.estado_nuevo}`,
    detalle: h.nota, usuario: h.usuario_nombre, incidencia_id: h.inc_id, folio: h.folio,
  }));
  const refacciones = all(
    `SELECT r.*, f.nombre, f.unidad, i.folio, i.id AS inc_id FROM incidencia_refacciones r
     JOIN refacciones f ON f.id = r.refaccion_id JOIN incidencias i ON i.id = r.incidencia_id WHERE i.equipo_id = ?`,
    equipoId
  ).map((r) => ({
    fecha: r.fecha, tipo: 'refaccion', titulo: `Refacción usada en ${r.folio}`,
    detalle: `${r.cantidad} ${r.unidad}(s) de ${r.nombre}`, usuario: r.usuario_nombre, incidencia_id: r.inc_id, folio: r.folio,
  }));
  return [...cambios, ...eventos, ...refacciones].sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
}
