import { api, ApiError } from './api.js';
import { estado, NOMBRE_ROL, catalogo, invalidar } from './state.js';
import { iniciarRouter, navegar, analizar } from './router.js';
import { html, esc, enlazar, campo, leerFormulario, marcarErrores, formModal, aviso, hace, crudo } from './ui.js';

import './pages/dashboard.js';
import './pages/incidencias.js';
import './pages/incidencia-detalle.js';
import './pages/asignacion.js';
import './pages/equipos.js';
import './pages/catalogos.js';
import './pages/tecnicos.js';
import './pages/reportes.js';
import './pages/problemas.js';

const app = document.getElementById('app');

// ------------------------------------ Iconos ----------------------------------------
const ICONOS = {
  inicio: 'M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  nueva: 'M12 5v14M5 12h14',
  lista: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  asignar: 'M22 12h-6l-2 3h-4l-2-3H2M5.5 5h13l3.5 7v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z',
  herramienta: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.2-.5-.5-2.2z',
  equipo: 'M4 5h16v11H4zM8 20h8M12 16v4',
  ubicacion: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4',
  marca: 'M20 12l-8 8-9-9V3h8zM7.5 7.5h.01',
  tipo: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
  usuarios: 'M17 20v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M21 20v-1a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  rotacion: 'M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5',
  reporte: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  caja: 'M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',
  servicio: 'M9 3h6v3H9zM7 5H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-2M8 12h8M8 16h5',
  edificio: 'M4 21V4a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v17M14 9h5a1 1 0 0 1 1 1v11M3 21h18M8 8h2M8 12h2M8 16h2',
  campana: 'M18 8a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8M13.7 21a2 2 0 0 1-3.4 0',
  menu: 'M3 6h18M3 12h18M3 18h18',
  lupa: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14M21 21l-5-5',
  libro: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5M9 7h7M9 11h5',
};
const icono = (n) => html`<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${ICONOS[n]}"/></svg>`;

const G = ['admin', 'jefe_taller'];
const TODOS = ['admin', 'jefe_taller', 'tecnico', 'reportador'];
const NAV = [
  { grupo: null, items: [{ href: '#/', et: 'Inicio', ic: 'inicio', roles: TODOS }] },
  { grupo: 'Incidencias', items: [
    { href: '#/incidencias/nueva', et: 'Nueva incidencia', ic: 'nueva', roles: TODOS },
    { href: '#/asignacion', et: 'Por asignar', ic: 'asignar', roles: G, badge: 'porAsignar' },
    { href: '#/incidencias?vista=asignadas', et: 'Mis asignaciones', ic: 'herramienta', roles: ['tecnico'], badge: 'misPendientes' },
    { href: '#/incidencias?vista=mias', et: 'Mis solicitudes', ic: 'lista', roles: ['tecnico', 'reportador'] },
    { href: '#/incidencias', et: 'Todas las incidencias', ic: 'lista', roles: G },
    { href: '#/rotacion', et: 'Rotación de técnicos', ic: 'rotacion', roles: [...G, 'tecnico'] },
  ] },
  { grupo: 'Problemas', items: [
    { href: '#/problemas', et: 'Problemas', ic: 'lupa', roles: G, badge: 'porRevisar' },
    { href: '#/problemas', et: 'Mis investigaciones', ic: 'lupa', roles: ['tecnico'], badge: 'misInvestigaciones' },
    { href: '#/conocimiento', et: 'Base de conocimiento', ic: 'libro', roles: [...G, 'tecnico'] },
  ] },
  { grupo: 'Configuraciones', items: [
    { href: '#/equipos', et: 'Equipos (CIs)', ic: 'equipo', roles: TODOS },
    { href: '#/responsables', et: 'Responsables', ic: 'usuarios', roles: G },
    { href: '#/ubicaciones', et: 'Ubicaciones', ic: 'ubicacion', roles: G },
    { href: '#/marcas', et: 'Marcas', ic: 'marca', roles: G },
    { href: '#/tipos-equipo', et: 'Tipos de equipo', ic: 'tipo', roles: G },
  ] },
  { grupo: 'Servicio técnico', items: [
    { href: '#/tecnicos', et: 'Técnicos', ic: 'herramienta', roles: G },
    { href: '#/servicios', et: 'Catálogo de servicios', ic: 'servicio', roles: G },
    { href: '#/refacciones', et: 'Refacciones', ic: 'caja', roles: G },
  ] },
  { grupo: 'Análisis', items: [{ href: '#/reportes', et: 'Reportes', ic: 'reporte', roles: G }] },
  { grupo: 'Administración', items: [
    { href: '#/usuarios', et: 'Usuarios', ic: 'usuarios', roles: ['admin'] },
    { href: '#/departamentos', et: 'Departamentos', ic: 'edificio', roles: ['admin'] },
  ] },
];

