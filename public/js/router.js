import { estado } from './state.js';
import { html, cargando, vacio, esc } from './ui.js';
import { mensajeError } from './ui.js';

const rutas = [];
let actual = 0;
let raizContenido = null;

/** Registra una pantalla. def = { roles?: [...], titulo: 'Texto', render: async (ctx) => void } */
export function registrar(patron, def) {
  const nombres = [];
  const regex = new RegExp('^' + patron.replace(/:([a-z_]+)/gi, (_, n) => (nombres.push(n), '([^/]+)')) + '/?$');
  rutas.push({ regex, nombres, def });
}

export function analizar(hash = location.hash) {
  const h = hash.replace(/^#/, '') || '/';
  const [path, qs = ''] = h.split('?');
  return { path, query: Object.fromEntries(new URLSearchParams(qs)) };
}

export function enlace(path, query = {}) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') p.set(k, v);
  const s = p.toString();
  return `#${path}${s ? `?${s}` : ''}`;
}

export function navegar(hash) {
  if (location.hash === hash) resolver();
  else location.hash = hash;
}
export const recargar = () => resolver();

export function iniciarRouter(contenedor) {
  raizContenido = contenedor;
  window.removeEventListener('hashchange', resolver);
  window.addEventListener('hashchange', resolver);
  resolver();
}

async function resolver() {
  if (!raizContenido) return;
  const { path, query } = analizar();
  const token = ++actual;
  let encontrada = null;
  for (const r of rutas) {
    const m = path.match(r.regex);
    if (m) {
      const params = {};
      r.nombres.forEach((n, i) => (params[n] = decodeURIComponent(m[i + 1])));
      encontrada = { def: r.def, params };
      break;
    }
  }
  window.dispatchEvent(new CustomEvent('ruta', { detail: { path } }));
  const pintar = (contenido, opciones = {}) => {
    if (token !== actual) return null;
    const w = document.createElement('div');
    w.className = 'pagina';
    w.innerHTML = String(contenido);
    raizContenido.replaceChildren(w);
    if (!opciones.conservarScroll) {
      raizContenido.scrollTop = 0;
      window.scrollTo(0, 0);
    }
    return w;
  };
  if (!encontrada) {
    document.title = 'No encontrado · Incidencias TecNM';
    pintar(vacio('Página no encontrada', 'La dirección no existe.', html`<a class="btn" href="#/">Ir al inicio</a>`));
    return;
  }
  const { def, params } = encontrada;
  document.title = `${def.titulo} · Incidencias TecNM`;
  if (def.roles && !def.roles.includes(estado.usuario?.rol)) {
    pintar(vacio('Sin permiso', 'Tu rol no puede ver esta sección.', html`<a class="btn" href="#/">Ir al inicio</a>`));
    return;
  }
  pintar(cargando());
  try {
    await def.render({ params, query, user: estado.usuario, pintar, vigente: () => token === actual });
    const h1 = raizContenido.querySelector('h1');
    if (h1 && token === actual) { h1.setAttribute('tabindex', '-1'); }
  } catch (e) {
    if (token !== actual) return;
    console.error(e);
    const w = pintar(html`<div class="alerta a-error" role="alert"><strong>No se pudo cargar la página.</strong><br>${mensajeError(e)}</div><p><button class="btn btn-sec" data-reintentar>Reintentar</button></p>`);
    w?.querySelector('[data-reintentar]')?.addEventListener('click', resolver);
  }
}
