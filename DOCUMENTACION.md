# Documentación consolidada — TastyApp

Este archivo es el único documento de referencia del proyecto: unifica la documentación
técnica de los sprints 1 a 6 y sustituye a `Changes_Sprint1.md` … `Changes_Sprint5.md`,
`README.md` y `ROADMAP.md`. No debe existir otro archivo de documentación en la raíz.

- Stack: Node.js + Express + EJS + MySQL + Better Auth (ESM).
- Esquema actual: `SCHEMA_VERSION = 8` (`database/init_db.sql` es la fuente de verdad).
- Pruebas: `npm test` (runner `node:test`).

---

# Cambios técnicos explicados - Sprint 1

Este documento explica qué se cambió, dónde se cambió y qué problema resuelve cada elemento.

## 1. Base de datos

### `database/init_db.sql`

Se dejó este archivo como la **fuente real y completa del esquema**. La aplicación usa estas tablas:

- `user`, `session`, `account` y `verification`: tablas administradas por Better Auth.
- `familia`: guarda el nombre de la familia y `contador_ids`.
- `menor`: guarda identidad, fecha de nacimiento, familia, estado activo e indicador de costo del ID.
- `tutores`: guarda la persona tutor y `user_id`, que vincula al tutor con su cuenta.
- `menor_tutor`: resuelve la relación muchos-a-muchos y guarda el parentesco por menor.
- `autorizaciones_recoleccion`: guarda un tutor autorizado por menor y fecha.
- `intentos_recoleccion`: guarda intentos rechazados para auditoría operativa.

Las claves foráneas usan `ON DELETE CASCADE` cuando la relación depende del registro padre y `ON DELETE SET NULL` para `tutores.user_id`, de modo que borrar una cuenta no borra la identidad del tutor.

`tutores.user_id` tiene un índice único: una cuenta no puede representar accidentalmente a dos tutores.

También se incluyó el rol `tutor` en `user.role`. Se conservaron `client` y `admin` temporalmente para no invalidar datos antiguos durante la transición.

### `database/db.js`

Se creó `ensureSprint1Schema()` porque `CREATE TABLE IF NOT EXISTS` no modifica tablas antiguas. Al iniciar:

1. Comprueba columnas con `INFORMATION_SCHEMA.COLUMNS`.
2. Comprueba restricciones con `INFORMATION_SCHEMA.TABLE_CONSTRAINTS`.
3. Elimina restricciones antiguas de roles, como `chk_user_role`.
4. Agrega la restricción actual que acepta el rol `tutor`.
5. Agrega columnas y tablas faltantes para instalaciones existentes.
6. Agrega la clave única de vinculación tutor-cuenta.

Esta rutina solo sirve como compatibilidad de arranque. La estructura documentada y completa está en `init_db.sql`.

Se eliminó la carpeta `database/migrations` para evitar dos fuentes de verdad.

## 2. Autenticación y autorización

### `middleware/auth.js`

`verifySession` consulta la sesión de Better Auth usando los headers de la petición:

- Si no hay sesión, responde `401`.
- Si la sesión es válida, copia el usuario en `req.user`.
- También expone el usuario como `res.locals.currentUser` para la navbar.

`requireRole(["rol"])` crea un middleware que:

- Lee `req.user.role`.
- Permite continuar solo si el rol está en el conjunto recibido.
- Responde `403` si el usuario no tiene permisos.

### `router/routes.js`

Cada grupo de rutas combina:

```text
verifySession -> requireRole -> controlador
```

Por ejemplo, un encargado puede verificar autorizaciones, pero no entrar a administración de menores. Un tutor solo puede entrar a su dashboard y a su endpoint de autorización.

## 3. Registro y edición de menores

### `controllers/menoresController.js`

`validateMinor()` verifica campos obligatorios, formato de CURP y fecha.

`validateTutors()` comprueba:

- Que exista al menos un tutor principal.
- Que no existan más de cuatro tutores adicionales.
- Que cada tutor tenga CURP, teléfono, email y parentesco válido.

`createMenor()` usa una transacción:

1. Bloquea la familia con `FOR UPDATE`.
2. Incrementa el contador de IDs.
3. Inserta el menor.
4. Reutiliza tutores por CURP o crea los que no existen.
5. Crea relaciones en `menor_tutor`.
6. Confirma con `COMMIT`.
7. Ejecuta `ROLLBACK` ante cualquier error.

Los primeros cinco IDs reciben `id_gratuito = 1`; los siguientes reciben `0`.

`updateMenor()` actualiza el menor dentro de una transacción y reemplaza sus relaciones de tutor de forma atómica. Los tutores que se eliminan del formulario dejan de estar asociados a ese menor, pero no se borra la persona tutor global.

### `ensureTutorAccount()`

Al crear o asignar un tutor:

1. Busca una cuenta ya vinculada mediante `tutores.user_id`.
2. Si no existe, busca una cuenta por email.
3. Si el email ya pertenece a un rol diferente, rechaza la operación.
4. Si el email no existe, crea un usuario Better Auth.
5. Asigna el rol `tutor`.
6. Usa la CURP en mayúsculas como contraseña inicial.
7. Guarda el `user_id` en `tutores`.

Esto permite que asignar un tutor también habilite automáticamente su acceso.

## 4. Roles de tutor

### `controllers/tutorController.js`

`getTutorDashboard()` localiza el tutor por `user_id` o email y carga únicamente los menores relacionados con ese tutor.

Para cada menor devuelve:

- El nombre.
- Si el tutor actual es principal.
- Si está autorizado para recoger hoy.
- La lista de tutores relacionados.

`createTutorAuthorization()` permite modificar la autorización únicamente si:

- La cuenta corresponde a un tutor principal de ese menor.
- El menor está activo.
- El tutor seleccionado está relacionado con el menor.

La autorización se registra para `CURDATE()` y se reemplaza si ya existía una autorización para ese menor y día.

### `views/tutor/dashboard.ejs`

La vista muestra:

- Un indicador verde si el tutor puede recoger hoy.
- Un indicador gris si no está autorizado.
- Un selector por nombre para el tutor principal.
- Un mensaje informativo para tutores adicionales, que no pueden modificar autorizaciones.

## 5. Encargado y verificación

### `controllers/autorizacionesController.js`

El encargado ya no crea autorizaciones. Su endpoint solo verifica:

1. Que el menor esté activo.
2. Que el tutor esté relacionado con ese menor.
3. Que exista autorización para ese tutor en la fecha actual.

Si falla, inserta un registro en `intentos_recoleccion`.

### `views/encargado/autorizaciones.ejs`

Cada menor muestra un selector con los nombres de sus tutores. El encargado selecciona a la persona que se presenta y ejecuta la comprobación, sin escribir IDs manualmente y sin modificar la autorización.

## 6. Navegación y vistas

### `views/menu.ejs`

Es la pantalla posterior al login. Muestra tarjetas según el rol:

- Administrativo: usuarios y menores.
- Encargado: verificación de autorizaciones.
- Tutor: menores y autorizaciones.
- Enfermería: módulo reservado.

### `views/partials/navbar.ejs`

Es una navbar reutilizable. Recibe el usuario desde `res.locals.currentUser`, oculta enlaces no permitidos y centraliza el cierre de sesión.

## 7. Pendientes explícitos

- Obligar al tutor a cambiar la contraseña inicial después del primer acceso.
- Definir si el tutor principal puede autorizarse a sí mismo.
- Registrar auditoría de creación y reemplazo de autorizaciones.
- Probar creación de cuentas tutor cuando una transacción posterior falla.
- Implementar Sprint 2: grupos, encargados, edades, bajas y reinscripción.

No se realizó ningún `push` ni commit. Los cambios permanecen únicamente en el entorno local.
# Cambios técnicos explicados - Sprint 2

Este documento resume el Sprint 2: motor de edades, grupos, bajas y reinscripción.
No se agregaron frameworks ni dependencias nuevas. Las pruebas usan el runner
integrado de Node.js (`node:test`), disponible desde Node 18 y ejecutado con Node 26.

## 1. Resumen funcional

| Historia | Resultado |
| --- | --- |
| US2.1 - Gestionar los 4 grupos y asignar un encargado | Catálogo en `grupos`, cuatro registros fijos y relación 1:1 con `user` mediante `encargado_user_id`. |
| US2.2 - Único permiso administrativo para mover menores | Rutas y vistas de grupos protegidas con `requireRole(["administrativo"])`. El encargado tiene una vista propia de solo lectura y sus autorizaciones se filtran por su grupo. |
| US2.3 - Dar de baja conservando historial | `menor.estado = 2`, bloqueo de edición y de cambio de grupo, historial en `historial_estatus_menor`. |
| US2.3 - Reinscribir | Acción explícita que reactiva al menor, recalcula su grupo por edad y registra motivo, fecha y usuario. |
| US2.4 - Regla de 4 años y verano | Cálculo centralizado en `lib/edad.js`; alertas `Permitido hasta Agosto` y `Egreso a Kinder`. |

Estados del menor:

- `0` = Inactivo (valor heredado del Sprint 1).
- `1` = Activo.
- `2` = Baja (solo lectura, conserva historial).

## 2. Base de datos

### `database/init_db.sql`

