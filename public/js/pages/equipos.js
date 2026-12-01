import { api } from '../api.js';
import { registrar, enlace, navegar } from '../router.js';
import { html, tabla, paginador, equipoBadge, estadoBadge, fecha, fechaHora, enlazar, campo, leerFormulario, formModal, confirmar, aviso, mensajeError, vacio, hoyISO, crudo, num, prioBadge } from '../ui.js';
import { catalogo, invalidar, esGestion, esAdmin } from '../state.js';

const ESTADOS_EQ = ['Operativo', 'En reparación', 'Fuera de servicio', 'Baja'];
const aniosDe = (f) => (f ? ((Date.now() - new Date(f).getTime()) / 31557600000) : null);

// ------------------------------------------------------------------------------ Lista
registrar('/equipos', {
  titulo: 'Equipos',
  async render({ query, pintar }) {
    const gestion = esGestion();
    const params = { q: query.q, tipo_id: query.tipo_id, marca_id: query.marca_id, ubicacion_id: query.ubicacion_id, responsable_id: query.responsable_id, estado: query.estado, sin_responsable: query.sin_responsable, page: query.page || 1, limit: 15 };
    const [r, tipos, marcas, ubic, usuarios] = await Promise.all([api.get('/api/equipos', params), catalogo('tipos'), catalogo('marcas'), catalogo('instalaciones'), catalogo('usuarios')]);
    const base = { q: query.q, tipo_id: query.tipo_id, marca_id: query.marca_id, ubicacion_id: query.ubicacion_id, responsable_id: query.responsable_id, estado: query.estado, sin_responsable: query.sin_responsable };
    const sel = (nombre, etiqueta, lista, valor, l = (x) => x.nombre, v = (x) => x.id) => html`<div class="campo"><label for="${nombre}">${etiqueta}</label><select id="${nombre}" name="${nombre}"><option value="">Todos</option>${lista.map((x) => html`<option value="${v(x)}" ${valor === v(x) ? 'selected' : ''}>${l(x)}</option>`)}</select></div>`;
    const w = pintar(html`
      <div class="cab-pagina"><div><h1>Equipos (CIs)</h1><p>Inventario de equipos con su información general y específica. Desde aquí puedes reportar una falla de cualquier equipo.</p></div>
        ${gestion ? html`<button class="btn" data-accion="nuevo">Registrar equipo</button>` : ''}</div>
      <form class="filtros" data-envio="filtrar" role="search">
        <div class="campo campo-busca"><label for="q">Buscar</label><input id="q" name="q" value="${query.q || ''}" placeholder="Código, serie, modelo, marca o ubicación"></div>
        ${sel('tipo_id', 'Tipo', tipos, query.tipo_id)}${sel('marca_id', 'Marca', marcas, query.marca_id)}${sel('ubicacion_id', 'Ubicación', ubic, query.ubicacion_id, (x) => x.nombre)}
        ${sel('responsable_id', 'Responsable', usuarios, query.responsable_id)}
        ${sel('estado', 'Estado', ESTADOS_EQ, query.estado, (x) => x, (x) => x)}
        <button class="btn" type="submit">Filtrar</button><a class="btn btn-sec" href="#/equipos">Limpiar</a>
      </form>
      ${query.sin_responsable ? html`<div class="alerta a-info">Mostrando solo equipos sin responsable. <a href="#/equipos">Quitar filtro</a></div>` : ''}
      ${tabla([
        { t: 'Código', f: (e) => html`<a class="folio" href="#/equipos/${e.id}">${e.codigo_inventario}</a>` },
        { t: 'Equipo', f: (e) => html`${e.marca_nombre} ${e.modelo}<span class="sub">${e.tipo_nombre} · Serie ${e.serie}</span>` },
        { t: 'Compra', f: (e) => html`${fecha(e.fecha_compra)}${e.fecha_compra ? html`<span class="sub">${num(aniosDe(e.fecha_compra))} años</span>` : ''}` },
        { t: 'Ubicación', f: (e) => html`${e.ubicacion_nombre || '—'}<span class="sub">${e.ubicacion_edificio || ''}</span>` },
        { t: 'Responsable', f: (e) => e.responsable_nombre || html`<span class="peq">Sin responsable</span>` },
        { t: 'Estado', f: (e) => html`${equipoBadge(e.estado)}${e.incidencias_abiertas ? html`<span class="sub">${e.incidencias_abiertas} incidencia(s) abierta(s)</span>` : ''}` },
        { t: '', clase: 'acc', f: (e) => html`${e.estado !== 'Baja' ? html`<a class="btn btn-s" href="${enlace('/incidencias/nueva', { equipo: e.id })}">Reportar falla</a>` : ''} <a class="btn btn-sec btn-s" href="#/equipos/${e.id}">Ver</a>${gestion ? html` <button class="btn btn-sec btn-s" data-accion="editar" data-id="${e.id}">Editar</button>` : ''}` },
      ], r.datos, { vacioTexto: 'No hay equipos con estos filtros.' })}
      ${paginador(r, (p) => enlace('/equipos', { ...base, page: p }))}`);
    if (!w) return;
    enlazar(w, {
      filtrar: (f) => navegar(enlace('/equipos', leerFormulario(f))),
      nuevo: () => formularioEquipo(null, () => navegar('#/equipos')),
      editar: async (b) => formularioEquipo(await api.get(`/api/equipos/${b.dataset.id}`), () => navegar(location.hash)),
    });
  },
});

