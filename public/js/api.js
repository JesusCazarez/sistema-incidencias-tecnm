// Cliente HTTP del sistema. La sesión viaja en una cookie HttpOnly; el cliente nunca ve el token.
export class ApiError extends Error {
  constructor(status, mensaje, campos) {
    super(mensaje);
    this.status = status;
    this.campos = campos || {};
  }
}

function qs(params) {
  if (!params) return '';
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
}

async function pedir(metodo, url, body) {
  let r;
  try {
    r = await fetch(url, {
      method: metodo,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'No se pudo conectar con el servidor. Verifica que esté en ejecución.');
  }
  let data = null;
  try {
    data = await r.json();
  } catch {
    /* respuesta sin cuerpo */
  }
  if (!r.ok) {
    if (r.status === 401 && !url.startsWith('/api/auth/login')) window.dispatchEvent(new Event('sesion-expirada'));
    throw new ApiError(r.status, data?.error || `Error ${r.status}`, data?.campos);
  }
  return data;
}

export const api = {
  get: (url, params) => pedir('GET', url + qs(params)),
  post: (url, body = {}) => pedir('POST', url, body),
  put: (url, body = {}) => pedir('PUT', url, body),
  del: (url) => pedir('DELETE', url),
  qs,
};
