import os from 'node:os';
import { config } from './config.js';
import { crearApp } from './app.js';

const servidor = crearApp();

servidor.listen(config.port, config.host, () => {
  console.log('\n  Sistema de Incidencias · TecNM Campus Culiacán');
  console.log(`  En esta computadora:      http://localhost:${config.port}`);
  // Direcciones para abrir desde otros dispositivos conectados a la misma red (celulares, otras PCs).
  for (const lista of Object.values(os.networkInterfaces())) {
    for (const r of lista || []) if (r.family === 'IPv4' && !r.internal) console.log(`  Desde otros dispositivos:  http://${r.address}:${config.port}`);
  }
  console.log('');
});

const cerrar = () => servidor.close(() => process.exit(0));
process.on('SIGINT', cerrar);
process.on('SIGTERM', cerrar);
