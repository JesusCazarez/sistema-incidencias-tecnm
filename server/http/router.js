import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { HttpError, Reply, forbidden, unauthorized, badRequest } from './errors.js';
import { usuarioDeSesion } from './auth.js';

const rutas = [];

/**
 * Registra una ruta.
 * opciones: { publica: true } o { roles: ['admin', ...] } (por defecto: cualquier usuario con sesión)
 * El manejador recibe ctx = { req, res, params, query, body, user, ip } y devuelve datos (JSON)
 * o un Reply(status, datos).
 */
export function ruta(metodo, patron, opciones, manejador) {
  if (typeof opciones === 'function') {
    manejador = opciones;
    opciones = {};
  }
  const nombres = [];
  const regex = new RegExp(
    '^' + patron.replace(/:([a-zA-Z_]+)/g, (_, n) => (nombres.push(n), '([^/]+)')) + '/?$'
  );
  rutas.push({ metodo, regex, nombres, opciones, manejador });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

const CABECERAS = {
  'Content-Security-Policy':
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
};

function enviar(res, status, data, extra = {}) {
  const cuerpo = JSON.stringify(data ?? null);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...CABECERAS,
    ...extra,
  });
  res.end(cuerpo);
}

function leerCuerpo(req) {
  return new Promise((resolve, reject) => {
    const trozos = [];
    let total = 0;
    req.on('data', (c) => {
      total += c.length;
      if (total > 1_000_000) {
        reject(new HttpError(413, 'La petición es demasiado grande.'));
        req.destroy();
      } else trozos.push(c);
    });
    req.on('end', () => {
      if (!total) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(trozos).toString('utf8')));
      } catch {
        reject(badRequest('El cuerpo de la petición no es JSON válido.'));
      }
    });
    req.on('error', reject);
  });
}

function servirEstatico(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || !path.extname(rel)) rel = '/index.html';
  const archivo = path.normalize(path.join(config.publicDir, rel));
  if (!archivo.startsWith(config.publicDir)) {
    res.writeHead(403, CABECERAS);
    return res.end('Prohibido');
  }
  fs.readFile(archivo, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...CABECERAS });
      return res.end('No encontrado');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(archivo)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      ...CABECERAS,
    });
    res.end(data);
  });
}

export async function atender(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const { pathname } = url;

  if (!pathname.startsWith('/api/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, CABECERAS);
      return res.end();
    }
    return servirEstatico(req, res, pathname);
  }

  try {
    // Defensa CSRF adicional a SameSite=Strict: el origen debe coincidir con el host.
    const origen = req.headers.origin;
    if (origen && req.method !== 'GET' && new URL(origen).host !== req.headers.host) throw forbidden('Origen no permitido.');

    const encontrada = rutas.find((r) => r.metodo === req.method && r.regex.test(pathname));
    if (!encontrada) {
      const otra = rutas.some((r) => r.regex.test(pathname));
      throw new HttpError(otra ? 405 : 404, otra ? 'Método no permitido.' : 'Ruta no encontrada.');
    }

    const m = pathname.match(encontrada.regex);
    const params = {};
    encontrada.nombres.forEach((n, i) => (params[n] = decodeURIComponent(m[i + 1])));
    const query = Object.fromEntries(url.searchParams.entries());

    let user = null;
    if (!encontrada.opciones.publica) {
      user = usuarioDeSesion(req);
      if (!user) throw unauthorized();
      const { roles } = encontrada.opciones;
      if (roles && !roles.includes(user.rol)) throw forbidden();
    }

    const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) ? await leerCuerpo(req) : {};
    const ip = (config.trustProxy && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || '';
    const salida = await encontrada.manejador({ req, res, params, query, body, user, ip });

    if (res.writableEnded) return;
    if (salida instanceof Reply) return enviar(res, salida.status, salida.data, salida.headers);
    return enviar(res, 200, salida);
  } catch (e) {
    if (e instanceof HttpError) return enviar(res, e.status, { error: e.message, campos: e.campos || undefined });
    if (e && /UNIQUE constraint failed/.test(e.message || '')) {
      const campo = (e.message.match(/failed: \w+\.(\w+)/) || [])[1];
      const nombres = { email: 'correo', serie: 'serie', clave: 'clave', nombre: 'nombre', codigo: 'código', codigo_inventario: 'código de inventario', orden_rotacion: 'turno de rotación' };
      return enviar(res, 409, { error: `Ya existe un registro con ese ${nombres[campo] || 'valor'}.` });
    }
    if (e && /FOREIGN KEY constraint failed/.test(e.message || '')) return enviar(res, 409, { error: 'La operación depende de (o afecta a) registros relacionados.' });
    console.error('[error]', req.method, pathname, e);
    return enviar(res, 500, { error: 'Ocurrió un error interno. Intenta de nuevo.' });
  }
}

// Permite que un manejador fije cabeceras (por ejemplo Set-Cookie).
export function conCabeceras(status, data, headers) {
  const r = new Reply(status, data);
  r.headers = headers;
  return r;
}
