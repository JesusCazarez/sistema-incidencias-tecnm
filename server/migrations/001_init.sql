-- ============================================================================
-- Esquema inicial. Mantiene los nombres de tablas y campos del esquema original
-- (Supabase/PostgreSQL) para facilitar una migración futura.
-- IDs: UUID en texto. Fechas: ISO-8601 UTC en texto. JSON: texto.
-- ============================================================================

CREATE TABLE config (
  clave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);

CREATE TABLE contadores (
  clave TEXT PRIMARY KEY,
  valor INTEGER NOT NULL DEFAULT 0
);

-- ----------------------------- Seguridad ------------------------------------
CREATE TABLE departamentos (
  id TEXT PRIMARY KEY,
  clave TEXT NOT NULL UNIQUE COLLATE NOCASE,
  nombre TEXT NOT NULL,
  jefe_id TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE usuarios (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  nombre TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  rol TEXT NOT NULL DEFAULT 'reportador'
    CHECK (rol IN ('admin', 'jefe_taller', 'tecnico', 'reportador')),
  departamento_id TEXT REFERENCES departamentos(id) ON DELETE SET NULL,
  telefono TEXT NOT NULL DEFAULT '',
  activo INTEGER NOT NULL DEFAULT 1,
  intentos_fallidos INTEGER NOT NULL DEFAULT 0,
  bloqueado_hasta TEXT,
  ultimo_login TEXT,
  debe_cambiar_password INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

-- ---------------------- Gestión de configuraciones --------------------------
CREATE TABLE instalaciones (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  edificio TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE marcas (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at TEXT NOT NULL
);

CREATE TABLE tipos_equipo (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
  plantilla_json TEXT NOT NULL DEFAULT '{"campos":[]}',
  created_at TEXT NOT NULL
);

CREATE TABLE equipos (
  id TEXT PRIMARY KEY,
  codigo_inventario TEXT NOT NULL UNIQUE,
  tipo_id TEXT NOT NULL REFERENCES tipos_equipo(id) ON DELETE RESTRICT,
  marca_id TEXT NOT NULL REFERENCES marcas(id) ON DELETE RESTRICT,
  modelo TEXT NOT NULL,
  serie TEXT NOT NULL UNIQUE COLLATE NOCASE,
  fecha_compra TEXT,
  garantia_hasta TEXT,
  ubicacion_id TEXT REFERENCES instalaciones(id) ON DELETE SET NULL,
  responsable_id TEXT REFERENCES usuarios(id) ON DELETE SET NULL,
  estado TEXT NOT NULL DEFAULT 'Operativo'
    CHECK (estado IN ('Operativo', 'En reparación', 'Fuera de servicio', 'Baja')),
  especificaciones TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_equipos_tipo ON equipos(tipo_id);
CREATE INDEX idx_equipos_marca ON equipos(marca_id);
CREATE INDEX idx_equipos_ubicacion ON equipos(ubicacion_id);
CREATE INDEX idx_equipos_responsable ON equipos(responsable_id);

CREATE TABLE equipo_historial (
  id TEXT PRIMARY KEY,
  equipo_id TEXT NOT NULL REFERENCES equipos(id) ON DELETE CASCADE,
  campo TEXT NOT NULL,
  anterior TEXT NOT NULL DEFAULT '',
  nuevo TEXT NOT NULL DEFAULT '',
  usuario_nombre TEXT NOT NULL,
  fecha TEXT NOT NULL
);
CREATE INDEX idx_eqhist_equipo ON equipo_historial(equipo_id, fecha);

-- ----------------------- Catálogos de servicio técnico ----------------------
CREATE TABLE tecnicos (
  usuario_id TEXT PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
  especialidades TEXT NOT NULL DEFAULT '[]',
  activo INTEGER NOT NULL DEFAULT 1,
  disponible INTEGER NOT NULL DEFAULT 1,
  orden_rotacion INTEGER NOT NULL,
  observaciones TEXT NOT NULL DEFAULT ''
);

CREATE TABLE servicios (
  id TEXT PRIMARY KEY,
  clave TEXT NOT NULL UNIQUE COLLATE NOCASE,
  nombre TEXT NOT NULL,
  descripcion TEXT NOT NULL DEFAULT '',
  categoria TEXT NOT NULL
    CHECK (categoria IN ('hardware', 'software', 'red', 'eléctrico', 'mantenimiento preventivo', 'otro')),
  tipo_equipo_id TEXT REFERENCES tipos_equipo(id) ON DELETE SET NULL,
  prioridad TEXT NOT NULL DEFAULT 'Media' CHECK (prioridad IN ('Baja', 'Media', 'Alta', 'Crítica')),
  tiempo_estimado_min INTEGER NOT NULL DEFAULT 60,
  activo INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE refacciones (
  id TEXT PRIMARY KEY,
  codigo TEXT NOT NULL UNIQUE COLLATE NOCASE,
  nombre TEXT NOT NULL,
  unidad TEXT NOT NULL DEFAULT 'pieza',
  stock_actual INTEGER NOT NULL DEFAULT 0 CHECK (stock_actual >= 0),
  stock_minimo INTEGER NOT NULL DEFAULT 0,
  costo_unitario REAL NOT NULL DEFAULT 0,
  activo INTEGER NOT NULL DEFAULT 1
);

-- ------------------------------- Incidencias --------------------------------
CREATE TABLE incidencias (
  id TEXT PRIMARY KEY,
  folio TEXT NOT NULL UNIQUE,
  equipo_id TEXT NOT NULL REFERENCES equipos(id) ON DELETE RESTRICT,
  servicio_id TEXT NOT NULL REFERENCES servicios(id) ON DELETE RESTRICT,
  solicitante_id TEXT NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
  departamento_id TEXT REFERENCES departamentos(id) ON DELETE SET NULL,
  tecnico_id TEXT REFERENCES usuarios(id) ON DELETE SET NULL,
  asignado_por TEXT REFERENCES usuarios(id) ON DELETE SET NULL,
  estado TEXT NOT NULL DEFAULT 'Enviada'
    CHECK (estado IN ('Enviada', 'Asignada', 'En proceso', 'Terminada', 'Liberada', 'Calificada', 'Cancelada')),
  prioridad TEXT NOT NULL DEFAULT 'Media' CHECK (prioridad IN ('Baja', 'Media', 'Alta', 'Crítica')),
  descripcion TEXT NOT NULL,
  diagnostico TEXT NOT NULL DEFAULT '',
  solucion TEXT NOT NULL DEFAULT '',
  motivo_cancelacion TEXT NOT NULL DEFAULT '',
  veces_reabierta INTEGER NOT NULL DEFAULT 0,
  fecha_envio TEXT NOT NULL,
  fecha_asignacion TEXT,
  fecha_inicio TEXT,
  fecha_terminada TEXT,
  fecha_liberada TEXT,
  fecha_calificada TEXT,
  calificacion INTEGER CHECK (calificacion IS NULL OR (calificacion BETWEEN 1 AND 5)),
  comentario_calificacion TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_inc_estado ON incidencias(estado, fecha_envio);
CREATE INDEX idx_inc_equipo ON incidencias(equipo_id);
CREATE INDEX idx_inc_tecnico ON incidencias(tecnico_id);
CREATE INDEX idx_inc_solicitante ON incidencias(solicitante_id);
CREATE INDEX idx_inc_depto ON incidencias(departamento_id);

CREATE TABLE incidencia_historial (
  id TEXT PRIMARY KEY,
  incidencia_id TEXT NOT NULL REFERENCES incidencias(id) ON DELETE CASCADE,
  estado_anterior TEXT NOT NULL DEFAULT '—',
  estado_nuevo TEXT NOT NULL,
  usuario_nombre TEXT NOT NULL,
  nota TEXT NOT NULL DEFAULT '',
  fecha TEXT NOT NULL
);
CREATE INDEX idx_inchist_inc ON incidencia_historial(incidencia_id, fecha);

CREATE TABLE incidencia_comentarios (
  id TEXT PRIMARY KEY,
  incidencia_id TEXT NOT NULL REFERENCES incidencias(id) ON DELETE CASCADE,
  usuario_id TEXT REFERENCES usuarios(id) ON DELETE SET NULL,
  usuario_nombre TEXT NOT NULL,
  texto TEXT NOT NULL,
  fecha TEXT NOT NULL
);

CREATE TABLE asignaciones_tecnico (
  id TEXT PRIMARY KEY,
  incidencia_id TEXT NOT NULL REFERENCES incidencias(id) ON DELETE CASCADE,
  tecnico_id TEXT NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
  metodo TEXT NOT NULL CHECK (metodo IN ('rotacion', 'manual', 'reasignacion')),
  orden_rotacion INTEGER,
  motivo TEXT NOT NULL DEFAULT '',
  asignado_por TEXT REFERENCES usuarios(id) ON DELETE SET NULL,
  asignado_por_nombre TEXT NOT NULL,
  fecha TEXT NOT NULL
);
CREATE INDEX idx_asig_tecnico ON asignaciones_tecnico(tecnico_id, fecha);

CREATE TABLE incidencia_contactos (
  id TEXT PRIMARY KEY,
  incidencia_id TEXT NOT NULL REFERENCES incidencias(id) ON DELETE CASCADE,
  tecnico_id TEXT NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
  responsable_id TEXT REFERENCES usuarios(id) ON DELETE SET NULL,
  medio TEXT NOT NULL CHECK (medio IN ('llamada', 'WhatsApp', 'correo', 'presencial', 'sistema')),
  fecha_contacto TEXT NOT NULL,
  hora_atencion_propuesta TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'propuesta'
    CHECK (estado IN ('propuesta', 'confirmada', 'reprogramada', 'rechazada', 'realizada')),
  notas TEXT NOT NULL DEFAULT '',
  actualizado_por TEXT NOT NULL DEFAULT '',
  actualizado_en TEXT NOT NULL
);
CREATE INDEX idx_cont_inc ON incidencia_contactos(incidencia_id);

CREATE TABLE incidencia_refacciones (
  id TEXT PRIMARY KEY,
  incidencia_id TEXT NOT NULL REFERENCES incidencias(id) ON DELETE CASCADE,
  refaccion_id TEXT NOT NULL REFERENCES refacciones(id) ON DELETE RESTRICT,
  cantidad INTEGER NOT NULL CHECK (cantidad > 0),
  costo_unitario REAL NOT NULL DEFAULT 0,
  usuario_nombre TEXT NOT NULL,
  fecha TEXT NOT NULL
);
CREATE INDEX idx_incref_inc ON incidencia_refacciones(incidencia_id);

CREATE TABLE movimientos_refaccion (
  id TEXT PRIMARY KEY,
  refaccion_id TEXT NOT NULL REFERENCES refacciones(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL CHECK (tipo IN ('entrada', 'salida', 'ajuste')),
  cantidad INTEGER NOT NULL,
  stock_resultante INTEGER NOT NULL,
  incidencia_id TEXT REFERENCES incidencias(id) ON DELETE SET NULL,
  usuario_nombre TEXT NOT NULL,
  nota TEXT NOT NULL DEFAULT '',
  fecha TEXT NOT NULL
);
CREATE INDEX idx_movref ON movimientos_refaccion(refaccion_id, fecha);

-- ------------------------------- Transversal --------------------------------
CREATE TABLE notificaciones (
  id TEXT PRIMARY KEY,
  usuario_id TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  mensaje TEXT NOT NULL,
  incidencia_id TEXT REFERENCES incidencias(id) ON DELETE CASCADE,
  leida INTEGER NOT NULL DEFAULT 0,
  fecha TEXT NOT NULL
);
CREATE INDEX idx_notif_usuario ON notificaciones(usuario_id, leida, fecha);

CREATE TABLE auditoria (
  id TEXT PRIMARY KEY,
  usuario_id TEXT,
  usuario_nombre TEXT NOT NULL DEFAULT '',
  accion TEXT NOT NULL,
  entidad TEXT NOT NULL DEFAULT '',
  entidad_id TEXT NOT NULL DEFAULT '',
  detalle TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT '',
  fecha TEXT NOT NULL
);
CREATE INDEX idx_audit_fecha ON auditoria(fecha);
