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
  adminEmail: process.env.ADMIN_EMAIL || 'admin@culiacan.tecnm.mx',
  adminPassword: process.env.ADMIN_PASSWORD || 'Cambiar-123',
  jwtSecret: process.env.JWT_SECRET || null, // si falta, se genera y se guarda en la BD
  // Detrás de HTTPS (Render, Railway, proxy inverso) la cookie debe ser Secure.
  cookieSecure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : Boolean(process.env.RENDER),
  // Confiar en X-Forwarded-For para registrar la IP real del cliente detrás de un proxy.
  trustProxy: process.env.TRUST_PROXY ? process.env.TRUST_PROXY === 'true' : Boolean(process.env.RENDER),
  // Dominios de correo permitidos (separados por coma). Vacío = cualquiera.
  dominiosCorreo: (process.env.ALLOWED_EMAIL_DOMAINS ?? 'culiacan.tecnm.mx').split(',').map((d) => d.trim().toLowerCase().replace(/^@/, '')).filter(Boolean),
  // Inicio de sesión con Microsoft (Entra ID). Se activa al definir MS_CLIENT_ID y MS_CLIENT_SECRET.
  microsoft: {
    clientId: process.env.MS_CLIENT_ID || '',
    clientSecret: process.env.MS_CLIENT_SECRET || '',
    tenant: process.env.MS_TENANT || 'culiacan.tecnm.mx', // dominio o ID del directorio institucional
    autoridad: (process.env.MS_AUTHORITY || 'https://login.microsoftonline.com').replace(/\/$/, ''),
  },
  // URL pública del sistema (para el redirect de Microsoft). Si falta, se deduce de la petición.
  publicUrl: (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, ''),
  // Registro con contraseña y acceso con contraseña. Con Microsoft activo, el registro con contraseña se apaga por defecto.
  registroPassword: process.env.REGISTRO_PASSWORD ? process.env.REGISTRO_PASSWORD === 'true' : null,
  loginPassword: (process.env.PASSWORD_LOGIN ?? 'true') !== 'false',
  sessionHours: Number(process.env.SESSION_HOURS || 8),
  maxIntentos: 5,
  minutosBloqueo: 15,
};

export const microsoftActivo = () => Boolean(config.microsoft.clientId && config.microsoft.clientSecret);
export const registroPasswordActivo = () => (config.registroPassword ?? !microsoftActivo());

/** ¿El correo pertenece a un dominio permitido? */
export function correoPermitido(email) {
  if (!config.dominiosCorreo.length) return true;
  const dom = String(email || '').toLowerCase().split('@')[1] || '';
  return config.dominiosCorreo.includes(dom);
}
export const textoDominios = () => config.dominiosCorreo.map((d) => '@' + d).join(' o ');