// ------------------------------------ Acceso ----------------------------------------
let opcionesAcceso = null;
const MS_LOGO = '<svg viewBox="0 0 21 21" width="18" height="18" aria-hidden="true"><path fill="#f25022" d="M1 1h9v9H1z"/><path fill="#7fba00" d="M11 1h9v9h-9z"/><path fill="#00a4ef" d="M1 11h9v9H1z"/><path fill="#ffb900" d="M11 11h9v9h-9z"/></svg>';

async function mostrarLogin(mensaje = '', modo = 'login') {
  estado.usuario = null;
  if (!opcionesAcceso) {
    try { opcionesAcceso = await api.get('/api/publico/config'); } catch { opcionesAcceso = { microsoft: false, registro: true, login_password: true, dominios: [] }; }
  }
  const op = opcionesAcceso;
  if (modo === 'registro' && !op.registro) modo = 'login';
  const dominio = op.dominios[0] ? '@' + op.dominios[0] : '';
  let error = '';
  // Mensaje de error devuelto por el inicio de sesión con Microsoft (#/?acceso=...)
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  if (q.get('acceso')) { error = q.get('acceso'); history.replaceState(null, '', location.pathname + '#/'); }
  let departamentos = [];
  if (modo === 'registro') {
    try { departamentos = await api.get('/api/publico/departamentos'); } catch { /* se muestra el error al enviar */ }
  }
  const esReg = modo === 'registro';
  app.innerHTML = String(html`<main class="acceso">
    <section class="acceso-marca" aria-hidden="false">
      <div class="logo-marca">${crudo('<svg viewBox="0 0 32 32" width="44" height="44" aria-hidden="true"><rect width="32" height="32" rx="7" fill="#fff" fill-opacity=".14"/><path d="M9 17l5 5 9-12" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>')}</div>
      <h1>Incidencias de servicio técnico</h1>
      <p>Tecnológico Nacional de México<br>Campus Culiacán</p>
      <ul>
        <li>Reporta fallas de cualquier equipo y da seguimiento hasta su solución.</li>
        <li>El taller asigna al técnico y acuerda contigo la hora de atención.</li>
        <li>Cada equipo conserva su historial de fallas y reparaciones.</li>
      </ul>
    </section>
    <section class="acceso-form">
      <form data-envio="${esReg ? 'registro' : 'login'}" novalidate class="formulario">
        <h2>${esReg ? 'Crear cuenta' : 'Iniciar sesión'}</h2>
        ${mensaje ? html`<div class="alerta a-info" role="status">${mensaje}</div>` : ''}
        ${error ? html`<div class="alerta a-error" role="alert">${error}</div>` : ''}
        ${op.microsoft && !esReg ? html`<a class="btn btn-lg btn-ms" href="/api/auth/microsoft">${crudo(MS_LOGO)} Iniciar sesión con Microsoft</a>
          <p class="hint" style="text-align:center">Usa tu cuenta institucional ${dominio}</p>
          ${op.login_password ? html`<div class="separador"><span>o con contraseña</span></div>` : ''}` : ''}
        ${!op.login_password && !esReg ? '' : html`
        ${esReg ? html`
          ${campo({ nombre: 'nombre', etiqueta: 'Nombre completo', requerido: true, autocomplete: 'name' })}
          ${campo({ nombre: 'departamento_id', etiqueta: 'Departamento', tipo: 'select', requerido: true, opciones: departamentos.map((d) => ({ v: d.id, l: d.nombre })) })}
          ${campo({ nombre: 'telefono', etiqueta: 'Teléfono o extensión', autocomplete: 'tel' })}` : ''}
        ${campo({ nombre: 'email', etiqueta: 'Correo institucional', tipo: 'email', requerido: true, autocomplete: 'username', placeholder: dominio ? `usuario${dominio}` : '', ayuda: esReg && dominio ? `Solo se aceptan correos ${op.dominios.map((d) => '@' + d).join(' o ')}.` : '' })}
        ${campo({ nombre: 'password', etiqueta: 'Contraseña', tipo: 'password', requerido: true, autocomplete: esReg ? 'new-password' : 'current-password', ayuda: esReg ? 'Mínimo 8 caracteres, con letras y números.' : '' })}
        <p class="form-error" role="alert"></p>
        <button class="btn btn-lg ${op.microsoft && !esReg ? 'btn-sec' : ''}" type="submit">${esReg ? 'Crear cuenta' : 'Entrar'}</button>`}
        ${esReg ? html`<p class="acceso-cambio">¿Ya tienes cuenta? <a href="#" data-accion="a-login">Inicia sesión</a></p>`
          : op.registro ? html`<p class="acceso-cambio">¿Eres nuevo? <a href="#" data-accion="a-registro">Crea tu cuenta</a></p>`
          : op.microsoft ? html`<p class="acceso-cambio">¿Primera vez? Entra con Microsoft y tu cuenta se crea automáticamente.</p>` : ''}
        ${esReg || !op.login_password ? '' : html`<p class="hint">¿Olvidaste tu contraseña? Solicita al administrador del sistema que la restablezca.</p>`}
      </form>
    </section>
  </main>`);
  const form = app.querySelector('form');
  form.elements.email?.focus();
  enlazar(app.firstElementChild, {
    'a-login': (_, e) => { e.preventDefault(); mostrarLogin(); },
    'a-registro': (_, e) => { e.preventDefault(); mostrarLogin('', 'registro'); },
    login: async (f) => enviarAcceso(f, '/api/auth/login'),
    registro: async (f) => enviarAcceso(f, '/api/auth/registro'),
  });
}

