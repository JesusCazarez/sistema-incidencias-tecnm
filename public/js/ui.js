import { ApiError } from './api.js';

// ----------------------- Plantillas HTML con escape automático -----------------------
class Seguro {
  constructor(s) { this.s = s; }
  toString() { return this.s; }
}
export const crudo = (s) => new Seguro(String(s ?? ''));

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function pintarValor(v) {
  if (v instanceof Seguro) return v.s;
  if (Array.isArray(v)) return v.map(pintarValor).join('');
  if (v === null || v === undefined || v === false) return '';
  return esc(v);
}
/** Etiqueta de plantilla: todo lo interpolado se escapa salvo lo que venga de html`` o crudo(). */
export function html(partes, ...valores) {
  let out = partes[0];
  valores.forEach((v, i) => { out += pintarValor(v) + partes[i + 1]; });
  return new Seguro(out);
}

// --------------------------------- Formato ----------------------------------------
const f1 = new Intl.DateTimeFormat('es-MX', { day: '2-digit', month: 'short', year: 'numeric' });
const f2 = new Intl.DateTimeFormat('es-MX', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const fecha = (s) => (s ? f1.format(new Date(s.length === 10 ? `${s}T12:00:00` : s)) : '—');
export const fechaHora = (s) => (s ? f2.format(new Date(s.length === 16 ? `${s}:00` : s)) : '—');
export const dinero = (n) => (n === null || n === undefined ? '—' : new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n));
export const num = (n, d = 1) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('es-MX', { maximumFractionDigits: d }));

