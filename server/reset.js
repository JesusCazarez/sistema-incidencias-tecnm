// Borra la base de datos local. Al iniciar el servidor se vuelve a crear (con datos de ejemplo si SEED_DEMO=true).
import fs from 'node:fs';
import { config } from './config.js';

for (const sufijo of ['', '-wal', '-shm']) {
  const f = config.dbPath + sufijo;
  if (fs.existsSync(f)) {
    fs.rmSync(f);
    console.log('Eliminado:', f);
  }
}
console.log('Listo. Ejecuta "npm start" para crear una base nueva.');