- Se reemplazó la definición antigua de `grupos` por un catálogo simple:
  - `clave` única: `1m-1a`, `1a-2a`, `2a-3a`, `3a-4a`.
  - `nombre`, `edad_min_meses`, `edad_max_meses`.
  - `encargado_user_id` único, con clave foránea a `user(id)`.
- Se agregaron a `menor`:
  - `grupo_id` con índice y clave foránea a `grupos(id)`.
  - `estado` con valor por defecto `1` y `CHECK (estado IN (0, 1, 2))`.
- Se agregó `historial_estatus_menor`:
  - `menor_id`, `estado_anterior`, `estado_nuevo`, `motivo`, `usuario_id`, `fecha`.
  - Permite auditar bajas y reinscripciones sin borrar al menor.
- Se eliminaron del archivo SQL las tablas y el trigger del intento anterior
  (`encargado`, `menor_grupo`, `encargado_grupo`, `registro_bajas` y el trigger
  `grupos_periodo_calc_update`). Eran estructuras que ninguna ruta utilizaba.

### `database/db.js`

Se agregó `ensureSprint2Schema()`, que se ejecuta al arrancar después de
`ensureSprint1Schema()`:

1. Si existe la tabla antigua `grupos` sin la columna `clave`, elimina los
   residuos del intento anterior (`menor_grupo`, `encargado_grupo`, `grupos`).
   Esas tablas estaban vacías en la base actual y no tenían rutas asociadas.
2. Crea `grupos` con la estructura nueva.
3. Inserta o actualiza los cuatro grupos del catálogo.
4. Agrega `menor.grupo_id` si no existe.
5. Asigna grupo por edad a los menores existentes.
6. Activa una sola vez los menores con `estado = 0`. En el Sprint 1 no existía
   una acción para inactivar; `0` solo era el valor por defecto al crear.
7. Crea el índice y la clave foránea de `grupo_id`.
8. Crea `historial_estatus_menor`.

La migración es idempotente: puede ejecutarse en cada arranque sin duplicar datos.

## 3. Lógica reutilizable

### `lib/edad.js`

Funciones puras, sin acceso a base de datos:

- `parseFecha(valor)`: acepta `Date` o `YYYY-MM-DD` y rechaza fechas inexistentes.
- `calcularEdadMeses(nacimiento, referencia)`: edad cumplida en meses.
- `grupoPorEdad(...)`: devuelve `1m-1a`, `1a-2a`, `2a-3a`, `3a-4a` o `null`.
- `formatearEdad(meses)`: texto como `2 años y 3 meses`.
- `reglaCuatroAnios(...)`: compara la fecha del cuarto cumpleaños contra el
  1 de agosto de ese año.
  - Cuarto cumpleaños antes del 1 de agosto: `Permitido hasta Agosto AAAA`.
  - Cuarto cumpleaños el 1 de agosto o después: `Egreso a Kinder`.

### `lib/estatus.js`

- Constantes `ESTADOS` (`INACTIVO`, `ACTIVO`, `BAJA`).
- `getEstadoLabel`, `puedeEditarMenor` y `validarMotivo`.

## 4. Rutas nuevas

```text
GET  /admin/grupos
POST /admin/grupos/:id/asignar-encargado
POST /admin/menores/:id/asignar-grupo
POST /admin/menores/:id/baja
POST /admin/menores/:id/reinscribir
GET  /encargado/grupo
GET  /admin/menores/:id           (ahora responde una vista HTML)
```

Todas las rutas administrativas usan `verifySession` y
`requireRole(["administrativo"])`. La vista del encargado usa únicamente la
sesión; no acepta `encargado_id` desde el navegador.

## 5. Cambios por archivo

- `controllers/gruposController.js` (nuevo):
  - `getGrupos`: catálogo, encargados disponibles y menores con grupo.
  - `asignarEncargado`: transacción y validación del rol `encargado`; libera al
    encargado de cualquier otro grupo para mantener la relación 1:1.
  - `asignarGrupoMenor`: transacción; bloquea menores dados de baja.
  - `getMiGrupo`: consulta el grupo por `encargado_user_id` de la sesión.
- `controllers/menoresController.js`:
  - `createMenor` guarda `estado = 1` y asigna `grupo_id` por edad.
  - `updateMenor` bloquea menores en baja y recalcula el grupo solo si cambia la
    fecha de nacimiento.
  - `getMenor` ahora renderiza `admin/menorDetalle.ejs` con tutores e historial.
  - `darDeBajaMenor` y `reinscribirMenor` usan transacciones y registran autor,
    fecha y motivo.
- `controllers/autorizacionesController.js`:
  - La lista de autorizaciones del encargado se filtra por su grupo.
  - La verificación rechaza menores de otro grupo o menores en baja.
- `views/admin/grupos.ejs` (nuevo): catálogo, asignación de encargado y movimiento
  de menores.
- `views/admin/menorDetalle.ejs` (nuevo): detalle HTML, alerta de egreso,
  historial y acciones de baja/reinscripción.
- `views/encargado/grupo.ejs` (nuevo): vista de solo lectura del grupo asignado.
- `views/encargado/autorizaciones.ejs`: muestra el grupo asignado y advierte
  cuando el encargado no tiene grupo.
- `views/admin/menoresDashboard.ejs`: muestra edad, grupo y estado; oculta la
  edición de menores dados de baja.
- `views/admin/menorForm.ejs` y `menorEditForm.ejs`: fechas correctas y aviso de
  asignación automática de grupo.
- `views/partials/navbar.ejs` y `views/menu.ejs`: enlaces a Grupos y Mi grupo.
- `router/routes.js`: rutas y protección por rol.
- `main.js`: ejecuta `ensureSprint2Schema()`.
- `package.json`: script `npm test`.
- `.gitignore`: ignora todos los `.md` excepto `DOCUMENTACION.md`, el único archivo de documentación conservado.

## 6. Pruebas realizadas

### Unitarias

Archivos:

- `tests/edad.test.js`
- `tests/estatus.test.js`

Comando:

```bash
npm test
```

Resultado: **16 pruebas aprobadas**. Cubren límites de meses, cumpleaños,
29 de febrero, los cuatro rangos, el corte de agosto, el 1 de agosto, el 31 de
julio, textos de edad, estados y validación de motivos.

### Integración manual contra MySQL y servidor real

Se ejecutó un flujo temporal con la base local y las cuentas existentes:

- Login de administrativo y encargado.
- Asignación de encargado a un grupo.
- El encargado solo ve su grupo y recibe `403` en `/admin/grupos`.
- La página de autorizaciones del encargado se filtra por su grupo y no puede verificar menores de otro grupo.
- Creación de un menor con asignación automática de grupo.
- Edición de la fecha y recálculo del grupo.
- Baja, bloqueo de edición y de cambio de grupo, y reinscripción.
- Historial con los dos movimientos.
- Vista HTML de detalle.
- Regresión del Sprint 1: autorizaciones del encargado siguen respondiendo `200`.

Resultado: **28 de 28 comprobaciones correctas**. Los datos temporales se
eliminaron y las asignaciones originales se restauraron.

## 7. Cómo hacerlo manualmente desde el estado actual

### 7.1 Verificar las pruebas

```bash
npm test
```

### 7.2 Arrancar la aplicación

```bash
npm run dev
```

Abre `http://localhost:3001`. Al iniciar, la aplicación ejecuta ambas rutinas de
compatibilidad y deja listos los grupos y las columnas nuevas.

### 7.3 Migración manual de una base existente

Si se prefiere no depender del arranque automático:

```sql
-- 1. Eliminar restos del intento anterior (solo si están vacíos).
SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS menor_grupo;
DROP TABLE IF EXISTS encargado_grupo;
DROP TABLE IF EXISTS grupos;
SET FOREIGN_KEY_CHECKS = 1;

-- 2. Crear el catálogo.
CREATE TABLE grupos (
  id INT NOT NULL AUTO_INCREMENT,
  clave VARCHAR(10) NOT NULL,
  nombre VARCHAR(100) NOT NULL,
  edad_min_meses INT NOT NULL,
  edad_max_meses INT NOT NULL,
  encargado_user_id VARCHAR(36) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY grupo_clave_unique (clave),
  UNIQUE KEY grupo_encargado_unique (encargado_user_id),
  CONSTRAINT grupo_encargado_fk
    FOREIGN KEY (encargado_user_id) REFERENCES user(id) ON DELETE SET NULL
) ENGINE=InnoDB;

INSERT INTO grupos (clave, nombre, edad_min_meses, edad_max_meses) VALUES
  ('1m-1a', 'Lactantes (1 mes a 1 año)', 0, 11),
  ('1a-2a', 'Maternal 1 (1 a 2 años)', 12, 23),
  ('2a-3a', 'Maternal 2 (2 a 3 años)', 24, 35),
  ('3a-4a', 'Prekínder (3 a 4 años)', 36, 47);

-- 3. Agregar el grupo al menor.
ALTER TABLE menor ADD COLUMN grupo_id INT NULL;
ALTER TABLE menor ADD KEY menor_grupo_idx (grupo_id);
ALTER TABLE menor ADD CONSTRAINT menor_grupo_fk
  FOREIGN KEY (grupo_id) REFERENCES grupos(id) ON DELETE SET NULL;

-- 4. Asignar grupo por edad a los menores existentes.
UPDATE menor m
JOIN grupos g
  ON TIMESTAMPDIFF(MONTH, m.fecha_nacimiento, CURDATE())
     BETWEEN g.edad_min_meses AND g.edad_max_meses
SET m.grupo_id = g.id
WHERE m.grupo_id IS NULL;

-- 5. Activar los registros heredados que quedaron en 0.
UPDATE menor SET estado = 1 WHERE estado = 0;

-- 6. Crear el historial.
CREATE TABLE historial_estatus_menor (
  id INT NOT NULL AUTO_INCREMENT,
  menor_id INT NOT NULL,
  estado_anterior TINYINT NOT NULL,
  estado_nuevo TINYINT NOT NULL,
  motivo VARCHAR(255) NOT NULL,
  usuario_id VARCHAR(36) NULL,
  fecha TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY historial_menor_idx (menor_id),
  FOREIGN KEY (menor_id) REFERENCES menor(id) ON DELETE CASCADE,
  FOREIGN KEY (usuario_id) REFERENCES user(id) ON DELETE SET NULL
) ENGINE=InnoDB;
```