export function hace(s) {
  if (!s) return '—';
  const min = Math.max(1, Math.round((Date.now() - new Date(s).getTime()) / 60000));
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} días`;
}

export const hoyISO = () => new Date().toISOString().slice(0, 10);

// --------------------------------- Insignias --------------------------------------
const CLASE_ESTADO = { Enviada: 'enviada', Asignada: 'asignada', 'En proceso': 'proceso', Terminada: 'terminada', Liberada: 'liberada', Calificada: 'calificada', Cancelada: 'cancelada' };
export const estadoBadge = (e) => html`<span class="badge b-${CLASE_ESTADO[e] || 'enviada'}">${e}</span>`;
const CLASE_PRIO = { Crítica: 'critica', Alta: 'alta', Media: 'media', Baja: 'baja' };
export const prioBadge = (p) => html`<span class="prio p-${CLASE_PRIO[p] || 'media'}"><i aria-hidden="true"></i>${p}</span>`;
const CLASE_EQ = { Operativo: 'liberada', 'En reparación': 'proceso', 'Fuera de servicio': 'cancelada', Baja: 'cancelada' };
export const equipoBadge = (e) => html`<span class="badge b-${CLASE_EQ[e] || 'enviada'}">${e}</span>`;
export const estrellas = (n) => (n ? html`<span class="estrellas" title="${n} de 5" aria-label="${n} de 5">${'★'.repeat(n)}<span class="apagadas">${'★'.repeat(5 - n)}</span></span>` : '—');

// --------------------------------- Estados vacíos ---------------------------------
export const cargando = () => html`<div class="cargando" role="status"><span class="spinner" aria-hidden="true"></span> Cargando…</div>`;
export const vacio = (titulo, detalle = '', accion = '') => html`<div class="vacio"><strong>${titulo}</strong>${detalle ? html`<p>${detalle}</p>` : ''}${accion}</div>`;
export const alerta = (texto, tipo = 'info') => html`<div class="alerta a-${tipo}" role="${tipo === 'error' ? 'alert' : 'note'}">${texto}</div>`;

// --------------------------------- Tablas -----------------------------------------
/** columnas: [{ t: 'Título', f: (fila) => valor, clase?: 'num' }] */
export function tabla(columnas, filas, { vacioTexto = 'No hay registros que mostrar.', clase = '' } = {}) {
  if (!filas.length) return vacio(vacioTexto);
  return html`<div class="tabla-wrap"><table class="tabla ${clase}">
    <thead><tr>${columnas.map((c) => html`<th scope="col" class="${c.clase || ''}">${c.t}</th>`)}</tr></thead>
    <tbody>${filas.map((fila) => html`<tr>${columnas.map((c) => html`<td class="${c.clase || ''}" data-label="${c.t}">${c.f(fila)}</td>`)}</tr>`)}</tbody>
  </table></div>`;
}

export function paginador({ pagina, paginas, total, limite }, hrefDe) {
  if (paginas <= 1) return html`<p class="pie-tabla">${total} registro(s)</p>`;
  return html`<nav class="paginador" aria-label="Paginación">
    <span>${total} registros · página ${pagina} de ${paginas}</span>
    <span>
      ${pagina > 1 ? html`<a class="btn btn-sec btn-s" href="${hrefDe(pagina - 1)}">Anterior</a>` : ''}
      ${pagina < paginas ? html`<a class="btn btn-sec btn-s" href="${hrefDe(pagina + 1)}">Siguiente</a>` : ''}
    </span></nav>`;
}

// --------------------------------- Formularios ------------------------------------
/**
 * Campo de formulario. c = { nombre, etiqueta, tipo, opciones: [{v,l}], requerido, ayuda, placeholder, filas, min, max, step, ancho: 'completo' }
 * tipos: texto | email | password | numero | fecha | fechahora | select | textarea | checkbox
 */
export function campo(c, valor = '') {
  const id = `f-${c.nombre}`;
  const req = c.requerido ? 'required' : '';
  const ayuda = c.ayuda ? html`<small id="${id}-ayuda" class="ayuda">${c.ayuda}</small>` : '';
  const desc = c.ayuda ? `aria-describedby="${id}-ayuda"` : '';
  let control;
  if (c.tipo === 'checkbox') {
    return html`<div class="campo campo-check ${c.ancho === 'completo' ? 'completo' : ''}"><label class="check"><input type="checkbox" name="${c.nombre}" id="${id}" ${valor ? 'checked' : ''}> <span>${c.etiqueta}</span></label>${ayuda}</div>`;
  }
  if (c.tipo === 'select') {
    control = html`<select name="${c.nombre}" id="${id}" ${crudo(req)} ${crudo(desc)}>
      <option value="">${c.vacio ?? '— Selecciona —'}</option>
      ${(c.opciones || []).map((o) => html`<option value="${o.v}" ${String(o.v) === String(valor ?? '') ? 'selected' : ''}>${o.l}</option>`)}
    </select>`;
  } else if (c.tipo === 'textarea') {
    control = html`<textarea name="${c.nombre}" id="${id}" rows="${c.filas || 3}" placeholder="${c.placeholder || ''}" ${crudo(req)} ${crudo(desc)}>${valor ?? ''}</textarea>`;
  } else {
    const tipo = { texto: 'text', email: 'email', password: 'password', numero: 'number', fecha: 'date', fechahora: 'datetime-local' }[c.tipo || 'texto'];
    const extra = [c.min !== undefined ? `min="${esc(c.min)}"` : '', c.max !== undefined ? `max="${esc(c.max)}"` : '', c.step ? `step="${esc(c.step)}"` : '', c.autocomplete ? `autocomplete="${esc(c.autocomplete)}"` : ''].join(' ');
    control = html`<input type="${tipo}" name="${c.nombre}" id="${id}" value="${tipo === 'password' ? '' : valor ?? ''}" placeholder="${c.placeholder || ''}" ${crudo(req)} ${crudo(extra)} ${crudo(desc)}>`;
  }
  return html`<div class="campo ${c.ancho === 'completo' ? 'completo' : ''}"><label for="${id}">${c.etiqueta}${c.requerido ? html` <span class="req" aria-hidden="true">*</span>` : ''}</label>${control}${ayuda}<span class="campo-error" id="${id}-error"></span></div>`;
}

export function leerFormulario(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') out[el.name] = el.checked;
    else if (el.type === 'radio') { if (el.checked) out[el.name] = el.value; }
    else out[el.name] = typeof el.value === 'string' ? el.value.trim() : el.value;
  }
  return out;
}

export function marcarErrores(form, error) {
  form.querySelectorAll('.campo-error').forEach((e) => (e.textContent = ''));
  form.querySelectorAll('[aria-invalid]').forEach((e) => e.removeAttribute('aria-invalid'));
  const caja = form.querySelector('.form-error');
  if (caja) caja.textContent = error.message || 'Ocurrió un error.';
  for (const [campo, msg] of Object.entries(error.campos || {})) {
    const el = form.elements[campo];
    const ayuda = form.querySelector(`#f-${CSS.escape(campo)}-error`);
    if (el) el.setAttribute('aria-invalid', 'true');
    if (ayuda) ayuda.textContent = msg;
  }
}

