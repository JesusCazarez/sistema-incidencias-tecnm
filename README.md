# Sistema de Gestión de Incidencias · TecNM Campus Culiacán

Software formal de gestión de configuraciones (equipos/CIs) e incidencias de servicio técnico, **sin dependencias externas** (solo Node.js).

## Requisitos
- **Node.js 22.13 o superior** (usa `node:sqlite` integrado). Verifica con `node -v`.

## Cómo ejecutarlo
```bash
cd sistema-incidencias-tecnm
npm start            # o: node server/index.js
```
Abre **http://localhost:3000**. La primera vez se crea la base de datos (`data/incidencias.db`) con datos de ejemplo.

## Usuarios de ejemplo (contraseña de todos: `Tecnm2026!`)
| Rol | Correo |
|---|---|
| Administrador | admin@tecnm.mx |
| Jefe de taller | jefe.taller@tecnm.mx · admin.taller@tecnm.mx |
| Técnico | laura.mendez@ · miguel.castro@ · sofia.valenzuela@ · daniel.felix@ (todos @tecnm.mx) |
| Solicitante | carlos.ruiz@ · ana.beltran@ · jorge.lopez@ · maria.ochoa@ · patricia.soto@ · ricardo.gaxiola@ · elena.camacho@ · luis.armenta@ (todos @tecnm.mx) |

Los datos de ejemplo incluyen 9 departamentos, 12 ubicaciones, 28 equipos de 7 tipos, 14 refacciones y 41 incidencias en todos los estados.
Cualquier persona también puede crear su cuenta de Solicitante desde "Crear cuenta".

## Probar en clase desde varios dispositivos (misma red WiFi)
1. Ejecuta `npm start` en una laptop. La consola muestra algo como `Desde otros dispositivos: http://192.168.1.50:3000`.
2. Abre esa dirección en celulares u otras computadoras conectadas **a la misma red**.
3. Si no abre: permite Node.js en el firewall de Windows (aparece un aviso la primera vez; marca "Redes privadas") o comprueba que la red no aísle a los clientes (algunas redes escolares lo hacen; un hotspot del celular sirve como alternativa).

## Publicarlo en internet (Render)
1. Crea una cuenta en https://render.com con tu GitHub.
2. **New + → Blueprint**, elige este repositorio; Render lee `render.yaml` y lo despliega.
3. Queda en `https://incidencias-tecnm.onrender.com` (o similar). Para un dominio propio: *Settings → Custom Domains* y agrega el registro CNAME que indica Render en tu proveedor de dominio.

**Importante sobre el plan gratuito:** el servidor se duerme tras 15 min sin uso (el primer acceso tarda ~1 min) y su disco no es permanente: al reiniciarse vuelve a los datos de ejemplo. Para conservar datos reales usa un plan con disco persistente (Render *Starter* + *Disk* montado en `/var/data` y `DB_PATH=/var/data/incidencias.db`).

## Flujo de una incidencia
1. **Solicitante** reporta una falla de un equipo (*Enviada*).
2. **Jefe de taller** la asigna: por **rotación** automática (round-robin con especialidad) o manual (*Asignada*).
3. **Técnico** contacta al responsable del equipo y propone una hora; el responsable la **confirma** (obligatorio para iniciar).
4. Técnico **inicia** (*En proceso*, el equipo pasa a "En reparación"), registra diagnóstico, solución y **refacciones** (descuentan inventario) y **termina** (*Terminada*).
5. Solicitante/responsable **libera** (*Liberada*) o **reabre** si no quedó resuelto.
6. Solicitante **califica** de 1 a 5 (*Calificada*). Se puede cancelar antes de iniciar.

## Módulos
Equipos (con especificaciones por tipo y **bitácora** por CI), responsables, ubicaciones, marcas, tipos de equipo (plantillas), catálogo de servicios, catálogo de técnicos con calificación, rotación, refacciones/inventario, usuarios y departamentos, notificaciones, y **reportes** (inventario; incidencias enviadas/asignadas/en proceso/terminadas/liberadas/calificadas; por departamento; por técnico con calificación; tiempos; refacciones y costos; auditoría) con exportación CSV e impresión.

## Seguridad
Contraseñas con scrypt, sesión en cookie HttpOnly firmada, bloqueo tras 5 intentos fallidos (15 min), validación y permisos en el servidor, CSP, verificación de Origin, bitácora de auditoría.

## Configuración (variables de entorno o archivo `.env`)
`PORT` (3000) · `HOST` (0.0.0.0) · `DB_PATH` · `JWT_SECRET` · `TRUST_PROXY` · `SEED_DEMO` (`false` = solo crea el admin) · `ADMIN_EMAIL` / `ADMIN_PASSWORD` · `COOKIE_SECURE` (`true` tras HTTPS; automático en Render) · `SESSION_HOURS` (8).
**En producción**: usa `SEED_DEMO=false`, cambia la contraseña del admin y sirve detrás de HTTPS.

## Comandos
- `npm test` — pruebas automáticas del servidor
- `npm run reset-db` — borra y recrea la base de datos

## Estructura
```
server/   config, db (SQLite + migraciones), http (router/auth), services (reglas de negocio), routes, seed, tests
public/   index.html, css/styles.css, js/ (api, state, ui, router, main, pages/*)
```

## Limitaciones
Sin envío de correos ni recuperación de contraseña por email (el administrador restablece contraseñas); sin archivos adjuntos; SQLite es adecuado para un taller/campus, no para alta concurrencia.
