import { all, get } from '../db.js';
import { hoy } from '../clock.js';
import { notFound } from '../http/errors.js';
import { esPrivilegiado } from './comun.js';
import { candidatos } from './problemas.js';

const col = (clave, etiqueta, tipo = 'texto') => ({ clave, etiqueta, tipo });

// Filtros comunes sobre incidencias (alias "i").
function filtrosInc(f) {
  const cond = [];
  const p = [];
  if (f.desde) { cond.push('substr(i.fecha_envio,1,10) >= ?'); p.push(f.desde); }
  if (f.hasta) { cond.push('substr(i.fecha_envio,1,10) <= ?'); p.push(f.hasta); }
  if (f.departamento_id) { cond.push('i.departamento_id = ?'); p.push(f.departamento_id); }
  if (f.tecnico_id) { cond.push('i.tecnico_id = ?'); p.push(f.tecnico_id); }
  if (f.servicio_id) { cond.push('i.servicio_id = ?'); p.push(f.servicio_id); }
  return { and: cond.length ? ` AND ${cond.join(' AND ')}` : '', p };
}

const COLS_LISTADO = [
  col('folio', 'Folio'), col('fecha_envio', 'Enviada', 'fecha'), col('equipo', 'Equipo (CI)'), col('servicio', 'Servicio'),
  col('departamento', 'Departamento'), col('solicitante', 'Solicitante'), col('tecnico', 'Técnico'),
  col('prioridad', 'Prioridad'), col('estado', 'Estado'), col('calificacion', 'Calificación', 'numero'),
];

function listadoIncidencias(estado) {
  return (f) => {
    const { and, p } = filtrosInc(f);
    const filtroEstado = estado ? ' AND i.estado = ?' : '';
    return {
      columnas: COLS_LISTADO,
      filas: all(
        `SELECT i.folio, i.fecha_envio, e.codigo_inventario || ' · ' || mk.nombre || ' ' || e.modelo AS equipo,
                s.nombre AS servicio, COALESCE(d.nombre,'—') AS departamento, sol.nombre AS solicitante,
                COALESCE(tec.nombre,'Sin asignar') AS tecnico, i.prioridad, i.estado, i.calificacion
         FROM incidencias i JOIN equipos e ON e.id = i.equipo_id JOIN marcas mk ON mk.id = e.marca_id
         JOIN servicios s ON s.id = i.servicio_id JOIN usuarios sol ON sol.id = i.solicitante_id
         LEFT JOIN departamentos d ON d.id = i.departamento_id LEFT JOIN usuarios tec ON tec.id = i.tecnico_id
         WHERE 1=1${filtroEstado}${and} ORDER BY i.fecha_envio DESC`,
        ...(estado ? [estado] : []), ...p
      ),
    };
  };
}

const ACTIVOS = "e.estado <> 'Baja'";

