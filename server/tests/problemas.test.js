import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { crearApp } from '../app.js';
import { cerrarDb } from '../db.js';
import { PASSWORD_DEMO } from '../seed.js';

let servidor, base;
const tmp = path.join(os.tmpdir(), `incidencias-prob-${process.pid}.db`);

before(async () => {
  servidor = crearApp({ dbPath: tmp, seedDemo: true });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${servidor.address().port}`;
});
after(() => {
  servidor.close();
  cerrarDb();
  for (const s of ['', '-wal', '-shm']) fs.rmSync(tmp + s, { force: true });
});

async function sesion(email, password = PASSWORD_DEMO) {
  let cookie = '';
  const llamar = async (metodo, url, body) => {
    const r = await fetch(base + url, { method: metodo, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    let data = null;
    try { data = await r.json(); } catch { /* sin cuerpo */ }
    return { status: r.status, data };
  };
  await llamar('POST', '/api/auth/login', { email, password });
  return { get: (u) => llamar('GET', u), post: (u, b = {}) => llamar('POST', u, b), put: (u, b = {}) => llamar('PUT', u, b), del: (u) => llamar('DELETE', u) };
}

test('datos de ejemplo: base de conocimiento y problemas en varios estados', async () => {
  const jefe = await sesion('jefe.taller@culiacan.tecnm.mx');
  const kb = (await jefe.get('/api/conocimiento')).data;
  assert.ok(kb.length >= 3, 'hay errores conocidos');
  assert.ok(kb.every((e) => e.clave.startsWith('EC-') && e.causa_raiz && e.solucion), 'cada error tiene causa raíz y solución');
  const estados = new Set((await jefe.get('/api/problemas')).data.map((p) => p.estado));
  for (const e of ['Error conocido', 'Por revisar', 'En investigación']) assert.ok(estados.has(e), e);
  const c = (await jefe.get('/api/problemas/candidatos')).data;
  assert.ok(Array.isArray(c.por_servicio) && Array.isArray(c.por_equipo));
});

test('permisos: el solicitante no ve la base de conocimiento ni los problemas', async () => {
  const sol = await sesion('carlos.ruiz@culiacan.tecnm.mx');
  assert.equal((await sol.get('/api/conocimiento')).status, 403);
  assert.equal((await sol.get('/api/problemas')).status, 403);
  const tec = await sesion('sofia.valenzuela@culiacan.tecnm.mx');
  assert.equal((await tec.get('/api/conocimiento')).status, 200, 'el técnico consulta la base de conocimiento');
  assert.equal((await tec.post('/api/problemas', {})).status, 403, 'el técnico no registra problemas');
});

test('problema completo: investigar → proponer → devolver → aprobar crea el error conocido', async () => {
  const jefe = await sesion('jefe.taller@culiacan.tecnm.mx');
  const cand = (await jefe.get('/api/problemas/candidatos')).data.por_servicio[0];
  assert.ok(cand && cand.incidencias.length >= 1, 'hay al menos un patrón candidato');
  const tecnicos = (await jefe.get('/api/tecnicos')).data;
  const inv = tecnicos.find((t) => t.email === 'sofia.valenzuela@culiacan.tecnm.mx');

  assert.equal((await jefe.post('/api/problemas', { titulo: 'Sin incidencias', descripcion: 'Problema de prueba sin incidencias', incidencia_ids: [] })).status, 400);
  const nuevo = await jefe.post('/api/problemas', {
    titulo: `Investigar: ${cand.titulo}`, descripcion: 'Se repite con frecuencia y retrasa la atención.', criterio: cand.criterio,
    servicio_id: cand.servicio_id, tipo_equipo_id: cand.tipo_equipo_id, incidencia_ids: cand.incidencias.map((i) => i.id), investigador_id: inv.usuario_id,
  });
  assert.equal(nuevo.status, 201, JSON.stringify(nuevo.data));
  const id = nuevo.data.problema.id;
  assert.match(nuevo.data.problema.folio, /^PRB-\d{4}-\d{6}$/);
  assert.equal(nuevo.data.problema.estado, 'En investigación');

  // Las mismas incidencias no pueden estar en dos investigaciones abiertas
  assert.equal((await jefe.post('/api/problemas', { titulo: 'Duplicado', descripcion: 'Intento de duplicar incidencias', incidencia_ids: [cand.incidencias[0].id] })).status, 409);
  // Y ya no aparecen como candidatas
  const despues = (await jefe.get('/api/problemas/candidatos')).data.por_servicio;
  assert.ok(!despues.some((g) => g.incidencias.some((i) => i.id === cand.incidencias[0].id)));

  // Otro técnico no puede ver ni investigar
  const otro = await sesion('daniel.felix@culiacan.tecnm.mx');
  assert.equal((await otro.get(`/api/problemas/${id}`)).status, 403);

  // El investigador guarda y envía; exige causa raíz y solución
  const tec = await sesion('sofia.valenzuela@culiacan.tecnm.mx');
  assert.equal((await tec.put(`/api/problemas/${id}/investigacion`, { error_titulo: 'Borrador' })).status, 200);
  assert.equal((await tec.post(`/api/problemas/${id}/enviar`, { causa_raiz: 'corta' })).status, 400);
  const prop = { error_titulo: 'Falla recurrente de prueba zafiro', sintomas: 'zafiro parpadeo intermitente', causa_raiz: 'Conector zafiro flojo por vibración del mueble.', solucion: 'Asegurar el conector zafiro y fijar el mueble al piso.' };
  assert.equal((await tec.post(`/api/problemas/${id}/enviar`, prop)).data.problema.estado, 'Por revisar');
  assert.equal((await tec.post(`/api/problemas/${id}/aprobar`, {})).status, 403, 'el investigador no aprueba su propia propuesta');

  // El jefe la devuelve y luego la aprueba
  assert.equal((await jefe.post(`/api/problemas/${id}/devolver`, { motivo: 'Falta detallar la prueba realizada' })).data.problema.estado, 'En investigación');
  await tec.post(`/api/problemas/${id}/enviar`, prop);
  const ok = await jefe.post(`/api/problemas/${id}/aprobar`, {});
  assert.equal(ok.data.problema.estado, 'Error conocido');
  assert.match(ok.data.error_conocido.clave, /^EC-\d{4}$/);

  // Se publicó en la base de conocimiento y quedó vinculado a las incidencias del problema
  const ec = (await jefe.get(`/api/conocimiento/${ok.data.error_conocido.id}`)).data;
  assert.equal(ec.titulo, prop.error_titulo);
  assert.equal(ec.incidencias.length, cand.incidencias.length);
  assert.ok(ec.tecnicos.some((t) => t.usuario_id === inv.usuario_id && t.investigo), 'el investigador cuenta como técnico con experiencia');
  assert.equal((await jefe.get(`/api/incidencias/${cand.incidencias[0].id}`)).data.incidencia.error_conocido_id, ec.id);
});

test('incidencia nueva: comparar contra la base de conocimiento y asignar por experiencia', async () => {
  const jefe = await sesion('jefe.taller@culiacan.tecnm.mx');
  const sol = await sesion('elena.camacho@culiacan.tecnm.mx');
  const equipos = (await jefe.get('/api/equipos?limit=100')).data.datos;
  const servicios = (await jefe.get('/api/servicios')).data;
  const proyector = equipos.find((e) => e.serie === 'EP-2020'); // proyector del aula 210 (Mtra. Elena Camacho)
  const srv = servicios.find((s) => s.clave === 'SRV-PRJ-01');

  const nueva = await sol.post('/api/incidencias', { equipo_id: proyector.id, servicio_id: srv.id, descripcion: 'El proyector se apaga solo a los pocos minutos y la imagen tiene manchas.' });
  assert.equal(nueva.status, 201, JSON.stringify(nueva.data));
  const id = nueva.data.incidencia.id;
  assert.equal(nueva.data.coincidencias, undefined, 'el solicitante no compara');
  assert.equal((await sol.post(`/api/incidencias/${id}/comparar`, {})).status, 403);

  // Registro → clasificación → priorización → COMPARAR
  const det = (await jefe.get(`/api/incidencias/${id}`)).data;
  assert.ok(det.acciones.comparar);
  const mejor = det.coincidencias[0];
  assert.ok(mejor, 'encuentra un error conocido parecido');
  assert.match(mejor.titulo, /Proyector/);
  assert.equal(mejor.nivel, 'Alta');

  const comparada = await jefe.post(`/api/incidencias/${id}/comparar`, { error_conocido_id: mejor.id });
  assert.equal(comparada.status, 200);
  assert.equal(comparada.data.incidencia.error_conocido_id, mejor.id);
  assert.ok(comparada.data.incidencia.fecha_comparacion);
  assert.ok(comparada.data.historial.at(-1).nota.includes(mejor.clave));

  // Asignar: se sugieren los técnicos que ya resolvieron el mismo error conocido
  const exp = comparada.data.experiencia;
  assert.equal(exp.base, 'error_conocido');
  assert.ok(exp.tecnicos.length >= 1);
  const rotacion = comparada.data.sugerencia.usuario_id;
  const experto = exp.tecnicos.find((t) => t.usuario_id !== rotacion && t.disponible);
  if (experto) {
    const asig = await jefe.post(`/api/incidencias/${id}/asignar`, { tecnico_id: experto.usuario_id });
    assert.equal(asig.status, 200, JSON.stringify(asig.data));
    assert.equal(asig.data.asignaciones.at(-1).metodo, 'experiencia', 'no exige motivo: se justifica por experiencia');
    assert.match(asig.data.asignaciones.at(-1).motivo, /error conocido EC-/);
  } else {
    const asig = await jefe.post(`/api/incidencias/${id}/asignar`, { tecnico_id: rotacion });
    assert.equal(asig.data.asignaciones.at(-1).metodo, 'rotacion');
  }

  // El técnico asignado ve la causa raíz y la solución documentadas
  const tecEmail = (await jefe.get('/api/tecnicos')).data.find((t) => t.usuario_id === (experto?.usuario_id ?? rotacion)).email;
  const tec = await sesion(tecEmail);
  const vista = (await tec.get(`/api/incidencias/${id}`)).data;
  assert.equal(vista.error_conocido.id, mejor.id);
  assert.ok(vista.error_conocido.solucion.length > 10);

  // "Ninguno coincide" desvincula y deja constancia
  const sinEc = await jefe.post(`/api/incidencias/${id}/comparar`, {});
  assert.equal(sinEc.data.incidencia.error_conocido_id, null);
  assert.match(sinEc.data.historial.at(-1).nota, /desvinculó/);
});

test('mandar a investigar desde una incidencia y dashboard con pendientes de problemas', async () => {
  const jefe = await sesion('jefe.taller@culiacan.tecnm.mx');
  const lista = (await jefe.get('/api/incidencias?estado=Enviada&limit=50')).data.datos;
  const inc = lista.find((i) => !i.error_conocido_id);
  const abiertos = (await jefe.get('/api/problemas/abiertos')).data;
  const destino = abiertos.find((p) => p.estado !== 'Por revisar') ?? abiertos[0];
  const r = await jefe.post(`/api/problemas/${destino.id}/incidencias`, { folio: inc.folio });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(r.data.incidencias.some((i) => i.id === inc.id));
  const det = (await jefe.get(`/api/incidencias/${inc.id}`)).data;
  assert.ok(det.problemas.some((p) => p.id === destino.id));
  assert.equal((await jefe.del(`/api/problemas/${destino.id}/incidencias/${inc.id}`)).status, 200);

  const d = (await jefe.get('/api/dashboard')).data;
  assert.ok('problemas_por_revisar' in d.alertas && 'sin_comparar' in d.alertas);
  const tec = await sesion('miguel.castro@culiacan.tecnm.mx');
  assert.ok((await tec.get('/api/dashboard')).data.alertas.mis_investigaciones >= 1);
  for (const clave of ['prob_errores', 'prob_problemas']) assert.equal((await jefe.get(`/api/reportes/${clave}`)).status, 200, clave);
});

test('asignar: se sugiere a quien resolvió el mismo problema en el menor tiempo', async () => {
  const jefe = await sesion('jefe.taller@culiacan.tecnm.mx');
  const equipos = (await jefe.get('/api/equipos?limit=100')).data.datos;
  const servicios = (await jefe.get('/api/servicios')).data;
  const srv = servicios.find((s) => s.clave === 'SRV-PRJ-01');
  let id;
  for (const e of equipos.filter((x) => x.tipo_nombre === 'Proyector' || /proyector/i.test(`${x.tipo_nombre} ${x.modelo}`))) {
    const r = await jefe.post('/api/incidencias', { equipo_id: e.id, servicio_id: srv.id, descripcion: 'El proyector se apaga solo y la imagen sale con manchas.' });
    if (r.status === 201) { id = r.data.incidencia.id; break; }
  }
  assert.ok(id, 'se pudo reportar un proyector');
  const det = (await jefe.get(`/api/incidencias/${id}`)).data;
  const ec = det.coincidencias[0];
  const exp = (await jefe.post(`/api/incidencias/${id}/comparar`, { error_conocido_id: ec.id })).data.experiencia;

  assert.equal(exp.tiempo_estimado_min, srv.tiempo_estimado_min);
  const conTiempo = exp.tecnicos.filter((t) => t.tiempo_promedio_min !== null);
  assert.ok(conTiempo.length >= 1, 'hay técnicos con tiempos registrados');
  for (const t of conTiempo) assert.ok(t.tiempo_mejor_min <= t.tiempo_promedio_min);
  for (let k = 1; k < conTiempo.length; k++) assert.ok(conTiempo[k - 1].tiempo_promedio_min <= conTiempo[k].tiempo_promedio_min, 'ordenados del más rápido al más lento');
  const sinTiempo = exp.tecnicos.findIndex((t) => t.tiempo_promedio_min === null);
  if (sinTiempo >= 0) assert.ok(exp.tecnicos.slice(sinTiempo).every((t) => t.tiempo_promedio_min === null), 'quien no tiene tiempos va al final');

  const rapido = exp.tecnicos.find((t) => t.mas_rapido);
  assert.ok(rapido, 'marca al más rápido');
  assert.equal(rapido, exp.tecnicos.find((t) => t.disponible && t.tiempo_promedio_min !== null));
  assert.equal(exp.tecnicos.filter((t) => t.mas_rapido).length, 1);

  const asig = await jefe.post(`/api/incidencias/${id}/asignar`, { tecnico_id: rapido.usuario_id });
  assert.equal(asig.status, 200, JSON.stringify(asig.data));
  const ultima = asig.data.asignaciones.at(-1);
  if (ultima.metodo === 'experiencia') assert.match(ultima.motivo, /en promedio \(el más rápido\)/);
});
