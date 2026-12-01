-- ============================================================================
-- Gestión de problemas y base de conocimiento (errores conocidos).
--
-- El jefe de taller detecta incidencias repetitivas o que causan retrasos y las
-- manda investigar a un técnico (investigador). Este busca la causa raíz y
-- propone una solución; al aprobarse se publica como ERROR CONOCIDO:
--   error conocido · causa raíz · solución
-- La base de conocimiento se usa al atender incidencias: registro, clasificación,
-- priorización, COMPARACIÓN contra los errores conocidos y asignación (se sugieren
-- los técnicos que ya resolvieron ese mismo error).
-- ============================================================================

CREATE TABLE errores_conocidos (
  id TEXT PRIMARY KEY,
  clave TEXT NOT NULL UNIQUE,                       -- EC-0001
  titulo TEXT NOT NULL,                             -- el error conocido (síntoma visible)
  sintomas TEXT NOT NULL DEFAULT '',                -- cómo se reconoce / palabras clave
  causa_raiz TEXT NOT NULL,
  solucion TEXT NOT NULL,
  servicio_id TEXT REFERENCES servicios(id) ON DELETE SET NULL,
  tipo_equipo_id TEXT REFERENCES tipos_equipo(id) ON DELETE SET NULL,
  problema_id TEXT,                                 -- problema que lo originó (si aplica)
  activo INTEGER NOT NULL DEFAULT 1,
  creado_por_nombre TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE problemas (
  id TEXT PRIMARY KEY,
  folio TEXT NOT NULL UNIQUE,                       -- PRB-2026-000001
  titulo TEXT NOT NULL,
  descripcion TEXT NOT NULL,
  criterio TEXT NOT NULL DEFAULT 'repetitiva' CHECK (criterio IN ('repetitiva', 'retraso', 'ambos')),
  prioridad TEXT NOT NULL DEFAULT 'Media' CHECK (prioridad IN ('Baja', 'Media', 'Alta', 'Crítica')),
  estado TEXT NOT NULL DEFAULT 'Registrado'
    CHECK (estado IN ('Registrado', 'En investigación', 'Por revisar', 'Error conocido', 'Descartado')),
  servicio_id TEXT REFERENCES servicios(id) ON DELETE SET NULL,
  tipo_equipo_id TEXT REFERENCES tipos_equipo(id) ON DELETE SET NULL,
  investigador_id TEXT REFERENCES usuarios(id) ON DELETE SET NULL,
  creado_por TEXT REFERENCES usuarios(id) ON DELETE SET NULL,
  -- Resultado de la investigación (propuesta del investigador)
  error_titulo TEXT NOT NULL DEFAULT '',
  sintomas TEXT NOT NULL DEFAULT '',
  causa_raiz TEXT NOT NULL DEFAULT '',
  solucion TEXT NOT NULL DEFAULT '',
  error_conocido_id TEXT REFERENCES errores_conocidos(id) ON DELETE SET NULL,
  motivo_cierre TEXT NOT NULL DEFAULT '',
  fecha_registro TEXT NOT NULL,
  fecha_asignacion TEXT,
  fecha_propuesta TEXT,
  fecha_cierre TEXT
);
CREATE INDEX idx_prob_estado ON problemas(estado, fecha_registro);
CREATE INDEX idx_prob_investigador ON problemas(investigador_id);

CREATE TABLE problema_incidencias (
  problema_id TEXT NOT NULL REFERENCES problemas(id) ON DELETE CASCADE,
  incidencia_id TEXT NOT NULL REFERENCES incidencias(id) ON DELETE CASCADE,
  agregado_por TEXT NOT NULL DEFAULT '',
  fecha TEXT NOT NULL,
  PRIMARY KEY (problema_id, incidencia_id)
);
CREATE INDEX idx_probinc_inc ON problema_incidencias(incidencia_id);

CREATE TABLE problema_historial (
  id TEXT PRIMARY KEY,
  problema_id TEXT NOT NULL REFERENCES problemas(id) ON DELETE CASCADE,
  estado_anterior TEXT NOT NULL DEFAULT '—',
  estado_nuevo TEXT NOT NULL,
  usuario_nombre TEXT NOT NULL,
  nota TEXT NOT NULL DEFAULT '',
  fecha TEXT NOT NULL
);
CREATE INDEX idx_probhist ON problema_historial(problema_id, fecha);

-- Paso "Comparar" del proceso de incidentes: error conocido seleccionado y cuándo se comparó.
ALTER TABLE incidencias ADD COLUMN error_conocido_id TEXT REFERENCES errores_conocidos(id) ON DELETE SET NULL;
ALTER TABLE incidencias ADD COLUMN fecha_comparacion TEXT;
CREATE INDEX idx_inc_error ON incidencias(error_conocido_id);

-- Nuevo método de asignación: "experiencia" (técnico que ya resolvió el mismo error conocido).
-- SQLite no permite modificar un CHECK: se reconstruye la tabla conservando los datos.
CREATE TABLE asignaciones_tecnico_n (
  id TEXT PRIMARY KEY,
  incidencia_id TEXT NOT NULL REFERENCES incidencias(id) ON DELETE CASCADE,
  tecnico_id TEXT NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
  metodo TEXT NOT NULL CHECK (metodo IN ('rotacion', 'manual', 'reasignacion', 'experiencia')),
  orden_rotacion INTEGER,
  motivo TEXT NOT NULL DEFAULT '',
  asignado_por TEXT REFERENCES usuarios(id) ON DELETE SET NULL,
  asignado_por_nombre TEXT NOT NULL,
  fecha TEXT NOT NULL
);
INSERT INTO asignaciones_tecnico_n SELECT id, incidencia_id, tecnico_id, metodo, orden_rotacion, motivo, asignado_por, asignado_por_nombre, fecha FROM asignaciones_tecnico;
DROP TABLE asignaciones_tecnico;
ALTER TABLE asignaciones_tecnico_n RENAME TO asignaciones_tecnico;
CREATE INDEX idx_asig_tecnico ON asignaciones_tecnico(tecnico_id, fecha);