// ------------------------------------------------------------------------ Formulario
export async function formularioEquipo(equipo, alGuardar) {
  const [tipos, marcas, ubic, usuarios] = await Promise.all([catalogo('tipos'), catalogo('marcas'), catalogo('instalaciones'), catalogo('usuarios')]);
  if (!tipos.length || !marcas.length) return aviso('Primero registra al menos un tipo de equipo y una marca.', 'error');
  const v = equipo || { estado: 'Operativo', especificaciones: {} };
  let camposEsp = [];

  const campoEsp = (c, n, valor) => {
    const base = { nombre: `esp_${n}`, etiqueta: c.nombre, requerido: c.requerido };
    if (c.tipo === 'lista') return campo({ ...base, tipo: 'select', opciones: c.opciones.map((o) => ({ v: o, l: o })) }, valor);
    if (c.tipo === 'booleano') return campo({ ...base, tipo: 'select', opciones: [{ v: 'Sí', l: 'Sí' }, { v: 'No', l: 'No' }] }, valor);
    return campo({ ...base, tipo: c.tipo === 'numero' ? 'numero' : c.tipo === 'fecha' ? 'fecha' : 'texto', step: c.tipo === 'numero' ? 'any' : undefined }, valor);
  };

  const r = await formModal({
    titulo: equipo ? `Editar ${equipo.codigo_inventario}` : 'Registrar equipo',
    ancho: 'ancho',
    campos: [
      { nombre: 'tipo_id', etiqueta: 'Tipo de equipo', tipo: 'select', requerido: true, opciones: tipos.map((t) => ({ v: t.id, l: t.nombre })), ayuda: equipo ? 'Si cambias el tipo, se reinician las especificaciones.' : 'Define qué especificaciones se piden.' },
      { nombre: 'marca_id', etiqueta: 'Marca', tipo: 'select', requerido: true, opciones: marcas.map((m) => ({ v: m.id, l: m.nombre })) },
      { nombre: 'modelo', etiqueta: 'Modelo', requerido: true },
      { nombre: 'serie', etiqueta: 'Número de serie', requerido: true, ayuda: 'Debe ser único.' },
      { nombre: 'fecha_compra', etiqueta: 'Fecha de compra', tipo: 'fecha', max: hoyISO() },
      { nombre: 'garantia_hasta', etiqueta: 'Garantía hasta', tipo: 'fecha' },
      { nombre: 'ubicacion_id', etiqueta: 'Ubicación', tipo: 'select', vacio: '— Sin ubicación —', opciones: ubic.map((u) => ({ v: u.id, l: `${u.nombre}${u.edificio ? ` (${u.edificio})` : ''}` })) },
      { nombre: 'responsable_id', etiqueta: 'Responsable', tipo: 'select', vacio: '— Sin responsable —', opciones: usuarios.map((u) => ({ v: u.id, l: `${u.nombre}${u.departamento_nombre ? ` · ${u.departamento_nombre}` : ''}` })) },
      { nombre: 'estado', etiqueta: 'Estado', tipo: 'select', requerido: true, opciones: ESTADOS_EQ.map((e) => ({ v: e, l: e })) },
    ],
    valores: v,
    despues: html`<fieldset style="border:1px solid var(--borde);border-radius:8px;margin:4px 0 8px;padding:12px 14px"><legend style="font-weight:650;padding:0 6px">Especificaciones</legend><div class="cuadricula" id="zona-esp"><p class="peq completo">Elige un tipo de equipo para capturar sus especificaciones.</p></div></fieldset>`,
    textoEnviar: equipo ? 'Guardar cambios' : 'Registrar equipo',
    alMontar: (form) => {
      const zona = form.querySelector('#zona-esp');
      const pintarEsp = (reiniciar) => {
        const t = tipos.find((x) => x.id === form.elements.tipo_id.value);
        camposEsp = t ? t.plantilla.campos : [];
        const previos = reiniciar ? {} : (equipo && equipo.tipo_id === t?.id ? equipo.especificaciones : {});
        zona.innerHTML = String(camposEsp.length ? camposEsp.map((c, n) => campoEsp(c, n, previos[c.nombre] ?? '')) : html`<p class="peq completo">${t ? 'Este tipo no tiene especificaciones definidas.' : 'Elige un tipo de equipo para capturar sus especificaciones.'}</p>`);
      };
      form.elements.tipo_id.addEventListener('change', () => pintarEsp(true));
      pintarEsp(false);
    },
    enviar: (datos) => {
      const especificaciones = {};
      camposEsp.forEach((c, n) => { if (datos[`esp_${n}`] !== undefined && datos[`esp_${n}`] !== '') especificaciones[c.nombre] = datos[`esp_${n}`]; });
      const cuerpo = {};
      for (const k of ['tipo_id', 'marca_id', 'modelo', 'serie', 'fecha_compra', 'garantia_hasta', 'ubicacion_id', 'responsable_id', 'estado']) cuerpo[k] = datos[k];
      cuerpo.especificaciones = especificaciones;
      return equipo ? api.put(`/api/equipos/${equipo.id}`, cuerpo) : api.post('/api/equipos', cuerpo);
    },
  });
  if (r && r !== true) { aviso(equipo ? 'Equipo actualizado.' : `Equipo ${r.codigo_inventario} registrado.`); alGuardar?.(r); }
}

