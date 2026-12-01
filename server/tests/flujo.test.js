import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { crearApp } from '../app.js';
import { cerrarDb } from '../db.js';
import { PASSWORD_DEMO } from '../seed.js';
import { REPORTES } from '../services/reportes.js';

let servidor, base;
const tmp = path.join(os.tmpdir(), `incidencias-test-${process.pid}.db`);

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
  const login = await llamar('POST', '/api/auth/login', { email, password });
  return { login, get: (u) => llamar('GET', u), post: (u, b = {}) => llamar('POST', u, b), put: (u, b = {}) => llamar('PUT', u, b), del: (u) => llamar('DELETE', u) };
}

test('autenticación: sin sesión, credenciales malas y permisos por rol', async () => {
  const anon = await sesion('nadie@culiacan.tecnm.mx', 'x');
  assert.equal(anon.login.status, 401);
  assert.equal((await anon.get('/api/equipos')).status, 401);

  const rep = await sesion('carlos.ruiz@culiacan.tecnm.mx');
  assert.equal(rep.login.status, 200);
  assert.equal(rep.login.data.usuario.rol, 'reportador');
  assert.equal((await rep.get('/api/usuarios')).status, 403);
  assert.equal((await rep.post('/api/marcas', { nombre: 'X' })).status, 403);
  assert.equal((await rep.get('/api/reportes/inv_tipo')).status, 403);
});

test('bloqueo temporal tras 5 intentos fallidos', async () => {
  for (let i = 0; i < 5; i++) await sesion('jorge.lopez@culiacan.tecnm.mx', 'mala-clave-1');
  const r = await sesion('jorge.lopez@culiacan.tecnm.mx');
  assert.equal(r.login.status, 429);
});

test('equipos: serie única, fecha futura y plantilla por tipo', async () => {
  const jefe = await sesion('jefe.taller@culiacan.tecnm.mx');
  const tipos = (await jefe.get('/api/tipos-equipo')).data;
  const marcas = (await jefe.get('/api/marcas')).data;
  const compu = tipos.find((t) => t.nombre === 'Computadora');
  const base = { tipo_id: compu.id, marca_id: marcas[0].id, modelo: 'Test', serie: 'SERIE-NUEVA-1', especificaciones: { 'RAM (GB)': 8, Procesador: 'i3', 'Disco (GB)': 128, 'Sistema operativo': 'Ubuntu' } };

  const ok = await jefe.post('/api/equipos', base);
  assert.equal(ok.status, 201);
  assert.match(ok.data.codigo_inventario, /^EQ-\d{6}$/);
  assert.equal((await jefe.post('/api/equipos', { ...base, serie: 'serie-nueva-1' })).status, 409, 'serie duplicada (sin distinguir mayúsculas)');
  assert.equal((await jefe.post('/api/equipos', { ...base, serie: 'S2', fecha_compra: '2999-01-01' })).status, 400, 'fecha futura');
  assert.equal((await jefe.post('/api/equipos', { ...base, serie: 'S3', especificaciones: { 'RAM (GB)': 'mucha' } })).status, 400, 'especificaciones inválidas');
  assert.equal((await jefe.post('/api/equipos', { ...base, serie: 'S4', especificaciones: { ...base.especificaciones, 'Sistema operativo': 'DOS' } })).status, 400, 'valor fuera de la lista');

  const cambio = await jefe.put(`/api/equipos/${ok.data.id}`, { ...base, modelo: 'Test 2', estado: 'En reparación' });
  assert.equal(cambio.status, 200);
  const bit = (await jefe.get(`/api/equipos/${ok.data.id}/bitacora`)).data;
  assert.ok(bit.some((b) => b.titulo === 'Cambio de Modelo' && b.detalle === 'Test → Test 2'), 'RN-06: historial de cambios');
});

