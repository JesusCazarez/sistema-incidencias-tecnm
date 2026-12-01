# Sistema de Gestión de Incidencias · TecNM Campus Culiacán

Software formal de gestión de configuraciones (equipos/CIs) e incidencias de servicio técnico, **sin dependencias externas** (solo Node.js).

## Requisitos
- **Node.js 22.13 o superior** (usa `node:sqlite` integrado). Verifica con `node -v`. Con Node 22.5–22.12 ejecuta `node --experimental-sqlite server/index.js`.

## Cómo ejecutarlo
```bash
cd sistema-incidencias-tecnm
npm start            # o: node server/index.js
```
Abre **http://localhost:3000**. La primera vez se crea la base de datos (`data/incidencias.db`) con datos de ejemplo.

## Usuarios de ejemplo (contraseña de todos: `Tecnm2026!`)
| Rol | Correo |
|---|---|
| Administrador | admin@culiacan.tecnm.mx |
| Jefe de taller | jefe.taller@culiacan.tecnm.mx · admin.taller@culiacan.tecnm.mx |
| Técnico | laura.mendez@ · miguel.castro@ · sofia.valenzuela@ · daniel.felix@ (todos @culiacan.tecnm.mx) |
| Solicitante | carlos.ruiz@ · ana.beltran@ · jorge.lopez@ · maria.ochoa@ · patricia.soto@ · ricardo.gaxiola@ · elena.camacho@ · luis.armenta@ (todos @culiacan.tecnm.mx) |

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

## Correo institucional y cuenta Microsoft
- Solo se aceptan correos **@culiacan.tecnm.mx**. Se valida al registrarse, al iniciar sesión y cuando el administrador crea o edita usuarios. Se cambia con `ALLOWED_EMAIL_DOMAINS`.
- **Inicio de sesión con Microsoft** (cuenta institucional de alumnos y docentes): verifica con Microsoft que la cuenta exista y pertenezca al directorio de `culiacan.tecnm.mx`. La primera vez se crea automáticamente una cuenta de *Solicitante* y se pide el departamento. Si el administrador ya había creado al usuario (técnico, jefe…), se vincula por correo y conserva su rol.
- Mientras no se configure Microsoft, el sistema funciona con correo y contraseña (útil para la demostración).

### Activarlo (registro de la aplicación en Microsoft Entra ID)
1. Entra a https://entra.microsoft.com con tu cuenta institucional → **Identidad → Aplicaciones → Registros de aplicaciones → Nuevo registro**.
2. Nombre: *Incidencias TecNM*. Tipos de cuenta: **Solo cuentas de este directorio organizativo**.
3. URI de redirección (Web): `https://TU-DOMINIO/api/auth/microsoft/callback` (para pruebas locales también `http://localhost:3000/api/auth/microsoft/callback`).
4. Copia el **Id. de aplicación (cliente)**; en **Certificados y secretos** crea un **secreto de cliente** y copia su valor.
5. Define las variables: `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `MS_TENANT=culiacan.tecnm.mx` (o el Id. del directorio) y `PUBLIC_URL=https://TU-DOMINIO`.

> Si tu cuenta no tiene permiso para registrar aplicaciones o el directorio exige aprobación de un administrador, solicítalo al Centro de Cómputo del campus: es una aplicación que solo lee nombre y correo (`openid profile email`).

Variables relacionadas: `PASSWORD_LOGIN=false` deja solo el acceso con Microsoft; `REGISTRO_PASSWORD=true` permite crear cuentas con contraseña aunque Microsoft esté activo.
**Datos de ejemplo:** en uso real arranca con `SEED_DEMO=false`; los usuarios de ejemplo usan nombres ficticios con el dominio institucional.

## Flujo de una incidencia
1. **Solicitante** reporta una falla de un equipo (*Enviada*).
2. **Jefe de taller** la asigna: por **rotación** automática (round-robin con especialidad) o manual (*Asignada*).
3. **Técnico** contacta al responsable del equipo y propone una hora; el responsable la **confirma** (obligatorio para iniciar).
4. Técnico **inicia** (*En proceso*, el equipo pasa a "En reparación"), registra diagnóstico, solución y **refacciones** (descuentan inventario) y **termina** (*Terminada*).
5. Solicitante/responsable **libera** (*Liberada*) o **reabre** si no quedó resuelto.
6. Solicitante **califica** de 1 a 5 (*Calificada*). Se puede cancelar antes de iniciar.

## Gestión de problemas y base de conocimiento
1. El **jefe de taller** ve en *Problemas* los **patrones por investigar**: incidencias de los últimos 120 días que se repiten (por tipo de falla o por equipo), que se reabrieron o que tardaron más de lo estimado.
2. Las **manda a investigar** y asigna un **investigador** (técnico). Se sugiere al que atendió más de esas incidencias.
3. El investigador revisa el diagnóstico y la solución de cada incidencia vinculada, registra **error conocido, causa raíz y solución** y lo envía a revisión.
4. El jefe **aprueba** (o devuelve). Se publica en la **base de conocimiento** como `EC-0001…` y se vincula a las incidencias del problema.
5. En la gestión de incidentes, el proceso queda: **registro → clasificación → priorización → comparación → asignación**. Al **comparar**, el sistema propone los errores conocidos parecidos (mismo servicio, mismo tipo de equipo y palabras en común) y el jefe selecciona el que coincide o marca "ninguno coincide".
6. Al **asignar**, se sugieren los **técnicos que ya resolvieron ese mismo error** (o el mismo servicio en ese tipo de equipo). Asignar por experiencia no exige motivo y queda registrado como método *experiencia*. El técnico ve la causa raíz y la solución documentadas y puede copiarlas a su reporte.

## Módulos
Equipos (con especificaciones por tipo y **bitácora** por CI), responsables, ubicaciones, marcas, tipos de equipo (plantillas), catálogo de servicios, catálogo de técnicos con calificación, rotación, refacciones/inventario, usuarios y departamentos, notificaciones, y **reportes** (inventario; incidencias enviadas/asignadas/en proceso/terminadas/liberadas/calificadas; por departamento; por técnico con calificación; tiempos; refacciones y costos; auditoría) con exportación CSV e impresión.

## Seguridad
Contraseñas con scrypt, sesión en cookie HttpOnly firmada, bloqueo tras 5 intentos fallidos (15 min), validación y permisos en el servidor, CSP, verificación de Origin, bitácora de auditoría.

## Configuración (variables de entorno o archivo `.env`)
`ALLOWED_EMAIL_DOMAINS` (culiacan.tecnm.mx) · `MS_CLIENT_ID` · `MS_CLIENT_SECRET` · `MS_TENANT` · `PUBLIC_URL` · `PASSWORD_LOGIN` · `REGISTRO_PASSWORD` · `PORT` (3000) · `HOST` (0.0.0.0) · `DB_PATH` · `JWT_SECRET` · `TRUST_PROXY` · `SEED_DEMO` (`false` = solo crea el admin) · `ADMIN_EMAIL` / `ADMIN_PASSWORD` · `COOKIE_SECURE` (`true` tras HTTPS; automático en Render) · `SESSION_HOURS` (8).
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
Sin envío de correos; quien entra con contraseña la recupera con el administrador (con Microsoft no hace falta); sin archivos adjuntos; SQLite es adecuado para un taller/campus, no para alta concurrencia.
