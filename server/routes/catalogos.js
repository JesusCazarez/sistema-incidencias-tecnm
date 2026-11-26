import { all, get, run, tx } from '../db.js';
import { now } from '../clock.js';
import { ruta } from '../http/router.js';
import { validar } from '../http/validate.js';
import { badRequest, conflict, created, notFound } from '../http/errors.js';
import { uuid, auditar, parseJson, CATEGORIAS, PRIORIDADES, ROLES } from '../services/comun.js';
import { validarPlantilla } from '../services/plantilla.js';
import { logEquipo } from '../services/equipos.js';
import { listarUsuarios, obtenerUsuario, crearUsuario, actualizarUsuario, listarTecnicos, actualizarTecnico, listarResponsables } from '../services/usuarios.js';
import { estadoRotacion, sugerirTecnico } from '../services/rotacion.js';

const ADMIN = ['admin'];
const GESTION = ['admin', 'jefe_taller'];

/**
 * Fábrica de CRUD para catálogos sencillos.
 * Lectura: cualquier usuario con sesión. Escritura: roles indicados.
 */
function crud({ ruta: base, tabla, esquema, orden, escritura = ADMIN, conFecha = false, etiqueta, antesDeBorrar, select }) {
  const campos = Object.keys(esquema);
  const sel = select ?? `SELECT * FROM ${tabla}`;

  ruta('GET', base, () => all(`${sel} ORDER BY ${orden}`));
  ruta('GET', `${base}/:id`, ({ params }) => {
    const r = get(`${sel} WHERE ${tabla}.id = ?`, params.id);
    if (!r) throw notFound();
    return r;
  });
  ruta('POST', base, { roles: escritura }, ({ body, user }) => {
    const d = validar(body, esquema);
    const id = uuid();
    const cols = ['id', ...campos, ...(conFecha ? ['created_at'] : [])];
    run(`INSERT INTO ${tabla} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, id, ...campos.map((c) => d[c]), ...(conFecha ? [now()] : []));
    auditar(user, `${tabla}.crear`, tabla, id, d.nombre ?? d.clave ?? '');
    return created(get(`${sel} WHERE ${tabla}.id = ?`, id));
  });
  ruta('PUT', `${base}/:id`, { roles: escritura }, ({ params, body, user }) => {
    if (!get(`SELECT id FROM ${tabla} WHERE id = ?`, params.id)) throw notFound();
    const d = validar(body, esquema);
    run(`UPDATE ${tabla} SET ${campos.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, ...campos.map((c) => d[c]), params.id);
    auditar(user, `${tabla}.actualizar`, tabla, params.id, d.nombre ?? d.clave ?? '');
    return get(`${sel} WHERE ${tabla}.id = ?`, params.id);
  });
  ruta('DELETE', `${base}/:id`, { roles: escritura }, ({ params, user }) => {
    const r = get(`SELECT * FROM ${tabla} WHERE id = ?`, params.id);
    if (!r) throw notFound();
    try {
      tx(() => {
        if (antesDeBorrar) antesDeBorrar(r, user);
        run(`DELETE FROM ${tabla} WHERE id = ?`, params.id);
      });
    } catch (e) {
      if (/FOREIGN KEY/.test(e.message)) throw conflict(`No se puede eliminar ${etiqueta} "${r.nombre ?? r.clave}": está en uso por otros registros.`);
      throw e;
    }
    auditar(user, `${tabla}.eliminar`, tabla, params.id, r.nombre ?? r.clave ?? '');
    return { ok: true };
  });
}

export function registrarRutasCatalogos() {
  crud({
    ruta: '/api/departamentos', tabla: 'departamentos', orden: 'nombre', conFecha: true, etiqueta: 'el departamento',
    esquema: {
      clave: { tipo: 'texto', requerido: true, max: 20, etiqueta: 'La clave' },
      nombre: { tipo: 'texto', requerido: true, max: 120, etiqueta: 'El nombre' },
      jefe_id: { tipo: 'id', etiqueta: 'El jefe' },
    },
  });

  crud({
    ruta: '/api/instalaciones', tabla: 'instalaciones', orden: 'edificio, nombre', conFecha: true, escritura: GESTION, etiqueta: 'la ubicación',
    esquema: {
      nombre: { tipo: 'texto', requerido: true, max: 120, etiqueta: 'El nombre' },
      edificio: { tipo: 'texto', max: 120, etiqueta: 'El edificio' },
    },
    // RN-04: los equipos de una ubicación eliminada quedan sin ubicación y se deja constancia.
    antesDeBorrar: (r, user) => {
      for (const e of all('SELECT id FROM equipos WHERE ubicacion_id = ?', r.id)) logEquipo(e.id, 'Ubicación', r.nombre, '— (ubicación eliminada)', user.nombre);
    },
  });

  crud({
    ruta: '/api/marcas', tabla: 'marcas', orden: 'nombre', conFecha: true, escritura: GESTION, etiqueta: 'la marca',
    esquema: { nombre: { tipo: 'texto', requerido: true, max: 80, etiqueta: 'El nombre' } },
  });

  crud({
    ruta: '/api/servicios', tabla: 'servicios', orden: 'categoria, nombre', escritura: GESTION, etiqueta: 'el servicio',
    select: 'SELECT servicios.*, (SELECT nombre FROM tipos_equipo t WHERE t.id = servicios.tipo_equipo_id) AS tipo_equipo_nombre FROM servicios',
    esquema: {
      clave: { tipo: 'texto', requerido: true, max: 30, etiqueta: 'La clave' },
      nombre: { tipo: 'texto', requerido: true, max: 160, etiqueta: 'El nombre' },
      descripcion: { tipo: 'texto', max: 500, etiqueta: 'La descripción' },
      categoria: { tipo: 'texto', requerido: true, enum: CATEGORIAS, etiqueta: 'La categoría' },
      tipo_equipo_id: { tipo: 'id', etiqueta: 'El tipo de equipo' },
      prioridad: { tipo: 'texto', requerido: true, enum: PRIORIDADES, etiqueta: 'La prioridad' },
      tiempo_estimado_min: { tipo: 'entero', requerido: true, min: 5, max: 10080, etiqueta: 'El tiempo estimado' },
      activo: { tipo: 'bool', defecto: true },
    },
  });

  // ------------------------- Tipos de equipo (plantilla) ----------------------
  const tipoEsquema = { nombre: { tipo: 'texto', requerido: true, max: 80, etiqueta: 'El nombre' }, plantilla: { tipo: 'objeto', etiqueta: 'La plantilla' } };
  const formatearTipo = (t) => ({ ...t, plantilla: parseJson(t.plantilla_json, { campos: [] }), plantilla_json: undefined });
  const conteo = '(SELECT COUNT(*) FROM equipos e WHERE e.tipo_id = t.id) AS total_equipos';

  ruta('GET', '/api/tipos-equipo', () => all(`SELECT t.*, ${conteo} FROM tipos_equipo t ORDER BY t.nombre`).map(formatearTipo));
  ruta('POST', '/api/tipos-equipo', { roles: ADMIN }, ({ body, user }) => {
    const d = validar(body, tipoEsquema);
    const plantilla = validarPlantilla(d.plantilla ?? { campos: [] });
    const id = uuid();
    run('INSERT INTO tipos_equipo (id, nombre, plantilla_json, created_at) VALUES (?,?,?,?)', id, d.nombre, JSON.stringify(plantilla), now());
    auditar(user, 'tipos_equipo.crear', 'tipos_equipo', id, d.nombre);
    return created(formatearTipo(get(`SELECT t.*, ${conteo} FROM tipos_equipo t WHERE t.id = ?`, id)));
  });
  ruta('PUT', '/api/tipos-equipo/:id', { roles: ADMIN }, ({ params, body, user }) => {
    if (!get('SELECT id FROM tipos_equipo WHERE id = ?', params.id)) throw notFound();
    const d = validar(body, tipoEsquema);
    const plantilla = validarPlantilla(d.plantilla ?? { campos: [] });
    run('UPDATE tipos_equipo SET nombre = ?, plantilla_json = ? WHERE id = ?', d.nombre, JSON.stringify(plantilla), params.id);
    auditar(user, 'tipos_equipo.actualizar', 'tipos_equipo', params.id, d.nombre);
    return formatearTipo(get(`SELECT t.*, ${conteo} FROM tipos_equipo t WHERE t.id = ?`, params.id));
  });
  ruta('DELETE', '/api/tipos-equipo/:id', { roles: ADMIN }, ({ params, user }) => {
    const t = get(`SELECT t.*, ${conteo} FROM tipos_equipo t WHERE t.id = ?`, params.id);
    if (!t) throw notFound();
    if (t.total_equipos > 0) throw conflict(`No se puede eliminar el tipo "${t.nombre}": hay ${t.total_equipos} equipo(s) de este tipo.`);
    run('DELETE FROM tipos_equipo WHERE id = ?', params.id);
    auditar(user, 'tipos_equipo.eliminar', 'tipos_equipo', params.id, t.nombre);
    return { ok: true };
  });

  // ------------------------------- Refacciones -------------------------------
  const refEsquema = {
    codigo: { tipo: 'texto', requerido: true, max: 30, etiqueta: 'El código' },
    nombre: { tipo: 'texto', requerido: true, max: 160, etiqueta: 'El nombre' },
    unidad: { tipo: 'texto', max: 20, defecto: 'pieza', etiqueta: 'La unidad' },
    stock_minimo: { tipo: 'entero', min: 0, defecto: 0, etiqueta: 'El stock mínimo' },
    costo_unitario: { tipo: 'numero', min: 0, defecto: 0, etiqueta: 'El costo unitario' },
    activo: { tipo: 'bool', defecto: true },
  };
  ruta('GET', '/api/refacciones', () => all('SELECT * FROM refacciones ORDER BY nombre'));
  ruta('POST', '/api/refacciones', { roles: GESTION }, ({ body, user }) => {
    const d = validar({ ...body, unidad: body?.unidad || 'pieza' }, { ...refEsquema, stock_inicial: { tipo: 'entero', min: 0, defecto: 0, etiqueta: 'El stock inicial' } });
    const id = uuid();
    tx(() => {
      run('INSERT INTO refacciones (id, codigo, nombre, unidad, stock_actual, stock_minimo, costo_unitario, activo) VALUES (?,?,?,?,?,?,?,?)', id, d.codigo, d.nombre, d.unidad, d.stock_inicial, d.stock_minimo, d.costo_unitario, d.activo);
      if (d.stock_inicial > 0) run('INSERT INTO movimientos_refaccion (id, refaccion_id, tipo, cantidad, stock_resultante, usuario_nombre, nota, fecha) VALUES (?,?,?,?,?,?,?,?)', uuid(), id, 'entrada', d.stock_inicial, d.stock_inicial, user.nombre, 'Existencia inicial', now());
    });
    auditar(user, 'refacciones.crear', 'refacciones', id, d.nombre);
    return created(get('SELECT * FROM refacciones WHERE id = ?', id));
  });
  ruta('PUT', '/api/refacciones/:id', { roles: GESTION }, ({ params, body, user }) => {
    if (!get('SELECT id FROM refacciones WHERE id = ?', params.id)) throw notFound();
    const d = validar({ ...body, unidad: body?.unidad || 'pieza' }, refEsquema);
    run('UPDATE refacciones SET codigo=?, nombre=?, unidad=?, stock_minimo=?, costo_unitario=?, activo=? WHERE id=?', d.codigo, d.nombre, d.unidad, d.stock_minimo, d.costo_unitario, d.activo, params.id);
    auditar(user, 'refacciones.actualizar', 'refacciones', params.id, d.nombre);
    return get('SELECT * FROM refacciones WHERE id = ?', params.id);
  });
  ruta('GET', '/api/refacciones/:id/movimientos', { roles: GESTION }, ({ params }) =>
    all('SELECT * FROM movimientos_refaccion WHERE refaccion_id = ? ORDER BY fecha DESC LIMIT 20', params.id));
  // Entradas de almacén y ajustes de inventario (las salidas ocurren al usarlas en una incidencia).
  ruta('POST', '/api/refacciones/:id/movimientos', { roles: GESTION }, ({ params, body, user }) => {
    const d = validar(body, {
      tipo: { tipo: 'texto', requerido: true, enum: ['entrada', 'ajuste'], etiqueta: 'El tipo de movimiento' },
      cantidad: { tipo: 'entero', requerido: true, etiqueta: 'La cantidad' },
      nota: { tipo: 'texto', max: 200, etiqueta: 'La nota' },
    });
    return tx(() => {
      const f = get('SELECT * FROM refacciones WHERE id = ?', params.id);
      if (!f) throw notFound();
      if (d.tipo === 'entrada' && d.cantidad <= 0) throw badRequest('La cantidad de una entrada debe ser mayor a cero.');
      if (d.tipo === 'ajuste' && d.cantidad === 0) throw badRequest('El ajuste no puede ser cero. Usa un número positivo o negativo.');
      const resultante = f.stock_actual + d.cantidad;
      if (resultante < 0) throw conflict(`El ajuste dejaría la existencia en negativo (hay ${f.stock_actual}).`);
      run('UPDATE refacciones SET stock_actual = ? WHERE id = ?', resultante, f.id);
      run('INSERT INTO movimientos_refaccion (id, refaccion_id, tipo, cantidad, stock_resultante, usuario_nombre, nota, fecha) VALUES (?,?,?,?,?,?,?,?)', uuid(), f.id, d.tipo, d.cantidad, resultante, user.nombre, d.nota, now());
      auditar(user, `refacciones.${d.tipo}`, 'refacciones', f.id, `${d.cantidad > 0 ? '+' : ''}${d.cantidad} ${f.nombre}`);
      return get('SELECT * FROM refacciones WHERE id = ?', f.id);
    });
  });

  // ---------------------------------- Usuarios -------------------------------
  const userEsquema = {
    nombre: { tipo: 'texto', requerido: true, min: 3, max: 120, etiqueta: 'El nombre' },
    email: { tipo: 'texto', requerido: true, email: true, max: 160, etiqueta: 'El correo' },
    rol: { tipo: 'texto', requerido: true, enum: ROLES, etiqueta: 'El rol' },
    departamento_id: { tipo: 'id', etiqueta: 'El departamento' },
    telefono: { tipo: 'texto', max: 40, etiqueta: 'El teléfono' },
    activo: { tipo: 'bool', defecto: true },
    password: { tipo: 'texto', etiqueta: 'La contraseña' },
  };
  ruta('GET', '/api/usuarios', { roles: ADMIN }, ({ query }) => listarUsuarios(query));
  ruta('GET', '/api/usuarios/:id', { roles: ADMIN }, ({ params }) => obtenerUsuario(params.id));
  ruta('POST', '/api/usuarios', { roles: ADMIN }, ({ body, user }) => {
    const d = validar(body, { ...userEsquema, password: { tipo: 'texto', requerido: true, etiqueta: 'La contraseña' } });
    return created(crearUsuario(user, d));
  });
  ruta('PUT', '/api/usuarios/:id', { roles: ADMIN }, ({ params, body, user }) => actualizarUsuario(user, params.id, validar(body, userEsquema)));

  // Lista ligera para selectores (responsable, jefe de departamento…).
  ruta('GET', '/api/usuarios-lookup', ({ query }) =>
    all(
      `SELECT u.id, u.nombre, u.email, u.rol, u.departamento_id, d.nombre AS departamento_nombre FROM usuarios u
       LEFT JOIN departamentos d ON d.id = u.departamento_id WHERE u.activo = 1 ${query.rol ? 'AND u.rol = ?' : ''} ORDER BY u.nombre`,
      ...(query.rol ? [query.rol] : [])
    )
  );

  // ---------------------------------- Técnicos -------------------------------
  ruta('GET', '/api/tecnicos', { roles: ['admin', 'jefe_taller', 'tecnico'] }, () => listarTecnicos());
  ruta('PUT', '/api/tecnicos/:id', { roles: GESTION }, ({ params, body, user }) => {
    const d = validar(body, {
      especialidades: { tipo: 'lista', requerido: true, etiqueta: 'Las especialidades' },
      activo: { tipo: 'bool', defecto: true },
      disponible: { tipo: 'bool', defecto: true },
      orden_rotacion: { tipo: 'entero', requerido: true, min: 1, max: 999, etiqueta: 'El turno de rotación' },
      observaciones: { tipo: 'texto', max: 300, etiqueta: 'Las observaciones' },
    });
    d.especialidades = d.especialidades.filter((e) => CATEGORIAS.includes(e));
    return actualizarTecnico(user, params.id, d);
  });

  // --------------------------------- Rotación --------------------------------
  ruta('GET', '/api/rotacion', { roles: ['admin', 'jefe_taller', 'tecnico'] }, () => estadoRotacion());
  ruta('GET', '/api/rotacion/sugerencia', { roles: GESTION }, ({ query }) => {
    const s = sugerirTecnico(query.categoria || null);
    return { tecnico: s.tecnico ? { usuario_id: s.tecnico.usuario_id, nombre: s.tecnico.nombre, orden_rotacion: s.tecnico.orden_rotacion } : null, aviso: s.motivo };
  });

  // ------------------------------ Responsables de CIs ------------------------
  ruta('GET', '/api/responsables', { roles: GESTION }, () => listarResponsables());
}
