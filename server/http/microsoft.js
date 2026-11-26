// Inicio de sesión con cuentas Microsoft (Entra ID) mediante OpenID Connect:
// flujo "authorization code" con PKCE, sin dependencias externas.
// Se valida firma del id_token (JWKS), emisor (el directorio institucional), audiencia,
// vigencia, nonce y el dominio del correo.
import crypto from 'node:crypto';
import { config, correoPermitido } from '../config.js';
import { getSecreto } from './auth.js';

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const COOKIE_FLUJO = 'msf';
const MINUTOS_FLUJO = 10;

let metadatos = null; // { valor, expira }
let llaves = null; // { valor, expira, uri }

/** Documento de descubrimiento OIDC del directorio configurado (se guarda 1 hora). */
async function descubrimiento() {
  if (metadatos && metadatos.expira > Date.now()) return metadatos.valor;
  const { autoridad, tenant } = config.microsoft;
  const r = await fetch(`${autoridad}/${encodeURIComponent(tenant)}/v2.0/.well-known/openid-configuration`);
  if (!r.ok) throw new Error(`No se pudo consultar el directorio de Microsoft (${r.status}).`);
  const valor = await r.json();
  metadatos = { valor, expira: Date.now() + 3600000 };
  return valor;
}

async function llavePublica(kid) {
  const meta = await descubrimiento();
  const buscar = () => llaves?.valor.find((k) => k.kid === kid);
  if (!llaves || llaves.expira < Date.now() || llaves.uri !== meta.jwks_uri || !buscar()) {
    const r = await fetch(meta.jwks_uri);
    if (!r.ok) throw new Error('No se pudieron obtener las llaves de Microsoft.');
    llaves = { valor: (await r.json()).keys || [], expira: Date.now() + 3600000, uri: meta.jwks_uri };
  }
  const jwk = buscar();
  if (!jwk) throw new Error('Llave de firma desconocida.');
  return crypto.createPublicKey({ key: jwk, format: 'jwk' });
}

// ---------------------------------------------------- Cookie del flujo (firmada)
function firmar(texto) {
  return crypto.createHmac('sha256', 'flujo-ms:' + getSecreto()).update(texto).digest('base64url');
}
function cookieFlujo(datos) {
  const cuerpo = b64url(JSON.stringify(datos));
  const partes = [`${COOKIE_FLUJO}=${cuerpo}.${firmar(cuerpo)}`, 'Path=/api/auth/microsoft', 'HttpOnly', 'SameSite=Lax', `Max-Age=${MINUTOS_FLUJO * 60}`];
  if (config.cookieSecure) partes.push('Secure');
  return partes.join('; ');
}
export const borrarCookieFlujo = () => `${COOKIE_FLUJO}=; Path=/api/auth/microsoft; HttpOnly; SameSite=Lax; Max-Age=0`;

export function leerCookieFlujo(cookies) {
  const v = cookies[COOKIE_FLUJO];
  if (!v) return null;
  const [cuerpo, firma] = v.split('.');
  const esperada = firmar(cuerpo || '');
  if (!firma || firma.length !== esperada.length || !crypto.timingSafeEqual(Buffer.from(firma), Buffer.from(esperada))) return null;
  try {
    const d = JSON.parse(Buffer.from(cuerpo, 'base64url').toString());
    return d.t + MINUTOS_FLUJO * 60000 > Date.now() ? d : null;
  } catch { return null; }
}

/** URL pública del sistema: PUBLIC_URL o, si falta, la de la petición. */
export function urlBase(req) {
  if (config.publicUrl) return config.publicUrl;
  const proto = config.trustProxy ? String(req.headers['x-forwarded-proto'] || 'http').split(',')[0] : (req.socket.encrypted ? 'https' : 'http');
  return `${proto}://${req.headers.host}`;
}
export const urlRetorno = (req) => `${urlBase(req)}/api/auth/microsoft/callback`;

