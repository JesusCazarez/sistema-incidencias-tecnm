import { badRequest } from '../http/errors.js';

export const TIPOS_CAMPO = ['texto', 'numero', 'fecha', 'lista', 'booleano'];

/** Valida la definición de una plantilla de tipo de equipo (RN: campos únicos, listas con opciones). */
export function validarPlantilla(plantilla) {
  const campos = plantilla?.campos;
  if (!Array.isArray(campos)) throw badRequest('La plantilla debe incluir una lista de campos.');
  if (campos.length > 40) throw badRequest('Una plantilla no puede tener más de 40 campos.');
  const vistos = new Set();
  const limpios = campos.map((c, i) => {
    const nombre = String(c?.nombre ?? '').trim();
    if (!nombre) throw badRequest(`El campo #${i + 1} de la plantilla necesita un nombre.`);
    if (vistos.has(nombre.toLowerCase())) throw badRequest(`El campo "${nombre}" está repetido en la plantilla.`);
    vistos.add(nombre.toLowerCase());
    const tipo = TIPOS_CAMPO.includes(c.tipo) ? c.tipo : 'texto';
    const campo = { nombre, tipo, requerido: !!c.requerido };
    if (tipo === 'lista') {
      const opciones = (Array.isArray(c.opciones) ? c.opciones : String(c.opciones || '').split(','))
        .map((o) => String(o).trim())
        .filter(Boolean);
      if (!opciones.length) throw badRequest(`El campo "${nombre}" es una lista y necesita al menos una opción.`);
      campo.opciones = [...new Set(opciones)];
    }
    return campo;
  });
  return { campos: limpios };
}

/**
 * RN-05: las especificaciones del equipo deben cumplir la plantilla de su tipo.
 * Devuelve las especificaciones limpias (solo campos de la plantilla).
 */
export function validarEspecificaciones(plantilla, specs) {
  const origen = specs && typeof specs === 'object' ? specs : {};
  const limpio = {};
  const errores = {};
  for (const c of plantilla?.campos ?? []) {
    let v = origen[c.nombre];
    const vacio = v === undefined || v === null || String(v).trim() === '';
    if (vacio) {
      if (c.requerido) errores[c.nombre] = `"${c.nombre}" es obligatorio para este tipo de equipo.`;
      continue;
    }
    v = String(v).trim();
    if (c.tipo === 'numero' && !Number.isFinite(Number(v))) errores[c.nombre] = `"${c.nombre}" debe ser un número.`;
    else if (c.tipo === 'fecha' && Number.isNaN(Date.parse(v))) errores[c.nombre] = `"${c.nombre}" debe ser una fecha válida.`;
    else if (c.tipo === 'lista' && !c.opciones.includes(v)) errores[c.nombre] = `"${c.nombre}" debe ser una de: ${c.opciones.join(', ')}.`;
    else if (c.tipo === 'booleano') v = ['sí', 'si', 'true', '1'].includes(v.toLowerCase()) ? 'Sí' : 'No';
    limpio[c.nombre] = v;
  }
  const claves = Object.keys(errores);
  if (claves.length) throw badRequest(errores[claves[0]], errores);
  return limpio;
}