En una base nueva basta ejecutar `database/init_db.sql` completo.

### 7.4 Asignar un encargado manualmente

Desde la interfaz: entra como administrativo a **Grupos y edades** y elige el
encargado en la tarjeta del grupo.

Equivalente SQL:

```sql
UPDATE grupos SET encargado_user_id = NULL
WHERE encargado_user_id = '<id-del-encargado>' AND id <> <id-del-grupo>;

UPDATE grupos SET encargado_user_id = '<id-del-encargado>'
WHERE id = <id-del-grupo>;
```

### 7.5 Mover un menor de grupo manualmente

Desde la interfaz: **Grupos y edades → Menores y grupo → Mover**.

Equivalente SQL:

```sql
UPDATE menor
SET grupo_id = (SELECT id FROM grupos WHERE clave = '3a-4a')
WHERE id = <id-del-menor> AND estado <> 2;
```

### 7.6 Dar de baja manualmente

Desde la interfaz: **Menores → Ver → Dar de baja** y escribe el motivo.

Equivalente SQL:

```sql
UPDATE menor SET estado = 2 WHERE id = <id-del-menor>;

INSERT INTO historial_estatus_menor
  (menor_id, estado_anterior, estado_nuevo, motivo, usuario_id)
VALUES
  (<id-del-menor>, 1, 2, 'Motivo de la baja', '<id-del-usuario>');
```

Mientras `estado = 2`, la aplicación bloquea la edición y el cambio de grupo.

### 7.7 Reinscribir manualmente

Desde la interfaz: **Menores → Ver → Reinscribir** y escribe el motivo.

Equivalente SQL:

```sql
UPDATE menor
SET estado = 1,
    grupo_id = (
      SELECT id FROM grupos
      WHERE TIMESTAMPDIFF(MONTH, (SELECT fecha_nacimiento FROM menor WHERE id = <id-del-menor>), CURDATE())
            BETWEEN edad_min_meses AND edad_max_meses
      LIMIT 1
    )
WHERE id = <id-del-menor>;

INSERT INTO historial_estatus_menor
  (menor_id, estado_anterior, estado_nuevo, motivo, usuario_id)
VALUES
  (<id-del-menor>, 2, 1, 'Motivo de la reinscripción', '<id-del-usuario>');
```

### 7.8 Comprobar la regla de 4 años manualmente

```sql
SELECT
  id,
  nombre,
  DATE_ADD(fecha_nacimiento, INTERVAL 4 YEAR) AS cumple_cuatro,
  DATE_ADD(fecha_nacimiento, INTERVAL 4 YEAR) <
    STR_TO_DATE(CONCAT(YEAR(DATE_ADD(fecha_nacimiento, INTERVAL 4 YEAR)), '-08-01'), '%Y-%m-%d')
    AS permitido_hasta_agosto
FROM menor;
```

- `permitido_hasta_agosto = 1`: mostrar `Permitido hasta Agosto`.
- `permitido_hasta_agosto = 0`: mostrar `Egreso a Kinder`.

### 7.9 Comprobar la vista del encargado

1. Asigna un grupo a un usuario con rol `encargado`.
2. Inicia sesión con esa cuenta.
3. Entra a **Mi grupo**.
4. Verifica que solo aparezcan menores activos de ese grupo y que
   `/admin/grupos` responda `403`.
5. Entra a **Autorizaciones**: la lista también debe mostrar solo los menores
   del grupo y el encargado no debe poder verificar un menor de otro grupo.

## 8. Pendientes y notas

- Las pruebas de integración se ejecutaron manualmente contra MySQL; no se
  agregó un runner de integración permanente porque requiere una base y un
  servidor activos. Las pruebas unitarias sí quedan en `tests/`.
- La base actual conserva las tablas heredadas `encargado` y `registro_bajas`.
  La aplicación ya no las usa. En una base nueva no se crean.
- La regla de 4 años se implementó de forma literal al roadmap: se compara la
  fecha del cuarto cumpleaños contra el 1 de agosto de ese mismo año.
- No se hizo commit ni push. Los cambios permanecen en el entorno local.
# Cambios técnicos explicados - Sprint 3

Este documento resume el Sprint 3: checklist físico de ingreso, insumos por menor
y medicamentos diarios. No se agregaron frameworks ni dependencias nuevas. Las
pruebas unitarias usan el runner integrado de Node.js (`node:test`), ejecutado con
Node 26.

## 1. Resumen funcional

| Historia | Resultado |
| --- | --- |
| US3.1 - Checklist físico obligatorio | `registros_ingreso` guarda una inspección por menor y por día. El backend exige estado físico, resultado del ingreso y confirmación explícita del checklist antes de insertar. |
| US3.2 - Alertas de insumos bajos por menor | `insumos` guarda tipo, existencia, mínimo y consumo diario. La alerta se calcula cuando `cantidad_disponible <= cantidad_minima`; no se almacena en una tabla aparte. |
| US3.3 - Medicamentos diarios y devolución | `medicamentos` usa la fecha del servidor (`CURDATE()`), exige devolución al tutor y muestra alertas de registros pendientes de días anteriores, que quedan en solo lectura. |

Notas de alcance:

- No se agregó el rol `recepcionista`. La recepción la realizan el `administrativo`
  (alcance global) y el `encargado` (limitado a su grupo asignado).
- `enfermeria` tiene acceso global únicamente al módulo de medicamentos.
- `tutor` no tiene acceso a ninguna de las tres rutas del Sprint 3.

## 2. Base de datos

### `database/init_db.sql`

Se agregaron tres tablas.

#### `registros_ingreso`

- `fecha`, `menor_id`, `recibido_por`.
- `estado_fisico` (`sin_novedad`, `con_golpes`).
- `golpes_raspaduras`, `observaciones`.
- `estado_ingreso` (`ingresado`, `no_ingresado`).
- `checklist_fisico` con valor por defecto `1`.
- `UNIQUE (menor_id, fecha)`: un solo registro por menor y día.
- Claves foráneas a `menor(id)` y `user(id)`.

#### `insumos`

- `menor_id`, `tipo`, `cantidad_disponible`, `cantidad_minima`,
  `consumo_diario`, `actualizado_por`, `updated_at`.
- `UNIQUE (menor_id, tipo)`: evita duplicar el mismo insumo para un menor.
- `CHECK` para impedir cantidades negativas.
- Claves foráneas a `menor(id)` y `user(id)`.

#### `medicamentos`

- `menor_id`, `medicamento`, `dosis`, `horario`, `fecha_valida`.
- `registrado_por`, `devuelto`, `devuelto_por`, `fecha_devolucion`.
- Índices por fecha y por menor.
- Claves foráneas a `menor(id)` y `user(id)`.

### `database/db.js`

Se agregó `ensureSprint3Schema()`, ejecutada desde `main.js` después de
`ensureSprint1Schema()` y `ensureSprint2Schema()`. Crea las tres tablas con
`CREATE TABLE IF NOT EXISTS` y sus índices, por lo que es idempotente: puede
ejecutarse en cada arranque sin duplicar datos.

## 3. Lógica reutilizable

### `lib/sprint3.js`

Funciones puras, sin acceso a base de datos:

- `validarChecklistIngreso(datos)`: exige estado físico, resultado del ingreso y
  confirmación del checklist. Si hay golpes, exige una descripción de al menos 3
  caracteres. Si no se autoriza el ingreso, exige observaciones.
- `validarInsumo(datos)`: normaliza tipo y cantidades; rechaza valores negativos.
- `validarConsumo(disponible, cantidad)`: impide consumir cero o más de lo
  existente.
- `estaBajoStock(disponible, minimo)`: alerta cuando la existencia llegó al
  mínimo o quedó por debajo.
- `estaAgotado(disponible)`, `resumenStock(insumos)`, `formatearCantidad(valor)`.
- `validarMedicamento(datos)`: exige nombre, dosis y horario `HH:MM`.
- `horaParaMySQL(horario)`: convierte `HH:MM` a `HH:MM:SS`.
- `puedeDevolver(fechaValida, devuelto, hoy)`: solo permite devolver registros
  del día actual y todavía pendientes.
- `esRegistroCerrado(fechaValida, hoy)`: marca como cerrado todo registro
  anterior al día actual.

### `lib/acceso.js`

