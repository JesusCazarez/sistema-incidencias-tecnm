import { all, get, run, tx, setConfig } from './db.js';
import { fijarReloj, restaurarReloj, now } from './clock.js';
import { config } from './config.js';
import { hashPassword } from './http/auth.js';
import { uuid } from './services/comun.js';
import { crearEquipo } from './services/equipos.js';
import { asegurarTecnico } from './services/usuarios.js';
import * as inc from './services/incidencias.js';
import * as prob from './services/problemas.js';
import { crearError } from './services/conocimiento.js';

export const PASSWORD_DEMO = 'Tecnm2026!';

export function crearAdminInicial() {
  run(
    `INSERT INTO usuarios (id, email, nombre, password_hash, rol, telefono, activo, debe_cambiar_password, created_at) VALUES (?,?,?,?, 'admin', '', 1, 1, ?)`,
    uuid(), config.adminEmail, 'Administrador', hashPassword(config.adminPassword), now()
  );
}

const dia = 86400000;

/** Carga catálogos, equipos e incidencias de ejemplo ejecutando el flujo real (con un reloj simulado). */
export function cargarDemo() {
  let reloj = Date.now() - 60 * dia;
  fijarReloj(() => new Date(reloj));
  const salto = (horas) => { reloj = Math.min(reloj + horas * 3600000, Date.now() - 60000); };
  const irA = (diasAtras, hora = 8) => {
    const d = new Date(Date.now() - diasAtras * dia);
    d.setHours(hora, 0, 0, 0);
    reloj = Math.min(d.getTime(), Date.now() - 60000);
  };

  try {
    tx(() => {
      const t = now();
      const hash = hashPassword(PASSWORD_DEMO);

      // Departamentos
      const dep = {};
      for (const [k, clave, nombre] of [
        ['sys', 'SYC', 'Sistemas y Computación'], ['ind', 'IND', 'Ingeniería Industrial'],
        ['cea', 'CEA', 'Ciencias Económico-Administrativas'], ['ser', 'STE', 'Servicio Técnico (Taller)'], ['adm', 'ADM', 'Subdirección Administrativa'],
        ['ele', 'ELE', 'Ingeniería Eléctrica y Electrónica'], ['bqm', 'BQM', 'Ingeniería Bioquímica'], ['cb', 'CB', 'Ciencias Básicas'], ['esc', 'ESC', 'Servicios Escolares'],
      ]) {
        dep[k] = uuid();
        run('INSERT INTO departamentos (id, clave, nombre, created_at) VALUES (?,?,?,?)', dep[k], clave, nombre, t);
      }

      // Usuarios (todos con la contraseña de demostración)
      const usr = {};
      const alta = (k, email, nombre, rol, depto, tel) => {
        usr[k] = uuid();
        run('INSERT INTO usuarios (id, email, nombre, password_hash, rol, departamento_id, telefono, activo, created_at) VALUES (?,?,?,?,?,?,?,1,?)', usr[k], email, nombre, hash, rol, dep[depto], tel, t);
        if (rol === 'tecnico') asegurarTecnico(usr[k]);
      };
      alta('admin', 'admin@culiacan.tecnm.mx', 'Administrador del Sistema', 'admin', 'ser', '667 713 1796 ext. 100');
      alta('jefe', 'jefe.taller@culiacan.tecnm.mx', 'Ing. Roberto Salazar', 'jefe_taller', 'ser', '667 713 1796 ext. 101');
      alta('laura', 'laura.mendez@culiacan.tecnm.mx', 'Laura Méndez', 'tecnico', 'ser', '667 713 1796 ext. 121');
      alta('miguel', 'miguel.castro@culiacan.tecnm.mx', 'Miguel Ángel Castro', 'tecnico', 'ser', '667 713 1796 ext. 122');
      alta('sofia', 'sofia.valenzuela@culiacan.tecnm.mx', 'Sofía Valenzuela', 'tecnico', 'ser', '667 713 1796 ext. 123');
      alta('carlos', 'carlos.ruiz@culiacan.tecnm.mx', 'Dr. Carlos Ruiz', 'reportador', 'sys', '667 713 1796 ext. 210');
      alta('ana', 'ana.beltran@culiacan.tecnm.mx', 'Mtra. Ana Beltrán', 'reportador', 'ind', '667 713 1796 ext. 230');
      alta('jorge', 'jorge.lopez@culiacan.tecnm.mx', 'Mtro. Jorge López', 'reportador', 'cea', '667 713 1796 ext. 250');
      alta('maria', 'maria.ochoa@culiacan.tecnm.mx', 'Lic. María Ochoa', 'reportador', 'adm', '667 713 1796 ext. 150');
      alta('daniel', 'daniel.felix@culiacan.tecnm.mx', 'Daniel Félix', 'tecnico', 'ser', '667 713 1796 ext. 124');
      alta('patricia', 'patricia.soto@culiacan.tecnm.mx', 'Ing. Patricia Soto', 'reportador', 'ele', '667 713 1796 ext. 260');
      alta('ricardo', 'ricardo.gaxiola@culiacan.tecnm.mx', 'Dr. Ricardo Gaxiola', 'reportador', 'bqm', '667 713 1796 ext. 270');
      alta('elena', 'elena.camacho@culiacan.tecnm.mx', 'Mtra. Elena Camacho', 'reportador', 'cb', '667 713 1796 ext. 280');
      alta('luis', 'luis.armenta@culiacan.tecnm.mx', 'Lic. Luis Armenta', 'reportador', 'esc', '667 713 1796 ext. 140');
      alta('jefe2', 'admin.taller@culiacan.tecnm.mx', 'Ing. Gabriela Ibarra', 'jefe_taller', 'ser', '667 713 1796 ext. 102');
      run('UPDATE departamentos SET jefe_id = ? WHERE id = ?', usr.carlos, dep.sys);
      run('UPDATE departamentos SET jefe_id = ? WHERE id = ?', usr.jefe, dep.ser);

      const esp = { laura: ['hardware', 'software', 'mantenimiento preventivo'], miguel: ['red', 'hardware', 'eléctrico'], sofia: ['software', 'mantenimiento preventivo', 'otro'], daniel: ['eléctrico', 'red', 'hardware'] };
      const obs = { laura: 'Equipos de cómputo y laboratorios', miguel: 'Redes, impresoras y conmutadores', sofia: 'Software académico y licenciamiento', daniel: 'Instalaciones eléctricas, UPS y cableado' };
      for (const k of Object.keys(esp)) run('UPDATE tecnicos SET especialidades = ?, observaciones = ? WHERE usuario_id = ?', JSON.stringify(esp[k]), obs[k], usr[k]);
      setConfig('ultimo_orden_rotacion', 0);

      // Ubicaciones y marcas
      const ubi = {};
      for (const [k, nombre, edificio] of [
        ['lc1', 'Laboratorio de Cómputo 1', 'Edificio K (Sistemas)'], ['lc2', 'Laboratorio de Cómputo 2', 'Edificio K (Sistemas)'],
        ['red', 'Laboratorio de Redes', 'Edificio K (Sistemas)'], ['a105', 'Aula 105', 'Edificio A'],
        ['juntas', 'Sala de Juntas', 'Edificio Administrativo'], ['ci', 'Centro de Información', 'Biblioteca'], ['sub', 'Oficina de Subdirección', 'Edificio Administrativo'],
        ['lelec', 'Laboratorio de Electrónica', 'Edificio E'], ['lbq', 'Laboratorio de Bioquímica', 'Edificio Q'], ['a210', 'Aula 210', 'Edificio B'], ['vent', 'Ventanillas de Servicios Escolares', 'Edificio Administrativo'], ['site', 'Site de Telecomunicaciones', 'Edificio K (Sistemas)'],
      ]) {
        ubi[k] = uuid();
        run('INSERT INTO instalaciones (id, nombre, edificio, created_at) VALUES (?,?,?,?)', ubi[k], nombre, edificio, t);
      }
      const mar = {};
      for (const n of ['HP', 'Dell', 'Lenovo', 'Epson', 'Cisco', 'Brother', 'BenQ', 'TP-Link', 'Acer', 'APC', 'Ubiquiti']) {
        mar[n] = uuid();
        run('INSERT INTO marcas (id, nombre, created_at) VALUES (?,?,?)', mar[n], n, t);
      }

      // Tipos de equipo con su plantilla de especificaciones
      const tipo = {};
      const plantillas = {
        Computadora: [{ nombre: 'RAM (GB)', tipo: 'numero', requerido: true }, { nombre: 'Procesador', tipo: 'texto', requerido: true }, { nombre: 'Disco (GB)', tipo: 'numero', requerido: true }, { nombre: 'Sistema operativo', tipo: 'lista', requerido: true, opciones: ['Windows 11', 'Windows 10', 'Ubuntu', 'macOS'] }],
        Laptop: [{ nombre: 'RAM (GB)', tipo: 'numero', requerido: true }, { nombre: 'Procesador', tipo: 'texto', requerido: true }, { nombre: 'Disco (GB)', tipo: 'numero', requerido: true }, { nombre: 'Pantalla (pulgadas)', tipo: 'numero' }],
        Impresora: [{ nombre: 'Tecnología', tipo: 'lista', requerido: true, opciones: ['Tinta', 'Láser'] }, { nombre: 'Conectividad', tipo: 'lista', requerido: true, opciones: ['USB', 'Red', 'WiFi'] }, { nombre: 'Color', tipo: 'booleano' }],
        Proyector: [{ nombre: 'Lúmenes', tipo: 'numero', requerido: true }, { nombre: 'Resolución', tipo: 'texto', requerido: true }, { nombre: 'Entrada principal', tipo: 'lista', opciones: ['HDMI', 'VGA', 'USB-C'] }],
        'No-break (UPS)': [{ nombre: 'Capacidad (VA)', tipo: 'numero', requerido: true }, { nombre: 'Autonomía (min)', tipo: 'numero' }, { nombre: 'Fecha de cambio de batería', tipo: 'fecha' }],
        'Access point': [{ nombre: 'Estándar', tipo: 'lista', requerido: true, opciones: ['WiFi 5', 'WiFi 6', 'WiFi 6E'] }, { nombre: 'Usuarios máximos', tipo: 'numero' }, { nombre: 'Dirección IP', tipo: 'texto' }],
        Switch: [{ nombre: 'Puertos', tipo: 'numero', requerido: true }, { nombre: 'Administrable', tipo: 'booleano' }, { nombre: 'Velocidad', tipo: 'lista', opciones: ['100 Mbps', '1 Gbps', '10 Gbps'] }],
      };
      for (const [n, campos] of Object.entries(plantillas)) {
        tipo[n] = uuid();
        run('INSERT INTO tipos_equipo (id, nombre, plantilla_json, created_at) VALUES (?,?,?,?)', tipo[n], n, JSON.stringify({ campos }), t);
      }

      // Servicios
      const srv = {};
      for (const [k, clave, nombre, desc, cat, tipoN, prio, min] of [
        ['hw', 'SRV-HW-01', 'Diagnóstico y reparación de hardware de PC', 'Fuente de poder, RAM, disco o tarjeta madre', 'hardware', 'Computadora', 'Alta', 90],
        ['sw', 'SRV-SW-01', 'Formateo e instalación de software institucional', 'Sistema operativo y paquetería de laboratorio', 'software', 'Computadora', 'Media', 120],
        ['lap', 'SRV-LP-01', 'Reparación de laptop', 'Pantalla, batería, teclado o sobrecalentamiento', 'hardware', 'Laptop', 'Alta', 120],
        ['prn', 'SRV-PRN-01', 'Mantenimiento y atasco de impresora', 'Limpieza de rodillos, fusor y configuración en red', 'hardware', 'Impresora', 'Media', 45],
        ['ton', 'SRV-PRN-02', 'Cambio de tóner o cartucho', 'Sustitución de consumibles', 'hardware', 'Impresora', 'Baja', 20],
        ['prj', 'SRV-PRJ-01', 'Falla de proyector', 'Sin imagen, lámpara o entradas de video', 'hardware', 'Proyector', 'Alta', 60],
        ['net', 'SRV-NET-01', 'Falla de red o sin conectividad', 'Cableado, puertos y configuración de red', 'red', null, 'Crítica', 60],
        ['sw2', 'SRV-SW-02', 'Instalación o licenciamiento de software académico', 'Software especializado por materia', 'software', null, 'Media', 60],
        ['mp', 'SRV-MP-01', 'Mantenimiento preventivo general', 'Limpieza interna y verificación operativa', 'mantenimiento preventivo', null, 'Baja', 45],
        ['ele', 'SRV-ELE-01', 'Revisión eléctrica de equipo o UPS', 'Reguladores, no-break y contactos', 'eléctrico', null, 'Alta', 60],
      ]) {
        srv[k] = uuid();
        run('INSERT INTO servicios (id, clave, nombre, descripcion, categoria, tipo_equipo_id, prioridad, tiempo_estimado_min, activo) VALUES (?,?,?,?,?,?,?,?,1)', srv[k], clave, nombre, desc, cat, tipoN ? tipo[tipoN] : null, prio, min);
      }

      // Refacciones
      const ref = {};
      for (const [k, codigo, nombre, unidad, stock, min, costo] of [
        ['ram', 'RF-RAM8', 'Memoria RAM DDR4 8 GB', 'pieza', 12, 4, 520], ['ssd', 'RF-SSD256', 'Disco SSD 256 GB', 'pieza', 8, 3, 690],
        ['fte', 'RF-FTE500', 'Fuente de poder 500 W', 'pieza', 4, 2, 480], ['pas', 'RF-PASTA', 'Pasta térmica (jeringa)', 'pieza', 15, 5, 95],
        ['ton', 'RF-TON58A', 'Tóner HP 58A', 'pieza', 3, 2, 1450], ['rod', 'RF-RODTR', 'Rodillo de transferencia', 'pieza', 2, 2, 380],
        ['lam', 'RF-LAMBQ', 'Lámpara para proyector BenQ', 'pieza', 1, 1, 2100], ['cab', 'RF-CAT6-3', 'Cable de red Cat6 3 m', 'pieza', 40, 10, 45],
        ['ven', 'RF-VENT', 'Ventilador de CPU', 'pieza', 6, 3, 210],
        ['bat', 'RF-BAT12V', 'Batería 12 V 9 Ah para no-break', 'pieza', 5, 2, 560], ['tec', 'RF-TECL', 'Teclado USB', 'pieza', 10, 3, 180],
        ['mou', 'RF-MOUSE', 'Mouse óptico USB', 'pieza', 14, 4, 120], ['hdmi', 'RF-HDMI5', 'Cable HDMI 5 m', 'pieza', 7, 3, 160], ['tin', 'RF-TINEP', 'Botella de tinta Epson', 'pieza', 1, 4, 190],
      ]) {
        ref[k] = uuid();
        run('INSERT INTO refacciones (id, codigo, nombre, unidad, stock_actual, stock_minimo, costo_unitario, activo) VALUES (?,?,?,?,?,?,?,1)', ref[k], codigo, nombre, unidad, stock, min, costo);
        run('INSERT INTO movimientos_refaccion (id, refaccion_id, tipo, cantidad, stock_resultante, usuario_nombre, nota, fecha) VALUES (?,?,?,?,?,?,?,?)', uuid(), ref[k], 'entrada', stock, stock, 'Administrador del Sistema', 'Existencia inicial', t);
      }

      globalThis.__demo = { dep, usr, ubi, mar, tipo, srv, ref };
    });

    const { usr, ubi, mar, tipo, srv, ref } = globalThis.__demo;
    delete globalThis.__demo;
    const U = (k) => get('SELECT id, nombre, rol, departamento_id FROM usuarios WHERE id = ?', usr[k]);
    const iso = (diasDesdeHoy) => new Date(Date.now() + diasDesdeHoy * dia).toISOString().slice(0, 10);
    const compra = (anios, extra = 0) => iso(-Math.round(anios * 365) - extra);

    // Equipos (el código EQ-000001… se genera automáticamente)
    irA(60);
    const admin = U('admin');
    const eq = {};
    const equipo = (k, tipoN, marca, modelo, serie, aniosCompra, garantiaDias, ubicacion, resp, specs, estado = 'Operativo') => {
      eq[k] = crearEquipo(admin, {
        tipo_id: tipo[tipoN], marca_id: mar[marca], modelo, serie, fecha_compra: compra(aniosCompra), garantia_hasta: garantiaDias === null ? null : iso(garantiaDias),
        ubicacion_id: ubicacion ? ubi[ubicacion] : null, responsable_id: resp ? usr[resp] : null, estado, especificaciones: specs,
      });
    };
    const pc = (ram, cpu, disco, so = 'Windows 11') => ({ 'RAM (GB)': ram, Procesador: cpu, 'Disco (GB)': disco, 'Sistema operativo': so });
    equipo('pc1', 'Computadora', 'Dell', 'OptiPlex 3080', 'DL-8841', 5.5, 35, 'lc1', 'carlos', pc(8, 'Core i5-10500', 256));
    equipo('pc2', 'Computadora', 'Dell', 'OptiPlex 3080', 'DL-8842', 5.5, 35, 'lc1', 'carlos', pc(8, 'Core i5-10500', 256));
    equipo('pc3', 'Computadora', 'Dell', 'OptiPlex 3080', 'DL-8843', 5.5, -120, 'lc1', 'carlos', pc(8, 'Core i5-10500', 256));
    equipo('pc4', 'Computadora', 'HP', 'ProDesk 400 G7', 'HP-4471', 4, 200, 'lc2', 'carlos', pc(16, 'Core i7-10700', 512, 'Windows 10'));
    equipo('pc5', 'Computadora', 'HP', 'ProDesk 400 G7', 'HP-4472', 4, 200, 'lc2', 'carlos', pc(16, 'Core i7-10700', 512, 'Windows 10'));
    equipo('pc6', 'Computadora', 'Lenovo', 'ThinkCentre M70', 'LN-2093', 2, 380, 'sub', 'maria', pc(16, 'Core i5-12400', 512));
    equipo('lap1', 'Laptop', 'Lenovo', 'ThinkPad E14', 'LN-5521', 3, 150, 'a105', 'ana', { 'RAM (GB)': 16, Procesador: 'Ryzen 5 5500U', 'Disco (GB)': 512, 'Pantalla (pulgadas)': 14 });
    equipo('lap2', 'Laptop', 'HP', 'Pavilion 15', 'HP-6610', 6, -400, 'a105', 'jorge', { 'RAM (GB)': 8, Procesador: 'Core i5-8250U', 'Disco (GB)': 1000, 'Pantalla (pulgadas)': 15.6 });
    equipo('prn1', 'Impresora', 'HP', 'LaserJet Pro M404', 'HP-2210', 3, 300, 'sub', 'maria', { Tecnología: 'Láser', Conectividad: 'Red', Color: 'No' });
    equipo('prn2', 'Impresora', 'Epson', 'EcoTank L3250', 'EP-7714', 1.5, 90, 'juntas', 'jorge', { Tecnología: 'Tinta', Conectividad: 'WiFi', Color: 'Sí' });
    equipo('prn3', 'Impresora', 'Brother', 'HL-L2350DW', 'BR-3382', 7, null, 'ci', null, { Tecnología: 'Láser', Conectividad: 'WiFi', Color: 'No' });
    equipo('prj1', 'Proyector', 'BenQ', 'MH550', 'BQ-9021', 5, -60, 'a105', 'ana', { 'Lúmenes': 3500, 'Resolución': '1920x1080', 'Entrada principal': 'HDMI' });
    equipo('prj2', 'Proyector', 'Epson', 'PowerLite X49', 'EP-1180', 8, null, 'juntas', 'jorge', { 'Lúmenes': 3600, 'Resolución': '1024x768', 'Entrada principal': 'VGA' });
    equipo('sw1', 'Switch', 'Cisco', 'Catalyst 2960-24', 'CS-0033', 9, null, 'red', 'miguel', { Puertos: 24, Administrable: 'Sí', Velocidad: '1 Gbps' });
    equipo('sw2', 'Switch', 'TP-Link', 'TL-SG1016D', 'TP-4408', 2, 250, 'ci', null, { Puertos: 16, Administrable: 'No', Velocidad: '1 Gbps' });
    equipo('pc7', 'Computadora', 'Acer', 'Veriton X2690', 'AC-3301', 1, 600, 'lelec', 'patricia', pc(16, 'Core i5-12400', 512));
    equipo('pc8', 'Computadora', 'Acer', 'Veriton X2690', 'AC-3302', 1, 600, 'lelec', 'patricia', pc(16, 'Core i5-12400', 512));
    equipo('pc9', 'Computadora', 'Dell', 'Vostro 3910', 'DL-9910', 3, 100, 'lbq', 'ricardo', pc(8, 'Core i3-12100', 256, 'Windows 10'));
    equipo('pc10', 'Computadora', 'HP', 'EliteDesk 800 G6', 'HP-8061', 4, -30, 'vent', 'luis', pc(8, 'Core i5-10500', 256));
    equipo('pc11', 'Computadora', 'HP', 'EliteDesk 800 G6', 'HP-8062', 4, -30, 'vent', 'luis', pc(8, 'Core i5-10500', 256));
    equipo('pc12', 'Computadora', 'Lenovo', 'IdeaCentre 3', 'LN-7781', 6, null, 'a210', 'elena', pc(4, 'Pentium G5400', 500, 'Ubuntu'), 'Fuera de servicio');
    equipo('lap3', 'Laptop', 'Dell', 'Latitude 3420', 'DL-3420', 2, 300, 'lbq', 'ricardo', { 'RAM (GB)': 16, Procesador: 'Core i5-1135G7', 'Disco (GB)': 512, 'Pantalla (pulgadas)': 14 });
    equipo('prn4', 'Impresora', 'Epson', 'L4260', 'EP-4260', 2, 120, 'vent', 'luis', { Tecnología: 'Tinta', Conectividad: 'Red', Color: 'Sí' });
    equipo('prj3', 'Proyector', 'Epson', 'PowerLite E20', 'EP-2020', 1, 500, 'a210', 'elena', { 'Lúmenes': 3400, 'Resolución': '1024x768', 'Entrada principal': 'HDMI' });
    equipo('ups1', 'No-break (UPS)', 'APC', 'Back-UPS 1500', 'APC-1501', 4, -200, 'site', 'miguel', { 'Capacidad (VA)': 1500, 'Autonomía (min)': 15 });
    equipo('ups2', 'No-break (UPS)', 'APC', 'Smart-UPS 3000', 'APC-3001', 2, 400, 'site', 'miguel', { 'Capacidad (VA)': 3000, 'Autonomía (min)': 25 });
    equipo('ap1', 'Access point', 'Ubiquiti', 'UniFi U6 Lite', 'UB-6001', 1.5, 300, 'ci', null, { Estándar: 'WiFi 6', 'Usuarios máximos': 300, 'Dirección IP': '10.10.5.21' });
    equipo('ap2', 'Access point', 'Ubiquiti', 'UniFi U6 Lite', 'UB-6002', 1.5, 300, 'a210', 'elena', { Estándar: 'WiFi 6', 'Usuarios máximos': 300, 'Dirección IP': '10.10.5.22' });

    // ---- Flujo completo con parámetros: hasta qué etapa llega cada incidencia ----
    const resp = (k) => (eq[k].responsable_id ? get('SELECT id, nombre, rol, departamento_id FROM usuarios WHERE id = ?', eq[k].responsable_id) : null);
    const jefe = U('jefe');
    let n = 0;
    const RITMO = { laura: 1.25, sofia: 1.75, miguel: 2.5, daniel: 3 }; // horas promedio de atención
    const flujo = ({ dias, quien, equipo: k, servicio, texto, hasta = 'calificada', tecnico = null, calif = 5, comentario = '', usa = [], reabre = false, diag = 'Se identificó la falla y se confirmó con pruebas.', sol = 'Se corrigió la falla y se verificó el funcionamiento.' }) => {
      n++;
      irA(dias, 8 + (n % 5));
      const solicitante = U(quien);
      const detalle = inc.crearIncidencia(solicitante, { equipo_id: eq[k].id, servicio_id: srv[servicio], descripcion: texto });
      const id = detalle.incidencia.id;
      if (hasta === 'enviada') return id;
      if (hasta === 'cancelada') { salto(5); inc.cancelar(solicitante, id, { motivo: 'Ya no es necesario, el problema se resolvió solo.' }); return id; }
      salto(2 + (n % 4));
      const d1 = inc.asignar(jefe, id, tecnico ? { tecnico_id: usr[tecnico], motivo: 'Carga de trabajo actual del equipo.' } : {});
      if (hasta === 'asignada') return id;
      const tec = get('SELECT id, nombre, rol, departamento_id FROM usuarios WHERE id = ?', d1.incidencia.tecnico_id);
      salto(3);
      const manana = new Date(reloj + dia).toISOString().slice(0, 10);
      const c = inc.proponerContacto(tec, id, { medio: n % 2 ? 'WhatsApp' : 'llamada', hora_atencion_propuesta: `${manana}T1${n % 4}:00`, notas: 'Quedo atento a su confirmación.' });
      if (hasta === 'contacto') return id;
      const cid = c.contactos[c.contactos.length - 1].id;
      salto(2);
      const r = resp(k);
      if (r && r.id !== tec.id) inc.responderContacto(r, id, cid, { accion: 'confirmar', notas: 'Confirmado, los espero en el sitio.' });
      else inc.responderContacto(tec, id, cid, { accion: 'confirmar', notas: 'Confirmó por llamada telefónica.' });
      if (hasta === 'confirmada') return id;
      salto(20);
      inc.iniciar(tec, id);
      if (hasta === 'proceso') { inc.guardarAvance(tec, id, { diagnostico: diag, solucion: '' }); return id; }
      // Tiempo de atención distinto por técnico (para que la sugerencia "el más rápido" tenga datos reales que comparar).
      salto((RITMO[Object.keys(usr).find((k) => usr[k] === tec.id)] ?? 2) + (n % 3) * 0.25);
      for (const [rk, cant] of usa) inc.usarRefaccion(tec, id, { refaccion_id: ref[rk], cantidad: cant });
      inc.terminar(tec, id, { diagnostico: diag, solucion: sol });
      const quienLibera = r || solicitante;
      if (reabre) {
        salto(6);
        inc.reabrir(quienLibera, id, { motivo: 'El problema volvió a presentarse al encender el equipo.' });
        salto(8);
        inc.terminar(tec, id, { diagnostico: diag + ' Reincidencia por falla de otro componente.', solucion: sol + ' Se reemplazó el componente adicional.' });
      }
      if (hasta === 'terminada') return id;
      salto(10);
      inc.liberar(quienLibera, id, { nota: 'El equipo quedó funcionando.' });
      if (hasta === 'liberada') return id;
      salto(6);
      inc.calificar(solicitante, id, { calificacion: calif, comentario });
      return id;
    };

    const casos = [];
    // Historial (más antiguas primero)
    casos.push({ dias: 52, quien: 'carlos', equipo: 'pc1', servicio: 'hw', texto: 'La computadora se reinicia sola al compilar proyectos pesados en clase.', usa: [['pas', 1], ['ven', 1]], calif: 5, comentario: 'Excelente atención, ya no se reinicia.', diag: 'Sobrecalentamiento: pasta térmica seca y ventilador de CPU con ruido.', sol: 'Se cambió la pasta térmica y el ventilador de CPU.' });
    casos.push({ dias: 49, quien: 'maria', equipo: 'prn1', servicio: 'prn', texto: 'La impresora mancha las hojas del lado derecho.', usa: [['rod', 1]], calif: 4, comentario: 'Resuelto, aunque tardó un día.', diag: 'Rodillo de transferencia sucio y desgastado.', sol: 'Se sustituyó el rodillo de transferencia y se hizo prueba de impresión.' });
    casos.push({ dias: 45, quien: 'ana', equipo: 'prj1', servicio: 'prj', texto: 'El proyector del aula 105 se apaga a los diez minutos de usarlo.', usa: [['lam', 1]], calif: 5, comentario: 'Muy buen servicio.', diag: 'Lámpara al final de su vida útil.', sol: 'Se reemplazó la lámpara del proyector.' });
    casos.push({ dias: 41, quien: 'carlos', equipo: 'pc2', servicio: 'sw', texto: 'Hay que reinstalar el sistema y la paquetería de programación para el nuevo semestre.', calif: 5, comentario: 'Todo quedó listo antes del inicio de clases.', diag: 'Sistema con varios semestres de uso y software desactualizado.', sol: 'Formateo e instalación de Windows 11 y paquetería institucional.' });
    casos.push({ dias: 37, quien: 'jorge', equipo: 'lap2', servicio: 'lap', texto: 'La laptop no carga la batería y se apaga si se desconecta el cable.', usa: [['ssd', 1]], calif: 3, comentario: 'Se arregló pero hubo que reabrir una vez.', reabre: true, diag: 'Batería degradada.', sol: 'Se calibró la batería y se reemplazó el disco dañado.' });
    casos.push({ dias: 33, quien: 'maria', equipo: 'pc6', servicio: 'mp', texto: 'Solicito mantenimiento preventivo anual de la computadora de la subdirección.', usa: [['pas', 1]], calif: 5, comentario: '', diag: 'Equipo con polvo acumulado.', sol: 'Limpieza interna y cambio de pasta térmica.' });
    casos.push({ dias: 29, quien: 'carlos', equipo: 'sw1', servicio: 'net', texto: 'El laboratorio de redes se quedó sin conectividad en la mitad de las máquinas.', usa: [['cab', 4]], calif: 4, comentario: 'Rápido y bien explicado.', diag: 'Puertos del switch con cables dañados.', sol: 'Se cambió el cableado dañado y se probaron los puertos.' });
    casos.push({ dias: 24, quien: 'carlos', equipo: 'pc3', servicio: 'hw', texto: 'La computadora no enciende, ya revisé el cable de corriente.', usa: [['fte', 1]], calif: 5, comentario: 'Perfecto.', diag: 'Fuente de poder dañada.', sol: 'Sustitución de la fuente de poder de 500 W.' });
    casos.push({ dias: 20, quien: 'jorge', equipo: 'prn2', servicio: 'ton', texto: 'La impresora indica nivel bajo de tinta y sale muy tenue la impresión.', calif: 4, comentario: 'Todo bien.', diag: 'Cabezal con tinta seca.', sol: 'Limpieza de cabezales y recarga de tinta.' });
    casos.push({ dias: 17, quien: 'ana', equipo: 'lap1', servicio: 'lap', texto: 'La pantalla de la laptop parpadea cuando se mueve la tapa.', calif: 5, comentario: 'Muy amables.', diag: 'Cable flex de pantalla flojo.', sol: 'Se reasentó y aseguró el cable de pantalla.' });
    casos.push({ dias: 14, quien: 'carlos', equipo: 'pc4', servicio: 'sw', texto: 'No abre el software de simulación que se necesita para la práctica de la semana.', calif: 4, comentario: 'Resuelto en el día.', diag: 'Licencia vencida del software académico.', sol: 'Se reinstaló y se activó la licencia institucional.' });
    casos.push({ dias: 11, quien: 'maria', equipo: 'prn1', servicio: 'ton', texto: 'Se terminó el tóner de la impresora de subdirección.', usa: [['ton', 1]], calif: 5, comentario: 'Gracias.', diag: 'Tóner agotado.', sol: 'Cambio de tóner.' });
    casos.push({ dias: 8, quien: 'jorge', equipo: 'prj2', servicio: 'prj', texto: 'El proyector de la sala de juntas no detecta la entrada VGA.', hasta: 'liberada', diag: 'Cable VGA y puerto sucios.', sol: 'Limpieza del puerto y cambio de cable.' });
    casos.push({ dias: 6, quien: 'ana', equipo: 'prj1', servicio: 'prj', texto: 'El proyector del aula 105 vuelve a mostrar la imagen con manchas.', hasta: 'terminada', diag: 'Filtro de aire obstruido.', sol: 'Se limpió el filtro de aire y el sistema óptico.' });
    casos.push({ dias: 5, quien: 'carlos', equipo: 'pc5', servicio: 'hw', texto: 'La computadora emite pitidos al arrancar y no da video.', hasta: 'proceso', tecnico: 'laura', diag: 'Módulo de memoria RAM con falla, se solicitará reemplazo.' });
    casos.push({ dias: 4, quien: 'ana', equipo: 'lap1', servicio: 'mp', texto: 'Solicito mantenimiento preventivo de la laptop del aula 105.', hasta: 'proceso', tecnico: 'sofia', diag: 'Revisión general en curso.' });
    casos.push({ dias: 3, quien: 'maria', equipo: 'pc6', servicio: 'sw2', texto: 'Necesito instalar el paquete de contabilidad con licencia institucional.', hasta: 'confirmada' });
    casos.push({ dias: 2, quien: 'jorge', equipo: 'prn2', servicio: 'prn', texto: 'La impresora de la sala de juntas atasca el papel constantemente.', hasta: 'contacto' });
    casos.push({ dias: 2, quien: 'carlos', equipo: 'sw2', servicio: 'net', texto: 'En el centro de información se cae el internet cada pocos minutos.', hasta: 'asignada' });
    casos.push({ dias: 1, quien: 'ana', equipo: 'pc4', servicio: 'mp', texto: 'Mantenimiento preventivo solicitado para el laboratorio 2 antes de exámenes.', hasta: 'enviada' });
    casos.push({ dias: 1, quien: 'maria', equipo: 'prn3', servicio: 'prn', texto: 'La impresora del centro de información imprime con rayas negras.', hasta: 'enviada' });
    casos.push({ dias: 0, quien: 'jorge', equipo: 'pc1', servicio: 'sw', texto: 'Se necesita instalar Visual Studio en esta computadora del laboratorio.', hasta: 'cancelada' });


    casos.push({ dias: 55, quien: 'patricia', equipo: 'pc7', servicio: 'sw', texto: 'Instalación de software de simulación de circuitos para el laboratorio de electrónica.', calif: 5, comentario: 'Listo a tiempo para las prácticas.', diag: 'Equipo nuevo sin paquetería.', sol: 'Instalación de paquetería de simulación y drivers.' });
    casos.push({ dias: 47, quien: 'luis', equipo: 'pc10', servicio: 'hw', texto: 'El teclado de la ventanilla 1 tiene varias teclas que no responden.', usa: [['tec', 1]], calif: 5, comentario: 'Muy rápido.', diag: 'Teclado con derrame de líquido.', sol: 'Se reemplazó el teclado.' });
    casos.push({ dias: 43, quien: 'miguel', equipo: 'ups1', servicio: 'ele', texto: 'El no-break del site suena con alarma constante y no sostiene carga.', usa: [['bat', 2]], calif: 4, comentario: '', tecnico: 'daniel', diag: 'Baterías agotadas.', sol: 'Cambio de dos baterías de 12 V y prueba de autonomía.' });
    casos.push({ dias: 39, quien: 'ricardo', equipo: 'pc9', servicio: 'hw', texto: 'La computadora del laboratorio está muy lenta y a veces se congela.', usa: [['ram', 1]], calif: 4, comentario: 'Mejoró bastante.', diag: 'Memoria insuficiente para el software de análisis.', sol: 'Ampliación de RAM a 16 GB.' });
    casos.push({ dias: 35, quien: 'elena', equipo: 'prj3', servicio: 'prj', texto: 'El proyector del aula 210 no muestra imagen por HDMI.', usa: [['hdmi', 1]], calif: 5, comentario: 'Gracias por venir antes de clase.', diag: 'Cable HDMI dañado.', sol: 'Se reemplazó el cable HDMI de 5 m.' });
    casos.push({ dias: 31, quien: 'luis', equipo: 'prn4', servicio: 'ton', texto: 'La impresora de ventanillas imprime sin color magenta.', usa: [['tin', 1]], calif: 3, comentario: 'Tardaron en venir.', diag: 'Tinta magenta agotada.', sol: 'Recarga de tinta y limpieza de cabezal.' });
    casos.push({ dias: 27, quien: 'patricia', equipo: 'pc8', servicio: 'net', texto: 'La computadora no obtiene dirección IP en el laboratorio de electrónica.', usa: [['cab', 1]], calif: 5, comentario: '', tecnico: 'daniel', diag: 'Cable de red roto en el conector.', sol: 'Se cambió el cable de red.' });
    casos.push({ dias: 22, quien: 'ricardo', equipo: 'lap3', servicio: 'lap', texto: 'La laptop se calienta mucho y el ventilador hace ruido.', usa: [['pas', 1]], calif: 4, comentario: 'Bien.', diag: 'Polvo acumulado en disipador.', sol: 'Limpieza interna y cambio de pasta térmica.' });
    casos.push({ dias: 18, quien: 'elena', equipo: 'pc12', servicio: 'hw', texto: 'La computadora del aula 210 ya no arranca el sistema.', hasta: 'cancelada' });
    casos.push({ dias: 15, quien: 'luis', equipo: 'pc11', servicio: 'sw2', texto: 'Instalar el sistema de control escolar en la ventanilla 2.', calif: 5, comentario: 'Excelente.', diag: 'Equipo sin cliente del sistema escolar.', sol: 'Instalación y configuración del cliente del sistema.' });
    casos.push({ dias: 12, quien: 'miguel', equipo: 'ups2', servicio: 'mp', texto: 'Mantenimiento preventivo programado del no-break principal.', hasta: 'liberada', tecnico: 'daniel', diag: 'Revisión preventiva.', sol: 'Limpieza, prueba de autonomía y ajuste de alarmas.' });
    casos.push({ dias: 9, quien: 'elena', equipo: 'ap2', servicio: 'net', texto: 'El WiFi del aula 210 se desconecta cuando hay muchos alumnos conectados.', hasta: 'terminada', diag: 'Canal saturado y firmware antiguo.', sol: 'Actualización de firmware y cambio de canal.' });
    casos.push({ dias: 7, quien: 'patricia', equipo: 'pc7', servicio: 'mp', texto: 'Mantenimiento preventivo antes del periodo de exámenes.', hasta: 'proceso', tecnico: 'laura', diag: 'Limpieza en curso.' });
    casos.push({ dias: 4, quien: 'ricardo', equipo: 'pc9', servicio: 'sw', texto: 'Reinstalar sistema operativo; aparece mensaje de disco con errores.', hasta: 'confirmada' });
    casos.push({ dias: 3, quien: 'luis', equipo: 'pc10', servicio: 'ele', texto: 'El regulador de la ventanilla 1 huele a quemado.', hasta: 'asignada' });
    casos.push({ dias: 2, quien: 'patricia', equipo: 'pc8', servicio: 'hw', texto: 'El mouse no funciona y el puerto USB frontal está flojo.', hasta: 'contacto' });
    casos.push({ dias: 1, quien: 'elena', equipo: 'prj3', servicio: 'mp', texto: 'Solicito limpieza del filtro del proyector del aula 210.', hasta: 'enviada' });
    casos.push({ dias: 0, quien: 'ricardo', equipo: 'lap3', servicio: 'sw2', texto: 'Instalar software de análisis estadístico para la materia de bioestadística.', hasta: 'enviada' });
    casos.push({ dias: 0, quien: 'luis', equipo: 'prn4', servicio: 'prn', texto: 'La impresora de ventanillas atasca las hojas de constancias.', hasta: 'enviada' });
    casos.sort((x, y) => y.dias - x.dias);
    for (const c of casos) flujo(c);

    // ---- Gestión de problemas: investigaciones y base de conocimiento de ejemplo ----
    const incDe = (inicio) => get('SELECT id, tecnico_id FROM incidencias WHERE descripcion LIKE ? ORDER BY fecha_envio LIMIT 1', `${inicio}%`);
    const tecDe = (incidencia, defecto) => U(Object.keys(usr).find((k) => usr[k] === incidencia?.tecnico_id) ?? defecto);
    const nuevoProblema = (dias, hora, datos, ids) => { irA(dias, hora); return prob.crearProblema(jefe, { ...datos, incidencia_ids: ids.map((x) => x.id) }).problema.id; };

    // 1) Proyectores que se apagan o manchan la imagen → error conocido aprobado
    const prjA = incDe('El proyector del aula 105 se apaga');
    const prjB = incDe('El proyector del aula 105 vuelve');
    const invA = tecDe(prjA, 'laura');
    const pA = nuevoProblema(5, 9, {
      titulo: 'Proyectores del edificio A se apagan solos o proyectan manchas', criterio: 'ambos', prioridad: 'Alta',
      descripcion: 'El mismo proyector del aula 105 ha fallado dos veces en poco tiempo (se apaga y luego muestra manchas). Afecta las clases; hay que encontrar la causa de fondo.',
      servicio_id: srv.prj, tipo_equipo_id: tipo.Proyector, investigador_id: invA.id,
    }, [prjA, prjB]);
    irA(4, 12);
    prob.enviarRevision(invA, pA, {
      error_titulo: 'Proyector se apaga solo o muestra manchas en la imagen',
      sintomas: 'Se apaga a los pocos minutos de uso, imagen con manchas o tenue, ventilador muy ruidoso, sobrecalentamiento, filtro sucio.',
      causa_raiz: 'El filtro de aire se obstruye con polvo: el proyector se sobrecalienta, su protección térmica lo apaga y la lámpara se degrada antes de tiempo, lo que produce manchas e imagen tenue.',
      solucion: 'Limpiar el filtro de aire y el sistema óptico. Si la lámpara rebasa sus horas de vida, reemplazarla (RF-LAMBQ). Prevención: limpieza de filtros cada 3 meses dentro del mantenimiento preventivo.',
    });
    irA(4, 16);
    prob.aprobar(jefe, pA, {});

    // 2) Equipos que se reinician o congelan por temperatura → error conocido aprobado
    const pcA = incDe('La computadora se reinicia sola');
    const lapA = incDe('La laptop se calienta mucho');
    const invB = tecDe(pcA, 'laura');
    const pB = nuevoProblema(4, 10, {
      titulo: 'Equipos de cómputo se reinician o se congelan bajo carga', criterio: 'repetitiva', prioridad: 'Media',
      descripcion: 'Varias computadoras y laptops se reinician, se congelan o se calientan cuando se usan con software pesado en laboratorio.',
      investigador_id: invB.id,
    }, [pcA, lapA]);
    irA(3, 15);
    prob.enviarRevision(invB, pB, {
      error_titulo: 'El equipo se reinicia solo, se congela o se calienta demasiado',
      sintomas: 'Se reinicia al compilar o usar programas pesados, se congela, se calienta mucho, el ventilador hace ruido, va lento.',
      causa_raiz: 'Pasta térmica seca y polvo acumulado en el disipador y los ventiladores: el procesador llega a su temperatura límite y el equipo se protege reiniciándose o bajando su rendimiento.',
      solucion: 'Limpieza interna con aire comprimido, cambio de pasta térmica (RF-PASTA) y, si el ventilador hace ruido, reemplazarlo (RF-VENT). Comprobar temperaturas con una prueba de estrés de 15 minutos.',
    });
    irA(3, 17);
    prob.aprobar(jefe, pB, {});

    // 3) Error conocido capturado directamente por el jefe de taller (sin problema de origen)
    irA(3, 9);
    const ecImp = crearError(jefe, {
      titulo: 'Impresora láser mancha, raya o ensucia las hojas',
      sintomas: 'Imprime con rayas negras, manchas repetidas, hojas sucias del lado derecho o tóner que se corre al tocarlo.',
      causa_raiz: 'Rodillo de transferencia sucio o desgastado (o tambor del tóner rayado): el tóner no se fija de manera uniforme sobre la hoja.',
      solucion: 'Limpiar el interior y el rodillo de transferencia; si está desgastado reemplazarlo (RF-RODTR). Si las rayas siguen, cambiar el cartucho de tóner. Imprimir página de prueba.',
      servicio_id: srv.prn, tipo_equipo_id: tipo.Impresora,
    });
    const prnA = incDe('La impresora mancha las hojas');
    run('UPDATE incidencias SET error_conocido_id = ?, fecha_comparacion = ? WHERE id = ?', ecImp.id, now(), prnA.id);
    run("INSERT INTO incidencia_historial (id, incidencia_id, estado_anterior, estado_nuevo, usuario_nombre, nota, fecha) VALUES (?,?,'Calificada','Calificada',?,?,?)",
      uuid(), prnA.id, jefe.nombre, `Vinculada al error conocido ${ecImp.clave} al documentarlo en la base de conocimiento.`, now());

    // 4) Conectividad de red: el investigador ya propuso causa raíz y solución (pendiente de aprobar)
    const netA = incDe('El laboratorio de redes se quedó sin conectividad');
    const netB = incDe('La computadora no obtiene dirección IP');
    const pD = nuevoProblema(1, 9, {
      titulo: 'Pérdida de conectividad de red en laboratorios', criterio: 'repetitiva', prioridad: 'Alta',
      descripcion: 'Laboratorios de redes y de electrónica se quedan sin red por fallas en el cableado. Se repite en distintos edificios.',
      servicio_id: srv.net, investigador_id: usr.daniel,
    }, [netA, netB]);
    irA(0, 7);
    prob.enviarRevision(U('daniel'), pD, {
      error_titulo: 'Sin conexión de red o la conexión se cae',
      sintomas: 'No obtiene dirección IP, se cae el internet, la mitad de las máquinas sin conectividad, puerto del switch sin luz.',
      causa_raiz: 'Cables de parcheo dañados en el conector RJ45 por tensión y manipulación constante; no hay canaleta ni etiquetado en los laboratorios.',
      solucion: 'Sustituir el cable dañado (RF-CAT6-3), probar el puerto con tester, ordenar y etiquetar el cableado con canaleta. Revisar los puertos del switch con errores.',
    });

    // 5) Atascos de papel: en investigación (con avance parcial)
    const atA = incDe('La impresora de la sala de juntas atasca');
    const atB = incDe('La impresora de ventanillas atasca');
    const pE = nuevoProblema(0, 23, {
      titulo: 'Impresoras de inyección atascan el papel con frecuencia', criterio: 'repetitiva', prioridad: 'Media',
      descripcion: 'Dos impresoras Epson de oficinas atascan las hojas constantemente; se sospecha del tipo de papel o de los rodillos de alimentación.',
      tipo_equipo_id: tipo.Impresora, investigador_id: usr.miguel,
    }, [atA, atB]);
    prob.guardarInvestigacion(U('miguel'), pE, {
      error_titulo: 'Impresora atasca el papel', sintomas: 'Atasca hojas, jala varias a la vez, arruga el papel.',
      causa_raiz: 'Pendiente: revisar rodillos de alimentación y el gramaje del papel que usan.', solucion: '',
    });

    // Lo antiguo ya se considera leído; solo lo reciente queda como pendiente.
    const corte = new Date(Date.now() - 3 * dia).toISOString();
    run('UPDATE notificaciones SET leida = 1 WHERE fecha < ?', corte);
  } finally {
    restaurarReloj();
  }
}
