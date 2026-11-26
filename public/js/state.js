import { api } from './api.js';

// Estado global mínimo: usuario en sesión y catálogos en caché (se invalidan al editarlos).
export const estado = { usuario: null, noLeidas: 0 };

const cache = new Map();
const FUENTES = {
  departamentos: '/api/departamentos',
  instalaciones: '/api/instalaciones',
  marcas: '/api/marcas',
  tipos: '/api/tipos-equipo',
  servicios: '/api/servicios',
  refacciones: '/api/refacciones',
  usuarios: '/api/usuarios-lookup',
  tecnicos: '/api/tecnicos',
};

export async function catalogo(nombre) {
  if (!cache.has(nombre)) cache.set(nombre, api.get(FUENTES[nombre]).catch((e) => { cache.delete(nombre); throw e; }));
  return cache.get(nombre);
}
export const invalidar = (...nombres) => (nombres.length ? nombres.forEach((n) => cache.delete(n)) : cache.clear());

export const rol = () => estado.usuario?.rol;
export const esGestion = () => ['admin', 'jefe_taller'].includes(rol());
export const esAdmin = () => rol() === 'admin';
export const NOMBRE_ROL = { admin: 'Administrador', jefe_taller: 'Jefe de taller', tecnico: 'Técnico', reportador: 'Solicitante' };
