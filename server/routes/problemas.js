import { ruta } from '../http/router.js';
import { validar } from '../http/validate.js';
import { created } from '../http/errors.js';
import { PRIORIDADES } from '../services/comun.js';
import * as pr from '../services/problemas.js';
import * as kb from '../services/conocimiento.js';
import { comparar } from '../services/incidencias.js';

const GESTION = ['admin', 'jefe_taller'];
const TALLER = ['admin', 'jefe_taller', 'tecnico'];

const ecEsquema = {
  titulo: { tipo: 'texto', requerido: true, min: 5, max: 200, etiqueta: 'El error conocido' },
  sintomas: { tipo: 'texto', max: 1000, etiqueta: 'Los síntomas' },
  causa_raiz: { tipo: 'texto', requerido: true, min: 10, max: 2000, etiqueta: 'La causa raíz' },
  solucion: { tipo: 'texto', requerido: true, min: 10, max: 2000, etiqueta: 'La solución' },
  servicio_id: { tipo: 'id', etiqueta: 'El servicio' },
  tipo_equipo_id: { tipo: 'id', etiqueta: 'El tipo de equipo' },
  activo: { tipo: 'bool', defecto: true },
};

const investigacion = {
  error_titulo: { tipo: 'texto', max: 200, etiqueta: 'El error conocido', defecto: undefined },
  sintomas: { tipo: 'texto', max: 1000, etiqueta: 'Los síntomas', defecto: undefined },
  causa_raiz: { tipo: 'texto', max: 2000, etiqueta: 'La causa raíz', defecto: undefined },
  solucion: { tipo: 'texto', max: 2000, etiqueta: 'La solución', defecto: undefined },
};

export function registrarRutasProblemas() {
  // --------------------------- Base de conocimiento ---------------------------
  ruta('GET', '/api/conocimiento', { roles: TALLER }, ({ query }) => kb.listarErrores(query));
  ruta('GET', '/api/conocimiento/:id', { roles: TALLER }, ({ params }) => kb.obtenerError(params.id));
  ruta('POST', '/api/conocimiento', { roles: GESTION }, ({ user, body }) => created(kb.crearError(user, validar(body, ecEsquema))));
  ruta('PUT', '/api/conocimiento/:id', { roles: GESTION }, ({ user, params, body }) => kb.actualizarError(user, params.id, validar(body, ecEsquema)));

  // Paso "Comparar" de una incidencia contra la base de conocimiento
  ruta('POST', '/api/incidencias/:id/comparar', ({ user, params, body }) =>
    comparar(user, params.id, validar(body, { error_conocido_id: { tipo: 'id', etiqueta: 'El error conocido' } })));

  // ---------------------------- Gestión de problemas ---------------------------
  ruta('GET', '/api/problemas', { roles: TALLER }, ({ user, query }) => pr.listarProblemas(user, query));
  ruta('GET', '/api/problemas/candidatos', { roles: GESTION }, () => pr.candidatos());
  ruta('GET', '/api/problemas/abiertos', { roles: GESTION }, () => pr.problemasAbiertos());
  ruta('GET', '/api/problemas/resumen', { roles: GESTION }, () => pr.resumenProblemas());
  ruta('GET', '/api/problemas/:id', { roles: TALLER }, ({ user, params }) => pr.detalleProblema(user, params.id));
  ruta('POST', '/api/problemas', { roles: GESTION }, ({ user, body }) =>
    created(pr.crearProblema(user, validar(body, {
      titulo: { tipo: 'texto', requerido: true, min: 5, max: 200, etiqueta: 'El título' },
      descripcion: { tipo: 'texto', requerido: true, min: 10, max: 2000, etiqueta: 'La descripción' },
      criterio: { tipo: 'texto', enum: ['repetitiva', 'retraso', 'ambos'], defecto: 'repetitiva', etiqueta: 'El criterio' },
      prioridad: { tipo: 'texto', enum: PRIORIDADES, defecto: 'Media', etiqueta: 'La prioridad' },
      servicio_id: { tipo: 'id', etiqueta: 'El servicio' },
      tipo_equipo_id: { tipo: 'id', etiqueta: 'El tipo de equipo' },
      investigador_id: { tipo: 'id', etiqueta: 'El investigador' },
      incidencia_ids: { tipo: 'lista', requerido: true, etiqueta: 'Las incidencias' },
    }))));
  ruta('POST', '/api/problemas/:id/investigador', { roles: GESTION }, ({ user, params, body }) =>
    pr.asignarInvestigador(user, params.id, validar(body, {
      investigador_id: { tipo: 'id', requerido: true, etiqueta: 'El investigador' },
      nota: { tipo: 'texto', max: 300, etiqueta: 'La nota' },
    })));
  ruta('PUT', '/api/problemas/:id/investigacion', { roles: TALLER }, ({ user, params, body }) => pr.guardarInvestigacion(user, params.id, validar(body, investigacion)));
  ruta('POST', '/api/problemas/:id/enviar', { roles: TALLER }, ({ user, params, body }) => pr.enviarRevision(user, params.id, validar(body, investigacion)));
  ruta('POST', '/api/problemas/:id/aprobar', { roles: GESTION }, ({ user, params, body }) =>
    pr.aprobar(user, params.id, validar(body, { ...investigacion, servicio_id: { tipo: 'id', defecto: undefined }, tipo_equipo_id: { tipo: 'id', defecto: undefined }, nota: { tipo: 'texto', max: 300 } })));
  ruta('POST', '/api/problemas/:id/devolver', { roles: GESTION }, ({ user, params, body }) => pr.devolver(user, params.id, validar(body, { motivo: { tipo: 'texto', max: 300 } })));
  ruta('POST', '/api/problemas/:id/descartar', { roles: GESTION }, ({ user, params, body }) => pr.descartar(user, params.id, validar(body, { motivo: { tipo: 'texto', max: 300 } })));
  ruta('POST', '/api/problemas/:id/incidencias', { roles: GESTION }, ({ user, params, body }) =>
    pr.agregarIncidencia(user, params.id, validar(body, { incidencia_id: { tipo: 'id' }, folio: { tipo: 'texto', max: 40 } })));
  ruta('DELETE', '/api/problemas/:id/incidencias/:inc', { roles: GESTION }, ({ user, params }) => pr.quitarIncidencia(user, params.id, params.inc));
}