// ----------------------------------------------------------------------------- Detalle
registrar('/equipos/:id', {
  titulo: 'Equipo',
  async render({ params, pintar }) {
    const gestion = esGestion();
    const [e, bitacora, incs] = await Promise.all([api.get(`/api/equipos/${params.id}`), api.get(`/api/equipos/${params.id}/bitacora`), api.get('/api/incidencias', { equipo_id: params.id, limit: 100 })]);
    document.title = `${e.codigo_inventario} · Incidencias TecNM`;
    let pestaña = 'bitacora';
    const dibujar = (conservar) => {
      const w = pintar(vistaEquipo(e, bitacora, incs.datos, gestion, pestaña), { conservarScroll: conservar });
      if (!w) return;
      enlazar(w, {
        pestaña: (b) => { pestaña = b.dataset.p; dibujar(true); },
        editar: () => formularioEquipo(e, () => navegar(location.hash)),
        eliminar: async () => {
          if (!(await confirmar({ titulo: 'Eliminar equipo', mensaje: `Se eliminará ${e.codigo_inventario} y su historial de cambios. Esta acción no se puede deshacer.`, textoConfirmar: 'Eliminar', peligro: true }))) return;
          try { await api.del(`/api/equipos/${e.id}`); aviso('Equipo eliminado.'); navegar('#/equipos'); } catch (er) { aviso(mensajeError(er), 'error'); }
        },
      });
    };
    dibujar(false);
  },
});