Centraliza el alcance por rol y evita repetir filtros en los controladores:

- `alcancePorRol(rol)`: `administrativo` y `enfermeria` son globales;
  `encargado` queda limitado a su grupo; el resto no tiene alcance.
- `filtroMenores(contexto)`: devuelve el fragmento `WHERE` y sus parámetros.
  Incluye únicamente menores activos (`estado = 1`).
- `listarMenoresVisibles(connection, contexto)`: menores que el usuario puede
  operar, con su grupo.
- `obtenerAccesoMenor(connection, user, menorId)`: valida existencia, estado
  activo y pertenencia al grupo del encargado; devuelve `404`, `409` o `403`
  según el caso.
- `obtenerContextoAlcance(connection, user)` y `obtenerHoyBaseDatos(connection)`.

## 4. Rutas nuevas

```text
GET  /ingresos
POST /ingresos

GET  /insumos
POST /insumos
POST /insumos/:id/ajustar
POST /insumos/:id/consumo

GET  /medicamentos
POST /medicamentos
POST /medicamentos/:id/devolver
```

Protección con `verifySession` y `requireRole`:

- `/ingresos` y `/insumos`: `administrativo`, `encargado`.
- `/medicamentos`: `administrativo`, `encargado`, `enfermeria`.

`GET /menu` ahora usa `menuController.js` para calcular los contadores de alertas
de insumos bajos y medicamentos pendientes de días anteriores según el alcance
del usuario.

## 5. Cambios por archivo

- `controllers/ingresosController.js` (nuevo):
  - `getIngresos`: checklist del día, resumen y últimos 7 días.
  - `createIngreso`: transacción, acceso por menor, validación del checklist,
    fecha `CURDATE()` del servidor y bloqueo de duplicados diarios.
- `controllers/insumosController.js` (nuevo):
  - `getInsumos`: inventario visible, resumen y lista de menores permitidos.
  - `crearInsumo`: transacción, acceso por menor y bloqueo de tipo duplicado.
  - `ajustarInsumo`: fija la nueva existencia y registra `actualizado_por`.
  - `registrarConsumo`: descuenta con `WHERE cantidad_disponible >= ?` para
    impedir existencias negativas incluso con solicitudes simultáneas.
- `controllers/medicamentosController.js` (nuevo):
  - `getMedicamentos`: medicamentos de hoy, pendientes de días anteriores e
    historial de 7 días.
  - `crearMedicamento`: ignora cualquier fecha enviada por el navegador y usa
    `CURDATE()`.
  - `devolverMedicamento`: transacción con `FOR UPDATE`; rechaza registros ya
    devueltos o de días anteriores.
- `controllers/menuController.js` (nuevo): contadores de alertas del menú.
- `router/routes.js`: rutas del Sprint 3 y protección por rol.
- `main.js`: ejecuta `ensureSprint3Schema()`.
- `views/recepcion/ingresos.ejs` (nuevo): checklist del día, resumen, historial
  y modal de inspección física.
- `views/insumos/index.ejs` (nuevo): inventario, alerta de recursos bajos,
  formularios de alta, ajuste y consumo.
- `views/enfermeria/medicamentos.ejs` (nuevo): alta de medicamentos del día,
  devolución al tutor, alerta de pendientes anteriores e historial de solo
  lectura.
- `views/menu.ejs`: tarjetas de Ingresos, Insumos y Medicamentos por rol, con
  contadores de alerta para administrativo, encargado y enfermería.
- `views/partials/navbar.ejs`: enlaces del Sprint 3 por rol.
- `tests/sprint3.test.js` y `tests/acceso.test.js` (nuevos).

## 6. Pruebas realizadas

### Unitarias

Archivos nuevos:

- `tests/sprint3.test.js`
- `tests/acceso.test.js`

Comando:

```bash
npm test
```

Resultado: **23 pruebas aprobadas**. Cubren cantidades válidas e inválidas,
límites de stock, checklist físico, descripción de golpes, ingreso no autorizado,
consumo contra existencia, formato de horario, devolución del mismo día,
registros cerrados y alcance por rol.

### Integración manual contra MySQL y servidor real

Se ejecutó un flujo temporal con la base local y las cuentas existentes:

- Login de administrativo, encargado y una cuenta temporal de enfermería.
- Permisos de acceso a `/ingresos`, `/insumos` y `/medicamentos` por rol.
- Checklist físico: rechazo sin confirmación, golpes sin descripción y no
  ingreso sin observaciones; alta válida con fecha del servidor.
- Bloqueo de un segundo checklist para el mismo menor y día.
- Alcance del encargado: deja de ver y no puede inspeccionar menores de otro
  grupo.
- Insumos: alta, duplicado, consumo, alerta de recursos bajos, bloqueo de
  existencias negativas y registro de `actualizado_por`.
- Medicamentos: fecha `CURDATE()` aunque el navegador envíe otra fecha,
  devolución con usuario y fecha, bloqueo de doble devolución.
- Pendiente del día anterior: alerta visible, registro cerrado y devolución
  rechazada.
- Alertas del menú y regresiones de los Sprints 1 y 2.

Resultado: **47 de 47 comprobaciones correctas**. Los datos temporales se
eliminaron, las asignaciones de grupos se restauraron y se borró la cuenta
temporal de enfermería.

## 7. Cómo hacerlo manualmente desde el estado actual

### 7.1 Verificar las pruebas

```bash
npm test
```

### 7.2 Arrancar la aplicación

```bash
npm run dev
```

Abre `http://localhost:3001`. Al iniciar, la aplicación ejecuta las tres rutinas
de compatibilidad y crea las tablas del Sprint 3 si no existen.

### 7.3 Migración manual de una base existente

Si se prefiere no depender del arranque automático, ejecuta:

```sql
CREATE TABLE IF NOT EXISTS registros_ingreso (
  id INT NOT NULL AUTO_INCREMENT,
  fecha DATE NOT NULL,
  menor_id INT NOT NULL,
  recibido_por VARCHAR(36) NULL,
  estado_fisico ENUM('sin_novedad', 'con_golpes') NOT NULL,
  golpes_raspaduras VARCHAR(255) NULL,
  observaciones VARCHAR(500) NULL,
  estado_ingreso ENUM('ingresado', 'no_ingresado') NOT NULL,
  checklist_fisico TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY ingreso_menor_fecha_unique (menor_id, fecha),
  KEY ingreso_fecha_idx (fecha),
  FOREIGN KEY (menor_id) REFERENCES menor(id) ON DELETE CASCADE,
  FOREIGN KEY (recibido_por) REFERENCES user(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS insumos (
  id INT NOT NULL AUTO_INCREMENT,
  menor_id INT NOT NULL,
  tipo VARCHAR(60) NOT NULL,
  cantidad_disponible DECIMAL(10,2) NOT NULL DEFAULT 0,
  cantidad_minima DECIMAL(10,2) NOT NULL DEFAULT 0,
  consumo_diario DECIMAL(10,2) NOT NULL DEFAULT 0,
  actualizado_por VARCHAR(36) NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY insumo_menor_tipo_unique (menor_id, tipo),
  KEY insumo_menor_idx (menor_id),
  CONSTRAINT insumo_cantidad_check
    CHECK (cantidad_disponible >= 0 AND cantidad_minima >= 0 AND consumo_diario >= 0),
  FOREIGN KEY (menor_id) REFERENCES menor(id) ON DELETE CASCADE,
  FOREIGN KEY (actualizado_por) REFERENCES user(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS medicamentos (
  id INT NOT NULL AUTO_INCREMENT,
  menor_id INT NOT NULL,
  medicamento VARCHAR(120) NOT NULL,
  dosis VARCHAR(80) NOT NULL,
  horario TIME NOT NULL,
  fecha_valida DATE NOT NULL,
  registrado_por VARCHAR(36) NULL,
  devuelto TINYINT(1) NOT NULL DEFAULT 0,
  devuelto_por VARCHAR(36) NULL,
  fecha_devolucion TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY medicamento_fecha_idx (fecha_valida),
  KEY medicamento_menor_idx (menor_id),
  FOREIGN KEY (menor_id) REFERENCES menor(id) ON DELETE CASCADE,
  FOREIGN KEY (registrado_por) REFERENCES user(id) ON DELETE SET NULL,
  FOREIGN KEY (devuelto_por) REFERENCES user(id) ON DELETE SET NULL
) ENGINE=InnoDB;
```

En una base nueva basta ejecutar `database/init_db.sql` completo.

### 7.4 Registrar el checklist de ingreso

1. Inicia sesión como `administrativo` o como un `encargado` con grupo asignado.
2. Entra a **Ingresos** (`/ingresos`).
3. En la fila de un menor pendiente, pulsa **Registrar inspección**.
4. Selecciona el estado físico. Si eliges **Con golpes o raspaduras**, describe
   la lesión.
5. Selecciona el resultado y confirma la casilla del checklist físico.
6. Guarda. El menor pasa a **Inspeccionado hoy** y la fila queda cerrada.

Comprobación SQL:

```sql
SELECT fecha, menor_id, recibido_por, estado_fisico, estado_ingreso,
       checklist_fisico, observaciones
FROM registros_ingreso
WHERE fecha = CURDATE()
ORDER BY id DESC;
```

### 7.5 Crear y consumir un insumo

