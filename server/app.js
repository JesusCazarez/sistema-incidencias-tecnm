import http from 'node:http';
import { config } from './config.js';
import { initDb, get } from './db.js';
import { atender } from './http/router.js';
import { registrarRutasAuth } from './routes/auth.js';
import { registrarRutasCatalogos } from './routes/catalogos.js';
import { registrarRutasOperacion } from './routes/operacion.js';
import { registrarRutasProblemas } from './routes/problemas.js';
import { cargarDemo, crearAdminInicial } from './seed.js';

let rutasRegistradas = false;
function registrarRutas() {
  if (rutasRegistradas) return;
  registrarRutasAuth();
  registrarRutasCatalogos();
  registrarRutasOperacion();
  registrarRutasProblemas();
  rutasRegistradas = true;
}

/** Abre la base de datos, la prepara (migraciones + datos iniciales) y devuelve el servidor HTTP. */
export function crearApp({ dbPath = config.dbPath, seedDemo = config.seedDemo } = {}) {
  initDb(dbPath);
  registrarRutas();
  if (get('SELECT COUNT(*) AS n FROM usuarios').n === 0) {
    if (seedDemo) {
      console.log('Base de datos vacía: cargando datos de ejemplo…');
      cargarDemo();
    } else {
      crearAdminInicial();
      console.log(`Base de datos vacía: se creó el administrador ${config.adminEmail}.`);
    }
  }
  return http.createServer(atender);
}