function vistaEquipo(e, bitacora, incs, gestion, pestaña) {
  const specs = e.plantilla.campos.map((c) => [c.nombre, e.especificaciones[c.nombre]]);
  const huerfanas = Object.keys(e.especificaciones).filter((k) => !e.plantilla.campos.some((c) => c.nombre === k)).map((k) => [k, e.especificaciones[k]]);
  const TIPO = { configuracion: 'Configuración', incidencia: 'Incidencia', refaccion: 'Refacción' };
  return html`
    <div class="cab-pagina"><div><p class="peq"><a href="#/equipos">Equipos</a></p><h1><span class="folio-tag">${e.codigo_inventario}</span> ${equipoBadge(e.estado)}</h1><p>${e.marca_nombre} ${e.modelo} · ${e.tipo_nombre}</p></div>
      <div class="acciones">${e.estado !== 'Baja' ? html`<a class="btn" href="${enlace('/incidencias/nueva', { equipo: e.id })}">Reportar falla</a>` : ''}
        ${gestion ? html`<button class="btn btn-sec" data-accion="editar">Editar</button>` : ''}${esAdmin() ? html`<button class="btn btn-sec" data-accion="eliminar">Eliminar</button>` : ''}</div></div>
    <div class="cols-2">
      <section class="tarjeta"><h2>Información general</h2><dl class="datos" style="margin-top:12px">
        <div><dt>Número de serie</dt><dd>${e.serie}</dd></div><div><dt>Marca y modelo</dt><dd>${e.marca_nombre} ${e.modelo}</dd></div>
        <div><dt>Fecha de compra</dt><dd>${fecha(e.fecha_compra)}${e.fecha_compra ? html` <span class="peq">(${num(aniosDe(e.fecha_compra))} años)</span>` : ''}</dd></div><div><dt>Garantía hasta</dt><dd>${fecha(e.garantia_hasta)}</dd></div>
        <div><dt>Ubicación</dt><dd>${e.ubicacion_nombre ? `${e.ubicacion_nombre} (${e.ubicacion_edificio || 'sin edificio'})` : '—'}</dd></div><div><dt>Responsable</dt><dd>${e.responsable_nombre || 'Sin responsable'}</dd></div>
        <div><dt>Incidencias registradas</dt><dd>${e.total_incidencias} (${e.incidencias_abiertas} abiertas)</dd></div><div><dt>Registrado</dt><dd>${fecha(e.created_at)}</dd></div></dl></section>
      <section class="tarjeta"><h2>Información específica · ${e.tipo_nombre}</h2>
        ${specs.length || huerfanas.length ? html`<dl class="datos" style="margin-top:12px">${[...specs, ...huerfanas].map(([k, v]) => html`<div><dt>${k}</dt><dd>${v === undefined || v === '' ? '—' : v}</dd></div>`)}</dl>` : vacio('Este tipo de equipo no tiene especificaciones definidas')}</section>
    </div>
    <section class="tarjeta">
      <div class="chips" role="tablist" aria-label="Historial del equipo"><button class="chip ${pestaña === 'bitacora' ? 'activo' : ''}" role="tab" aria-selected="${pestaña === 'bitacora'}" data-accion="pestaña" data-p="bitacora">Bitácora del equipo (${bitacora.length})</button><button class="chip ${pestaña === 'incidencias' ? 'activo' : ''}" role="tab" aria-selected="${pestaña === 'incidencias'}" data-accion="pestaña" data-p="incidencias">Incidencias (${incs.length})</button></div>
      <div style="margin-top:14px">${pestaña === 'bitacora'
        ? (bitacora.length ? html`<ol class="linea">${bitacora.map((b) => html`<li><strong>${b.titulo}</strong> <span class="badge b-enviada">${TIPO[b.tipo]}</span><span class="cuando">${fechaHora(b.fecha)} · ${b.usuario}</span>${b.detalle ? html`<span>${b.detalle}</span>` : ''} ${b.incidencia_id ? html`<a class="peq" href="#/incidencias/${b.incidencia_id}">Ver incidencia</a>` : ''}</li>`)}</ol>` : vacio('Sin movimientos registrados'))
        : tabla([
          { t: 'Folio', f: (i) => html`<a class="folio" href="#/incidencias/${i.id}">${i.folio}</a><span class="sub">${fecha(i.fecha_envio)}</span>` },
          { t: 'Servicio', f: (i) => i.servicio_nombre }, { t: 'Técnico', f: (i) => i.tecnico_nombre || '—' },
          { t: 'Prioridad', f: (i) => prioBadge(i.prioridad) }, { t: 'Estado', f: (i) => estadoBadge(i.estado) },
        ], incs, { vacioTexto: 'Este equipo no tiene incidencias que puedas consultar.' })}</div>
    </section>`;
}