1. Entra a **Insumos** (`/insumos`).
2. Pulsa **Nuevo insumo**, elige el menor, escribe el tipo y define existencia,
   mínimo y consumo diario.
3. Guarda. Si la existencia ya está en el mínimo, aparece la alerta de recursos
   bajos.
4. Usa **Consumir** para descontar la cantidad diaria. El sistema impide que la
   existencia quede negativa.
5. Usa **Ajustar** para corregir manualmente la existencia.

Comprobación SQL:

```sql
SELECT i.id, i.tipo, i.cantidad_disponible, i.cantidad_minima,
       i.consumo_diario, i.actualizado_por,
       (i.cantidad_disponible <= i.cantidad_minima) AS alerta_baja
FROM insumos i
JOIN menor m ON m.id = i.menor_id
WHERE m.estado = 1
ORDER BY alerta_baja DESC, i.tipo;
```

### 7.6 Registrar un medicamento y devolverlo

1. Entra a **Medicamentos** (`/medicamentos`) como `administrativo`,
   `encargado` o `enfermeria`.
2. Elige el menor, escribe medicamento, dosis y horario.
3. Guarda. La fecha se toma del servidor; cualquier fecha enviada por el
   navegador se ignora.
4. En la fila del medicamento, pulsa **Marcar devuelto** y confirma.
5. El registro muestra **Devuelto al tutor**, el usuario y la fecha.

Comprobación SQL:

```sql
SELECT med.id, med.medicamento, med.dosis,
       TIME_FORMAT(med.horario, '%H:%i') AS horario,
       med.fecha_valida, med.devuelto, med.registrado_por,
       med.devuelto_por, med.fecha_devolucion
FROM medicamentos med
WHERE med.fecha_valida = CURDATE()
ORDER BY med.horario;
```

### 7.7 Comprobar la alerta de medicamento pendiente del día anterior

Inserta un registro de ayer sin devolver:

```sql
INSERT INTO medicamentos
  (menor_id, medicamento, dosis, horario, fecha_valida, registrado_por, devuelto)
VALUES
  (<id-del-menor>, 'Ibuprofeno', '2 ml', '10:00',
   DATE_SUB(CURDATE(), INTERVAL 1 DAY), NULL, 0);
```

Abre **Medicamentos**: aparece la alerta **pendiente de días anteriores** y la
fila queda como **Pendiente · cerrado**. El botón de devolución no está
disponible y el endpoint `POST /medicamentos/:id/devolver` responde `409`.

### 7.8 Comprobar el alcance por rol

1. Como `administrativo`, verifica que `/ingresos`, `/insumos` y
   `/medicamentos` muestran todos los menores activos.
2. Como `encargado` con grupo asignado, verifica que solo aparecen menores de su
   grupo y que no puede registrar un ingreso de un menor ajeno (`403`).
3. Como `enfermeria`, verifica que `/medicamentos` responde `200` y que
   `/ingresos` e `/insumos` responden `403`.
4. Como `tutor`, verifica que las tres rutas responden `403`.

## 8. Pendientes y notas

- Las pruebas de integración se ejecutaron manualmente contra MySQL; no se
  agregó un runner permanente porque requiere una base y un servidor activos.
  Las pruebas unitarias sí quedan en `tests/`.
- La alerta de insumos bajos es calculada (`cantidad_disponible <=
  cantidad_minima`); no existe una tabla de alertas separada. Esto evita estados
  duplicados o desincronizados.
- El rol `recepcionista` no se agregó: la recepción queda cubierta por el
  `administrativo` global y el `encargado` limitado a su grupo.
- Los registros de ingreso y los medicamentos de días anteriores son inmutables
  desde la aplicación. Un medicamento pendiente de un día cerrado se muestra,
  pero no puede devolverse ni editarse.
- La devolución de medicamentos no genera un movimiento de inventario en
  `insumos`; son módulos independientes en este sprint.
- No se hizo commit ni push. Los cambios permanecen en el entorno local.
# Sprint 4 · Enfermería y comedor

## Alcance implementado

| Historia | Implementación |
| --- | --- |
| US4.1 Reportar síntomas | Botón **Reportar a Enfermería** en la ficha administrativa y en la nueva ficha del encargado (`/encargado/menores/:id`). Catálogo de 12 síntomas + descripción libre. El reporte entra como `pendiente` al dashboard de Enfermería. |
| US4.2 Somatometría | Formulario de peso (kg) y estatura (cm) con observaciones. Un registro por menor y día; la fecha la asigna el servidor. Se muestran los días transcurridos y la clasificación `al día` / `próxima` (15+ días) / `vencida` (30+ días). |
| US4.3 Comedor | Registro diario `comió / no comió` con observación obligatoria cuando no comió. Restricciones precargadas por rango de edad del grupo. El encargado solo ve y registra su grupo; el administrativo ve todo. Corregible el mismo día. |

## Decisiones funcionales confirmadas

- Flujo de reportes: `pendiente → en_atencion → atendido`, con nota obligatoria de cierre (mínimo 5 caracteres).
- Reportan síntomas: encargado (su grupo) y administrativo (global). Solo enfermería atiende y cierra.
- Comedor: encargado limitado a su grupo; administrativo global; enfermería no registra.
- Somatometría: enfermería y administrativo.
- Restricciones por edad precargadas:
  - **1m-1a**: leche materna/fórmula, sin miel, sal ni azúcar añadida.
  - **1a-2a**: sin frutos secos enteros, uvas enteras, palomitas ni salchichas en rodajas; cortar en trozos.
  - **2a-3a**: evitar frituras, refrescos, jugos azucarados, embutidos y picante.
  - **3a-4a**: evitar frituras, refrescos, dulces excesivos y picante; porciones por edad.
- Estilo visual: se conserva Bootstrap 5, cards, badges y SweetAlert2 del resto del proyecto.

## Base de datos

Se reconstruyó `tastyapp` desde cero con un único esquema canónico:

```bash
npm run db:rebuild   # DROP + CREATE + init_db.sql + seed demo
npm run db:seed      # solo datos demo (idempotente por email)
```

- `database/init_db.sql` es la fuente de verdad e incluye `schema_version`.
- `database/db.js` expone `ensureSchema()`: si la versión coincide, el arranque solo lee una fila y **no vuelve a consultar `INFORMATION_SCHEMA`**. Las migraciones `ensureSprint1..4` quedan solo para bases antiguas.
- Tablas nuevas: `reportes_salud`, `somatometrias`, `comedor_registros`, `comedor_restricciones`.
- Se eliminaron las tablas heredadas `encargado`, `registro_bajas`, `LOGINS`, `PHONES` y `PROFILE`.

### Credenciales demo

Contraseña única para el staff: `TastyApp2026!`

| Rol | Correo |
| --- | --- |
| administrativo | `admin@tastyapp.local` |
| encargado 1m-1a | `encargado1@tastyapp.local` |
| encargado 1a-2a | `encargado2@tastyapp.local` |
| encargado 2a-3a | `encargado3@tastyapp.local` |
| encargado 3a-4a | `encargado4@tastyapp.local` |
| enfermería | `enfermeria@tastyapp.local` |

Cuentas de tutores/padres (Sprint 6): el SEED crea una cuenta por tutor con su
correo y contraseña inicial igual a su **CURP** (18 caracteres, en mayúsculas).
Quedan marcadas con `debe_cambiar_password = 1`, por lo que al iniciar sesión
aparece el recordatorio para cambiarla desde `/configuracion`.

| Tutor | Correo | Contraseña inicial (CURP) |
| --- | --- | --- |
| Carlos López | `carlos.lopez@tastyapp.local` | `LOGC900101HDFPRR03` |
| Ana Ramírez | `ana.ramirez@tastyapp.local` | `RADA920202MDFMZN04` |
| Luis Hernández | `luis.hernandez@tastyapp.local` | `HESL880505HDFRTS07` |
| Paola Cruz | `paola.cruz@tastyapp.local` | `CRMP900808MDFRNL08` |
| Jorge García | `jorge.garcia@tastyapp.local` | `GANJ870303HDFRZR11` |
| Mónica Torres | `monica.torres@tastyapp.local` | `TOVM910909MDFRGN12` |
| Raúl Martínez | `raul.martinez@tastyapp.local` | `MAPR850707HDFRZL15` |
| Diana Ruiz | `diana.ruiz@tastyapp.local` | `RUFD930303MDFRZS16` |

Datos demo: 4 familias, 8 tutores, 8 menores (2 por grupo), 3 reportes, 5 somatometrías, 4 registros de comedor y 2 insumos con stock bajo.

## Rutas nuevas

```text
GET  /enfermeria/dashboard         administrativo, enfermería
GET  /enfermeria/reportes          administrativo, enfermería
POST /reportes-salud               administrativo, encargado
POST /reportes-salud/:id/atender   enfermería
POST /reportes-salud/:id/cerrar    enfermería
GET  /enfermeria/somatometrias     administrativo, enfermería
POST /somatometrias                administrativo, enfermería
GET  /comedor                      administrativo, encargado
POST /comedor                      administrativo, encargado
GET  /encargado/menores/:id        encargado (solo su grupo)
```

## Verificación

