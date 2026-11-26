import { all, get, run } from '../db.js';
import { now } from '../clock.js';
import { ruta, conCabeceras } from '../http/router.js';
import { validar } from '../http/validate.js';
import { forbidden, unauthorized, created } from '../http/errors.js';
import { cookieBorrar, cookieSesion, firmarToken, hashPassword, verificarPassword } from '../http/auth.js';
import { auditar } from '../services/comun.js';
import { crearUsuario, cambiarPassword } from '../services/usuarios.js';
import { config } from '../config.js';

const HASH_FALSO = hashPassword('contraseña-inexistente-1');

const perfil = (u) => ({
  id: u.id, email: u.email, nombre: u.nombre, rol: u.rol, departamento_id: u.departamento_id,
  telefono: u.telefono, debe_cambiar_password: !!u.debe_cambiar_password,
});

export function registrarRutasAuth() {
  ruta('GET', '/api/salud', { publica: true }, () => ({ ok: true, hora: new Date().toISOString() }));

  ruta('POST', '/api/auth/login', { publica: true }, ({ body, ip }) => {
    const d = validar(body, { email: { tipo: 'texto', requerido: true, etiqueta: 'El correo' }, password: { tipo: 'texto', requerido: true, etiqueta: 'La contraseña' } });
    const u = get('SELECT * FROM usuarios WHERE email = ?', d.email);
    const ahora = now();
    if (u?.bloqueado_hasta && u.bloqueado_hasta > ahora) {
      throw Object.assign(forbidden('Demasiados intentos fallidos. Espera unos minutos e inténtalo de nuevo.'), { status: 429 });
    }
    const ok = u ? verificarPassword(d.password, u.password_hash) : (verificarPassword(d.password, HASH_FALSO), false);
    if (!ok) {
      if (u) {
        const intentos = u.intentos_fallidos + 1;
        if (intentos >= config.maxIntentos) {
          const hasta = new Date(Date.now() + config.minutosBloqueo * 60000).toISOString();
          run('UPDATE usuarios SET intentos_fallidos = 0, bloqueado_hasta = ? WHERE id = ?', hasta, u.id);
          auditar(u, 'auth.bloqueo', 'usuarios', u.id, 'Bloqueo temporal por intentos fallidos', ip);
        } else run('UPDATE usuarios SET intentos_fallidos = ? WHERE id = ?', intentos, u.id);
      }
      auditar(u ?? { nombre: d.email }, 'auth.login_fallido', 'usuarios', u?.id ?? '', d.email, ip);
      throw unauthorized('Correo o contraseña incorrectos.');
    }
    if (!u.activo) throw forbidden('Tu usuario está desactivado. Contacta al administrador.');
    run('UPDATE usuarios SET intentos_fallidos = 0, bloqueado_hasta = NULL, ultimo_login = ? WHERE id = ?', ahora, u.id);
    auditar(u, 'auth.login', 'usuarios', u.id, '', ip);
    return conCabeceras(200, { usuario: perfil(u) }, { 'Set-Cookie': cookieSesion(firmarToken({ sub: u.id })) });
  });

  ruta('POST', '/api/auth/logout', { publica: true }, () => conCabeceras(200, { ok: true }, { 'Set-Cookie': cookieBorrar() }));

  // Registro público: siempre crea usuarios con rol "reportador".
  ruta('POST', '/api/auth/registro', { publica: true }, ({ body, ip }) => {
    const d = validar(body, {
      nombre: { tipo: 'texto', requerido: true, min: 3, max: 120, etiqueta: 'El nombre' },
      email: { tipo: 'texto', requerido: true, email: true, max: 160, etiqueta: 'El correo' },
      password: { tipo: 'texto', requerido: true, etiqueta: 'La contraseña' },
      departamento_id: { tipo: 'id', requerido: true, etiqueta: 'El departamento' },
      telefono: { tipo: 'texto', max: 40, etiqueta: 'El teléfono' },
    });
    const u = crearUsuario(null, d, { publico: true });
    auditar(u, 'auth.registro', 'usuarios', u.id, '', ip);
    return conCabeceras(201, { usuario: perfil(get('SELECT * FROM usuarios WHERE id = ?', u.id)) }, { 'Set-Cookie': cookieSesion(firmarToken({ sub: u.id })) });
  });

  ruta('GET', '/api/publico/departamentos', { publica: true }, () => all('SELECT id, clave, nombre FROM departamentos ORDER BY nombre'));

  ruta('GET', '/api/auth/me', ({ user }) => {
    const no_leidas = get('SELECT COUNT(*) AS n FROM notificaciones WHERE usuario_id = ? AND leida = 0', user.id).n;
    return { usuario: perfil(user), notificaciones_no_leidas: no_leidas };
  });

  ruta('POST', '/api/auth/cambiar-password', ({ user, body }) => {
    const d = validar(body, { actual: { tipo: 'texto', requerido: true, etiqueta: 'La contraseña actual' }, nueva: { tipo: 'texto', requerido: true, etiqueta: 'La nueva contraseña' } });
    return cambiarPassword(user, d);
  });

  // Notificaciones internas
  ruta('GET', '/api/notificaciones', ({ user }) => ({
    no_leidas: get('SELECT COUNT(*) AS n FROM notificaciones WHERE usuario_id = ? AND leida = 0', user.id).n,
    datos: all('SELECT * FROM notificaciones WHERE usuario_id = ? ORDER BY fecha DESC, rowid DESC LIMIT 40', user.id),
  }));
  ruta('POST', '/api/notificaciones/leer', ({ user, body }) => {
    if (body?.id) run('UPDATE notificaciones SET leida = 1 WHERE id = ? AND usuario_id = ?', body.id, user.id);
    else run('UPDATE notificaciones SET leida = 1 WHERE usuario_id = ?', user.id);
    return { ok: true };
  });
}
