import crypto from 'node:crypto';
import { config } from '../config.js';
import { get, getConfig, setConfig } from '../db.js';

// ------------------------------ Contraseñas ---------------------------------
const N = 16384;

export function hashPassword(password) {
  const sal = crypto.randomBytes(16);
  const h = crypto.scryptSync(password, sal, 64, { N });
  return `scrypt$${N}$${sal.toString('base64')}$${h.toString('base64')}`;
}

export function verificarPassword(password, almacenado) {
  try {
    const [esquema, n, sal, hash] = almacenado.split('$');
    if (esquema !== 'scrypt') return false;
    const esperado = Buffer.from(hash, 'base64');
    const calculado = crypto.scryptSync(password, Buffer.from(sal, 'base64'), esperado.length, { N: Number(n) });
    return crypto.timingSafeEqual(esperado, calculado);
  } catch {
    return false;
  }
}

export function validarPolitica(password) {
  if (typeof password !== 'string' || password.length < 8) return 'La contraseña debe tener al menos 8 caracteres.';
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'La contraseña debe incluir letras y números.';
  return null;
}

// --------------------------- Token firmado (HS256) ---------------------------
let secreto = null;
export function getSecreto() {
  if (secreto) return secreto;
  secreto = config.jwtSecret || getConfig('jwt_secret');
  if (!secreto) {
    secreto = crypto.randomBytes(48).toString('hex');
    setConfig('jwt_secret', secreto);
  }
  return secreto;
}
export const reiniciarSecreto = () => {
  secreto = null;
};

const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const firma = (data) => crypto.createHmac('sha256', getSecreto()).update(data).digest('base64url');

export function firmarToken(payload, horas = config.sessionHours) {
  const cuerpo = { ...payload, exp: Math.floor(Date.now() / 1000) + horas * 3600 };
  const data = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(cuerpo)}`;
  return `${data}.${firma(data)}`;
}

export function verificarToken(token) {
  if (typeof token !== 'string') return null;
  const partes = token.split('.');
  if (partes.length !== 3) return null;
  const esperada = firma(`${partes[0]}.${partes[1]}`);
  const a = Buffer.from(partes[2]);
  const b = Buffer.from(esperada);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(partes[1], 'base64url').toString());
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

// -------------------------------- Cookies -----------------------------------
export function leerCookies(req) {
  const out = {};
  for (const par of (req.headers.cookie || '').split(';')) {
    const i = par.indexOf('=');
    if (i > 0) out[par.slice(0, i).trim()] = decodeURIComponent(par.slice(i + 1).trim());
  }
  return out;
}

export function cookieSesion(token, horas = config.sessionHours) {
  const partes = [`sid=${encodeURIComponent(token)}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${Math.round(horas * 3600)}`];
  if (config.cookieSecure) partes.push('Secure');
  return partes.join('; ');
}
export const cookieBorrar = () => cookieSesion('', 0).replace('sid=;', 'sid=;') + '; Expires=Thu, 01 Jan 1970 00:00:00 GMT';

// Devuelve el usuario activo de la sesión (se lee de la BD en cada petición,
// de modo que un cambio de rol o una baja se aplican de inmediato).
export function usuarioDeSesion(req) {
  const payload = verificarToken(leerCookies(req).sid);
  if (!payload) return null;
  const u = get('SELECT id, email, nombre, rol, departamento_id, telefono, activo, debe_cambiar_password, proveedor FROM usuarios WHERE id = ?', payload.sub);
  if (!u || !u.activo) return null;
  return u;
}