- `npm test`: **42 pruebas aprobadas** (19 nuevas de `tests/sprint4.test.js`).
- `node tests/verify_sprint4.mjs` con el servidor levantado: **13/13 comprobaciones aprobadas**, incluyendo:
  - reporte creado por admin y por encargado;
  - toma y cierre de reporte por enfermería con nota persistida;
  - somatometría del día registrada y visible;
  - aislamiento del encargado (403 en menor de otro grupo, dashboard y atención denegados);
  - comedor limitado al grupo del encargado y global para el administrativo.

## Archivos principales

- `lib/sprint4.js`: catálogos, validaciones, cálculo de días y permisos.
- `controllers/reportesController.js`, `somatometriasController.js`, `comedorController.js`, `enfermeriaController.js`, `encargadoMenorController.js`.
- `views/enfermeria/dashboard.ejs`, `reportes.ejs`, `somatometrias.ejs`.
- `views/comedor/index.ejs`, `views/encargado/menorDetalle.ejs`.
- `database/init_db.sql`, `database/db.js`, `database/rebuild_db.js`, `database/seed_demo.js`.

## Notas y pendientes menores

- La fecha de atención se usa como marca de “tomado” y se actualiza al cerrar; `atendidosHoy` cuenta cierres del día.
- Un registro de somatometría del mismo día se actualiza (upsert) en lugar de duplicarse.
- No se implementó percentil/IMC: fuera del alcance acordado del Sprint 4.
# Sprint 5 — Bitácora del encargado (actividades y accidentes)

## Alcance implementado

| Historia | Implementación |
| --- | --- |
| US5.1 Registrar actividades | `GET /encargado/actividades` muestra una línea de tiempo del grupo con hora, descripción, tipo de actividad y responsable. El formulario permite actividad grupal o asociada a un menor. La hora la asigna MySQL (`CURTIME()`). |
| US5.2 Registrar accidentes | Formulario especial con menor afectado, hora, descripción, acción tomada, evidencia descriptiva, notificación requerida y persona notificada. Al cerrar la jornada se exige el registro de accidente de todo menor con `reportes_salud.tipo_evento = 'accidente_medico'` reportado hoy. |
| US5.3 Historial inmutable | `bitacora_cierres` guarda el cierre por grupo y día. El cierre se habilita a las 16:00 con la hora del servidor. Los días anteriores y las jornadas cerradas se muestran en solo lectura y el backend rechaza cualquier alta fuera de la jornada abierta de hoy. |
| Autorizaciones | El módulo se movió al área administrativa: `GET /admin/autorizaciones` y `POST /admin/autorizaciones/verificar`. El encargado ya no accede ni registra autorizaciones. |
| Avatar del menor | `views/partials/avatarMenor.ejs` muestra la foto si existe y, mientras no haya imagen, un placeholder con silueta. Se usa en autorizaciones y en la bitácora. |

## Reglas funcionales

- Solo el encargado de grupo registra actividades, accidentes y cierres.
- El área administrativa consulta y verifica autorizaciones; el encargado no.
- Toda fecha y hora se toma del servidor (MySQL), nunca del navegador.
- Una actividad puede ser grupal (`menor_id` nulo) o individual.
- Un accidente exige menor afectado, descripción y acción tomada.
- No existen endpoints de edición ni borrado: el historial solo crece y las
  jornadas cerradas quedan congeladas.
- El cierre se rechaza antes de las 16:00 y cuando falta un accidente
  obligatorio de un menor afectado.
- El grupo del encargado se valida en cada operación; no puede registrar ni
  consultar menores de otro grupo.

## Base de datos (esquema v7)

Se añadieron dos tablas en `database/init_db.sql` y en la migración
`ensureBitacoraSchema()` de `database/db.js`:

### `bitacora_registros`

- `grupo_id`, `menor_id` (opcional), `tipo` (`actividad` / `accidente`).
- `tipo_actividad`, `descripcion`, `accion_tomada`, `evidencia`.
- `notificacion_requerida`, `notificado_a`.
- `hora_evento`, `fecha`, `hora_registro`, `encargado_user_id`, `created_at`.
- Índices por grupo/fecha/hora y por menor/fecha; FKs a `grupos`, `menor` y
  `user`.

### `bitacora_cierres`

- `grupo_id`, `fecha`, `cerrada_por`, `hora_cierre`, `created_at`.
- Índice único `(grupo_id, fecha)` para impedir doble cierre.

Nota: la obligatoriedad de `menor_id` en accidentes se valida en
`lib/sprint5.js` y en el controlador. No se usa un `CHECK` porque MySQL rechaza
las cláusulas `CHECK` que referencian columnas con FK `ON DELETE SET NULL`
(`ER_CHECK_CONSTRAINT_CLAUSE_USING_FK_REFER_ACTION_COLUMN`).

Comandos:

```bash
npm run db:rebuild   # DROP + CREATE + init_db.sql (v7) + seed demo
npm run db:seed      # solo datos demo
```

En bases existentes, `ensureSchema()` migra de la versión 6 a la 7 al arrancar.
La migración es idempotente y no modifica filas existentes.

### Credenciales demo

Contraseña única para el staff: `TastyApp2026!`

| Rol | Correo |
| --- | --- |
| administrativo | `admin@tastyapp.local` |
| encargado 1m-1a | `encargado1@tastyapp.local` |
| encargado 1a-2a | `encargado2@tastyapp.local` |
| encargado 2a-3a | `encargado3@tastyapp.local` |
| encargado 3a-4a | `encargado4@tastyapp.local` |
| enfermería | `enfermeria@tastyapp.local` |

Cuentas de tutores/padres (Sprint 6): el SEED crea una cuenta por tutor con su
correo y contraseña inicial igual a su **CURP** (18 caracteres, en mayúsculas).
Quedan marcadas con `debe_cambiar_password = 1`, por lo que al iniciar sesión
aparece el recordatorio para cambiarla desde `/configuracion`.

| Tutor | Correo | Contraseña inicial (CURP) |
| --- | --- | --- |
| Carlos López | `carlos.lopez@tastyapp.local` | `LOGC900101HDFPRR03` |
| Ana Ramírez | `ana.ramirez@tastyapp.local` | `RADA920202MDFMZN04` |
| Luis Hernández | `luis.hernandez@tastyapp.local` | `HESL880505HDFRTS07` |
| Paola Cruz | `paola.cruz@tastyapp.local` | `CRMP900808MDFRNL08` |
| Jorge García | `jorge.garcia@tastyapp.local` | `GANJ870303HDFRZR11` |
| Mónica Torres | `monica.torres@tastyapp.local` | `TOVM910909MDFRGN12` |
| Raúl Martínez | `raul.martinez@tastyapp.local` | `MAPR850707HDFRZL15` |
| Diana Ruiz | `diana.ruiz@tastyapp.local` | `RUFD930303MDFRZS16` |

## Rutas

### Nuevas

```text
GET  /admin/autorizaciones              administrativo
POST /admin/autorizaciones/verificar    administrativo
GET  /encargado/actividades             encargado
POST /encargado/actividades             encargado
POST /encargado/actividades/accidentes  encargado
POST /encargado/actividades/cerrar      encargado
```

### Retiradas

```text
GET  /encargado/autorizaciones              (eliminada)
POST /encargado/autorizaciones/verificar    (eliminada)
```

## Verificación

- `npm test`: **135 pruebas aprobadas, 0 fallidas**. Incluye 21 pruebas nuevas en
  `tests/sprint5-bitacora.test.js` (validadores, fechas, cierre a las 16:00,
  roles, compilación EJS de las vistas nuevas y rutas protegidas por rol).
- Render real de las vistas con `ejs.renderFile`:
  - `views/admin/autorizaciones.ejs` → 10 187 bytes.
  - `views/encargado/actividades.ejs` → 27 506 bytes, con placeholder de foto.
- Migración real contra MySQL:

```text
version antes: 6
ensureSchema: {"version":7,"applied":true,"previous":6} SCHEMA_VERSION: 7
tablas: bitacora_cierres, bitacora_registros
columnas bitacora_registros: id, grupo_id, menor_id, tipo, tipo_actividad,
  descripcion, accion_tomada, evidencia, notificacion_requerida, notificado_a,
  hora_evento, fecha, hora_registro, encargado_user_id, created_at
constraints: bitacora_grupo_fk, bitacora_menor_fk, bitacora_usuario_fk, PRIMARY
```

## Archivos principales

- `lib/sprint5.js`: catálogo de actividades, validadores, estado de la bitácora
  y regla de cierre.
- `controllers/bitacoraController.js`: línea de tiempo, alta de actividades y
  accidentes, cierre de jornada.
- `controllers/autorizacionesController.js`: alcance administrativo, filtro por
  grupo y verificación de tutores.
- `views/encargado/actividades.ejs`, `views/admin/autorizaciones.ejs`,
  `views/partials/avatarMenor.ejs`.
- `database/init_db.sql`, `database/db.js`, `database/rebuild_db.js`,
  `router/routes.js`.
- `tests/sprint5-bitacora.test.js`, `tests/sprint6-eventos.test.js`.

## Notas y pendientes menores

- No se implementó edición ni borrado de registros: es intencional para
  conservar el historial.
- El cierre es manual; no existe un cierre automático a las 16:00.
- El avatar solo usa `menor.foto` si existe; aún no hay carga de fotos desde la
  interfaz, por lo que se muestra el placeholder.
