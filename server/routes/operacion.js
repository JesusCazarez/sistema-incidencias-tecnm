import { ruta } from '../http/router.js';
import { validar } from '../http/validate.js';
import { created, notFound } from '../http/errors.js';
import { ESTADOS_EQUIPO, PRIORIDADES } from '../services/comun.js';
import { listarEquipos, obtenerEquipo, crearEquipo, actualizarEquipo, eliminarEquipo, bitacoraEquipo, reasignarResponsable } from '../services/equipos.js';
import * as inc from '../services/incidencias.js';
import { catalogoReportes, ejecutarReporte, dashboard } from '../services/reportes.js';

const GESTION = ['admin', 'jefe_taller'];

const equipoEsquema = {
  tipo_id: { tipo: 'id', requerido: true, etiqueta: 'El tipo de equipo' },
  marca_id: { tipo: 'id', requerido: true, etiqueta: 'La marca' },
  modelo: { tipo: 'texto', requerido: true, max: 120, etiqueta: 'El modelo' },
  serie: { tipo: 'texto', requerido: true, max: 80, etiqueta: 'La serie' },
  fecha_compra: { tipo: 'fecha', etiqueta: 'La fecha de compra' },
  garantia_hasta: { tipo: 'fecha', etiqueta: 'La garantía' },
  ubicacion_id: { tipo: 'id', etiqueta: 'La ubicación' },
  responsable_id: { tipo: 'id', etiqueta: 'El responsable' },
  estado: { tipo: 'texto', enum: ESTADOS_EQUIPO, defecto: 'Operativo', etiqueta: 'El estado' },
  especificaciones: { tipo: 'objeto', defecto: {}, etiqueta: 'Las especificaciones' },
};