async function enviarAcceso(form, url) {
  const boton = form.querySelector('[type=submit]');
  if (!form.checkValidity()) return form.reportValidity();
  const doms = opcionesAcceso?.dominios || [];
  const correo = String(form.elements.email?.value || '').trim().toLowerCase();
  if (doms.length && !doms.includes(correo.split('@')[1])) {
    const m = `Usa tu correo institucional (${doms.map((d) => '@' + d).join(' o ')}).`;
    return marcarErrores(form, { message: m, campos: { email: m } });
  }
  boton.disabled = true;
  try {
    await api.post(url, leerFormulario(form));
    invalidar();
    await arrancar();
  } catch (e) {
    boton.disabled = false;
    marcarErrores(form, e instanceof ApiError ? e : { message: 'No se pudo iniciar sesión.' });
  }
}

// ------------------------------------ Estructura ------------------------------------
let temporizador = null;

function montarEstructura() {
  const u = estado.usuario;
  const items = NAV.map((g) => ({ ...g, items: g.items.filter((i) => i.roles.includes(u.rol)) })).filter((g) => g.items.length);
  app.innerHTML = String(html`<div class="estructura">
    <a class="salto" href="#contenido">Saltar al contenido</a>
    <header class="barra">
      <button class="icono barra-menu" data-accion="menu" aria-label="Abrir menú" aria-expanded="false" aria-controls="menu-lateral">${icono('menu')}</button>
      <span class="barra-titulo">Incidencias <small>TecNM Culiacán</small></span>
      <div class="barra-der">
        <div class="notif">
          <button class="icono" data-accion="notif" aria-label="Notificaciones" aria-haspopup="true" aria-expanded="false">${icono('campana')}<span class="punto" id="punto-notif" hidden></span></button>
          <div class="notif-panel" id="notif-panel" hidden></div>
        </div>
        <button class="usuario" data-accion="cuenta" aria-haspopup="true"><span class="avatar" aria-hidden="true">${iniciales(u.nombre)}</span><span class="usuario-datos"><strong>${u.nombre}</strong><small>${NOMBRE_ROL[u.rol]}</small></span></button>
      </div>
    </header>
    <nav class="menu" id="menu-lateral" aria-label="Principal">
      ${items.map((g) => html`<div class="menu-grupo">${g.grupo ? html`<p class="menu-titulo">${g.grupo}</p>` : ''}
        ${g.items.map((i) => html`<a href="${i.href}" class="menu-item" data-href="${i.href}">${icono(i.ic)}<span>${i.et}</span>${i.badge ? html`<span class="conteo" data-badge="${i.badge}" hidden></span>` : ''}</a>`)}</div>`)}
    </nav>
    <main id="contenido" class="contenido" tabindex="-1"></main>
  </div>`);
  const shell = app.querySelector('.estructura');
  enlazar(shell, {
    menu: (b) => { const abierto = shell.classList.toggle('menu-abierto'); b.setAttribute('aria-expanded', String(abierto)); },
    notif: () => alternarNotificaciones(),
    cuenta: () => menuCuenta(),
  });
  shell.querySelector('.menu').addEventListener('click', (e) => { if (e.target.closest('a')) shell.classList.remove('menu-abierto'); });
  document.addEventListener('click', cerrarPanelSiFuera);
  window.addEventListener('ruta', alCambiarRuta);
  iniciarRouter(shell.querySelector('#contenido'));
  actualizarNotificaciones();
  clearInterval(temporizador);
  temporizador = setInterval(() => { actualizarNotificaciones(); actualizarConteos(); }, 60000);
}