export const REPORTES = {
  // ------------------------------ Inventario ------------------------------
  inv_responsable: {
    grupo: 'Inventario', titulo: 'Total de equipos por usuario responsable', filtros: [],
    fn: () => ({
      columnas: [col('responsable', 'Responsable'), col('departamento', 'Departamento'), col('total', 'Total de equipos', 'numero'), col('en_reparacion', 'En reparación', 'numero')],
      filas: all(`SELECT COALESCE(u.nombre,'Sin responsable') AS responsable, COALESCE(d.nombre,'—') AS departamento, COUNT(*) AS total,
                  SUM(e.estado = 'En reparación') AS en_reparacion
                  FROM equipos e LEFT JOIN usuarios u ON u.id = e.responsable_id LEFT JOIN departamentos d ON d.id = u.departamento_id
                  WHERE ${ACTIVOS} GROUP BY e.responsable_id ORDER BY total DESC, responsable`),
    }),
  },
  inv_tipo: {
    grupo: 'Inventario', titulo: 'Equipos por tipo', filtros: [],
    fn: () => ({
      columnas: [col('tipo', 'Tipo de equipo'), col('total', 'Total', 'numero'), col('operativos', 'Operativos', 'numero'), col('en_reparacion', 'En reparación', 'numero'), col('fuera', 'Fuera de servicio', 'numero')],
      filas: all(`SELECT t.nombre AS tipo, COUNT(e.id) AS total, COALESCE(SUM(e.estado='Operativo'),0) AS operativos,
                  COALESCE(SUM(e.estado='En reparación'),0) AS en_reparacion, COALESCE(SUM(e.estado='Fuera de servicio'),0) AS fuera
                  FROM tipos_equipo t LEFT JOIN equipos e ON e.tipo_id = t.id AND ${ACTIVOS} GROUP BY t.id ORDER BY total DESC, tipo`),
    }),
  },
  inv_marca: {
    grupo: 'Inventario', titulo: 'Equipos por marca', filtros: [],
    fn: () => ({
      columnas: [col('marca', 'Marca'), col('total', 'Total', 'numero')],
      filas: all(`SELECT m.nombre AS marca, COUNT(e.id) AS total FROM marcas m LEFT JOIN equipos e ON e.marca_id = m.id AND ${ACTIVOS} GROUP BY m.id ORDER BY total DESC, marca`),
    }),
  },
  inv_ubicacion: {
    grupo: 'Inventario', titulo: 'Equipos por ubicación y tipo', filtros: [],
    fn: () => ({
      columnas: [col('edificio', 'Edificio'), col('ubicacion', 'Ubicación'), col('tipo', 'Tipo de equipo'), col('total', 'Total', 'numero')],
      filas: all(`SELECT COALESCE(i.edificio,'—') AS edificio, COALESCE(i.nombre,'Sin ubicación') AS ubicacion, t.nombre AS tipo, COUNT(*) AS total
                  FROM equipos e JOIN tipos_equipo t ON t.id = e.tipo_id LEFT JOIN instalaciones i ON i.id = e.ubicacion_id
                  WHERE ${ACTIVOS} GROUP BY e.ubicacion_id, e.tipo_id ORDER BY edificio, ubicacion, tipo`),
    }),
  },
  inv_antiguedad: {
    grupo: 'Inventario', titulo: 'Equipos por antigüedad', filtros: [],
    fn: () => {
      const filas = all(
        `SELECT e.codigo_inventario AS codigo, t.nombre AS tipo, mk.nombre || ' ' || e.modelo AS equipo, e.fecha_compra,
                CASE WHEN e.fecha_compra IS NULL THEN NULL ELSE ROUND((julianday(?) - julianday(e.fecha_compra)) / 365.25, 1) END AS anios
         FROM equipos e JOIN tipos_equipo t ON t.id = e.tipo_id JOIN marcas mk ON mk.id = e.marca_id
         WHERE ${ACTIVOS} ORDER BY e.fecha_compra IS NULL, e.fecha_compra`, hoy()
      ).map((r) => ({ ...r, rango: r.anios === null ? 'Sin fecha de compra' : r.anios <= 2 ? '0-2 años' : r.anios <= 5 ? '3-5 años' : r.anios <= 10 ? '6-10 años' : 'Más de 10 años' }));
      return { columnas: [col('codigo', 'Código'), col('tipo', 'Tipo'), col('equipo', 'Equipo'), col('fecha_compra', 'Fecha de compra', 'fecha'), col('anios', 'Años', 'numero'), col('rango', 'Rango de antigüedad')], filas };
    },
  },
  inv_estado: {
    grupo: 'Inventario', titulo: 'Equipos por estado', filtros: [],
    fn: () => ({
      columnas: [col('estado', 'Estado'), col('total', 'Total', 'numero')],
      filas: all('SELECT estado, COUNT(*) AS total FROM equipos GROUP BY estado ORDER BY total DESC'),
    }),
  },
  inv_garantia: {
    grupo: 'Inventario', titulo: 'Equipos con garantía vigente o por vencer', filtros: [],
    fn: () => ({
      columnas: [col('codigo', 'Código'), col('equipo', 'Equipo'), col('responsable', 'Responsable'), col('garantia_hasta', 'Garantía hasta', 'fecha'), col('dias', 'Días restantes', 'numero'), col('situacion', 'Situación')],
      filas: all(
        `SELECT e.codigo_inventario AS codigo, mk.nombre || ' ' || e.modelo AS equipo, COALESCE(u.nombre,'Sin responsable') AS responsable, e.garantia_hasta,
                CAST(julianday(e.garantia_hasta) - julianday(?) AS INTEGER) AS dias,
                CASE WHEN e.garantia_hasta < ? THEN 'Vencida' WHEN julianday(e.garantia_hasta) - julianday(?) <= 90 THEN 'Por vencer (90 días)' ELSE 'Vigente' END AS situacion
         FROM equipos e JOIN marcas mk ON mk.id = e.marca_id LEFT JOIN usuarios u ON u.id = e.responsable_id
         WHERE e.garantia_hasta IS NOT NULL AND ${ACTIVOS} ORDER BY e.garantia_hasta`, hoy(), hoy(), hoy()
      ),
    }),
  },
  inv_sin_asignar: {
    grupo: 'Inventario', titulo: 'Equipos sin responsable o sin ubicación', filtros: [],
    fn: () => ({
      columnas: [col('codigo', 'Código'), col('tipo', 'Tipo'), col('equipo', 'Equipo'), col('serie', 'Serie'), col('falta', 'Falta')],
      filas: all(`SELECT e.codigo_inventario AS codigo, t.nombre AS tipo, mk.nombre || ' ' || e.modelo AS equipo, e.serie,
                  TRIM(CASE WHEN e.responsable_id IS NULL THEN 'Responsable ' ELSE '' END || CASE WHEN e.ubicacion_id IS NULL THEN 'Ubicación' ELSE '' END) AS falta
                  FROM equipos e JOIN tipos_equipo t ON t.id = e.tipo_id JOIN marcas mk ON mk.id = e.marca_id
                  WHERE (e.responsable_id IS NULL OR e.ubicacion_id IS NULL) AND ${ACTIVOS} ORDER BY e.codigo_inventario`),
    }),
  },

  // ----------------------------- Incidencias ------------------------------
  inc_enviadas: { grupo: 'Incidencias', titulo: 'Incidencias enviadas (por asignar)', filtros: ['fecha', 'departamento', 'servicio'], fn: listadoIncidencias('Enviada') },
  inc_asignadas: { grupo: 'Incidencias', titulo: 'Incidencias asignadas (por iniciar)', filtros: ['fecha', 'departamento', 'tecnico', 'servicio'], fn: listadoIncidencias('Asignada') },
  inc_en_proceso: { grupo: 'Incidencias', titulo: 'Incidencias en proceso', filtros: ['fecha', 'departamento', 'tecnico', 'servicio'], fn: listadoIncidencias('En proceso') },
  inc_terminadas: { grupo: 'Incidencias', titulo: 'Incidencias terminadas (por liberar)', filtros: ['fecha', 'departamento', 'tecnico', 'servicio'], fn: listadoIncidencias('Terminada') },
  inc_liberadas: { grupo: 'Incidencias', titulo: 'Incidencias liberadas (por calificar)', filtros: ['fecha', 'departamento', 'tecnico', 'servicio'], fn: listadoIncidencias('Liberada') },
  inc_calificadas: { grupo: 'Incidencias', titulo: 'Incidencias calificadas', filtros: ['fecha', 'departamento', 'tecnico', 'servicio'], fn: listadoIncidencias('Calificada') },
  inc_canceladas: { grupo: 'Incidencias', titulo: 'Incidencias canceladas', filtros: ['fecha', 'departamento', 'servicio'], fn: listadoIncidencias('Cancelada') },
  inc_todas: { grupo: 'Incidencias', titulo: 'Todas las incidencias', filtros: ['fecha', 'departamento', 'tecnico', 'servicio'], fn: listadoIncidencias(null) },

  inc_departamento: {
    grupo: 'Incidencias', titulo: 'Incidencias por departamento', filtros: ['fecha', 'servicio', 'tecnico'],
    fn: (f) => {
      const { and, p } = filtrosInc({ ...f, departamento_id: undefined });
      return {
        columnas: [col('departamento', 'Departamento'), col('total', 'Total', 'numero'), col('enviadas', 'Enviadas', 'numero'), col('asignadas', 'Asignadas', 'numero'),
          col('en_proceso', 'En proceso', 'numero'), col('terminadas', 'Terminadas', 'numero'), col('liberadas', 'Liberadas', 'numero'),
          col('calificadas', 'Calificadas', 'numero'), col('canceladas', 'Canceladas', 'numero'), col('calificacion', 'Calificación prom.', 'numero')],
        filas: all(
          `SELECT COALESCE(d.nombre,'Sin departamento') AS departamento, COUNT(*) AS total,
                  SUM(i.estado='Enviada') AS enviadas, SUM(i.estado='Asignada') AS asignadas, SUM(i.estado='En proceso') AS en_proceso,
                  SUM(i.estado='Terminada') AS terminadas, SUM(i.estado='Liberada') AS liberadas, SUM(i.estado='Calificada') AS calificadas,
                  SUM(i.estado='Cancelada') AS canceladas, ROUND(AVG(i.calificacion),2) AS calificacion
           FROM incidencias i LEFT JOIN departamentos d ON d.id = i.departamento_id WHERE 1=1${and}
           GROUP BY i.departamento_id ORDER BY total DESC`, ...p
        ),
      };
    },
  },
  inc_tecnico: {
    grupo: 'Incidencias', titulo: 'Incidencias por técnico y calificación', filtros: ['fecha', 'departamento', 'servicio'],
    fn: (f) => {
      const { and, p } = filtrosInc({ ...f, tecnico_id: undefined });
      return {
        columnas: [col('tecnico', 'Técnico'), col('asignadas', 'Asignadas (total)', 'numero'), col('por_iniciar', 'Por iniciar', 'numero'), col('en_proceso', 'En proceso (ahora)', 'numero'),
          col('terminadas', 'Terminadas', 'numero'), col('liberadas', 'Liberadas', 'numero'), col('calificadas', 'Calificadas', 'numero'), col('calificacion', 'Calificación promedio', 'numero')],
        filas: all(
          `SELECT u.nombre AS tecnico, COUNT(i.id) AS asignadas, COALESCE(SUM(i.estado='Asignada'),0) AS por_iniciar,
                  COALESCE(SUM(i.estado='En proceso'),0) AS en_proceso, COALESCE(SUM(i.fecha_terminada IS NOT NULL),0) AS terminadas,
                  COALESCE(SUM(i.fecha_liberada IS NOT NULL),0) AS liberadas, COALESCE(SUM(i.calificacion IS NOT NULL),0) AS calificadas,
                  ROUND(AVG(i.calificacion),2) AS calificacion
           FROM tecnicos t JOIN usuarios u ON u.id = t.usuario_id AND u.rol = 'tecnico'
           LEFT JOIN incidencias i ON i.tecnico_id = t.usuario_id${and}
           GROUP BY t.usuario_id ORDER BY t.orden_rotacion`, ...p
        ),
        nota: 'Terminadas, liberadas y calificadas son acumulados (incluyen las que ya avanzaron a una etapa posterior).',
      };
    },
  },
  inc_equipos_fallas: {
    grupo: 'Incidencias', titulo: 'Equipos con más incidencias', filtros: ['fecha', 'departamento'],
    fn: (f) => {
      const { and, p } = filtrosInc({ ...f, tecnico_id: undefined, servicio_id: undefined });
      return {
        columnas: [col('codigo', 'Código'), col('equipo', 'Equipo'), col('tipo', 'Tipo'), col('ubicacion', 'Ubicación'), col('incidencias', 'Incidencias', 'numero'), col('reabiertas', 'Reaperturas', 'numero'), col('ultima', 'Última', 'fecha')],
        filas: all(
          `SELECT e.codigo_inventario AS codigo, mk.nombre || ' ' || e.modelo AS equipo, t.nombre AS tipo, COALESCE(ub.nombre,'—') AS ubicacion,
                  COUNT(*) AS incidencias, SUM(i.veces_reabierta) AS reabiertas, MAX(i.fecha_envio) AS ultima
           FROM incidencias i JOIN equipos e ON e.id = i.equipo_id JOIN marcas mk ON mk.id = e.marca_id JOIN tipos_equipo t ON t.id = e.tipo_id
           LEFT JOIN instalaciones ub ON ub.id = e.ubicacion_id WHERE i.estado <> 'Cancelada'${and}
           GROUP BY e.id ORDER BY incidencias DESC, ultima DESC LIMIT 50`, ...p
        ),
      };
    },
  },
  inc_marcas_fallas: {
    grupo: 'Incidencias', titulo: 'Marcas y modelos con más fallas', filtros: ['fecha', 'departamento'],
    fn: (f) => {
      const { and, p } = filtrosInc({ ...f, tecnico_id: undefined, servicio_id: undefined });
      return {
        columnas: [col('marca', 'Marca'), col('modelo', 'Modelo'), col('equipos', 'Equipos con falla', 'numero'), col('incidencias', 'Incidencias', 'numero')],
        filas: all(
          `SELECT mk.nombre AS marca, e.modelo, COUNT(DISTINCT e.id) AS equipos, COUNT(*) AS incidencias
           FROM incidencias i JOIN equipos e ON e.id = i.equipo_id JOIN marcas mk ON mk.id = e.marca_id
           WHERE i.estado <> 'Cancelada'${and} GROUP BY mk.id, e.modelo ORDER BY incidencias DESC LIMIT 50`, ...p
        ),
      };
    },
  },
  inc_tiempos: {
    grupo: 'Incidencias', titulo: 'Tiempos de atención por técnico (horas)', filtros: ['fecha', 'departamento', 'servicio'],
    fn: (f) => {
      const { and, p } = filtrosInc({ ...f, tecnico_id: undefined });
      return {
        columnas: [col('tecnico', 'Técnico'), col('atendidas', 'Terminadas', 'numero'), col('h_asignacion', 'Envío → asignación', 'numero'), col('h_respuesta', 'Asignación → inicio', 'numero'), col('h_resolucion', 'Envío → terminada', 'numero'), col('reabiertas', 'Reaperturas', 'numero')],
        filas: all(
          `SELECT u.nombre AS tecnico, COUNT(i.fecha_terminada) AS atendidas,
                  ROUND(AVG((julianday(i.fecha_asignacion) - julianday(i.fecha_envio)) * 24), 1) AS h_asignacion,
                  ROUND(AVG((julianday(i.fecha_inicio) - julianday(i.fecha_asignacion)) * 24), 1) AS h_respuesta,
                  ROUND(AVG((julianday(i.fecha_terminada) - julianday(i.fecha_envio)) * 24), 1) AS h_resolucion,
                  COALESCE(SUM(i.veces_reabierta),0) AS reabiertas
           FROM tecnicos t JOIN usuarios u ON u.id = t.usuario_id AND u.rol = 'tecnico'
           LEFT JOIN incidencias i ON i.tecnico_id = t.usuario_id${and} GROUP BY t.usuario_id ORDER BY t.orden_rotacion`, ...p
        ),
      };
    },
  },
  inc_reabiertas: {
    grupo: 'Incidencias', titulo: 'Incidencias reabiertas', filtros: ['fecha', 'departamento', 'tecnico', 'servicio'],
    fn: (f) => {
      const base = listadoIncidencias(null)(f);
      const { and, p } = filtrosInc(f);
      const filas = all(
        `SELECT i.folio, i.fecha_envio, e.codigo_inventario || ' · ' || mk.nombre || ' ' || e.modelo AS equipo, s.nombre AS servicio,
                COALESCE(d.nombre,'—') AS departamento, sol.nombre AS solicitante, COALESCE(tec.nombre,'Sin asignar') AS tecnico,
                i.prioridad, i.estado, i.calificacion, i.veces_reabierta AS reaperturas
         FROM incidencias i JOIN equipos e ON e.id = i.equipo_id JOIN marcas mk ON mk.id = e.marca_id JOIN servicios s ON s.id = i.servicio_id
         JOIN usuarios sol ON sol.id = i.solicitante_id LEFT JOIN departamentos d ON d.id = i.departamento_id LEFT JOIN usuarios tec ON tec.id = i.tecnico_id
         WHERE i.veces_reabierta > 0${and} ORDER BY i.veces_reabierta DESC, i.fecha_envio DESC`, ...p
      );
      return { columnas: [...base.columnas, col('reaperturas', 'Reaperturas', 'numero')], filas };
    },
  },
  inc_mensual: {
    grupo: 'Incidencias', titulo: 'Tendencia mensual de incidencias', filtros: ['departamento', 'servicio'],
    fn: (f) => {
      const { and, p } = filtrosInc({ ...f, desde: undefined, hasta: undefined, tecnico_id: undefined });
      return {
        columnas: [col('mes', 'Mes'), col('enviadas', 'Enviadas', 'numero'), col('terminadas', 'Terminadas', 'numero'), col('calificacion', 'Calificación prom.', 'numero')],
        filas: all(
          `SELECT substr(i.fecha_envio,1,7) AS mes, COUNT(*) AS enviadas, SUM(i.fecha_terminada IS NOT NULL) AS terminadas, ROUND(AVG(i.calificacion),2) AS calificacion
           FROM incidencias i WHERE 1=1${and} GROUP BY mes ORDER BY mes DESC`, ...p
        ),
      };
    },
  },

  // ------------------------- Problemas y conocimiento ----------------------
  prob_errores: {
    grupo: 'Problemas', titulo: 'Base de conocimiento: errores conocidos y recurrencia', filtros: [],
    fn: () => ({
      columnas: [col('clave', 'Clave'), col('error', 'Error conocido'), col('causa_raiz', 'Causa raíz'), col('solucion', 'Solución'),
        col('servicio', 'Servicio'), col('incidencias', 'Incidencias vinculadas', 'numero'), col('tecnicos', 'Técnicos con experiencia', 'numero'), col('problema', 'Problema de origen')],
      filas: all(
        `SELECT ec.clave, ec.titulo AS error, ec.causa_raiz, ec.solucion, COALESCE(s.nombre,'—') AS servicio,
                (SELECT COUNT(*) FROM incidencias i WHERE i.error_conocido_id = ec.id) AS incidencias,
                (SELECT COUNT(DISTINCT i.tecnico_id) FROM incidencias i WHERE i.error_conocido_id = ec.id AND i.estado IN ('Terminada','Liberada','Calificada')) AS tecnicos,
                COALESCE(p.folio,'Captura manual') AS problema
         FROM errores_conocidos ec LEFT JOIN servicios s ON s.id = ec.servicio_id LEFT JOIN problemas p ON p.id = ec.problema_id
         WHERE ec.activo = 1 ORDER BY incidencias DESC, ec.clave`
      ),
    }),
  },
  prob_problemas: {
    grupo: 'Problemas', titulo: 'Problemas registrados e investigaciones', filtros: ['fecha'],
    fn: (f) => {
      const cond = [];
      const p = [];
      if (f.desde) { cond.push('substr(p.fecha_registro,1,10) >= ?'); p.push(f.desde); }
      if (f.hasta) { cond.push('substr(p.fecha_registro,1,10) <= ?'); p.push(f.hasta); }
      return {
        columnas: [col('folio', 'Folio'), col('fecha_registro', 'Registrado', 'fecha'), col('titulo', 'Problema'), col('criterio', 'Criterio'),
          col('investigador', 'Investigador'), col('estado', 'Estado'), col('incidencias', 'Incidencias', 'numero'), col('error_conocido', 'Error conocido')],
        filas: all(
          `SELECT p.folio, p.fecha_registro, p.titulo, p.criterio, COALESCE(u.nombre,'Sin asignar') AS investigador, p.estado,
                  (SELECT COUNT(*) FROM problema_incidencias pi WHERE pi.problema_id = p.id) AS incidencias, COALESCE(ec.clave,'—') AS error_conocido
           FROM problemas p LEFT JOIN usuarios u ON u.id = p.investigador_id LEFT JOIN errores_conocidos ec ON ec.id = p.error_conocido_id
           ${cond.length ? `WHERE ${cond.join(' AND ')}` : ''} ORDER BY p.fecha_registro DESC`, ...p
        ),
      };
    },
  },

  // ------------------------------ Refacciones -----------------------------
  ref_uso: {
    grupo: 'Refacciones', titulo: 'Refacciones utilizadas', filtros: ['fecha'],
    fn: (f) => {
      const cond = [];
      const p = [];
      if (f.desde) { cond.push('substr(x.fecha,1,10) >= ?'); p.push(f.desde); }
      if (f.hasta) { cond.push('substr(x.fecha,1,10) <= ?'); p.push(f.hasta); }
      return {
        columnas: [col('codigo', 'Código'), col('refaccion', 'Refacción'), col('cantidad', 'Cantidad usada', 'numero'), col('incidencias', 'Incidencias', 'numero'), col('costo', 'Costo total', 'dinero')],
        filas: all(
          `SELECT r.codigo, r.nombre AS refaccion, SUM(x.cantidad) AS cantidad, COUNT(DISTINCT x.incidencia_id) AS incidencias, ROUND(SUM(x.cantidad * x.costo_unitario), 2) AS costo
           FROM incidencia_refacciones x JOIN refacciones r ON r.id = x.refaccion_id ${cond.length ? `WHERE ${cond.join(' AND ')}` : ''}
           GROUP BY r.id ORDER BY cantidad DESC`, ...p
        ),
      };
    },
  },
  ref_por_equipo: {
    grupo: 'Refacciones', titulo: 'Refacciones y costo de mantenimiento por equipo', filtros: ['fecha'],
    fn: (f) => {
      const cond = [];
      const p = [];
      if (f.desde) { cond.push('substr(x.fecha,1,10) >= ?'); p.push(f.desde); }
      if (f.hasta) { cond.push('substr(x.fecha,1,10) <= ?'); p.push(f.hasta); }
      return {
        columnas: [col('codigo', 'Código'), col('equipo', 'Equipo'), col('ubicacion', 'Ubicación'), col('piezas', 'Piezas usadas', 'numero'), col('costo', 'Costo total', 'dinero')],
        filas: all(
          `SELECT e.codigo_inventario AS codigo, mk.nombre || ' ' || e.modelo AS equipo, COALESCE(ub.nombre,'—') AS ubicacion,
                  SUM(x.cantidad) AS piezas, ROUND(SUM(x.cantidad * x.costo_unitario), 2) AS costo
           FROM incidencia_refacciones x JOIN incidencias i ON i.id = x.incidencia_id JOIN equipos e ON e.id = i.equipo_id
           JOIN marcas mk ON mk.id = e.marca_id LEFT JOIN instalaciones ub ON ub.id = e.ubicacion_id
           ${cond.length ? `WHERE ${cond.join(' AND ')}` : ''} GROUP BY e.id ORDER BY costo DESC`, ...p
        ),
      };
    },
  },
  ref_stock: {
    grupo: 'Refacciones', titulo: 'Existencias de refacciones', filtros: [],
    fn: () => ({
      columnas: [col('codigo', 'Código'), col('nombre', 'Refacción'), col('stock_actual', 'Existencia', 'numero'), col('stock_minimo', 'Mínimo', 'numero'), col('situacion', 'Situación')],
      filas: all(`SELECT codigo, nombre, stock_actual, stock_minimo, CASE WHEN stock_actual = 0 THEN 'Agotada' WHEN stock_actual <= stock_minimo THEN 'Bajo el mínimo' ELSE 'Suficiente' END AS situacion
                  FROM refacciones WHERE activo = 1 ORDER BY (stock_actual - stock_minimo), nombre`),
    }),
  },
  ref_movimientos: {
    grupo: 'Refacciones', titulo: 'Movimientos de refacciones (kardex)', filtros: ['fecha', 'refaccion'],
    fn: (f) => {
      const cond = [];
      const p = [];
      if (f.desde) { cond.push('substr(m.fecha,1,10) >= ?'); p.push(f.desde); }
      if (f.hasta) { cond.push('substr(m.fecha,1,10) <= ?'); p.push(f.hasta); }
      if (f.refaccion_id) { cond.push('m.refaccion_id = ?'); p.push(f.refaccion_id); }
      return {
        columnas: [col('fecha', 'Fecha', 'fechahora'), col('refaccion', 'Refacción'), col('tipo', 'Tipo'), col('cantidad', 'Cantidad', 'numero'), col('stock_resultante', 'Existencia resultante', 'numero'), col('folio', 'Incidencia'), col('usuario_nombre', 'Usuario'), col('nota', 'Nota')],
        filas: all(
          `SELECT m.fecha, r.nombre AS refaccion, m.tipo, m.cantidad, m.stock_resultante, COALESCE(i.folio,'—') AS folio, m.usuario_nombre, m.nota
           FROM movimientos_refaccion m JOIN refacciones r ON r.id = m.refaccion_id LEFT JOIN incidencias i ON i.id = m.incidencia_id
           ${cond.length ? `WHERE ${cond.join(' AND ')}` : ''} ORDER BY m.fecha DESC, m.rowid DESC LIMIT 1000`, ...p
        ),
      };
    },
  },

  // ------------------------------- Seguridad ------------------------------
  auditoria: {
    grupo: 'Seguridad', titulo: 'Bitácora de auditoría', filtros: ['fecha'], soloAdmin: true,
    fn: (f) => {
      const cond = [];
      const p = [];
      if (f.desde) { cond.push('substr(fecha,1,10) >= ?'); p.push(f.desde); }
      if (f.hasta) { cond.push('substr(fecha,1,10) <= ?'); p.push(f.hasta); }
      return {
        columnas: [col('fecha', 'Fecha', 'fechahora'), col('usuario_nombre', 'Usuario'), col('accion', 'Acción'), col('entidad', 'Entidad'), col('detalle', 'Detalle'), col('ip', 'IP')],
        filas: all(`SELECT fecha, usuario_nombre, accion, entidad, detalle, ip FROM auditoria ${cond.length ? `WHERE ${cond.join(' AND ')}` : ''} ORDER BY fecha DESC, rowid DESC LIMIT 1000`, ...p),
      };
    },
  },
};