// ------------------------------------------------------------- Responsables de CIs
registrar('/responsables', {
  titulo: 'Responsables de equipos', roles: ['admin', 'jefe_taller'],
  async render({ pintar }) {
    const [lista, usuarios] = await Promise.all([api.get('/api/responsables'), catalogo('usuarios')]);
    const sinResp = await api.get('/api/equipos', { sin_responsable: 1, limit: 1 });
    const w = pintar(html`
      <div class="cab-pagina"><div><h1>Responsables de equipos</h1><p>Personas a cargo de los equipos. El responsable confirma la hora de atención y libera las incidencias de sus equipos.</p></div></div>
      ${sinResp.total ? html`<div class="alerta a-aviso"><strong>${sinResp.total} equipo(s) sin responsable.</strong> <a href="${enlace('/equipos', { sin_responsable: 1 })}">Ver equipos</a></div>` : ''}
      ${tabla([
        { t: 'Responsable', f: (u) => html`${u.nombre}${u.activo ? '' : html` <span class="badge b-cancelada">Desactivado</span>`}<span class="sub">${u.email}</span>` },
        { t: 'Departamento', f: (u) => u.departamento_nombre || '—' }, { t: 'Contacto', f: (u) => u.telefono || '—' },
        { t: 'Equipos', clase: 'num', f: (u) => u.total_equipos }, { t: 'En reparación', clase: 'num', f: (u) => u.en_reparacion }, { t: 'Incidencias abiertas', clase: 'num', f: (u) => u.incidencias_abiertas },
        { t: '', clase: 'acc', f: (u) => html`${u.total_equipos ? html`<a class="btn btn-sec btn-s" href="${enlace('/equipos', { responsable_id: u.id })}">Ver equipos</a> <button class="btn btn-sec btn-s" data-accion="reasignar" data-id="${u.id}" data-nombre="${u.nombre}" data-n="${u.total_equipos}">Reasignar</button>` : ''}` },
      ], lista)}`);
    if (!w) return;
    enlazar(w, {
      reasignar: async (b) => {
        const opciones = usuarios.filter((u) => u.id !== b.dataset.id).map((u) => ({ v: u.id, l: `${u.nombre}${u.departamento_nombre ? ` · ${u.departamento_nombre}` : ''}` }));
        const equipos = (await api.get('/api/equipos', { responsable_id: b.dataset.id, limit: 200 })).datos;
        const r = await formModal({
          titulo: `Reasignar equipos de ${b.dataset.nombre}`,
          antes: html`<p>Elige a quién pasarán los equipos seleccionados. Cada cambio quedará en la bitácora del equipo.</p>`,
          campos: [{ nombre: 'a_usuario_id', etiqueta: 'Nuevo responsable', tipo: 'select', vacio: '— Dejar sin responsable —', opciones, ancho: 'completo' }],
          despues: html`<fieldset style="border:1px solid var(--borde);border-radius:8px;padding:10px 14px;margin-bottom:8px"><legend style="font-weight:650">Equipos a reasignar</legend>${equipos.map((e) => html`<label class="check" style="margin:4px 0"><input type="checkbox" name="eq_${e.id}" checked> ${e.codigo_inventario} · ${e.marca_nombre} ${e.modelo}</label>`)}</fieldset>`,
          textoEnviar: 'Reasignar equipos',
          enviar: (d) => {
            const ids = equipos.filter((e) => d[`eq_${e.id}`]).map((e) => e.id);
            if (!ids.length) throw Object.assign(new Error('Selecciona al menos un equipo.'), { campos: {} });
            return api.post('/api/responsables/reasignar', { de_usuario_id: b.dataset.id, a_usuario_id: d.a_usuario_id || null, equipo_ids: ids });
          },
        });
        if (r && r !== true) { aviso(`${r.reasignados} equipo(s) reasignado(s).`); navegar('#/responsables'); }
      },
    });
  },
});
