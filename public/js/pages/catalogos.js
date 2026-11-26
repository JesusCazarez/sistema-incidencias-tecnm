import { api } from '../api.js';
import { registrar, enlace, navegar } from '../router.js';
import { html, tabla, paginador, fecha, fechaHora, dinero, enlazar, formModal, confirmar, aviso, mensajeError, vacio, campo, crudo, num } from '../ui.js';
import { catalogo, invalidar, esAdmin, esGestion, NOMBRE_ROL } from '../state.js';

const CATEGORIAS = ['hardware', 'software', 'red', 'eléctrico', 'mantenimiento preventivo', 'otro'];
const PRIORIDADES = ['Baja', 'Media', 'Alta', 'Crítica'];
const opc = (lista) => lista.map((x) => ({ v: x, l: x }));

/** Catálogo CRUD genérico: lista + modal de alta/edición + eliminación con confirmación. */
function catalogoCrud({ ruta, titulo, descripcion, api: base, cache, puedeEscribir, columnas, campos, valoresNuevos = {}, etiquetaFila, textoNuevo }) {
  registrar(ruta, {
    titulo,
    async render({ pintar }) {
      const filas = await api.get(base);
      const w = puedeEscribir() ? true : false;
      const raiz = pintar(html`
        <div class="cab-pagina"><div><h1>${titulo}</h1><p>${descripcion}</p></div>${w ? html`<button class="btn" data-accion="nuevo">${textoNuevo}</button>` : ''}</div>
        ${tabla([...columnas(filas), ...(w ? [{ t: '', clase: 'acc', f: (r) => html`<button class="btn btn-sec btn-s" data-accion="editar" data-id="${r.id}">Editar</button> <button class="btn btn-sec btn-s" data-accion="eliminar" data-id="${r.id}">Eliminar</button>` }] : [])], filas, { vacioTexto: 'Aún no hay registros.' })}`);
      if (!raiz) return;
      const refrescar = () => { if (cache) invalidar(...cache); navegar(location.hash); };
      const formulario = async (r) => {
        const cs = await campos(r);
        const res = await formModal({
          titulo: r ? `Editar: ${etiquetaFila(r)}` : textoNuevo, campos: cs, valores: r || valoresNuevos,
          enviar: (d) => (r ? api.put(`${base}/${r.id}`, d) : api.post(base, d)),
        });
        if (res) { aviso(r ? 'Cambios guardados.' : 'Registro creado.'); refrescar(); }
      };
      enlazar(raiz, {
        nuevo: () => formulario(null),
        editar: (b) => formulario(filas.find((x) => x.id === b.dataset.id)),
        eliminar: async (b) => {
          const r = filas.find((x) => x.id === b.dataset.id);
          if (!(await confirmar({ titulo: 'Eliminar registro', mensaje: `¿Eliminar "${etiquetaFila(r)}"? Esta acción no se puede deshacer.`, textoConfirmar: 'Eliminar', peligro: true }))) return;
          try { await api.del(`${base}/${r.id}`); aviso('Registro eliminado.'); refrescar(); } catch (e) { aviso(mensajeError(e), 'error'); }
        },
      });
    },
  });
}

// ---------------------------------------------------------------- Ubicaciones
catalogoCrud({
  ruta: '/ubicaciones', titulo: 'Ubicaciones', descripcion: 'Laboratorios, oficinas y aulas donde se encuentran los equipos.', api: '/api/instalaciones', cache: ['instalaciones'],
  puedeEscribir: esGestion, textoNuevo: 'Nueva ubicación', etiquetaFila: (r) => r.nombre,
  columnas: () => [{ t: 'Nombre', f: (r) => r.nombre }, { t: 'Edificio', f: (r) => r.edificio || '—' }, { t: 'Registrada', f: (r) => fecha(r.created_at) }],
  campos: () => [{ nombre: 'nombre', etiqueta: 'Nombre', requerido: true }, { nombre: 'edificio', etiqueta: 'Edificio' }],
});

// ---------------------------------------------------------------------- Marcas
catalogoCrud({
  ruta: '/marcas', titulo: 'Marcas', descripcion: 'Fabricantes de los equipos.', api: '/api/marcas', cache: ['marcas'],
  puedeEscribir: esGestion, textoNuevo: 'Nueva marca', etiquetaFila: (r) => r.nombre,
  columnas: () => [{ t: 'Marca', f: (r) => r.nombre }, { t: 'Registrada', f: (r) => fecha(r.created_at) }],
  campos: () => [{ nombre: 'nombre', etiqueta: 'Nombre', requerido: true }],
});

