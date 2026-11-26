export class HttpError extends Error {
  constructor(status, mensaje, campos = null) {
    super(mensaje);
    this.status = status;
    this.campos = campos;
  }
}

export const badRequest = (m, campos) => new HttpError(400, m, campos);
export const unauthorized = (m = 'Debes iniciar sesión.') => new HttpError(401, m);
export const forbidden = (m = 'No tienes permiso para realizar esta acción.') => new HttpError(403, m);
export const notFound = (m = 'No se encontró el registro.') => new HttpError(404, m);
export const conflict = (m) => new HttpError(409, m);

// Respuesta con código distinto de 200 (por ejemplo 201 al crear).
export class Reply {
  constructor(status, data) {
    this.status = status;
    this.data = data;
  }
}
export const created = (data) => new Reply(201, data);
