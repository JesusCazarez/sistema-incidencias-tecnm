// Reloj central. Permite simular fechas al cargar datos de ejemplo y en pruebas.
let override = null;

export const now = () => (override ? override() : new Date()).toISOString();
export const hoy = () => now().slice(0, 10);

export function fijarReloj(fn) {
  override = fn;
}
export function restaurarReloj() {
  override = null;
}