function alCambiarRuta() {
  marcarActivo();
  actualizarConteos();
}

const iniciales = (n) => n.split(/\s+/).filter((x) => /^[A-ZÁÉÍÓÚÑ]/i.test(x) && !/^(Dr|Dra|Mtro|Mtra|Ing|Lic)\.?$/i.test(x)).slice(0, 2).map((x) => x[0].toUpperCase()).join('') || 'U';

function marcarActivo() {
  const { path, query } = analizar();
  const actual = `#${path}${query.vista ? `?vista=${query.vista}` : ''}`;
  document.querySelectorAll('.menu-item').forEach((a) => {
    const href = a.dataset.href;
    const base = href.split('?')[0];
    const activo = href === actual || (!href.includes('?') && !query.vista && (base === `#${path}` || (base !== '#/' && `#${path}`.startsWith(`${base}/`) && base !== '#/incidencias')));
    a.classList.toggle('activo', activo);
    if (activo) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}

async function actualizarConteos() {
  const u = estado.usuario;
  if (!u) return;
  try {
    const set = (nombre, n) => document.querySelectorAll(`[data-badge="${nombre}"]`).forEach((e) => { e.textContent = n; e.hidden = !n; });
    if (['admin', 'jefe_taller'].includes(u.rol)) set('porAsignar', (await api.get('/api/incidencias', { estado: 'Enviada', limit: 1 })).total);
    if (['admin', 'jefe_taller'].includes(u.rol)) set('porRevisar', (await api.get('/api/problemas', { estado: 'Por revisar' })).length);
    if (u.rol === 'tecnico') set('misPendientes', (await api.get('/api/incidencias', { estado: 'Asignada', mias: 1, limit: 1 })).total);
    if (u.rol === 'tecnico') set('misInvestigaciones', (await api.get('/api/problemas', { estado: 'En investigación' })).length);
  } catch { /* silencioso: es solo un indicador */ }
}

// ------------------------------------ Notificaciones --------------------------------
async function actualizarNotificaciones() {
  try {
    const r = await api.get('/api/notificaciones');
    estado.noLeidas = r.no_leidas;
    const p = document.getElementById('punto-notif');
    if (p) { p.hidden = !r.no_leidas; p.textContent = r.no_leidas > 9 ? '9+' : r.no_leidas; }
    return r;
  } catch { return null; }
}

async function alternarNotificaciones() {
  const panel = document.getElementById('notif-panel');
  if (!panel.hidden) { panel.hidden = true; return; }
  const r = await actualizarNotificaciones();
  if (!r) return;
  panel.innerHTML = String(html`<div class="notif-cab"><strong>Notificaciones</strong>${r.no_leidas ? html`<button class="btn-enlace" data-accion="leer-todas">Marcar todas como leídas</button>` : ''}</div>
    ${r.datos.length ? html`<ul>${r.datos.map((n) => html`<li class="${n.leida ? '' : 'nueva'}"><button data-accion="abrir-notif" data-id="${n.id}" data-inc="${n.incidencia_id || ''}"><span>${n.mensaje}</span><small>${hace(n.fecha)}</small></button></li>`)}</ul>` : html`<p class="vacio-txt">No tienes notificaciones.</p>`}`);
  panel.hidden = false;
  enlazar(panel, {
    'leer-todas': async () => { await api.post('/api/notificaciones/leer', {}); panel.hidden = true; actualizarNotificaciones(); },
    'abrir-notif': async (b) => {
      await api.post('/api/notificaciones/leer', { id: b.dataset.id });
      panel.hidden = true;
      actualizarNotificaciones();
      if (b.dataset.inc) navegar(`#/incidencias/${b.dataset.inc}`);
    },
  });
}

function cerrarPanelSiFuera(e) {
  const panel = document.getElementById('notif-panel');
  if (panel && !panel.hidden && !e.target.closest('.notif')) panel.hidden = true;
  const cuenta = document.getElementById('cuenta-panel');
  if (cuenta && !e.target.closest('.usuario, #cuenta-panel')) cuenta.remove();
}

// ------------------------------------ Cuenta ----------------------------------------
function menuCuenta() {
  document.getElementById('cuenta-panel')?.remove();
  const u = estado.usuario;
  const p = document.createElement('div');
  p.id = 'cuenta-panel';
  p.className = 'cuenta-panel';
  p.innerHTML = String(html`<div class="cuenta-datos"><strong>${u.nombre}</strong><small>${u.email}</small><small>${NOMBRE_ROL[u.rol]}</small></div>
    <button data-accion="perfil">Mi departamento y teléfono</button>${u.proveedor === 'microsoft' ? '' : html`<button data-accion="pass">Cambiar contraseña</button>`}<button data-accion="salir">Cerrar sesión</button>`);
  document.querySelector('.barra').appendChild(p);
  enlazar(p, { pass: () => { p.remove(); cambiarPassword(); }, perfil: () => { p.remove(); completarPerfil(false); }, salir: cerrarSesion });
}

/** Departamento y teléfono del usuario (obligatorio la primera vez que entra con Microsoft). */
async function completarPerfil(obligatorio) {
  const deptos = await api.get('/api/publico/departamentos');
  const ok = await formModal({
    titulo: obligatorio ? 'Completa tu perfil' : 'Mi departamento y teléfono',
    cerrable: !obligatorio,
    antes: obligatorio ? html`<div class="alerta a-info">Bienvenido(a), ${estado.usuario.nombre}. Indica tu departamento para poder reportar y dar seguimiento a incidencias.</div>` : '',
    campos: [
      { nombre: 'departamento_id', etiqueta: 'Departamento', tipo: 'select', requerido: true, ancho: 'completo', opciones: deptos.map((d) => ({ v: d.id, l: d.nombre })) },
      { nombre: 'telefono', etiqueta: 'Teléfono o extensión', ancho: 'completo', autocomplete: 'tel' },
    ],
    valores: estado.usuario,
    textoEnviar: 'Guardar',
    enviar: (d) => api.put('/api/auth/perfil', d),
  });
  if (ok && ok !== true) { Object.assign(estado.usuario, ok.usuario); aviso('Perfil actualizado.'); }
  else if (obligatorio) completarPerfil(true);
}

export async function cambiarPassword(obligatorio = false) {
  const ok = await formModal({
    titulo: obligatorio ? 'Debes cambiar tu contraseña' : 'Cambiar contraseña',
    cerrable: !obligatorio,
    antes: obligatorio ? html`<div class="alerta a-info">Tu contraseña fue asignada por un administrador. Elige una nueva para continuar.</div>` : '',
    campos: [
      { nombre: 'actual', etiqueta: 'Contraseña actual', tipo: 'password', requerido: true, ancho: 'completo', autocomplete: 'current-password' },
      { nombre: 'nueva', etiqueta: 'Nueva contraseña', tipo: 'password', requerido: true, ancho: 'completo', autocomplete: 'new-password', ayuda: 'Mínimo 8 caracteres, con letras y números.' },
    ],
    textoEnviar: 'Guardar contraseña',
    enviar: (d) => api.post('/api/auth/cambiar-password', d),
  });
  if (ok) { estado.usuario.debe_cambiar_password = false; aviso('Contraseña actualizada.'); }
  else if (obligatorio) cambiarPassword(true);
}

async function cerrarSesion() {
  try { await api.post('/api/auth/logout'); } catch { /* da igual */ }
  clearInterval(temporizador);
  invalidar();
  location.hash = '#/';
  mostrarLogin();
}

// ------------------------------------ Arranque --------------------------------------
async function arrancar() {
  try {
    const r = await api.get('/api/auth/me');
    estado.usuario = r.usuario;
    estado.noLeidas = r.notificaciones_no_leidas;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return mostrarLogin();
    app.innerHTML = String(html`<main class="acceso"><section class="acceso-form"><div class="alerta a-error" role="alert">${e.message}</div><button class="btn" data-accion="reintentar">Reintentar</button></section></main>`);
    enlazar(app.firstElementChild, { reintentar: () => location.reload() });
    return;
  }
  montarEstructura();
  if (estado.usuario.debe_cambiar_password) cambiarPassword(true);
  else if (!estado.usuario.departamento_id && estado.usuario.rol === 'reportador') completarPerfil(true);
}

window.addEventListener('sesion-expirada', () => {
  if (!estado.usuario) return;
  clearInterval(temporizador);
  mostrarLogin('Tu sesión expiró. Inicia sesión de nuevo.');
});

arrancar();