test('flujo completo: enviada → asignada → contacto → en proceso → terminada → liberada → calificada', async () => {
  const solicitante = await sesion('ana.beltran@culiacan.tecnm.mx');
  const jefe = await sesion('jefe.taller@culiacan.tecnm.mx');
  const equipos = (await jefe.get('/api/equipos?limit=100')).data.datos;
  const servicios = (await jefe.get('/api/servicios')).data;
  const pc = equipos.find((e) => e.serie === 'DL-8843'); // responsable: Dr. Carlos Ruiz
  const srv = servicios.find((s) => s.clave === 'SRV-SW-01');
  const rotAntes = (await jefe.get('/api/rotacion')).data;

  // Crear
  assert.equal((await solicitante.post('/api/incidencias', { equipo_id: pc.id, servicio_id: srv.id, descripcion: 'corta' })).status, 400);
  const nueva = await solicitante.post('/api/incidencias', { equipo_id: pc.id, servicio_id: srv.id, descripcion: 'No arranca el sistema operativo, aparece pantalla azul.' });
  assert.equal(nueva.status, 201);
  const id = nueva.data.incidencia.id;
  assert.equal(nueva.data.incidencia.estado, 'Enviada');
  assert.equal((await solicitante.post('/api/incidencias', { equipo_id: pc.id, servicio_id: srv.id, descripcion: 'Segundo reporte duplicado del mismo problema.' })).status, 409, 'duplicado abierto');

  // Seguridad: otro solicitante no ve la incidencia; el solicitante no puede asignar
  const otro = await sesion('maria.ochoa@culiacan.tecnm.mx');
  assert.equal((await otro.get(`/api/incidencias/${id}`)).status, 403);
  assert.equal((await solicitante.post(`/api/incidencias/${id}/asignar`, {})).status, 403);

  // El jefe ve la sugerencia de rotación y asigna al sugerido
  const det = (await jefe.get(`/api/incidencias/${id}`)).data;
  assert.ok(det.acciones.asignar && det.sugerencia);
  const tecnicos = (await jefe.get('/api/tecnicos')).data;
  const otroTec = tecnicos.find((t) => t.usuario_id !== det.sugerencia.usuario_id);
  assert.equal((await jefe.post(`/api/incidencias/${id}/asignar`, { tecnico_id: otroTec.usuario_id })).status, 400, 'saltarse la rotación exige motivo');
  const asig = await jefe.post(`/api/incidencias/${id}/asignar`, { tecnico_id: det.sugerencia.usuario_id });
  assert.equal(asig.status, 200);
  assert.equal(asig.data.incidencia.estado, 'Asignada');
  assert.equal(asig.data.asignaciones.at(-1).metodo, 'rotacion');
  const rotDespues = (await jefe.get('/api/rotacion')).data;
  assert.equal(rotDespues.ultimo_orden, rotDespues.tecnicos.find((t) => t.usuario_id === det.sugerencia.usuario_id).orden_rotacion);
  assert.notEqual(rotDespues.siguiente.usuario_id, rotAntes.siguiente.usuario_id, 'la rotación avanza');

  // El técnico asignado
  const emailTec = tecnicos.find((t) => t.usuario_id === det.sugerencia.usuario_id).email;
  const tec = await sesion(emailTec);
  assert.equal((await tec.post(`/api/incidencias/${id}/iniciar`)).status, 409, 'no se puede iniciar sin hora confirmada');
  const hora = new Date(Date.now() + 86400000).toISOString().slice(0, 16);
  const prop = await tec.post(`/api/incidencias/${id}/contactos`, { medio: 'llamada', hora_atencion_propuesta: hora, notas: 'Paso mañana' });
  assert.equal(prop.status, 200);
  const cid = prop.data.contactos.at(-1).id;
  assert.equal((await tec.put(`/api/incidencias/${id}/contactos/${cid}`, { accion: 'confirmar' })).status, 400, 'el técnico debe anotar la confirmación verbal');

  // Confirma el responsable del CI (Dr. Carlos Ruiz), no el solicitante ni el técnico
  const responsable = await sesion('carlos.ruiz@culiacan.tecnm.mx');
  assert.equal((await responsable.get(`/api/incidencias/${id}`)).status, 200, 'el responsable del equipo ve la incidencia');
  const conf = await responsable.put(`/api/incidencias/${id}/contactos/${cid}`, { accion: 'confirmar', notas: 'Aquí los espero' });
  assert.equal(conf.data.contactos.at(-1).estado, 'confirmada');

  // Iniciar; equipo pasa a "En reparación"
  const ini = await tec.post(`/api/incidencias/${id}/iniciar`);
  assert.equal(ini.data.incidencia.estado, 'En proceso');
  assert.equal(ini.data.equipo.estado, 'En reparación');

  // Refacciones: descuenta existencias y valida el stock
  const refs = (await jefe.get('/api/refacciones')).data;
  const ssd = refs.find((r) => r.codigo === 'RF-SSD256');
  assert.equal((await tec.post(`/api/incidencias/${id}/refacciones`, { refaccion_id: ssd.id, cantidad: 500 })).status, 409);
  const uso = await tec.post(`/api/incidencias/${id}/refacciones`, { refaccion_id: ssd.id, cantidad: 1 });
  assert.equal(uso.data.refacciones.length, 1);
  assert.equal((await jefe.get('/api/refacciones')).data.find((r) => r.id === ssd.id).stock_actual, ssd.stock_actual - 1);

  // Terminar exige diagnóstico y solución
  assert.equal((await tec.post(`/api/incidencias/${id}/terminar`, {})).status, 400);
  const term = await tec.post(`/api/incidencias/${id}/terminar`, { diagnostico: 'Disco con sectores dañados', solucion: 'Se cambió el disco y se reinstaló el sistema' });
  assert.equal(term.data.incidencia.estado, 'Terminada');
  assert.equal(term.data.equipo.estado, 'Operativo');
  assert.equal((await tec.post(`/api/incidencias/${id}/liberar`, {})).status, 403, 'el técnico no puede liberar su propio trabajo');

  // Liberar y calificar
  assert.equal((await solicitante.post(`/api/incidencias/${id}/calificar`, { calificacion: 5 })).status, 409, 'no se califica antes de liberar');
  assert.equal((await solicitante.post(`/api/incidencias/${id}/liberar`, {})).data.incidencia.estado, 'Liberada');
  assert.equal((await responsable.post(`/api/incidencias/${id}/calificar`, { calificacion: 5 })).status, 403, 'solo el solicitante califica');
  assert.equal((await solicitante.post(`/api/incidencias/${id}/calificar`, { calificacion: 9 })).status, 400);
  const fin = await solicitante.post(`/api/incidencias/${id}/calificar`, { calificacion: 4, comentario: 'Bien' });
  assert.equal(fin.data.incidencia.estado, 'Calificada');
  assert.deepEqual(fin.data.historial.map((h) => h.estado_nuevo).filter((e, i, a) => a.indexOf(e) === i), ['Enviada', 'Asignada', 'En proceso', 'Terminada', 'Liberada', 'Calificada']);

  // Bitácora del CI refleja todo el ciclo
  const bit = (await jefe.get(`/api/equipos/${pc.id}/bitacora`)).data;
  assert.ok(bit.some((b) => b.tipo === 'incidencia' && b.titulo.includes('Calificada')));
  assert.ok(bit.some((b) => b.tipo === 'refaccion'));
});