export function catalogoReportes(actor) {
  return Object.entries(REPORTES)
    .filter(([, r]) => !r.soloAdmin || actor.rol === 'admin')
    .map(([clave, r]) => ({ clave, grupo: r.grupo, titulo: r.titulo, filtros: r.filtros }));
}

export function ejecutarReporte(actor, clave, filtros) {
  const r = REPORTES[clave];
  if (!r || (r.soloAdmin && actor.rol !== 'admin')) throw notFound('El reporte no existe.');
  const res = r.fn(filtros || {});
  return { clave, titulo: r.titulo, grupo: r.grupo, generado: new Date().toISOString(), total: res.filas.length, ...res };
}

// -------------------------------- Dashboard ---------------------------------
export function dashboard(actor) {
  const priv = esPrivilegiado(actor);
  const scope = priv ? '' : ' AND (i.solicitante_id = ? OR i.tecnico_id = ? OR e.responsable_id = ?)';
  const sp = priv ? [] : [actor.id, actor.id, actor.id];
  const J = 'FROM incidencias i JOIN equipos e ON e.id = i.equipo_id';

  const porEstado = Object.fromEntries(
    ['Enviada', 'Asignada', 'En proceso', 'Terminada', 'Liberada', 'Calificada', 'Cancelada'].map((e) => [e, 0])
  );
  for (const r of all(`SELECT i.estado, COUNT(*) AS n ${J} WHERE 1=1${scope} GROUP BY i.estado`, ...sp)) porEstado[r.estado] = r.n;

  const out = {
    rol: actor.rol,
    por_estado: porEstado,
    por_mes: all(`SELECT substr(i.fecha_envio,1,7) AS mes, COUNT(*) AS total ${J} WHERE 1=1${scope} GROUP BY mes ORDER BY mes DESC LIMIT 6`, ...sp).reverse(),
    recientes: all(
      `SELECT i.id, i.folio, i.estado, i.prioridad, i.fecha_envio, s.nombre AS servicio, e.codigo_inventario
       ${J} JOIN servicios s ON s.id = i.servicio_id WHERE 1=1${scope} ORDER BY i.fecha_envio DESC LIMIT 6`, ...sp
    ),
    alertas: {},
  };
  const A = out.alertas;
  const n = (sql, ...p) => get(sql, ...p).n;

  A.por_liberar = n(`SELECT COUNT(*) AS n ${J} WHERE i.estado = 'Terminada' AND (i.solicitante_id = ? OR e.responsable_id = ?)`, actor.id, actor.id);
  A.por_calificar = n("SELECT COUNT(*) AS n FROM incidencias i WHERE i.estado = 'Liberada' AND i.solicitante_id = ?", actor.id);
  A.contactos_por_confirmar = n(
    `SELECT COUNT(*) AS n FROM incidencia_contactos c JOIN incidencias i ON i.id = c.incidencia_id
     WHERE c.estado IN ('propuesta','reprogramada') AND i.estado IN ('Asignada','En proceso') AND (c.responsable_id = ? OR i.solicitante_id = ?)`, actor.id, actor.id);

  if (actor.rol === 'tecnico') {
    A.mis_por_iniciar = n("SELECT COUNT(*) AS n FROM incidencias WHERE tecnico_id = ? AND estado = 'Asignada'", actor.id);
    A.mis_en_proceso = n("SELECT COUNT(*) AS n FROM incidencias WHERE tecnico_id = ? AND estado = 'En proceso'", actor.id);
    A.mis_sin_contacto = n(
      `SELECT COUNT(*) AS n FROM incidencias i WHERE i.tecnico_id = ? AND i.estado = 'Asignada'
       AND NOT EXISTS (SELECT 1 FROM incidencia_contactos c WHERE c.incidencia_id = i.id AND c.estado IN ('propuesta','reprogramada','confirmada'))`, actor.id);
    A.mis_investigaciones = n("SELECT COUNT(*) AS n FROM problemas WHERE investigador_id = ? AND estado = 'En investigación'", actor.id);
    const m = get("SELECT ROUND(AVG(calificacion),2) AS prom, COUNT(calificacion) AS n FROM incidencias WHERE tecnico_id = ?", actor.id);
    out.mi_calificacion = { promedio: m.prom, total: m.n };
  }

  if (priv) {
    A.sin_asignar = n("SELECT COUNT(*) AS n FROM incidencias WHERE estado = 'Enviada'");
    A.sin_comparar = n("SELECT COUNT(*) AS n FROM incidencias WHERE estado = 'Enviada' AND fecha_comparacion IS NULL");
    A.problemas_por_revisar = n("SELECT COUNT(*) AS n FROM problemas WHERE estado = 'Por revisar'");
    A.problemas_sin_investigador = n("SELECT COUNT(*) AS n FROM problemas WHERE estado = 'Registrado'");
    A.candidatos_problema = candidatos().por_servicio.length;
    out.conocimiento = {
      errores: n('SELECT COUNT(*) AS n FROM errores_conocidos WHERE activo = 1'),
      problemas_abiertos: n("SELECT COUNT(*) AS n FROM problemas WHERE estado IN ('Registrado','En investigación','Por revisar')"),
      vinculadas: n('SELECT COUNT(*) AS n FROM incidencias WHERE error_conocido_id IS NOT NULL'),
    };
    A.sin_tecnicos_disponibles = n("SELECT COUNT(*) AS n FROM tecnicos t JOIN usuarios u ON u.id = t.usuario_id WHERE t.activo = 1 AND t.disponible = 1 AND u.activo = 1 AND u.rol = 'tecnico'") === 0;
    A.stock_bajo = n('SELECT COUNT(*) AS n FROM refacciones WHERE activo = 1 AND stock_actual <= stock_minimo');
    A.garantias_por_vencer = n("SELECT COUNT(*) AS n FROM equipos WHERE garantia_hasta IS NOT NULL AND garantia_hasta >= ? AND julianday(garantia_hasta) - julianday(?) <= 60 AND estado <> 'Baja'", hoy(), hoy());
    A.equipos_sin_responsable = n("SELECT COUNT(*) AS n FROM equipos WHERE responsable_id IS NULL AND estado <> 'Baja'");
    out.por_departamento = all(`SELECT COALESCE(d.nombre,'Sin departamento') AS departamento, COUNT(*) AS total FROM incidencias i LEFT JOIN departamentos d ON d.id = i.departamento_id GROUP BY i.departamento_id ORDER BY total DESC`);
    out.tecnicos = all(
      `SELECT u.nombre, t.disponible,
         (SELECT COUNT(*) FROM incidencias i WHERE i.tecnico_id = t.usuario_id AND i.estado IN ('Asignada','En proceso')) AS carga,
         (SELECT ROUND(AVG(i.calificacion),2) FROM incidencias i WHERE i.tecnico_id = t.usuario_id) AS calificacion
       FROM tecnicos t JOIN usuarios u ON u.id = t.usuario_id AND u.rol = 'tecnico' WHERE t.activo = 1 ORDER BY t.orden_rotacion`);
    const g = get('SELECT ROUND(AVG((julianday(fecha_terminada) - julianday(fecha_envio)) * 24), 1) AS h, ROUND(AVG(calificacion), 2) AS c FROM incidencias WHERE fecha_terminada IS NOT NULL');
    out.horas_resolucion_promedio = g.h;
    out.calificacion_global = g.c;
    out.equipos = { total: n("SELECT COUNT(*) AS n FROM equipos WHERE estado <> 'Baja'"), en_reparacion: n("SELECT COUNT(*) AS n FROM equipos WHERE estado = 'En reparación'") };
  }
  return out;
}