// ------------------------------------------------------------------- Servicios
catalogoCrud({
  ruta: '/servicios', titulo: 'Catálogo de servicios', descripcion: 'Servicios que se pueden solicitar. Definen la prioridad, el tiempo estimado y la especialidad del técnico.', api: '/api/servicios', cache: ['servicios'],
  puedeEscribir: esGestion, textoNuevo: 'Nuevo servicio', etiquetaFila: (r) => r.nombre, valoresNuevos: { prioridad: 'Media', categoria: 'hardware', tiempo_estimado_min: 60, activo: true },
  columnas: () => [
    { t: 'Clave', f: (r) => r.clave }, { t: 'Servicio', f: (r) => html`${r.nombre}<span class="sub">${r.descripcion || ''}</span>` },
    { t: 'Categoría', f: (r) => r.categoria }, { t: 'Aplica a', f: (r) => r.tipo_equipo_nombre || 'Cualquier equipo' },
    { t: 'Prioridad', f: (r) => r.prioridad }, { t: 'Tiempo est.', clase: 'num', f: (r) => `${r.tiempo_estimado_min} min` },
    { t: 'Estado', f: (r) => (r.activo ? 'Activo' : html`<span class="badge b-cancelada">Inactivo</span>`) },
  ],
  campos: async () => {
    const tipos = await catalogo('tipos');
    return [
      { nombre: 'clave', etiqueta: 'Clave', requerido: true }, { nombre: 'nombre', etiqueta: 'Nombre', requerido: true },
      { nombre: 'descripcion', etiqueta: 'Descripción', ancho: 'completo' },
      { nombre: 'categoria', etiqueta: 'Categoría / especialidad', tipo: 'select', requerido: true, opciones: opc(CATEGORIAS) },
      { nombre: 'tipo_equipo_id', etiqueta: 'Aplica a tipo de equipo', tipo: 'select', vacio: 'Cualquier equipo', opciones: tipos.map((t) => ({ v: t.id, l: t.nombre })) },
      { nombre: 'prioridad', etiqueta: 'Prioridad', tipo: 'select', requerido: true, opciones: opc(PRIORIDADES) },
      { nombre: 'tiempo_estimado_min', etiqueta: 'Tiempo estimado (min)', tipo: 'numero', requerido: true, min: 5 },
      { nombre: 'activo', etiqueta: 'Servicio activo', tipo: 'checkbox' },
    ];
  },
});

// -------------------------------------------------------------- Departamentos
catalogoCrud({
  ruta: '/departamentos', titulo: 'Departamentos', descripcion: 'Áreas de la institución. Sirven para reportar incidencias por departamento.', api: '/api/departamentos', cache: ['departamentos'],
  puedeEscribir: esAdmin, textoNuevo: 'Nuevo departamento', etiquetaFila: (r) => r.nombre,
  columnas: () => [{ t: 'Clave', f: (r) => r.clave }, { t: 'Nombre', f: (r) => r.nombre }, { t: 'Registrado', f: (r) => fecha(r.created_at) }],
  campos: async () => [
    { nombre: 'clave', etiqueta: 'Clave', requerido: true }, { nombre: 'nombre', etiqueta: 'Nombre', requerido: true },
    { nombre: 'jefe_id', etiqueta: 'Jefe del departamento', tipo: 'select', vacio: '— Sin asignar —', opciones: (await catalogo('usuarios')).map((u) => ({ v: u.id, l: u.nombre })) },
  ],
});