test('reasignación, reapertura y cancelación', async () => {
  const jefe = await sesion('jefe.taller@culiacan.tecnm.mx');
  const sol = await sesion('jorge.lopez@culiacan.tecnm.mx', PASSWORD_DEMO).catch(() => null);
  const solic = await sesion('maria.ochoa@culiacan.tecnm.mx');
  const equipos = (await jefe.get('/api/equipos?limit=100')).data.datos;
  const srv = (await jefe.get('/api/servicios')).data.find((s) => s.clave === 'SRV-MP-01');
  const pc = equipos.find((e) => e.serie === 'LN-2093');
  const r = await solic.post('/api/incidencias', { equipo_id: pc.id, servicio_id: srv.id, descripcion: 'Mantenimiento preventivo de prueba para reasignar.' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const id = r.data.incidencia.id;
  const asig = await jefe.post(`/api/incidencias/${id}/asignar`, {});
  const actual = asig.data.incidencia.tecnico_id;
  const otro = (await jefe.get('/api/tecnicos')).data.find((t) => t.usuario_id !== actual);
  assert.equal((await jefe.post(`/api/incidencias/${id}/asignar`, { tecnico_id: otro.usuario_id })).status, 400, 'la reasignación pide motivo');
  const re = await jefe.post(`/api/incidencias/${id}/asignar`, { tecnico_id: otro.usuario_id, motivo: 'El técnico está en capacitación' });
  assert.equal(re.data.incidencia.tecnico_id, otro.usuario_id);
  assert.equal(re.data.asignaciones.at(-1).metodo, 'reasignacion');
  assert.equal((await solic.post(`/api/incidencias/${id}/cancelar`, { motivo: 'x' })).status, 400);
  assert.equal((await solic.post(`/api/incidencias/${id}/cancelar`, { motivo: 'Ya no se necesita el servicio' })).data.incidencia.estado, 'Cancelada');
  assert.equal((await jefe.post(`/api/incidencias/${id}/asignar`, {})).status, 409, 'una cancelada no se asigna');
});

test('catálogos: restricciones al eliminar y reglas de usuarios', async () => {
  const admin = await sesion('admin@culiacan.tecnm.mx');
  const marcas = (await admin.get('/api/marcas')).data;
  const hp = marcas.find((m) => m.nombre === 'HP');
  assert.equal((await admin.del(`/api/marcas/${hp.id}`)).status, 409, 'marca con equipos');
  const nueva = await admin.post('/api/marcas', { nombre: 'Marca Nueva' });
  assert.equal(nueva.status, 201);
  assert.equal((await admin.post('/api/marcas', { nombre: 'marca nueva' })).status, 409);
  assert.equal((await admin.del(`/api/marcas/${nueva.data.id}`)).status, 200);

  const yo = (await admin.get('/api/auth/me')).data.usuario;
  const u = (await admin.get(`/api/usuarios/${yo.id}`)).data;
  assert.equal((await admin.put(`/api/usuarios/${yo.id}`, { ...u, activo: false })).status, 409, 'no puede desactivarse a sí mismo');
  assert.equal((await admin.post('/api/usuarios', { nombre: 'Débil', email: 'debil@culiacan.tecnm.mx', rol: 'reportador', password: 'corta' })).status, 400);
  const creado = await admin.post('/api/usuarios', { nombre: 'Nuevo Técnico', email: 'nuevo.tec@culiacan.tecnm.mx', rol: 'tecnico', password: 'Segura2026!' });
  assert.equal(creado.status, 201);
  assert.ok((await admin.get('/api/tecnicos')).data.some((t) => t.email === 'nuevo.tec@culiacan.tecnm.mx'), 'se crea la ficha de técnico');

  // Registro público: siempre entra como reportador
  const reg = await sesion('x', 'y');
  const r = await reg.post('/api/auth/registro', { nombre: 'Persona Nueva', email: 'persona@culiacan.tecnm.mx', password: 'Clave2026!', departamento_id: (await admin.get('/api/departamentos')).data[0].id, rol: 'admin' });
  assert.equal(r.status, 201);
  assert.equal(r.data.usuario.rol, 'reportador');
});

test('todos los reportes y el dashboard responden', async () => {
  const jefe = await sesion('jefe.taller@culiacan.tecnm.mx');
  for (const clave of Object.keys(REPORTES).filter((k) => !REPORTES[k].soloAdmin)) {
    const r = await jefe.get(`/api/reportes/${clave}`);
    assert.equal(r.status, 200, `${clave}: ${JSON.stringify(r.data)}`);
    assert.ok(Array.isArray(r.data.columnas) && Array.isArray(r.data.filas), clave);
  }
  assert.equal((await jefe.get('/api/reportes/auditoria')).status, 404, 'auditoría solo para admin');
  const admin = await sesion('admin@culiacan.tecnm.mx');
  assert.equal((await admin.get('/api/reportes/auditoria')).status, 200);

  const tecTabla = (await jefe.get('/api/reportes/inc_tecnico')).data;
  assert.ok(tecTabla.filas.length >= 3);
  assert.ok(tecTabla.filas.every((f) => 'calificacion' in f && 'asignadas' in f));

  for (const email of ['jefe.taller@culiacan.tecnm.mx', 'laura.mendez@culiacan.tecnm.mx', 'carlos.ruiz@culiacan.tecnm.mx', 'admin@culiacan.tecnm.mx']) {
    const s = await sesion(email);
    const d = await s.get('/api/dashboard');
    assert.equal(d.status, 200, email);
    assert.ok(d.data.por_estado);
  }
});
