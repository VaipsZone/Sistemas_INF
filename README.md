# TastyApp FrontEnd

Aplicación web para la operación de una guardería: menores, tutores, grupos, recepción diaria, insumos, medicamentos, enfermería y comedor.

## Stack

- Node.js + Express 5
- EJS + Bootstrap 5 + SweetAlert2
- MySQL 8.0.16+ / 9.x con `mysql2`
- Better Auth (sesiones y contraseñas)

## Puesta en marcha

1. Instala dependencias:

   ```bash
   npm install
   ```

2. Crea `.env` en la raíz:

   ```env
   DB_HOST=localhost
   DB_PORT=3306
   DB_USER=root
   DB_PASSWORD=tu_password
   DB_NAME=tastyapp
   JWT_SECRET=cadena_larga
   PORT=3001
   BETTER_AUTH_SECRET=cadena_larga
   BETTER_AUTH_URL=http://localhost:3001
   ```

3. Reconstruye la base desde cero y carga los datos demo:

   ```bash
   npm run db:rebuild
   ```

   Ese comando **elimina** la base indicada en `DB_NAME`, aplica `database/init_db.sql` y ejecuta `database/seed_demo.js`.

4. Arranca la aplicación:

   ```bash
   npm run dev
   ```

   Abre http://localhost:3001

## Base de datos

- `database/init_db.sql` es la única fuente de verdad del esquema e incluye la tabla `schema_version`.
- Al arrancar, `ensureSchema()` compara la versión: si la base ya está al día, no vuelve a verificar la estructura en cada sprint.
- `database/rebuild_db.js` reconstruye la base completa.
- `database/seed_demo.js` crea usuarios, familias, menores y datos de ejemplo. Es idempotente por correo.

### Credenciales demo

Contraseña única: `TastyApp2026!`

| Rol | Correo |
| --- | --- |
| administrativo | `admin@tastyapp.local` |
| encargado 1m-1a | `encargado1@tastyapp.local` |
| encargado 1a-2a | `encargado2@tastyapp.local` |
| encargado 2a-3a | `encargado3@tastyapp.local` |
| encargado 3a-4a | `encargado4@tastyapp.local` |
| enfermería | `enfermeria@tastyapp.local` |

## Pruebas

```bash
npm test
```

Pruebas unitarias con `node:test` (reglas de edad, acceso, Sprint 3 y Sprint 4).

Verificación integral contra el servidor y MySQL:

```bash
npm run dev                # en otra terminal
node tests/verify_sprint4.mjs
```

Comprueba reportes de síntomas, somatometrías, comedor y el aislamiento por grupo.

## Scripts

| Comando | Descripción |
| --- | --- |
| `npm run dev` | Servidor con nodemon |
| `npm test` | Pruebas unitarias |
| `npm run db:rebuild` | Reconstruye la base y carga el seed demo |
| `npm run db:seed` | Solo carga el seed demo |

## Documentación de sprints

- `Changes_Sprint1.md`
- `Changes_Sprint2.md`
- `Changes_Sprint3.md`
- `Changes_Sprint4.md`
- `ROADMAP.md`
