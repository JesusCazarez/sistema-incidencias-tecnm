// Pruebas del dominio institucional y del inicio de sesión con Microsoft,
// usando un proveedor OpenID Connect simulado (mismo protocolo que Entra ID).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { crearApp } from '../app.js';
import { cerrarDb } from '../db.js';
import { config } from '../config.js';
import { PASSWORD_DEMO } from '../seed.js';

const TENANT_ID = '11111111-2222-3333-4444-555555555555';
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const otraLlave = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
const KID = 'llave-1';
const tmp = path.join(os.tmpdir(), `incidencias-ms-${process.pid}.db`);

let app, base, proveedor, prov;
const codigos = new Map(); // code -> { claims, challenge, llave }

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function idToken(claims, llave = privateKey) {
  const cab = b64({ alg: 'RS256', kid: KID, typ: 'JWT' });
  const cuerpo = b64(claims);
  return `${cab}.${cuerpo}.${crypto.sign('RSA-SHA256', Buffer.from(`${cab}.${cuerpo}`), llave).toString('base64url')}`;
}

before(async () => {
  proveedor = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    const json = (o, s = 200) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname.endsWith('/.well-known/openid-configuration')) {
      return json({ issuer: `${prov}/${TENANT_ID}/v2.0`, authorization_endpoint: `${prov}/authorize`, token_endpoint: `${prov}/token`, jwks_uri: `${prov}/keys` });
    }
    if (u.pathname === '/keys') return json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: KID, use: 'sig' }] });
    if (u.pathname === '/token' && req.method === 'POST') {
      let cuerpo = '';
      for await (const c of req) cuerpo += c;
      const p = new URLSearchParams(cuerpo);
      const reg = codigos.get(p.get('code'));
      if (!reg || p.get('client_secret') !== 'secreto-prueba') return json({ error: 'invalid_grant', error_description: 'Código inválido' }, 400);
      const reto = crypto.createHash('sha256').update(p.get('code_verifier')).digest('base64url');
      if (reto !== reg.challenge) return json({ error: 'invalid_grant', error_description: 'PKCE inválido' }, 400);
      return json({ id_token: idToken(reg.claims, reg.llave), token_type: 'Bearer' });
    }
    json({ error: 'no' }, 404);
  });
  await new Promise((r) => proveedor.listen(0, '127.0.0.1', r));
  prov = `http://127.0.0.1:${proveedor.address().port}`;

  Object.assign(config.microsoft, { clientId: 'app-prueba', clientSecret: 'secreto-prueba', tenant: 'culiacan.tecnm.mx', autoridad: prov });
  app = crearApp({ dbPath: tmp, seedDemo: true });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${app.address().port}`;
});
after(() => {
  app.close(); proveedor.close();
  cerrarDb();
  for (const s of ['', '-wal', '-shm']) fs.rmSync(tmp + s, { force: true });
});

/** Simula el recorrido completo del navegador; devuelve { destino, sid }. */
async function entrarConMicrosoft(claimsExtra = {}, { llave, estadoMalo = false } = {}) {
  const r1 = await fetch(`${base}/api/auth/microsoft`, { redirect: 'manual' });
  assert.equal(r1.status, 302);
  const autorizar = new URL(r1.headers.get('location'));
  assert.equal(autorizar.origin + autorizar.pathname, `${prov}/authorize`);
  assert.equal(autorizar.searchParams.get('code_challenge_method'), 'S256');
  const msf = r1.headers.get('set-cookie').split(';')[0];
  const code = crypto.randomUUID();
  const ahora = Math.floor(Date.now() / 1000);
  codigos.set(code, {
    challenge: autorizar.searchParams.get('code_challenge'), llave,
    claims: { iss: `${prov}/${TENANT_ID}/v2.0`, aud: 'app-prueba', tid: TENANT_ID, iat: ahora, nbf: ahora, exp: ahora + 3600, nonce: autorizar.searchParams.get('nonce'), ...claimsExtra },
  });
  const state = estadoMalo ? 'otro' : autorizar.searchParams.get('state');
  const r2 = await fetch(`${base}/api/auth/microsoft/callback?code=${code}&state=${state}`, { redirect: 'manual', headers: { Cookie: msf } });
  assert.equal(r2.status, 302);
  const sid = (r2.headers.getSetCookie().find((c) => c.startsWith('sid=')) || '').split(';')[0];
  return { destino: decodeURIComponent(r2.headers.get('location')), sid };
}
const me = (sid) => fetch(`${base}/api/auth/me`, { headers: { Cookie: sid } }).then((r) => r.json());

test('la pantalla de acceso anuncia Microsoft y apaga el registro con contraseña', async () => {
  const c = await (await fetch(`${base}/api/publico/config`)).json();
  assert.equal(c.microsoft, true);
  assert.equal(c.registro, false);
  assert.deepEqual(c.dominios, ['culiacan.tecnm.mx']);
  const r = await fetch(`${base}/api/auth/registro`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: 'X', email: 'x@culiacan.tecnm.mx', password: 'Segura2026!', departamento_id: 'x' }) });
  assert.equal(r.status, 403);
});

test('primer acceso con Microsoft crea la cuenta de Solicitante y pide el departamento', async () => {
  const { destino, sid } = await entrarConMicrosoft({ oid: 'oid-alumno-1', preferred_username: 'L21170001@culiacan.tecnm.mx', name: 'Alumno de Prueba' });
  assert.ok(destino.endsWith('/#/'), destino);
  const r = await me(sid);
  assert.equal(r.usuario.email, 'l21170001@culiacan.tecnm.mx');
  assert.equal(r.usuario.rol, 'reportador');
  assert.equal(r.usuario.proveedor, 'microsoft');
  assert.equal(r.usuario.departamento_id, null);
  const deptos = await (await fetch(`${base}/api/publico/departamentos`)).json();
  const p = await fetch(`${base}/api/auth/perfil`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Cookie: sid }, body: JSON.stringify({ departamento_id: deptos[0].id, telefono: '6670000000' }) });
  assert.equal(p.status, 200);
  // Segundo acceso: misma cuenta (por oid), no se duplica.
  const otra = await entrarConMicrosoft({ oid: 'oid-alumno-1', preferred_username: 'l21170001@culiacan.tecnm.mx', name: 'Alumno de Prueba' });
  assert.equal((await me(otra.sid)).usuario.id, r.usuario.id);
});

test('una cuenta existente (creada por el admin) se vincula por correo y conserva su rol', async () => {
  const { sid } = await entrarConMicrosoft({ oid: 'oid-laura', preferred_username: 'laura.mendez@culiacan.tecnm.mx', name: 'Laura Méndez' });
  const r = await me(sid);
  assert.equal(r.usuario.rol, 'tecnico');
  assert.equal(r.usuario.proveedor, 'microsoft');
});

test('se rechazan correos de otro dominio, otro directorio, firma falsa y estado alterado', async () => {
  const fuera = await entrarConMicrosoft({ oid: 'o2', preferred_username: 'alguien@gmail.com' });
  assert.match(fuera.destino, /cuenta institucional/); assert.equal(fuera.sid, '');
  const otroDir = await entrarConMicrosoft({ oid: 'o3', preferred_username: 'x@culiacan.tecnm.mx', iss: `${prov}/99999999-0000-0000-0000-000000000000/v2.0` });
  assert.match(otroDir.destino, /directorio institucional/); assert.equal(otroDir.sid, '');
  const falsa = await entrarConMicrosoft({ oid: 'o4', preferred_username: 'y@culiacan.tecnm.mx' }, { llave: otraLlave });
  assert.match(falsa.destino, /Firma/); assert.equal(falsa.sid, '');
  const csrf = await entrarConMicrosoft({ oid: 'o5', preferred_username: 'z@culiacan.tecnm.mx' }, { estadoMalo: true });
  assert.match(csrf.destino, /expiró/); assert.equal(csrf.sid, '');
});

test('el administrador solo puede crear usuarios con correo institucional', async () => {
  const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@culiacan.tecnm.mx', password: PASSWORD_DEMO }) });
  const sid = login.headers.get('set-cookie').split(';')[0];
  const crear = (email) => fetch(`${base}/api/usuarios`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: sid }, body: JSON.stringify({ nombre: 'Prueba Dominio', email, rol: 'reportador', password: 'Segura2026!' }) });
  const malo = await crear('prueba@gmail.com');
  assert.equal(malo.status, 400);
  assert.match((await malo.json()).campos.email, /culiacan\.tecnm\.mx/);
  assert.equal((await crear('prueba.dominio@culiacan.tecnm.mx')).status, 201);
});
