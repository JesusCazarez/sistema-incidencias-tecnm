import { api } from '../api.js';
import { registrar, navegar } from '../router.js';
import { html, tabla, estrellas, enlazar, formModal, aviso, num } from '../ui.js';
import { invalidar, esGestion } from '../state.js';

const CATEGORIAS = ['hardware', 'software', 'red', 'eléctrico', 'mantenimiento preventivo', 'otro'];

registrar('/tecnicos', {
  titulo: 'Técnicos', roles: ['admin', 'jefe_taller', 'tecnico'],
  async render({ pintar }) {
    const gestion = esGestion();
    const lista = await api.get('/api/tecnicos');
    const raiz = pintar(html`
      <div class="cab-pagina"><div><h1>Catálogo de técnicos</h1><p>Carga de trabajo, especialidades y calificación de cada técnico. Para agregar un técnico, crea un usuario con rol Técnico.</p></div><a class="btn btn-sec" href="#/rotacion">Ver rotación</a></div>
      ${tabla([
        { t: 'Turno', clase: 'num', f: (t) => t.orden_rotacion },
        { t: 'Técnico', f: (t) => html`${t.nombre}<span class="sub">${t.email}${t.telefono ? ` · ${t.telefono}` : ''}</span>` },
        { t: 'Especialidades', f: (t) => (t.especialidades.length ? t.especialidades.join(', ') : '—') },
        { t: 'Estado', f: (t) => (!t.activo || !t.usuario_activo ? html`<span class="badge b-cancelada">Inactivo</span>` : t.disponible ? html`<span class="badge b-liberada">Disponible</span>` : html`<span class="badge b-proceso">No disponible</span>`) },
        { t: 'Asignadas', clase: 'num', f: (t) => t.total_asignadas }, { t: 'Por iniciar', clase: 'num', f: (t) => t.pendientes }, { t: 'En proceso', clase: 'num', f: (t) => t.en_proceso },
        { t: 'Terminadas', clase: 'num', f: (t) => t.terminadas }, { t: 'Calificadas', clase: 'num', f: (t) => t.calificadas },
        { t: 'Calificación', f: (t) => (t.calificacion_promedio ? html`${estrellas(Math.round(t.calificacion_promedio))} <strong>${num(t.calificacion_promedio, 2)}</strong>` : html`<span class="peq">Sin calificar</span>`) },
        ...(gestion ? [{ t: '', clase: 'acc', f: (t) => html`<button class="btn btn-sec btn-s" data-accion="editar" data-id="${t.usuario_id}">Editar</button>` }] : []),
      ], lista, { vacioTexto: 'No hay técnicos registrados.' })}`);
    if (!raiz) return;
    enlazar(raiz, {
      editar: async (b) => {
        const t = lista.find((x) => x.usuario_id === b.dataset.id);
        const res = await formModal({
          titulo: `Técnico: ${t.nombre}`, ancho: 'ancho',
          campos: [
            { nombre: 'orden_rotacion', etiqueta: 'Turno de rotación', tipo: 'numero', requerido: true, min: 1, ayuda: 'Define el orden de la asignación automática.' },
            { nombre: 'observaciones', etiqueta: 'Observaciones' },
            { nombre: 'disponible', etiqueta: 'Disponible para recibir asignaciones', tipo: 'checkbox', ancho: 'completo' },
            { nombre: 'activo', etiqueta: 'Activo en el catálogo', tipo: 'checkbox', ancho: 'completo' },
          ],
          valores: t,
          despues: html`<fieldset style="border:1px solid var(--borde);border-radius:8px;padding:10px 14px;margin:8px 0"><legend style="font-weight:650">Especialidades</legend><div style="display:flex;flex-wrap:wrap;gap:6px 18px">${CATEGORIAS.map((c) => html`<label class="check"><input type="checkbox" name="esp_${c}" ${t.especialidades.includes(c) ? 'checked' : ''}> ${c}</label>`)}</div></fieldset>`,
          enviar: (d) => api.put(`/api/tecnicos/${t.usuario_id}`, {
            orden_rotacion: Number(d.orden_rotacion), observaciones: d.observaciones, disponible: d.disponible, activo: d.activo,
            especialidades: CATEGORIAS.filter((c) => d[`esp_${c}`]),
          }),
        });
        if (res) { aviso('Técnico actualizado.'); invalidar('tecnicos'); navegar(location.hash); }
      },
    });
  },
});