- El área administrativa no consulta la bitácora desde su menú; el módulo se
  mantiene en el apartado del encargado, como pide el Sprint 5.
- Las alertas legales, los horarios de entrada/salida y los dashboards por rol
  corresponden al Sprint 6.

# Sprint 6 — Control de accesos, entregas, actividades asignadas y cuentas

## Alcance implementado

| Historia | Implementación |
| --- | --- |
| Control de entrada | Solo se permite registrar el ingreso de un menor entre las **08:00 y 09:00** (hora del servidor MySQL). Fuera de la ventana, `createIngreso` responde `403`. La hora se obtiene con `TIME_FORMAT(CURTIME(), '%H:%i:%s')`, nunca del navegador. |
| Autorización por defecto | Todos los tutores/padres relacionados con un menor están autorizados a recogerlo. Solo una negación explícita del día (`restricciones_recoleccion`) lo bloquea. Un tutor principal del menor puede negar/restablecer desde su panel; la administración también puede hacerlo. |
| Entrega y reportes tardíos | La salida se registra en `registros_entrega` (una por menor y fecha). Después de las **16:00** la entrega se marca tardía y genera un registro en `reportes_entrega_tardia`. Al **tercer** reporte del menor se activa la alerta legal. |
| Actividades asignadas | La administración carga actividades por grupo (`actividades_asignadas`) solo de lunes a sábado de la semana actual: días posteriores a cualquier hora y el día actual únicamente antes de las 09:00 (hora del servidor); si hoy es domingo no hay fechas válidas. El encargado marca el resultado una sola vez (`actividades_resultados`): una vez registrado cualquier estado (realizada, parcial o no realizada) queda fijo y solo puede añadir incidencias o negaciones (`actividades_incidencias`). El encargado ya no crea actividades libres ni puede asignaturas. |
| Credencial digital del tutor | El panel del tutor muestra “Mi identificación tasty.” con nombre, CURP, correo, teléfono, parentesco, foto/placeholder, menores y un QR generado localmente. El QR contiene una URL con un token opaco firmado HMAC-SHA256 (`lib/qr.js`) vigente solo el día emitido. |
| Validación QR y egresos | `GET /api/validacion/:token` es público, sin sesión y devuelve el estado del tutor para hoy (autorizado/parcial/negado), sus menores y negaciones. La ruta `/recepcion/egresos` (solo administrativo) permite leer/pegar la URL del QR o verificar por CURP; sin credencial digital se indica al recepcionista que debe hacer llamada telefónica para verificar la identidad. Un menor solo puede egresar si tiene `registros_ingreso` con `estado_ingreso='ingresado'` y `fecha=CURDATE()`; si no, la entrega responde 409. Antes de confirmar, `GET /recepcion/egresos/resumen?menor_id=` abre un diálogo nativo con actividades y observaciones, incidencias, comida, accidentes, medicamentos, atenciones, incidentes de salud y conducta **de ese menor únicamente** (mismo `lib/entrega.js` del checklist). El registro de salida reutiliza la lógica de entrega tardía. |
| Garantías adicionales de egreso | Solo egresa un menor con ingreso registrado hoy. El modal de salida avisa si hay medicamentos pendientes de devolución de días anteriores y exige confirmación. La verificación manual pide un código de 4 caracteres mostrado en la credencial del tutor (`lib/qr.js`). Se puede registrar la entrega a un tercero autorizado (nombre, documento y parentesco; columnas nuevas en `registros_entrega`, esquema v9). Las entregas después de las 16:00 requieren motivo obligatorio. |
| Filtro de usuarios | `GET /admin/users?rol=&q=` filtra en servidor por rol (administrativo, encargado, enfermería, tutor) y busca por nombre o correo; el panel de administración ofrece el formulario y un contador anunciado con `aria-live`. |
| Agrupación de menús | El navbar y `/menu` agrupan los accesos en cuatro bloques: Recepción (ingresos y egresos), Administrativo (usuarios, menores, grupos, autorizaciones), Actividades (asignación, bitácora, enfermería, reportes, somatometrías) y Más (comedor, insumos, medicamentos, configuración y credencial del tutor). Solo se muestra cada grupo o tarjeta cuando el rol tiene permiso real en `router/routes.js`; el tutor/padre ve sus enlaces directamente, sin desplegables ni grupos vacíos. |

La dependencia `qrcode` genera el SVG del QR en el servidor, sin servicios externos: los datos del tutor nunca se envían a un tercero.
| Bitácora separada | La bitácora del encargado (accidentes + cierre de jornada) se movió a `/encargado/bitacora`. La creación libre de actividades se eliminó de la bitácora. |
| Cuentas de tutor | Las cuentas de tutor se crean desde la administración con la **CURP** como contraseña inicial. La cuenta se marca con `user.debe_cambiar_password = 1` y, al iniciar sesión, se muestra un aviso en pantalla para cambiarla. |
| Cuentas de tutor en el SEED | `database/seed_demo.js` crea también una cuenta por cada tutor/padre demo con su correo y contraseña inicial igual a su **CURP**, marca `debe_cambiar_password = 1` y vincula `tutores.user_id`. Es idempotente: no resetea contraseñas que el tutor ya haya cambiado. |
| Configuración de cuenta | Nuevo módulo `/configuracion` donde cualquier usuario cambia su propia contraseña. La nueva contraseña no puede ser la CURP, debe tener 8+ caracteres y la confirmación debe coincidir. |
| Registro público deshabilitado | `GET /register` redirige a `/login` y `POST /api/auth/sign-up/*` responde `403`. Las cuentas solo las crea el área administrativa. |
| Imagen de menores | El panel del tutor muestra el avatar de cada menor autorizado; cuando no hay foto, `views/partials/avatarMenor.ejs` muestra un placeholder con silueta. |

## Reglas funcionales

- La ventana de entrada y la hora de corte de entrega usan la hora del servidor de base de datos.
- La autorización de recolección es implícita: solo una fila vigente en `restricciones_recoleccion` (menor, tutor, fecha) la revoca.
- Una entrega tardía genera un reporte por cada ocurrencia; al llegar a 3 se activa la alerta legal.
- El encargado solo ejecuta y reporta actividades asignadas; la administración las crea y elimina.
- El encargado solo puede marcar resultados/incidencias de actividades de su grupo y de la fecha de hoy.
- El tutor principal es el único tutor que puede negar/restablecer la recolección de otro tutor del menor.

## Base de datos (esquema v9)

Se agregaron a `database/init_db.sql` y a la migración `ensureSprint6AccesosSchema()` de `database/db.js`:

- `restricciones_recoleccion`: `menor_id`, `tutor_id`, `denegado_por_tutor_id`, `motivo`, `fecha`, `created_at`. Única por `(menor_id, tutor_id, fecha)`.
- `registros_entrega`: `menor_id`, `tutor_id`, `fecha`, `hora_entrega`, `es_tardia`, `registrado_por`, `created_at`. Única por `(menor_id, fecha)`.
- `reportes_entrega_tardia`: `menor_id`, `tutor_id`, `fecha`, `hora_entrega`, `motivo`, `reportado_por`, `created_at`.
- `actividades_asignadas`: `grupo_id`, `fecha`, `titulo`, `descripcion`, `tipo_actividad`, `creado_por`, `created_at`.
- `actividades_resultados`: `actividad_id` (único), `grupo_id`, `fecha`, `estado` (`realizada`/`parcial`/`no_realizada`), `nota`, `registrado_por`, `hora_registro`, `created_at`.
- `actividades_incidencias`: `actividad_id`, `menor_id` (opcional), `tipo` (`negacion`/`incidencia`), `nota`, `registrado_por`, `created_at`.
- `user.debe_cambiar_password` (`TINYINT(1)`, por defecto `0`).

`SCHEMA_VERSION = 8`. La migración es idempotente y no modifica filas existentes.

## Lógica reutilizable

### `lib/sprint6.js`

Funciones puras, sin acceso a base de datos:

- `validarVentanaEntrada(hora)` → `{ ok, error }`; ventana `08:00 <= hora < 09:00`.
- `esEntregaTardia(hora)`; `evaluarEntrega({ hora, reportesPrevios })` → `{ tardia, generarReporte, conteo, limite, alertaLegal, mensaje }`.
- `evaluarAutorizacionRecoleccion({ relacionado, denegada })` → `{ autorizado, motivo }`.
- `puedeAsignarActividades(rol)` / `puedeReportarActividades(rol)`.
- `validarActividadAsignada`, `validarResultadoActividad`, `validarIncidenciaActividad`.
- `validarCambioPassword({ actual, nueva, confirmacion, curp })`, `esPasswordTemporal(valor)`.
- Catálogos `ESTADOS_ACTIVIDAD`, `TIPOS_INCIDENCIA` y etiquetas/badges.

## Rutas