// --------------------------------- Delegación de eventos --------------------------
/**
 * Conecta manejadores a un contenedor:
 *   data-accion="nombre"   → click          (manejadores.nombre(elemento, evento))
 *   data-envio="nombre"    → submit de form (manejadores.nombre(form, evento)), con preventDefault
 *   data-cambio="nombre"   → change         (manejadores.nombre(elemento, evento))
 */
export function enlazar(raiz, m) {
  raiz.addEventListener('click', (e) => {
    const el = e.target.closest('[data-accion]');
    if (!el || !raiz.contains(el)) return;
    const fn = m[el.dataset.accion];
    if (fn) { if (el.tagName === 'A' && !el.getAttribute('href')) e.preventDefault(); fn(el, e); }
  });
  raiz.addEventListener('submit', (e) => {
    const el = e.target.closest('[data-envio]');
    if (!el) return;
    e.preventDefault();
    m[el.dataset.envio]?.(el, e);
  });
  raiz.addEventListener('change', (e) => {
    const el = e.target.closest('[data-cambio]');
    if (el) m[el.dataset.cambio]?.(el, e);
  });
}

// --------------------------------- Modales ----------------------------------------
let pilaFoco = [];

export function abrirModal({ titulo, contenido, ancho = 'normal', cerrable = true, alCerrar }) {
  const raiz = document.getElementById('modal-root');
  const previo = document.activeElement;
  const capa = document.createElement('div');
  capa.className = 'capa';
  capa.innerHTML = `<div class="modal modal-${ancho}" role="dialog" aria-modal="true" aria-labelledby="modal-titulo"><header class="modal-cab"><h2 id="modal-titulo"></h2>${cerrable ? '<button type="button" class="icono" aria-label="Cerrar" data-cerrar>×</button>' : ''}</header><div class="modal-cuerpo"></div></div>`;
  capa.querySelector('#modal-titulo').textContent = titulo;
  const cuerpo = capa.querySelector('.modal-cuerpo');
  cuerpo.innerHTML = String(contenido);
  raiz.appendChild(capa);
  document.body.classList.add('con-modal');
  pilaFoco.push(previo);

  const cerrar = (resultado) => {
    if (!capa.isConnected) return;
    capa.remove();
    if (!raiz.children.length) document.body.classList.remove('con-modal');
    pilaFoco.pop()?.focus?.();
    document.removeEventListener('keydown', teclas);
    alCerrar?.(resultado);
  };
  const teclas = (e) => {
    if (raiz.lastElementChild !== capa) return;
    if (e.key === 'Escape' && cerrable) cerrar(null);
    if (e.key === 'Tab') {
      const f = [...capa.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null);
      if (!f.length) return;
      const primero = f[0];
      const ultimo = f[f.length - 1];
      if (e.shiftKey && document.activeElement === primero) { e.preventDefault(); ultimo.focus(); }
      else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primero.focus(); }
    }
  };
  document.addEventListener('keydown', teclas);
  capa.addEventListener('mousedown', (e) => { if (e.target === capa && cerrable) cerrar(null); });
  capa.querySelector('[data-cerrar]')?.addEventListener('click', () => cerrar(null));
  (cuerpo.querySelector('[autofocus],input:not([type=hidden]),select,textarea') || capa.querySelector('.modal'))?.focus?.();
  return { cerrar, cuerpo, capa };
}

/**
 * Modal con formulario. `enviar(datos)` debe hacer la llamada a la API; si lanza ApiError se muestra en el formulario.
 * Devuelve una promesa con el resultado de `enviar` (o null si se cancela).
 */