// ----------------------------------------------------------------- Refacciones
registrar('/refacciones', {
  titulo: 'Refacciones', roles: ['admin', 'jefe_taller', 'tecnico'],
  async render({ pintar }) {
    const gestion = esGestion();
    const filas = await api.get('/api/refacciones');
    const raiz = pintar(html`
      <div class="cab-pagina"><div><h1>Refacciones</h1><p>Inventario de piezas y consumibles. Se descuentan al usarlas en una incidencia.</p></div>${gestion ? html`<button class="btn" data-accion="nueva">Nueva refacción</button>` : ''}</div>
      ${tabla([
        { t: 'Código', f: (r) => r.codigo }, { t: 'Refacción', f: (r) => html`${r.nombre}${r.activo ? '' : html` <span class="badge b-cancelada">Inactiva</span>`}` },
        { t: 'Existencia', clase: 'num', f: (r) => html`<strong>${r.stock_actual}</strong> ${r.unidad}${r.stock_actual <= r.stock_minimo ? html` <span class="badge b-proceso">Stock bajo</span>` : ''}` },
        { t: 'Mínimo', clase: 'num', f: (r) => r.stock_minimo }, { t: 'Costo unit.', clase: 'num', f: (r) => dinero(r.costo_unitario) },
        { t: 'Valor', clase: 'num', f: (r) => dinero(r.stock_actual * r.costo_unitario) },
        ...(gestion ? [{ t: '', clase: 'acc', f: (r) => html`<button class="btn btn-sec btn-s" data-accion="mov" data-id="${r.id}">Entrada / ajuste</button> <button class="btn btn-sec btn-s" data-accion="editar" data-id="${r.id}">Editar</button>` }] : []),
      ], filas)}`);
    if (!raiz) return;
    const campos = (nueva) => [
      { nombre: 'codigo', etiqueta: 'Código', requerido: true }, { nombre: 'nombre', etiqueta: 'Nombre', requerido: true },
      { nombre: 'unidad', etiqueta: 'Unidad', placeholder: 'pieza' }, { nombre: 'costo_unitario', etiqueta: 'Costo unitario (MXN)', tipo: 'numero', step: 'any', min: 0 },
      ...(nueva ? [{ nombre: 'stock_inicial', etiqueta: 'Existencia inicial', tipo: 'numero', min: 0 }] : []),
      { nombre: 'stock_minimo', etiqueta: 'Stock mínimo', tipo: 'numero', min: 0 }, { nombre: 'activo', etiqueta: 'Activa', tipo: 'checkbox' },
    ];
    enlazar(raiz, {
      nueva: async () => { if (await formModal({ titulo: 'Nueva refacción', campos: campos(true), valores: { unidad: 'pieza', activo: true, stock_inicial: 0, stock_minimo: 0, costo_unitario: 0 }, enviar: (d) => api.post('/api/refacciones', d) })) { aviso('Refacción creada.'); invalidar('refacciones'); navegar(location.hash); } },
      editar: async (b) => { const r = filas.find((x) => x.id === b.dataset.id); if (await formModal({ titulo: `Editar ${r.nombre}`, campos: campos(false), valores: r, enviar: (d) => api.put(`/api/refacciones/${r.id}`, d) })) { aviso('Cambios guardados.'); invalidar('refacciones'); navegar(location.hash); } },
      mov: async (b) => {
        const r = filas.find((x) => x.id === b.dataset.id);
        const hist = await api.get(`/api/refacciones/${r.id}/movimientos`).catch(() => []);
        const res = await formModal({
          titulo: `Existencia de ${r.nombre}`,
          antes: html`<p>Existencia actual: <strong>${r.stock_actual} ${r.unidad}</strong>. Para un ajuste, usa un número positivo o negativo.</p>`,
          campos: [
            { nombre: 'tipo', etiqueta: 'Movimiento', tipo: 'select', requerido: true, opciones: [{ v: 'entrada', l: 'Entrada de almacén' }, { v: 'ajuste', l: 'Ajuste de inventario' }] },
            { nombre: 'cantidad', etiqueta: 'Cantidad', tipo: 'numero', requerido: true }, { nombre: 'nota', etiqueta: 'Nota', ancho: 'completo' },
          ],
          valores: { tipo: 'entrada' },
          despues: Array.isArray(hist) && hist.length ? html`<h3 style="margin:8px 0">Últimos movimientos</h3>${tabla([{ t: 'Fecha', f: (m) => fechaHora(m.fecha) }, { t: 'Tipo', f: (m) => m.tipo }, { t: 'Cant.', clase: 'num', f: (m) => m.cantidad }, { t: 'Existencia', clase: 'num', f: (m) => m.stock_resultante }, { t: 'Nota', f: (m) => m.nota || '' }], hist.slice(0, 8))}` : '',
          textoEnviar: 'Registrar movimiento', ancho: 'ancho',
          enviar: (d) => api.post(`/api/refacciones/${r.id}/movimientos`, { tipo: d.tipo, cantidad: Number(d.cantidad), nota: d.nota }),
        });
        if (res) { aviso('Movimiento registrado.'); invalidar('refacciones'); navegar(location.hash); }
      },
    });
  },
});