export function registrarRutasOperacion() {
  // --------------------------------- Equipos ---------------------------------
  ruta('GET', '/api/equipos', ({ query }) => listarEquipos(query));
  ruta('GET', '/api/equipos/:id', ({ params }) => obtenerEquipo(params.id));
  ruta('GET', '/api/equipos/:id/bitacora', ({ params }) => bitacoraEquipo(params.id));
  ruta('POST', '/api/equipos', { roles: GESTION }, ({ body, user }) => created(crearEquipo(user, validar(body, equipoEsquema))));
  ruta('PUT', '/api/equipos/:id', { roles: GESTION }, ({ params, body, user }) => actualizarEquipo(user, params.id, validar(body, equipoEsquema)));
  ruta('DELETE', '/api/equipos/:id', { roles: ['admin'] }, ({ params, user }) => eliminarEquipo(user, params.id));
  ruta('POST', '/api/responsables/reasignar', { roles: GESTION }, ({ body, user }) => {
    const d = validar(body, {
      de_usuario_id: { tipo: 'id', requerido: true, etiqueta: 'El responsable actual' },
      a_usuario_id: { tipo: 'id', etiqueta: 'El nuevo responsable' },
      equipo_ids: { tipo: 'lista', defecto: [] },
    });
    return reasignarResponsable(user, d);
  });

  // ------------------------------- Incidencias -------------------------------
  ruta('GET', '/api/incidencias', ({ user, query }) => inc.listarIncidencias(user, query));
  ruta('GET', '/api/incidencias/:id', ({ user, params }) => inc.detalleIncidencia(user, params.id));
  ruta('POST', '/api/incidencias', ({ user, body }) => {
    const d = validar(body, {
      equipo_id: { tipo: 'id', requerido: true, etiqueta: 'El equipo' },
      servicio_id: { tipo: 'id', requerido: true, etiqueta: 'El servicio' },
      descripcion: { tipo: 'texto', requerido: true, min: 10, max: 2000, etiqueta: 'La descripción' },
    });
    return created(inc.crearIncidencia(user, d));
  });

  ruta('POST', '/api/incidencias/:id/asignar', { roles: GESTION }, ({ user, params, body }) =>
    inc.asignar(user, params.id, validar(body, {
      tecnico_id: { tipo: 'id', etiqueta: 'El técnico' },
      motivo: { tipo: 'texto', max: 300, etiqueta: 'El motivo' },
      prioridad: { tipo: 'texto', enum: PRIORIDADES, etiqueta: 'La prioridad' },
    }))
  );
  ruta('POST', '/api/incidencias/:id/contactos', ({ user, params, body }) =>
    inc.proponerContacto(user, params.id, validar(body, {
      medio: { tipo: 'texto', requerido: true, enum: ['llamada', 'WhatsApp', 'correo', 'presencial', 'sistema'], etiqueta: 'El medio' },
      hora_atencion_propuesta: { tipo: 'fechahora', requerido: true, etiqueta: 'La hora de atención' },
      notas: { tipo: 'texto', max: 300, etiqueta: 'Las notas' },
    }))
  );
  ruta('PUT', '/api/incidencias/:id/contactos/:cid', ({ user, params, body }) =>
    inc.responderContacto(user, params.id, params.cid, validar(body, {
      accion: { tipo: 'texto', requerido: true, enum: ['confirmar', 'reprogramar', 'rechazar'], etiqueta: 'La acción' },
      hora_atencion_propuesta: { tipo: 'fechahora', etiqueta: 'La nueva hora' },
      notas: { tipo: 'texto', max: 300, etiqueta: 'Las notas' },
    }))
  );
  ruta('POST', '/api/incidencias/:id/iniciar', ({ user, params }) => inc.iniciar(user, params.id));
  ruta('PUT', '/api/incidencias/:id/avance', ({ user, params, body }) =>
    inc.guardarAvance(user, params.id, validar(body, { diagnostico: { tipo: 'texto', max: 2000 }, solucion: { tipo: 'texto', max: 2000 } }))
  );
  ruta('POST', '/api/incidencias/:id/refacciones', ({ user, params, body }) =>
    inc.usarRefaccion(user, params.id, validar(body, {
      refaccion_id: { tipo: 'id', requerido: true, etiqueta: 'La refacción' },
      cantidad: { tipo: 'entero', requerido: true, min: 1, max: 1000, etiqueta: 'La cantidad' },
    }))
  );
  ruta('DELETE', '/api/incidencias/:id/refacciones/:uso', ({ user, params }) => inc.quitarRefaccion(user, params.id, params.uso));
  ruta('POST', '/api/incidencias/:id/terminar', ({ user, params, body }) =>
    inc.terminar(user, params.id, validar(body, { diagnostico: { tipo: 'texto', max: 2000, defecto: undefined }, solucion: { tipo: 'texto', max: 2000, defecto: undefined } }))
  );
  ruta('POST', '/api/incidencias/:id/liberar', ({ user, params, body }) => inc.liberar(user, params.id, validar(body, { nota: { tipo: 'texto', max: 300 } })));
  ruta('POST', '/api/incidencias/:id/reabrir', ({ user, params, body }) => inc.reabrir(user, params.id, validar(body, { motivo: { tipo: 'texto', max: 300 } })));
  ruta('POST', '/api/incidencias/:id/calificar', ({ user, params, body }) =>
    inc.calificar(user, params.id, validar(body, {
      calificacion: { tipo: 'entero', requerido: true, min: 1, max: 5, etiqueta: 'La calificación' },
      comentario: { tipo: 'texto', max: 500, etiqueta: 'El comentario' },
    }))
  );
  ruta('POST', '/api/incidencias/:id/cancelar', ({ user, params, body }) => inc.cancelar(user, params.id, validar(body, { motivo: { tipo: 'texto', max: 300 } })));
  ruta('POST', '/api/incidencias/:id/comentarios', ({ user, params, body }) =>
    inc.comentar(user, params.id, validar(body, { texto: { tipo: 'texto', requerido: true, max: 1000, etiqueta: 'El comentario' } }))
  );

  // --------------------------- Dashboard y reportes ---------------------------
  ruta('GET', '/api/dashboard', ({ user }) => dashboard(user));
  ruta('GET', '/api/reportes', { roles: GESTION }, ({ user }) => catalogoReportes(user));
  ruta('GET', '/api/reportes/:clave', { roles: GESTION }, ({ user, params, query }) => {
    const r = ejecutarReporte(user, params.clave, query);
    if (!r) throw notFound();
    return r;
  });
}