export function formModal({ titulo, campos, valores = {}, enviar, textoEnviar = 'Guardar', ancho = 'normal', antes = '', despues = '', peligro = false, alMontar, cerrable = true }) {
  return new Promise((resolver) => {
    let resultado = null;
    const contenido = html`<form data-envio="guardar" novalidate class="formulario">
      ${antes}
      <div class="cuadricula">${campos.map((c) => campo(c, valores[c.nombre] ?? c.valor ?? ''))}</div>
      ${despues}
      <p class="form-error" role="alert"></p>
      <div class="modal-pie">${cerrable ? html`<button type="button" class="btn btn-sec" data-cerrar-form>Cancelar</button>` : ''}<button type="submit" class="btn ${peligro ? 'btn-peligro' : ''}">${textoEnviar}</button></div>
    </form>`;
    const m = abrirModal({ titulo, contenido, ancho, cerrable, alCerrar: () => resolver(resultado) });
    const form = m.cuerpo.querySelector('form');
    m.cuerpo.querySelector('[data-cerrar-form]')?.addEventListener('click', () => m.cerrar(null));
    alMontar?.(form, m);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!form.checkValidity()) { form.reportValidity(); return; }
      const boton = form.querySelector('[type=submit]');
      boton.disabled = true;
      try {
        resultado = (await enviar(leerFormulario(form), form)) ?? true;
        m.cerrar(resultado);
      } catch (err) {
        boton.disabled = false;
        if (err instanceof ApiError) marcarErrores(form, err);
        else if (err && err.campos) marcarErrores(form, err);
        else { console.error(err); marcarErrores(form, { message: 'Ocurrió un error inesperado.' }); }
      }
    });
  });
}

export function confirmar({ titulo, mensaje, textoConfirmar = 'Confirmar', peligro = false }) {
  return new Promise((resolver) => {
    let ok = false;
    const m = abrirModal({
      titulo,
      contenido: html`<p>${mensaje}</p><div class="modal-pie"><button class="btn btn-sec" data-no>Cancelar</button><button class="btn ${peligro ? 'btn-peligro' : ''}" data-si>${textoConfirmar}</button></div>`,
      alCerrar: () => resolver(ok),
    });
    m.cuerpo.querySelector('[data-no]').addEventListener('click', () => m.cerrar());
    m.cuerpo.querySelector('[data-si]').addEventListener('click', () => { ok = true; m.cerrar(); });
  });
}

export function aviso(mensaje, tipo = 'ok') {
  const caja = document.getElementById('toasts');
  const t = document.createElement('div');
  t.className = `toast t-${tipo}`;
  t.textContent = mensaje;
  caja.appendChild(t);
  setTimeout(() => t.remove(), tipo === 'error' ? 7000 : 4000);
}

export const mensajeError = (e) => (e instanceof ApiError ? e.message : 'Ocurrió un error inesperado.');

// --------------------------------- Exportación ------------------------------------
export function descargarCSV(nombre, columnas, filas) {
  const celda = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lineas = [columnas.map((c) => celda(c.etiqueta)).join(',')];
  for (const f of filas) lineas.push(columnas.map((c) => celda(f[c.clave])).join(','));
  const blob = new Blob(['﻿' + lineas.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${nombre}-${hoyISO()}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// --------------------------------- Gráficas simples (HTML/CSS) --------------------
export function barrasH(items, { etiqueta = 'etiqueta', valor = 'valor', max } = {}) {
  const tope = max ?? Math.max(1, ...items.map((i) => i[valor]));
  if (!items.length) return vacio('Sin datos todavía');
  return html`<ul class="barras-h">${items.map((i) => html`<li><span class="b-etq">${i[etiqueta]}</span><span class="b-pista"><span class="b-relleno" style="width:${Math.max(2, (i[valor] / tope) * 100)}%"></span></span><span class="b-val">${i[valor]}</span></li>`)}</ul>`;
}

export function barrasV(items, { etiqueta = 'etiqueta', valor = 'valor' } = {}) {
  const tope = Math.max(1, ...items.map((i) => i[valor]));
  if (!items.length) return vacio('Sin datos todavía');
  return html`<ul class="barras-v">${items.map((i) => html`<li><span class="b-val">${i[valor]}</span><span class="b-col" style="height:${Math.max(3, (i[valor] / tope) * 100)}%"></span><span class="b-etq">${i[etiqueta]}</span></li>`)}</ul>`;
}

/** Minutos → texto legible: "45 min", "2 h 10 min", "1 d 3 h". */
export function duracion(min) {
  if (min === null || min === undefined) return '—';
  const m = Math.max(0, Math.round(Number(min)));
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
  const h = Math.round(m / 60);
  return `${Math.floor(h / 24)} d${h % 24 ? ` ${h % 24} h` : ''}`;
}