/** Paso 1: URL a la que se redirige al usuario para iniciar sesión en Microsoft. */
export async function iniciarFlujo(req) {
  const meta = await descubrimiento();
  const state = b64url(crypto.randomBytes(24));
  const nonce = b64url(crypto.randomBytes(24));
  const verifier = b64url(crypto.randomBytes(48));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const p = new URLSearchParams({
    client_id: config.microsoft.clientId,
    response_type: 'code',
    redirect_uri: urlRetorno(req),
    response_mode: 'query',
    scope: 'openid profile email',
    state, nonce,
    code_challenge: challenge, code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  if (config.dominiosCorreo[0]) p.set('domain_hint', config.dominiosCorreo[0]);
  return { url: `${meta.authorization_endpoint}?${p}`, cookie: cookieFlujo({ state, nonce, verifier, t: Date.now() }) };
}

/** Paso 2: canjea el código y devuelve la identidad verificada { oid, email, nombre }. */
export async function completarFlujo(req, query, flujo) {
  if (query.error) throw new Error(query.error_description?.split('\n')[0] || 'Microsoft canceló el inicio de sesión.');
  if (!flujo || !query.state || query.state !== flujo.state) throw new Error('La sesión de inicio expiró. Vuelve a intentarlo.');
  if (!query.code) throw new Error('Microsoft no devolvió un código de acceso.');
  const meta = await descubrimiento();
  const r = await fetch(meta.token_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.microsoft.clientId, client_secret: config.microsoft.clientSecret,
      grant_type: 'authorization_code', code: query.code, redirect_uri: urlRetorno(req), code_verifier: flujo.verifier,
      scope: 'openid profile email',
    }),
  });
  const tok = await r.json().catch(() => ({}));
  if (!r.ok || !tok.id_token) throw new Error(tok.error_description?.split('\n')[0] || 'No se pudo validar la cuenta con Microsoft.');
  const c = await verificarIdToken(tok.id_token, meta, flujo.nonce);

  const email = String(c.preferred_username || c.email || c.upn || '').toLowerCase().trim();
  if (!email.includes('@')) throw new Error('La cuenta de Microsoft no tiene un correo asociado.');
  if (!correoPermitido(email)) throw new Error(`Usa tu cuenta institucional (${config.dominiosCorreo.map((d) => '@' + d).join(', ')}).`);
  return { oid: c.oid || c.sub, email, nombre: (c.name || email.split('@')[0]).trim() };
}

async function verificarIdToken(jwt, meta, nonce) {
  const [h, p, s] = String(jwt).split('.');
  if (!h || !p || !s) throw new Error('Token de Microsoft inválido.');
  const cab = JSON.parse(Buffer.from(h, 'base64url').toString());
  if (cab.alg !== 'RS256') throw new Error('Algoritmo de firma no admitido.');
  const llave = await llavePublica(cab.kid);
  if (!crypto.verify('RSA-SHA256', Buffer.from(`${h}.${p}`), llave, Buffer.from(s, 'base64url'))) throw new Error('Firma del token inválida.');
  const c = JSON.parse(Buffer.from(p, 'base64url').toString());
  const ahora = Math.floor(Date.now() / 1000);
  // El emisor debe ser exactamente el directorio institucional (no cualquier organización).
  const emisor = String(meta.issuer).replace('{tenantid}', c.tid || '');
  if (c.iss !== emisor) throw new Error('La cuenta no pertenece al directorio institucional.');
  if (c.aud !== config.microsoft.clientId) throw new Error('El token no es para esta aplicación.');
  if (!c.exp || c.exp < ahora - 120 || (c.nbf && c.nbf > ahora + 120)) throw new Error('El token de Microsoft expiró.');
  if (c.nonce !== nonce) throw new Error('El token no corresponde a este inicio de sesión.');
  return c;
}

/** Solo para pruebas: limpia la caché de metadatos y llaves. */
export function _reiniciarCache() { metadatos = null; llaves = null; }