// -------------------------------------------------------------------- Usuarios
registrar('/usuarios', {
  titulo: 'Usuarios', roles: ['admin'],
  async render({ query, pintar }) {
    const [r, deptos] = await Promise.all([api.get('/api/usuarios', { q: query.q, rol: query.rol, activo: query.activo, page: query.page || 1, limit: 15 }), catalogo('departamentos')]);
    const base = { q: query.q, rol: query.rol, activo: query.activo };
    const raiz = pintar(html`
      <div class="cab-pagina"><div><h1>Usuarios</h1><p>Cuentas de acceso. Los técnicos se agregan automáticamente al catálogo de técnicos.</p></div><button class="btn" data-accion="nuevo">Nuevo usuario</button></div>
      <form class="filtros" data-envio="filtrar" role="search">
        <div class="campo campo-busca"><label for="q">Buscar</label><input id="q" name="q" value="${query.q || ''}" placeholder="Nombre o correo"></div>
        <div class="campo"><label for="rol">Rol</label><select id="rol" name="rol"><option value="">Todos</option>${Object.entries(NOMBRE_ROL).map(([k, v]) => html`<option value="${k}" ${query.rol === k ? 'selected' : ''}>${v}</option>`)}</select></div>
        <div class="campo"><label for="activo">Estado</label><select id="activo" name="activo"><option value="">Todos</option><option value="1" ${query.activo === '1' ? 'selected' : ''}>Activos</option><option value="0" ${query.activo === '0' ? 'selected' : ''}>Desactivados</option></select></div>
        <button class="btn" type="submit">Filtrar</button><a class="btn btn-sec" href="#/usuarios">Limpiar</a></form>
      ${tabla([
        { t: 'Usuario', f: (u) => html`${u.nombre}<span class="sub">${u.email}${u.proveedor === 'microsoft' ? ' · cuenta Microsoft' : ''}</span>` }, { t: 'Rol', f: (u) => NOMBRE_ROL[u.rol] }, { t: 'Departamento', f: (u) => u.departamento_nombre || '—' },
        { t: 'Estado', f: (u) => (u.activo ? 'Activo' : html`<span class="badge b-cancelada">Desactivado</span>`) }, { t: 'Último acceso', f: (u) => (u.ultimo_login ? fechaHora(u.ultimo_login) : 'Nunca') },
        { t: '', clase: 'acc', f: (u) => html`<button class="btn btn-sec btn-s" data-accion="editar" data-id="${u.id}">Editar</button>` },
      ], r.datos, { vacioTexto: 'No hay usuarios con estos filtros.' })}
      ${paginador(r, (p) => enlace('/usuarios', { ...base, page: p }))}`);
    if (!raiz) return;
    const formulario = async (u) => {
      const res = await formModal({
        titulo: u ? `Editar ${u.nombre}` : 'Nuevo usuario', ancho: 'ancho',
        campos: [
          { nombre: 'nombre', etiqueta: 'Nombre completo', requerido: true }, { nombre: 'email', etiqueta: 'Correo institucional', tipo: 'email', requerido: true, ayuda: 'Debe ser del dominio institucional (@culiacan.tecnm.mx).' },
          { nombre: 'rol', etiqueta: 'Rol', tipo: 'select', requerido: true, opciones: Object.entries(NOMBRE_ROL).map(([v, l]) => ({ v, l })) },
          { nombre: 'departamento_id', etiqueta: 'Departamento', tipo: 'select', vacio: '— Ninguno —', opciones: deptos.map((d) => ({ v: d.id, l: d.nombre })) },
          { nombre: 'telefono', etiqueta: 'Teléfono / extensión' },
          { nombre: 'password', etiqueta: u ? 'Nueva contraseña (opcional)' : 'Contraseña inicial', tipo: 'password', requerido: !u, autocomplete: 'new-password', ayuda: u ? 'Déjala vacía para conservar la actual. Si la cambias, el usuario deberá cambiarla al entrar.' : 'Mínimo 8 caracteres con letras y números. Deberá cambiarla al entrar.' },
          { nombre: 'activo', etiqueta: 'Cuenta activa', tipo: 'checkbox' },
        ],
        valores: u || { rol: 'reportador', activo: true },
        enviar: (d) => { const cuerpo = { ...d }; if (!cuerpo.password) delete cuerpo.password; return u ? api.put(`/api/usuarios/${u.id}`, cuerpo) : api.post('/api/usuarios', cuerpo); },
      });
      if (res) { aviso(u ? 'Usuario actualizado.' : 'Usuario creado.'); invalidar('usuarios', 'tecnicos'); navegar(location.hash); }
    };
    enlazar(raiz, {
      filtrar: (f) => navegar(enlace('/usuarios', Object.fromEntries(new FormData(f)))),
      nuevo: () => formulario(null),
      editar: (b) => formulario(r.datos.find((x) => x.id === b.dataset.id)),
    });
  },
});

