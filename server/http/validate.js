import { badRequest } from './errors.js';

/**
 * Validador mínimo (sin dependencias).
 * esquema = { campo: { tipo, requerido, min, max, enum, defecto, etiqueta, email } }
 * tipos: 'texto' | 'entero' | 'numero' | 'bool' | 'fecha' | 'fechahora' | 'lista' | 'objeto' | 'id'
 */
export function validar(body, esquema) {
  const out = {};
  const errores = {};
  const src = body && typeof body === 'object' ? body : {};

  for (const [campo, regla] of Object.entries(esquema)) {
    const etiqueta = regla.etiqueta || campo;
    let v = src[campo];
    const vacio = v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

    if (vacio) {
      if (regla.requerido) errores[campo] = `${etiqueta} es obligatorio.`;
      else if ('defecto' in regla) out[campo] = regla.defecto;
      else out[campo] = regla.tipo === 'bool' ? false : null;
      if (!regla.requerido && regla.tipo === 'texto' && !('defecto' in regla)) out[campo] = '';
      continue;
    }

    switch (regla.tipo) {
      case 'texto':
      case 'id':
        v = String(v).trim();
        if (regla.min && v.length < regla.min) errores[campo] = `${etiqueta} debe tener al menos ${regla.min} caracteres.`;
        else if (regla.max && v.length > regla.max) errores[campo] = `${etiqueta} no puede pasar de ${regla.max} caracteres.`;
        else if (regla.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) errores[campo] = `${etiqueta} no es un correo válido.`;
        else if (regla.enum && !regla.enum.includes(v)) errores[campo] = `${etiqueta} debe ser: ${regla.enum.join(', ')}.`;
        break;
      case 'entero':
      case 'numero': {
        const n = Number(v);
        if (!Number.isFinite(n) || (regla.tipo === 'entero' && !Number.isInteger(n))) errores[campo] = `${etiqueta} debe ser un número${regla.tipo === 'entero' ? ' entero' : ''}.`;
        else if (regla.min !== undefined && n < regla.min) errores[campo] = `${etiqueta} debe ser al menos ${regla.min}.`;
        else if (regla.max !== undefined && n > regla.max) errores[campo] = `${etiqueta} no puede ser mayor a ${regla.max}.`;
        v = n;
        break;
      }
      case 'bool':
        v = v === true || v === 1 || v === 'true' || v === '1';
        break;
      case 'fecha':
        v = String(v).trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) errores[campo] = `${etiqueta} no es una fecha válida.`;
        break;
      case 'fechahora':
        v = String(v).trim();
        if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(v) || Number.isNaN(Date.parse(v))) errores[campo] = `${etiqueta} no es una fecha y hora válida.`;
        else v = v.replace(' ', 'T').slice(0, 16);
        break;
      case 'lista':
        if (!Array.isArray(v)) errores[campo] = `${etiqueta} debe ser una lista.`;
        break;
      case 'objeto':
        if (typeof v !== 'object' || Array.isArray(v)) errores[campo] = `${etiqueta} no tiene el formato esperado.`;
        break;
      default:
        break;
    }
    out[campo] = v;
  }

  const claves = Object.keys(errores);
  if (claves.length) throw badRequest(errores[claves[0]], errores);
  return out;
}
