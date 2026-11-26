import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..');

// Carga opcional de un archivo .env (KEY=valor) sin dependencias externas.
function cargarEnv() {
  const archivo = path.join(ROOT, '.env');
  if (!fs.existsSync(archivo)) return;
  for (const linea of fs.readFileSync(archivo, 'utf8').split(/\r?\n/)) {
    const m = linea.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i);
    if (!m || linea.trim().startsWith('#')) continue;
    if (process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}
cargarEnv();

export const config = {
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',
  dbPath: process.env.DB_PATH || path.join(ROOT, 'data', 'incidencias.db'),
  publicDir: path.join(ROOT, 'public'),
  // Con SEED_DEMO=true y la base vacía se cargan datos de ejemplo (ver README).
  seedDemo: (process.env.SEED_DEMO ?? 'true') !== 'false',
  // Administrador inicial cuando SEED_DEMO=false y la base está vacía.
  adminEmail: process.env.ADMIN_EMAIL || 'admin@tecnm.mx',
  adminPassword: process.env.ADMIN_PASSWORD || 'Cambiar-123',
  jwtSecret: process.env.JWT_SECRET || null, // si falta, se genera y se guarda en la BD
  // Detrás de HTTPS (Render, Railway, proxy inverso) la cookie debe ser Secure.
  cookieSecure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : Boolean(process.env.RENDER),
  // Confiar en X-Forwarded-For para registrar la IP real del cliente detrás de un proxy.
  trustProxy: process.env.TRUST_PROXY ? process.env.TRUST_PROXY === 'true' : Boolean(process.env.RENDER),
  sessionHours: Number(process.env.SESSION_HOURS || 8),
  maxIntentos: 5,
  minutosBloqueo: 15,
};