// ------------------------------------------------------------- Tipos de equipo
registrar('/tipos-equipo', {
  titulo: 'Tipos de equipo',
  async render({ pintar }) {
    const admin = esAdmin();
    const tipos = await api.get('/api/tipos-equipo');
    const raiz = pintar(html`
      <div class="cab-pagina"><div><h1>Tipos de equipo</h1><p>Cada tipo define qué especificaciones se capturan al registrar un equipo.</p></div>${admin ? html`<button class="btn" data-accion="nuevo">Nuevo tipo</button>` : ''}</div>
      ${tabla([
        { t: 'Tipo', f: (t) => t.nombre }, { t: 'Especificaciones', f: (t) => (t.plantilla.campos.length ? t.plantilla.campos.map((c) => `${c.nombre}${c.requerido ? '*' : ''}`).join(', ') : '—') },
        { t: 'Equipos', clase: 'num', f: (t) => t.total_equipos },
        ...(admin ? [{ t: '', clase: 'acc', f: (t) => html`<button class="btn btn-sec btn-s" data-accion="editar" data-id="${t.id}">Editar</button> <button class="btn btn-sec btn-s" data-accion="eliminar" data-id="${t.id}">Eliminar</button>` }] : []),
      ], tipos)}${admin ? '' : html`<p class="peq">Solo el administrador puede modificar los tipos de equipo.</p>`}`);
    if (!raiz) return;
    const filaCampo = (c = {}) => html`<div class="fila-campo" style="display:grid;grid-template-columns:2fr 1.2fr 2fr auto auto;gap:6px;align-items:end;margin-bottom:8px">
      <div class="campo"><label>Nombre</label><input data-k="nombre" value="${c.nombre || ''}" required></div>
      <div class="campo"><label>Tipo</label><select data-k="tipo">${['texto', 'numero', 'fecha', 'lista', 'booleano'].map((t) => html`<option value="${t}" ${c.tipo === t ? 'selected' : ''}>${t}</option>`)}</select></div>
      <div class="campo"><label>Opciones (si es lista)</label><input data-k="opciones" value="${(c.opciones || []).join(', ')}" placeholder="a, b, c"></div>
      <label class="check"><input type="checkbox" data-k="requerido" ${c.requerido ? 'checked' : ''}> Obligatorio</label>
      <button type="button" class="btn btn-sec btn-s" data-quitar aria-label="Quitar campo">✕</button></div>`;
    const formulario = async (t) => {
      const res = await formModal({
        titulo: t ? `Editar tipo: ${t.nombre}` : 'Nuevo tipo de equipo', ancho: 'ancho',
        campos: [{ nombre: 'nombre', etiqueta: 'Nombre del tipo', requerido: true, ancho: 'completo' }], valores: t || {},
        despues: html`<h3 style="margin:10px 0 6px">Especificaciones</h3><div id="lista-campos">${(t?.plantilla.campos || []).map(filaCampo)}</div><button type="button" class="btn btn-sec btn-s" data-agregar>+ Agregar especificación</button>`,
        alMontar: (form) => {
          const zona = form.querySelector('#lista-campos');
          form.querySelector('[data-agregar]').addEventListener('click', () => { zona.insertAdjacentHTML('beforeend', String(filaCampo())); zona.lastElementChild.querySelector('input').focus(); });
          zona.addEventListener('click', (e) => e.target.closest('[data-quitar]')?.closest('.fila-campo').remove());
        },
        enviar: (d, form) => {
          const campos = [...form.querySelectorAll('.fila-campo')].map((f) => {
            const g = (k) => f.querySelector(`[data-k=${k}]`);
            return { nombre: g('nombre').value.trim(), tipo: g('tipo').value, requerido: g('requerido').checked, opciones: g('opciones').value.split(',').map((x) => x.trim()).filter(Boolean) };
          }).filter((c) => c.nombre);
          const cuerpo = { nombre: d.nombre, plantilla: { campos } };
          return t ? api.put(`/api/tipos-equipo/${t.id}`, cuerpo) : api.post('/api/tipos-equipo', cuerpo);
        },
      });
      if (res) { aviso('Tipo guardado.'); invalidar('tipos'); navegar(location.hash); }
    };
    enlazar(raiz, {
      nuevo: () => formulario(null),
      editar: (b) => formulario(tipos.find((x) => x.id === b.dataset.id)),
      eliminar: async (b) => {
        const t = tipos.find((x) => x.id === b.dataset.id);
        if (!(await confirmar({ titulo: 'Eliminar tipo', mensaje: `¿Eliminar el tipo "${t.nombre}"?`, textoConfirmar: 'Eliminar', peligro: true }))) return;
        try { await api.del(`/api/tipos-equipo/${t.id}`); aviso('Tipo eliminado.'); invalidar('tipos'); navegar(location.hash); } catch (e) { aviso(mensajeError(e), 'error'); }
      },
    });
  },
});