```text
GET  /configuracion                         cualquier sesión
POST /configuracion/password                cualquier sesión

GET  /admin/autorizaciones                  administrativo
POST /admin/autorizaciones/denegar          administrativo
POST /admin/autorizaciones/restablecer      administrativo
POST /admin/autorizaciones/entrega          administrativo

GET  /admin/actividades                      administrativo
POST /admin/actividades                      administrativo
POST /admin/actividades/:id/eliminar         administrativo

GET  /encargado/actividades                  encargado
POST /encargado/actividades/:id/resultado    encargado
POST /encargado/actividades/:id/incidencia   encargado

GET  /encargado/bitacora                     encargado
POST /encargado/bitacora/accidentes          encargado
POST /encargado/bitacora/cerrar              encargado

GET  /tutor/dashboard                        tutor
POST /tutor/recoleccion/denegar              tutor
POST /tutor/recoleccion/restablecer          tutor

GET  /api/validacion/:token                  público, sin sesión
GET  /recepcion/egresos                      administrativo
POST /recepcion/egresos/verificar            administrativo
GET  /recepcion/egresos/resumen              administrativo
POST /recepcion/egresos/entrega              administrativo
```

### Retiradas

```text
GET  /register                              (redirige a /login)
POST /encargado/actividades                 (creación libre de actividades)
POST /tutor/autorizaciones                  (reemplazada por denegar/restablecer)
```

## Cambios por archivo

- `controllers/ingresosController.js`: ventana de entrada en `createIngreso` y `ventanaEntrada` en `getIngresos`.
- `controllers/autorizacionesController.js`: modelo de autorización por defecto, `denegarAutorizacion`, `restablecerAutorizacion`, `registrarEntrega` (tardías + alerta legal) y resumen ampliado.
- `controllers/tutorController.js`: dashboard con foto/placeholder, restricciones; `denegarRecoleccion` y `restablecerRecoleccion` (solo tutor principal).
- `controllers/actividadesController.js` (nuevo): asignar/listar/eliminar actividades (admin) y marcarlas/incidencias (encargado).
- `controllers/bitacoraController.js`: se retira `crearActividad`; renderiza `encargado/bitacora`.
- `controllers/adminController.js`: marca `debe_cambiar_password` para tutores; resumen del dashboard.
- `controllers/menuController.js`: expone `debeCambiarPassword`.
- `controllers/configuracionController.js` (nuevo): `getConfiguracion` y `cambio` de contraseña con Better Auth.
- `views/encargado/actividades.ejs` (reasignada a actividades), `views/encargado/bitacora.ejs` (nueva), `views/admin/actividades.ejs` (nueva), `views/configuracion/index.ejs` (nueva).
- `views/tutor/dashboard.ejs`, `views/admin/autorizaciones.ejs`, `views/admin/dashboard.ejs`, `views/menu.ejs`, `views/login.ejs`, `views/partials/navbar.ejs`.
- `main.js`: bloquea el registro público. `router/routes.js`: rutas nuevas y retiradas.

## Verificación

- `npm test`: **167 pruebas aprobadas, 0 fallidas** (`tests/sprint6-*.test.js` incluye ventana de entrada, ventana de asignación lunes-sábado antes de las 09:00 para hoy, entrega tardía, autorización por defecto, actividades asignadas, cambio de contraseña y esquema v9).
- Compilación EJS: **29 vistas, 0 errores**.
- `node --check` sin errores en los controladores y `router/routes.js`.

## Accesibilidad

- Etiquetas reales (`for`/`id`), `autocomplete` y regiones `role="status"`/`role="alert"` con `aria-live` en los formularios nuevos.
- `caption` + `scope="col"` en las tablas nuevas y revisadas; `aria-hidden="true"` en iconos decorativos; enlaces con `aria-current` en la navegación activa.

## Notas y pendientes menores

- El cierre de bitácora sigue siendo manual (a las 16:00) y no existe cierre automático.
- La carga de fotos de menores aún no tiene interfaz; se muestra el placeholder.
- Las alertas legales se cuentan por menor y se muestran en el dashboard de administración y en autorizaciones.

---

# Guía de uso y estado del proyecto (consolidada)

Esta sección incorpora la información operativa que antes vivía en `README.md` y el
seguimiento de entregas que antes vivía en `ROADMAP.md`, de modo que este archivo sea
la única fuente documental del repositorio.

## Puesta en marcha

1. Instalar dependencias:

   ```bash
   npm install
   ```

2. Crear `.env` en la raíz:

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

3. Reconstruir la base y cargar datos demo (elimina la base indicada en `DB_NAME`):

   ```bash
   npm run db:rebuild
   ```

4. Arrancar el servidor con recarga automática:

   ```bash
   npm run dev
   ```

   La aplicación queda en `http://localhost:3001` (o el `PORT` configurado).

`database/init_db.sql` es la única fuente de verdad del esquema. Al arrancar,
`ensureSchema()` compara `schema_version`: si la base está al día no vuelve a
consultar `INFORMATION_SCHEMA`.

### Ejecución con Docker

1. Copia `.env.example` a `.env` y cambia las contraseñas y `BETTER_AUTH_SECRET`.
2. Desde la raíz del repositorio ejecuta:

   ```bash
   docker compose up --build
   ```

   La aplicación queda en `http://localhost:3000`. Compose espera a que MySQL
   esté saludable, aplica las migraciones y carga el seed demo antes de iniciar
   la aplicación. Los datos persisten en el volumen `mysql_data`; el SQL inicial
   solo se ejecuta al crear un volumen vacío. Para detener: `docker compose down`.
   **No uses `docker compose down -v` si necesitas conservar los datos.**

El seed contiene usuarios de demostración y contraseñas conocidas (ver abajo);
no publiques el servicio con esas credenciales. El contenedor usa Better Auth
con sesiones y autorización por rol, no JWT. Por tanto, el requisito JWT del PDF
no está cumplido por esta implementación y requiere un cambio funcional aparte.

## Credenciales demo

Contraseña del personal: `TastyApp2026!`.

| Rol | Correo |
| --- | --- |
| administrativo | `admin@tastyapp.local` |
| encargado 1m-1a | `encargado1@tastyapp.local` |
| encargado 1a-2a | `encargado2@tastyapp.local` |
| encargado 2a-3a | `encargado3@tastyapp.local` |
| encargado 3a-4a | `encargado4@tastyapp.local` |
| enfermería | `enfermeria@tastyapp.local` |

Los tutores/padres creados por `database/seed_demo.js` usan su correo y su CURP
(en mayúsculas) como contraseña inicial, con `debe_cambiar_password = 1`.
El aviso para cambiarla aparece en el menú y en `/configuración`.

## Pruebas y scripts

| Comando | Descripción |
| --- | --- |
| `npm test` | Suite `node:test` (167 pruebas de reglas de acceso, sprints 3-6, eventos, fechas de asignación, inmutabilidad del resultado, credencial QR y vistas) |
| `node tests/verify_sprint4.mjs` | Verificación integral contra MySQL y servidor real |
| `npm run db:rebuild` | Reconstruye la base completa y ejecuta el seed |
| `npm run db:seed` | Solo ejecuta el seed demo (idempotente por correo) |
| `npm run dev` | Servidor con nodemon |

## Estado de los sprints 1-6

- **Sprint 1 — Arquitectura y roles.** Sesión con Better Auth, roles
  `administrativo`/`encargado`/`enfermeria`/`tutor`, alta y edición de menores,
  familias y tutores reutilizables, cuenta tutor con contraseña CURP.
- **Sprint 2 — Edades, grupos y bajas.** Cuatro grupos por rango de edad,
  encargado asignado por grupo, cálculo centralizado de edad, regla de egreso
  a los cuatro años, bajas y reinscripciones con historial.
- **Sprint 3 — Operación diaria.** Checklist de ingreso, insumos con alerta de
  existencia baja y medicamentos con devolución al tutor.
- **Sprint 4 — Enfermería y comedor.** Reportes de salud, somatometrías con
  alertas a los 15 y 30 días, comedor con restricciones y dashboards por rol.
- **Sprint 5 — Bitácora del encargado.** Línea de tiempo de actividades y
  accidentes, cierre a las 16:00 e historial de solo lectura.
- **Sprint 6 — Accesos, horarios y cierre integral.** Entrada 08:00-09:00,
  entregas tardías después de las 16:00 con alerta legal al tercer reporte,
  actividades asignadas por la administración, autorización de recolección por
  defecto, cuentas de tutores, cambio de contraseña y registro público cerrado.

## Criterios del Sprint 6 y verificación

**US6.1 — Puertas y sanciones.** `lib/sprint6.js` valida la ventana de entrada
con hora del servidor (`validarVentanaEntrada`) y `evaluarEntrega` genera el
reporte tardío y activa `alertaLegal` al tercer caso. El registro de ingreso
rechaza fueras de ventana con HTTP 403 y las entregas usan `CURTIME()`/CURDATE().

**US6.2 — Dashboards por rol.** Administración: métricas generales, alertas
legales y grupos sin encargado; encargado: su grupo, bitácora y alerta de
insumos en el menú; enfermería: medicamentos del día y somatometrías pendientes.
El menú y el navbar se adaptan a cada rol mediante `requireRole`.

**US6.3 — Pruebas integrales.** `npm test` ejecuta 167 pruebas, incluidos los
casos de bajas, cambios de tutor y rangos de edad. La verificación de esquema
se comprueba arrancando la aplicación: `ensureSchema()` debe informar la
versión 8 sin errores de migración.

**Comprobaciones rápidas de registro cerrado:**

```bash
curl -i http://localhost:3001/register                      # 302 -> /login
curl -i -X POST http://localhost:3001/api/auth/sign-up/email # 403
curl -i http://localhost:3001/configuracion                  # 401 sin sesión
```
