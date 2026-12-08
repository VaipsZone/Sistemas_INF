import 'dotenv/config';
import mysql from 'mysql2/promise';
import { GRUPOS } from '../lib/edad.js';

/** Versión del esquema que espera esta versión del código. */
export const SCHEMA_VERSION = 9;

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'tastyapp',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

// Modo prueba opcional: DB_TEST_NOW (YYYY-MM-DD HH:MM:SS) fija la hora y
// DB_TEST_TZ (offset ±HH:MM, default -09:00) la zona. Sin DB_TEST_NOW no cambia nada.
const dbTestNow = process.env.DB_TEST_NOW?.trim();
const dbTestTz = (process.env.DB_TEST_TZ ?? '-09:00').trim();

if (dbTestNow) {
  const nodeEnv = String(process.env.NODE_ENV ?? '').toLowerCase();
  if (!['development', 'dev', 'test'].includes(nodeEnv)) {
    throw new Error('[db] DB_TEST_NOW solo se permite con NODE_ENV=development/dev/test.');
  }

  const match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(dbTestNow);
  if (!match) {
    throw new Error(`[db] DB_TEST_NOW="${dbTestNow}" invalido: se espera YYYY-MM-DD HH:MM:SS.`);
  }
  const [year, month, day, hour, minute, second] = match.slice(1).map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  utc.setUTCFullYear(year);
  if (utc.getUTCFullYear() !== year || utc.getUTCMonth() !== month - 1 ||
      utc.getUTCDate() !== day || utc.getUTCHours() !== hour ||
      utc.getUTCMinutes() !== minute || utc.getUTCSeconds() !== second) {
    throw new Error(`[db] DB_TEST_NOW="${dbTestNow}" no es una fecha real.`);
  }

  const tzMatch = /^([+-])(\d{2}):(\d{2})$/.exec(dbTestTz);
  if (!tzMatch) {
    throw new Error(`[db] DB_TEST_TZ="${dbTestTz}" invalido: se espera ±HH:MM.`);
  }
  const offsetMinutes = (tzMatch[1] === '-' ? -1 : 1) * (Number(tzMatch[2]) * 60 + Number(tzMatch[3]));
  if (tzMatch[3] > 59 || offsetMinutes > 14 * 60 || offsetMinutes < -(13 * 60 + 59)) {
    throw new Error(`[db] DB_TEST_TZ="${dbTestTz}" fuera de rango MySQL (-13:59..+14:00).`);
  }

  const epochSegundos = Date.UTC(year, month - 1, day, hour, minute, second) / 1000 - offsetMinutes * 60;
  if (!Number.isInteger(epochSegundos) || epochSegundos < 0 || epochSegundos > 4294967295) {
    throw new Error(`[db] DB_TEST_NOW="${dbTestNow}" fuera del rango TIMESTAMP MySQL (0..4294967295).`);
  }

  console.warn(`[db] Modo prueba activo: hora simulada ${dbTestNow} (epoch ${epochSegundos}s) con zona ${dbTestTz}. NO usar en produccion.`);
  pool.on('connection', connection => connection.query(
    'SET SESSION time_zone = ?, timestamp = ?',
    [dbTestTz, epochSegundos],
    error => {
      if (error) {
        console.error('[db] No se pudo aplicar hora de prueba:', error.message);
        connection.destroy();
      }
    }
  ));
}

const hasColumn = async (connection, table, column) => {
  const [rows] = await connection.query(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]
  );
  return rows.length > 0;
};

const hasConstraint = async (connection, table, constraint) => {
  const [rows] = await connection.query(
    `SELECT 1 FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_NAME = ?`,
    [table, constraint]
  );
  return rows.length > 0;
};

const hasIndex = async (connection, table, index) => {
  const [rows] = await connection.query(
    `SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [table, index]
  );
  return rows.length > 0;
};

const tableExists = async (connection, table) => {
  const [rows] = await connection.query(
    `SELECT 1 FROM INFORMATION_SCHEMA.TABLES
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    [table]
  );
  return rows.length > 0;
};

const getRoleConstraints = async (connection) => {
  const [rows] = await connection.query(`
    SELECT tc.CONSTRAINT_NAME
    FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc
    JOIN INFORMATION_SCHEMA.CHECK_CONSTRAINTS cc
      ON cc.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA
      AND cc.CONSTRAINT_NAME = tc.CONSTRAINT_NAME
    WHERE tc.CONSTRAINT_SCHEMA = DATABASE()
      AND tc.TABLE_NAME = 'user'
      AND cc.CHECK_CLAUSE LIKE '%role%'
  `);
  return rows.map((row) => row.CONSTRAINT_NAME);
};

export const ensureSprint1Schema = async () => {
  const connection = await pool.getConnection();
  try {
    await connection.query(`
      CREATE TABLE IF NOT EXISTS familia (
        id INT NOT NULL AUTO_INCREMENT,
        nombre VARCHAR(255) NOT NULL,
        contador_ids INT NOT NULL DEFAULT 0,
        PRIMARY KEY (id),
        UNIQUE KEY familia_nombre_unique (nombre)
      ) ENGINE=InnoDB
    `);

    if (!(await hasColumn(connection, "familia", "contador_ids"))) {
      await connection.query(
        "ALTER TABLE familia ADD COLUMN contador_ids INT NOT NULL DEFAULT 0"
      );
    }
    if (!(await hasIndex(connection, "familia", "familia_nombre_unique"))) {
      await connection.query(
        "ALTER TABLE familia ADD UNIQUE KEY familia_nombre_unique (nombre)"
      );
    }

    for (const constraint of await getRoleConstraints(connection)) {
      await connection.query(`ALTER TABLE user DROP CHECK \`${constraint.replace(/`/g, "``")}\``);
    }
    await connection.query(`
      ALTER TABLE user ADD CONSTRAINT user_role_check
      CHECK (role IN ('administrativo', 'encargado', 'enfermeria', 'tutor', 'client', 'admin', 'adminTasty', 'adminBetterAuth'))
    `).catch((error) => {
      if (error.code !== "ER_DUP_CONSTRAINT_NAME") throw error;
    });

    await connection.query(`
      CREATE TABLE IF NOT EXISTS menor (
        id INT NOT NULL AUTO_INCREMENT,
        nombre VARCHAR(255) NOT NULL,
        apellido_pat VARCHAR(255) NOT NULL,
        apellido_mat VARCHAR(255) NOT NULL,
        curp VARCHAR(18) NOT NULL,
        fecha_nacimiento DATE NOT NULL,
        familia_id INT NOT NULL,
        estado tinyint NOT NULL DEFAULT 1,
        id_gratuito BOOLEAN NOT NULL DEFAULT TRUE,
        PRIMARY KEY (id),
        UNIQUE KEY menor_curp_unique (curp),
        FOREIGN KEY (familia_id) REFERENCES familia(id) ON DELETE CASCADE
      ) ENGINE=InnoDB
    `);

    if (!(await hasColumn(connection, "menor", "id_gratuito"))) {
      await connection.query(
        "ALTER TABLE menor ADD COLUMN id_gratuito BOOLEAN NOT NULL DEFAULT TRUE"
      );
    }
    if (!(await hasIndex(connection, "menor", "menor_curp_unique"))) {
      await connection.query(
        "ALTER TABLE menor ADD UNIQUE KEY menor_curp_unique (curp)"
      );
    }

    await connection.query(`
      CREATE TABLE IF NOT EXISTS tutores (
        id INT NOT NULL AUTO_INCREMENT,
        nombre VARCHAR(255) NOT NULL,
        apellido_pat VARCHAR(255) NOT NULL,
        apellido_mat VARCHAR(255) NOT NULL,
        curp VARCHAR(18) NOT NULL,
        telefono VARCHAR(20) NOT NULL,
        email VARCHAR(255) NOT NULL,
        user_id VARCHAR(36) NULL,
        PRIMARY KEY (id),
        UNIQUE KEY tutor_curp_unique (curp),
        UNIQUE KEY tutor_user_unique (user_id),
        CONSTRAINT tutor_user_fk FOREIGN KEY (user_id) REFERENCES user(id) ON DELETE SET NULL
      ) ENGINE=InnoDB
    `);
    if (!(await hasColumn(connection, "tutores", "user_id"))) {
      await connection.query("ALTER TABLE tutores ADD COLUMN user_id VARCHAR(36) NULL");
    }
    if (!(await hasConstraint(connection, "tutores", "tutor_user_fk"))) {
      await connection.query(
        "ALTER TABLE tutores ADD CONSTRAINT tutor_user_fk FOREIGN KEY (user_id) REFERENCES user(id) ON DELETE SET NULL"
      );
    }
    if (!(await hasIndex(connection, "tutores", "tutor_user_unique"))) {
      await connection.query(
        "ALTER TABLE tutores ADD UNIQUE KEY tutor_user_unique (user_id)"
      );
    }
    if (!(await hasIndex(connection, "tutores", "tutor_curp_unique"))) {
      await connection.query("ALTER TABLE tutores ADD UNIQUE KEY tutor_curp_unique (curp)");
    }
    await connection.query(`
      CREATE TABLE IF NOT EXISTS menor_tutor (
        menor_id INT NOT NULL,
        tutor_id INT NOT NULL,
        tipo_parentesco VARCHAR(30) NOT NULL,
        es_principal TINYINT(1) NOT NULL DEFAULT 0,
        PRIMARY KEY (menor_id, tutor_id),
        FOREIGN KEY (menor_id) REFERENCES menor(id) ON DELETE CASCADE,
        FOREIGN KEY (tutor_id) REFERENCES tutores(id) ON DELETE CASCADE
      ) ENGINE=InnoDB
    `);
    await connection.query(`
      CREATE TABLE IF NOT EXISTS autorizaciones_recoleccion (
        id INT NOT NULL AUTO_INCREMENT,
        menor_id INT NOT NULL,
        tutor_id INT NOT NULL,
        fecha_autorizacion DATE NOT NULL,
        PRIMARY KEY (id),
        UNIQUE KEY autorizacion_menor_fecha_unique (menor_id, fecha_autorizacion),
        FOREIGN KEY (menor_id) REFERENCES menor(id) ON DELETE CASCADE,
        FOREIGN KEY (tutor_id) REFERENCES tutores(id) ON DELETE CASCADE
      ) ENGINE=InnoDB
    `);
    await connection.query(`
      CREATE TABLE IF NOT EXISTS intentos_recoleccion (
        id INT NOT NULL AUTO_INCREMENT,
        menor_id INT NOT NULL,
        tutor_id INT NULL,
        fecha_intento DATE NOT NULL,
        motivo VARCHAR(255) NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        FOREIGN KEY (menor_id) REFERENCES menor(id) ON DELETE CASCADE,
        FOREIGN KEY (tutor_id) REFERENCES tutores(id) ON DELETE SET NULL
      ) ENGINE=InnoDB
    `);
  } finally {
    connection.release();
  }
};

export const ensureSprint2Schema = async () => {
  const connection = await pool.getConnection();
  try {
    const gruposExiste = await tableExists(connection, "grupos");
    const gruposEsNuevo = gruposExiste && (await hasColumn(connection, "grupos", "clave"));

    if (gruposExiste && !gruposEsNuevo) {
      // La tabla grupos del intento anterior nunca fue usada por la aplicación.
      // Se reemplaza por el catálogo simple del Sprint 2.
      await connection.query("SET FOREIGN_KEY_CHECKS = 0");
      try {
        await connection.query("DROP TABLE IF EXISTS menor_grupo");
        await connection.query("DROP TABLE IF EXISTS encargado_grupo");
        await connection.query("DROP TABLE IF EXISTS grupos");
      } finally {
        await connection.query("SET FOREIGN_KEY_CHECKS = 1");
      }
    }

    await connection.query(`
      CREATE TABLE IF NOT EXISTS grupos (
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
      ) ENGINE=InnoDB
    `);

    for (const grupo of GRUPOS) {
      await connection.query(`
        INSERT INTO grupos (clave, nombre, edad_min_meses, edad_max_meses)
        VALUES (?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          nombre = VALUES(nombre),
          edad_min_meses = VALUES(edad_min_meses),
          edad_max_meses = VALUES(edad_max_meses)
      `, [grupo.clave, grupo.nombre, grupo.edadMinMeses, grupo.edadMaxMeses]);
    }

    const menorTieneGrupo = await hasColumn(connection, "menor", "grupo_id");
    if (!menorTieneGrupo) {
      await connection.query("ALTER TABLE menor ADD COLUMN grupo_id INT NULL");

      // Asigna el grupo por edad a los menores que ya existían.
      await connection.query(`
        UPDATE menor m
        JOIN grupos g
          ON TIMESTAMPDIFF(MONTH, m.fecha_nacimiento, CURDATE())
             BETWEEN g.edad_min_meses AND g.edad_max_meses
        SET m.grupo_id = g.id
        WHERE m.grupo_id IS NULL
      `);

      // El Sprint 1 no tenía una acción para inactivar menores: el estado 0
      // solo era el valor por defecto al crear el registro. Se activan una vez.
      await connection.query("UPDATE menor SET estado = 1 WHERE estado = 0");
    }

    if (!(await hasIndex(connection, "menor", "menor_grupo_idx"))) {
      await connection.query("ALTER TABLE menor ADD KEY menor_grupo_idx (grupo_id)");
    }
    if (!(await hasConstraint(connection, "menor", "menor_grupo_fk"))) {
      await connection.query(
        "ALTER TABLE menor ADD CONSTRAINT menor_grupo_fk FOREIGN KEY (grupo_id) REFERENCES grupos(id) ON DELETE SET NULL"
      );
    }

    await connection.query(`
      CREATE TABLE IF NOT EXISTS historial_estatus_menor (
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
      ) ENGINE=InnoDB
    `);
  } finally {
    connection.release();
  }
};

export const ensureSprint3Schema = async () => {
  const connection = await pool.getConnection();
  try {
    // Checklist físico obligatorio antes de marcar el ingreso diario.
    await connection.query(`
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
      ) ENGINE=InnoDB
    `);

    // Inventario personal por menor. La alerta se calcula al comparar
    // cantidad_disponible contra cantidad_minima.
    await connection.query(`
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
      ) ENGINE=InnoDB
    `);

    // Medicamento válido únicamente para la fecha registrada.
    // Los registros de días anteriores son de solo lectura.
    await connection.query(`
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
      ) ENGINE=InnoDB
    `);
  } finally {
    connection.release();
  }
};

export const ensureSprint4Schema = async () => {
  const connection = await pool.getConnection();
  try {
    // US4.1: reportes de síntomas y su flujo de atención.
    await connection.query(`
      CREATE TABLE IF NOT EXISTS reportes_salud (
        id INT NOT NULL AUTO_INCREMENT,
        menor_id INT NOT NULL,
        sintomas VARCHAR(300) NOT NULL,
        descripcion VARCHAR(500) NULL,
        estado ENUM('pendiente', 'en_atencion', 'atendido') NOT NULL DEFAULT 'pendiente',
        reportado_por VARCHAR(36) NULL,
        fecha_reporte DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        atendido_por VARCHAR(36) NULL,
        fecha_atencion DATETIME NULL,
        nota_atencion VARCHAR(500) NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY reporte_menor_idx (menor_id),
        KEY reporte_estado_idx (estado, fecha_reporte),
        FOREIGN KEY (menor_id) REFERENCES menor(id) ON DELETE CASCADE,
        FOREIGN KEY (reportado_por) REFERENCES user(id) ON DELETE SET NULL,
        FOREIGN KEY (atendido_por) REFERENCES user(id) ON DELETE SET NULL
      ) ENGINE=InnoDB
    `);

    // US4.2: somatometría, un registro por menor y día.
    await connection.query(`
      CREATE TABLE IF NOT EXISTS somatometrias (
        id INT NOT NULL AUTO_INCREMENT,
        menor_id INT NOT NULL,
        fecha DATE NOT NULL,
        peso_kg DECIMAL(5,2) NOT NULL,
        estatura_cm DECIMAL(5,1) NOT NULL,
        observaciones VARCHAR(500) NULL,
        registrado_por VARCHAR(36) NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY somatometria_menor_fecha_unique (menor_id, fecha),
        KEY somatometria_menor_idx (menor_id, fecha),
        CONSTRAINT somatometria_valores_check CHECK (peso_kg > 0 AND estatura_cm > 0),
        FOREIGN KEY (menor_id) REFERENCES menor(id) ON DELETE CASCADE,
        FOREIGN KEY (registrado_por) REFERENCES user(id) ON DELETE SET NULL
      ) ENGINE=InnoDB
    `);

    // US4.3: registro diario de comedor.
    await connection.query(`
      CREATE TABLE IF NOT EXISTS comedor_registros (
        id INT NOT NULL AUTO_INCREMENT,
        menor_id INT NOT NULL,
        fecha DATE NOT NULL,
        comio TINYINT(1) NOT NULL,
        observacion VARCHAR(500) NULL,
        registrado_por VARCHAR(36) NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY comedor_menor_fecha_unique (menor_id, fecha),
        KEY comedor_fecha_idx (fecha),
        FOREIGN KEY (menor_id) REFERENCES menor(id) ON DELETE CASCADE,
        FOREIGN KEY (registrado_por) REFERENCES user(id) ON DELETE SET NULL
      ) ENGINE=InnoDB
    `);

    // Las restricciones alimentarias ya no se agrupan por rango de edad:
    // desde la versión 5 se registran por menor en
    // menor_restricciones_alimentarias (ensureSprint5Schema).
  } finally {
    connection.release();
  }
};

/**
 * Sprint 5: restricciones médicas/alimentarias individuales por menor.
 * Idempotente: crea la tabla y completa columnas, índice único y FK si
 * una ejecución anterior quedó a medias. No toca comedor_restricciones.
 */
export const ensureSprint5Schema = async () => {
  const connection = await pool.getConnection();
  try {
    await connection.query(`
      CREATE TABLE IF NOT EXISTS menor_restricciones_alimentarias (
        id INT NOT NULL AUTO_INCREMENT,
        menor_id INT NOT NULL,
        restriccion VARCHAR(255) NOT NULL,
        registrado_por VARCHAR(36) NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY restriccion_menor_texto_unique (menor_id, restriccion),
        KEY restriccion_registrado_por_idx (registrado_por),
        CONSTRAINT restriccion_menor_fk
          FOREIGN KEY (menor_id) REFERENCES menor(id) ON DELETE CASCADE,
        CONSTRAINT restriccion_usuario_fk
          FOREIGN KEY (registrado_por) REFERENCES user(id) ON DELETE SET NULL
      ) ENGINE=InnoDB
    `);

    if (!(await hasColumn(connection, "menor_restricciones_alimentarias", "registrado_por"))) {
      await connection.query(
        "ALTER TABLE menor_restricciones_alimentarias ADD COLUMN registrado_por VARCHAR(36) NULL"
      );
    }
    if (!(await hasColumn(connection, "menor_restricciones_alimentarias", "updated_at"))) {
      await connection.query(
        "ALTER TABLE menor_restricciones_alimentarias ADD COLUMN updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP"
      );
    }
    if (
      !(await hasIndex(
        connection,
        "menor_restricciones_alimentarias",
        "restriccion_menor_texto_unique"
      ))
    ) {
      await connection.query(
        "ALTER TABLE menor_restricciones_alimentarias ADD UNIQUE KEY restriccion_menor_texto_unique (menor_id, restriccion)"
      );
    }
    if (
      !(await hasIndex(
        connection,
        "menor_restricciones_alimentarias",
        "restriccion_registrado_por_idx"
      ))
    ) {
      await connection.query(
        "ALTER TABLE menor_restricciones_alimentarias ADD KEY restriccion_registrado_por_idx (registrado_por)"
      );
    }
    if (!(await hasConstraint(connection, "menor_restricciones_alimentarias", "restriccion_menor_fk"))) {
      await connection.query(
        "ALTER TABLE menor_restricciones_alimentarias ADD CONSTRAINT restriccion_menor_fk FOREIGN KEY (menor_id) REFERENCES menor(id) ON DELETE CASCADE"
      );
    }
    if (!(await hasConstraint(connection, "menor_restricciones_alimentarias", "restriccion_usuario_fk"))) {
      await connection.query(
        "ALTER TABLE menor_restricciones_alimentarias ADD CONSTRAINT restriccion_usuario_fk FOREIGN KEY (registrado_por) REFERENCES user(id) ON DELETE SET NULL"
      );
    }
  } finally {
    connection.release();
  }
};

/**
 * Sprint 6 (schema v6): datos del evento médico en reportes_salud y registro
 * diario de conducta independiente de los incidentes médicos.
 * Idempotente y sin tocar filas existentes: las columnas nuevas son NULL, así
 * que los reportes creados en v5 quedan sin clasificar (no se infiere su tipo).
 */
export const ensureSprint6Schema = async () => {
  const connection = await pool.getConnection();
  try {
    if (!(await hasColumn(connection, "reportes_salud", "tipo_evento"))) {
      await connection.query(
        "ALTER TABLE reportes_salud ADD COLUMN tipo_evento ENUM('accidente_medico', 'observacion_medica') NULL AFTER descripcion"
      );
    }
    if (!(await hasColumn(connection, "reportes_salud", "hora_evento"))) {
      await connection.query(
        "ALTER TABLE reportes_salud ADD COLUMN hora_evento TIME NULL AFTER tipo_evento"
      );
    }
    if (!(await hasColumn(connection, "reportes_salud", "lugar_evento"))) {
      await connection.query(
        "ALTER TABLE reportes_salud ADD COLUMN lugar_evento VARCHAR(150) NULL AFTER hora_evento"
      );
    }
    if (!(await hasColumn(connection, "reportes_salud", "gravedad"))) {
      await connection.query(
        "ALTER TABLE reportes_salud ADD COLUMN gravedad ENUM('leve', 'moderada', 'grave') NULL AFTER lugar_evento"
      );
    }

    // Conducta: un registro individual por evento. No pasa por reportes_salud
    // ni por Enfermería; varios registros pueden existir el mismo día.
    await connection.query(`
      CREATE TABLE IF NOT EXISTS reportes_conducta (
        id INT NOT NULL AUTO_INCREMENT,
        menor_id INT NOT NULL,
        descripcion VARCHAR(500) NOT NULL,
        hora_evento TIME NULL,
        reportado_por VARCHAR(36) NULL,
        fecha_reporte DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY conducta_menor_fecha_idx (menor_id, fecha_reporte),
        KEY conducta_fecha_idx (fecha_reporte),
        CONSTRAINT conducta_menor_fk
          FOREIGN KEY (menor_id) REFERENCES menor(id) ON DELETE CASCADE,
        CONSTRAINT conducta_reporta_fk
          FOREIGN KEY (reportado_por) REFERENCES user(id) ON DELETE SET NULL
      ) ENGINE=InnoDB
    `);
  } finally {
    connection.release();
  }
};

/**
 * Sprint 5 de la planeación (schema v7): bitácora diaria del encargado.
 * Registra actividades y accidentes con fecha/hora del servidor y conserva
 * el cierre del día para impedir modificaciones posteriores.
 * Idempotente: crea tablas, columnas, índices y FKs si faltan.
 */
export const ensureBitacoraSchema = async () => {
  const connection = await pool.getConnection();
  try {
    await connection.query(`
      CREATE TABLE IF NOT EXISTS bitacora_registros (
        id INT NOT NULL AUTO_INCREMENT,
        grupo_id INT NOT NULL,
        menor_id INT NULL,
        tipo ENUM('actividad', 'accidente') NOT NULL,
        tipo_actividad VARCHAR(40) NULL,
        descripcion VARCHAR(500) NOT NULL,
        accion_tomada VARCHAR(500) NULL,
        evidencia VARCHAR(500) NULL,
        notificacion_requerida TINYINT(1) NOT NULL DEFAULT 0,
        notificado_a VARCHAR(150) NULL,
        hora_evento TIME NULL,
        fecha DATE NOT NULL,
        hora_registro TIME NOT NULL,
        encargado_user_id VARCHAR(36) NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY bitacora_grupo_fecha_idx (grupo_id, fecha, hora_registro),
        KEY bitacora_menor_fecha_idx (menor_id, fecha),
        CONSTRAINT bitacora_grupo_fk
          FOREIGN KEY (grupo_id) REFERENCES grupos(id) ON DELETE CASCADE,
        CONSTRAINT bitacora_menor_fk
          FOREIGN KEY (menor_id) REFERENCES menor(id) ON DELETE SET NULL,
        CONSTRAINT bitacora_usuario_fk
          FOREIGN KEY (encargado_user_id) REFERENCES user(id) ON DELETE SET NULL
      ) ENGINE=InnoDB
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS bitacora_cierres (
        id INT NOT NULL AUTO_INCREMENT,
        grupo_id INT NOT NULL,
        fecha DATE NOT NULL,
        cerrada_por VARCHAR(36) NULL,
        hora_cierre TIME NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY bitacora_cierre_grupo_fecha_unique (grupo_id, fecha),
        CONSTRAINT bitacora_cierre_grupo_fk
          FOREIGN KEY (grupo_id) REFERENCES grupos(id) ON DELETE CASCADE,
        CONSTRAINT bitacora_cierre_usuario_fk
          FOREIGN KEY (cerrada_por) REFERENCES user(id) ON DELETE SET NULL
      ) ENGINE=InnoDB
    `);

    if (!(await hasColumn(connection, "bitacora_registros", "notificado_a"))) {
      await connection.query(
        "ALTER TABLE bitacora_registros ADD COLUMN notificado_a VARCHAR(150) NULL AFTER notificacion_requerida"
      );
    }
    if (!(await hasColumn(connection, "bitacora_registros", "encargado_user_id"))) {
      await connection.query(
        "ALTER TABLE bitacora_registros ADD COLUMN encargado_user_id VARCHAR(36) NULL"
      );
    }
    if (!(await hasIndex(connection, "bitacora_registros", "bitacora_grupo_fecha_idx"))) {
      await connection.query(
        "ALTER TABLE bitacora_registros ADD KEY bitacora_grupo_fecha_idx (grupo_id, fecha, hora_registro)"
      );
    }
    if (!(await hasIndex(connection, "bitacora_registros", "bitacora_menor_fecha_idx"))) {
      await connection.query(
        "ALTER TABLE bitacora_registros ADD KEY bitacora_menor_fecha_idx (menor_id, fecha)"
      );
    }
    if (!(await hasConstraint(connection, "bitacora_registros", "bitacora_grupo_fk"))) {
      await connection.query(
        "ALTER TABLE bitacora_registros ADD CONSTRAINT bitacora_grupo_fk FOREIGN KEY (grupo_id) REFERENCES grupos(id) ON DELETE CASCADE"
      );
    }
    if (!(await hasConstraint(connection, "bitacora_registros", "bitacora_menor_fk"))) {
      await connection.query(
        "ALTER TABLE bitacora_registros ADD CONSTRAINT bitacora_menor_fk FOREIGN KEY (menor_id) REFERENCES menor(id) ON DELETE SET NULL"
      );
    }
    if (!(await hasConstraint(connection, "bitacora_registros", "bitacora_usuario_fk"))) {
      await connection.query(
        "ALTER TABLE bitacora_registros ADD CONSTRAINT bitacora_usuario_fk FOREIGN KEY (encargado_user_id) REFERENCES user(id) ON DELETE SET NULL"
      );
    }
    if (!(await hasIndex(connection, "bitacora_cierres", "bitacora_cierre_grupo_fecha_unique"))) {
      await connection.query(
        "ALTER TABLE bitacora_cierres ADD UNIQUE KEY bitacora_cierre_grupo_fecha_unique (grupo_id, fecha)"
      );
    }
    if (!(await hasConstraint(connection, "bitacora_cierres", "bitacora_cierre_grupo_fk"))) {
      await connection.query(
        "ALTER TABLE bitacora_cierres ADD CONSTRAINT bitacora_cierre_grupo_fk FOREIGN KEY (grupo_id) REFERENCES grupos(id) ON DELETE CASCADE"
      );
    }
    if (!(await hasConstraint(connection, "bitacora_cierres", "bitacora_cierre_usuario_fk"))) {
      await connection.query(
        "ALTER TABLE bitacora_cierres ADD CONSTRAINT bitacora_cierre_usuario_fk FOREIGN KEY (cerrada_por) REFERENCES user(id) ON DELETE SET NULL"
      );
    }
  } finally {
    connection.release();
  }
};

/**
 * Sprint 6 de la planeación (schema v8): control de accesos, entregas
 * tardías, autorización por defecto con negación y actividades asignadas
 * por la administración.
 *
 * Idempotente y no destructiva: solo agrega columnas y tablas nuevas. Las
 * tablas existentes conservan sus filas y sus índices.
 */
export const ensureSprint6AccesosSchema = async () => {
  const connection = await pool.getConnection();
  try {
    if (!(await hasColumn(connection, "user", "debe_cambiar_password"))) {
      await connection.query(
        "ALTER TABLE user ADD COLUMN debe_cambiar_password TINYINT(1) NOT NULL DEFAULT 0"
      );
    }
    if (!(await hasColumn(connection, "menor", "foto"))) {
      await connection.query(
        "ALTER TABLE menor ADD COLUMN foto VARCHAR(255) NULL"
      );
    }

    // Negación explícita de recolección. Sin fila vigente, el tutor está
    // autorizado por defecto. La negación la registra un tutor principal o
    // el área administrativa.
    await connection.query(`
      CREATE TABLE IF NOT EXISTS restricciones_recoleccion (
        id INT NOT NULL AUTO_INCREMENT,
        menor_id INT NOT NULL,
        tutor_id INT NOT NULL,
        denegado_por_tutor_id INT NULL,
        motivo VARCHAR(255) NULL,
        fecha DATE NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY restriccion_menor_tutor_fecha_unique (menor_id, tutor_id, fecha),
        KEY restriccion_fecha_idx (fecha),
        CONSTRAINT recoleccion_menor_fk
          FOREIGN KEY (menor_id) REFERENCES menor(id) ON DELETE CASCADE,
        CONSTRAINT restriccion_tutor_fk
          FOREIGN KEY (tutor_id) REFERENCES tutores(id) ON DELETE CASCADE,
        CONSTRAINT restriccion_denegado_por_fk
          FOREIGN KEY (denegado_por_tutor_id) REFERENCES tutores(id) ON DELETE SET NULL
      ) ENGINE=InnoDB
    `);

    // Salida real del menor. Una por menor y día.
    await connection.query(`
      CREATE TABLE IF NOT EXISTS registros_entrega (
        id INT NOT NULL AUTO_INCREMENT,
        menor_id INT NOT NULL,
        tutor_id INT NOT NULL,
        fecha DATE NOT NULL,
        hora_entrega TIME NOT NULL,
        es_tardia TINYINT(1) NOT NULL DEFAULT 0,
        registrado_por VARCHAR(36) NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY entrega_menor_fecha_unique (menor_id, fecha),
        KEY entrega_fecha_idx (fecha),
        CONSTRAINT entrega_menor_fk
          FOREIGN KEY (menor_id) REFERENCES menor(id) ON DELETE CASCADE,
        CONSTRAINT entrega_tutor_fk
          FOREIGN KEY (tutor_id) REFERENCES tutores(id) ON DELETE CASCADE,
        CONSTRAINT entrega_registra_fk
          FOREIGN KEY (registrado_por) REFERENCES user(id) ON DELETE SET NULL
      ) ENGINE=InnoDB
    `);

    // Reporte automático por entrega después de las 16:00. Al tercero se
    // activa la alerta legal calculada en la consulta del dashboard.
    await connection.query(`
      CREATE TABLE IF NOT EXISTS reportes_entrega_tardia (
        id INT NOT NULL AUTO_INCREMENT,
        menor_id INT NOT NULL,
        tutor_id INT NOT NULL,
        fecha DATE NOT NULL,
        hora_entrega TIME NOT NULL,
        motivo VARCHAR(255) NOT NULL,
        reportado_por VARCHAR(36) NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY reporte_tardio_menor_idx (menor_id, fecha),
        KEY reporte_tardio_fecha_idx (fecha),
        CONSTRAINT reporte_tardio_menor_fk
          FOREIGN KEY (menor_id) REFERENCES menor(id) ON DELETE CASCADE,
        CONSTRAINT reporte_tardio_tutor_fk
          FOREIGN KEY (tutor_id) REFERENCES tutores(id) ON DELETE CASCADE,
        CONSTRAINT reporte_tardio_reporta_fk
          FOREIGN KEY (reportado_por) REFERENCES user(id) ON DELETE SET NULL
      ) ENGINE=InnoDB
    `);

    // Actividades que la administración carga cada día para cada grupo.
    await connection.query(`
      CREATE TABLE IF NOT EXISTS actividades_asignadas (
        id INT NOT NULL AUTO_INCREMENT,
        grupo_id INT NOT NULL,
        fecha DATE NOT NULL,
        titulo VARCHAR(150) NOT NULL,
        descripcion VARCHAR(500) NULL,
        tipo_actividad VARCHAR(40) NOT NULL,
        creado_por VARCHAR(36) NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY actividad_grupo_fecha_idx (grupo_id, fecha),
        CONSTRAINT actividad_grupo_fk
          FOREIGN KEY (grupo_id) REFERENCES grupos(id) ON DELETE CASCADE,
        CONSTRAINT actividad_crea_fk
          FOREIGN KEY (creado_por) REFERENCES user(id) ON DELETE SET NULL
      ) ENGINE=InnoDB
    `);

    // El encargado solo marca el resultado de la actividad asignada.
    await connection.query(`
      CREATE TABLE IF NOT EXISTS actividades_resultados (
        id INT NOT NULL AUTO_INCREMENT,
        actividad_id INT NOT NULL,
        grupo_id INT NOT NULL,
        fecha DATE NOT NULL,
        estado ENUM('realizada', 'parcial', 'no_realizada') NOT NULL,
        nota VARCHAR(500) NULL,
        registrado_por VARCHAR(36) NULL,
        hora_registro TIME NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY resultado_actividad_unique (actividad_id),
        KEY resultado_grupo_fecha_idx (grupo_id, fecha),
        CONSTRAINT resultado_actividad_fk
          FOREIGN KEY (actividad_id) REFERENCES actividades_asignadas(id) ON DELETE CASCADE,
        CONSTRAINT resultado_grupo_fk
          FOREIGN KEY (grupo_id) REFERENCES grupos(id) ON DELETE CASCADE,
        CONSTRAINT resultado_registra_fk
          FOREIGN KEY (registrado_por) REFERENCES user(id) ON DELETE SET NULL
      ) ENGINE=InnoDB
    `);

    // Incidencias y negación de los menores durante una actividad.
    await connection.query(`
      CREATE TABLE IF NOT EXISTS actividades_incidencias (
        id INT NOT NULL AUTO_INCREMENT,
        actividad_id INT NOT NULL,
        menor_id INT NULL,
        tipo ENUM('negacion', 'incidencia') NOT NULL,
        nota VARCHAR(500) NOT NULL,
        registrado_por VARCHAR(36) NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY incidencia_actividad_idx (actividad_id),
        KEY incidencia_menor_idx (menor_id),
        CONSTRAINT incidencia_actividad_fk
          FOREIGN KEY (actividad_id) REFERENCES actividades_asignadas(id) ON DELETE CASCADE,
        CONSTRAINT incidencia_menor_fk
          FOREIGN KEY (menor_id) REFERENCES menor(id) ON DELETE SET NULL,
        CONSTRAINT incidencia_registra_fk
          FOREIGN KEY (registrado_por) REFERENCES user(id) ON DELETE SET NULL
      ) ENGINE=InnoDB
    `);
  } finally {
    connection.release();
  }
};

const getSchemaVersion = async () => {  const connection = await pool.getConnection();
  try {
    await connection.query(`
      CREATE TABLE IF NOT EXISTS schema_version (
        id TINYINT NOT NULL,
        version INT NOT NULL,
        applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id)
      ) ENGINE=InnoDB
    `);
    const [rows] = await connection.query(
      "SELECT version FROM schema_version WHERE id = 1"
    );
    return Number(rows[0]?.version ?? 0);
  } finally {
    connection.release();
  }
};

const setSchemaVersion = async (version) => {
  await pool.query(`
    INSERT INTO schema_version (id, version) VALUES (1, ?)
    ON DUPLICATE KEY UPDATE version = VALUES(version)
  `, [version]);
};

/**
 * Esquema v9: entrega a tercera persona, segundo factor de verificación y
 * constancia de medicamentos pendientes aceptados en la salida.
 */
export const ensureEgresosSchema = async () => {
  const connection = await pool.getConnection();
  try {
    for (const constraint of await hasConstraint(connection, "menor_tutor", "menor_tutor_parentesco_check")
      ? ["menor_tutor_parentesco_check"]
      : []) {
      await connection.query(`ALTER TABLE menor_tutor DROP CHECK \`${constraint}\``);
    }
    await connection.query(`
      ALTER TABLE menor_tutor ADD CONSTRAINT menor_tutor_parentesco_check
      CHECK (tipo_parentesco IN ('padre','madre','abuelo','abuela','tio','tia','hermano','hermana','tutor_principal','tutor_adicional','otro'))
    `).catch((error) => {
      if (error.code !== "ER_DUP_CONSTRAINT_NAME") throw error;
    });

    const columnas = [
      ["tercero_nombre", "VARCHAR(150) NULL"],
      ["tercero_documento", "VARCHAR(50) NULL"],
      ["tercero_parentesco", "VARCHAR(50) NULL"],
      ["codigo_verificacion", "VARCHAR(10) NULL"],
      ["medicamentos_pendientes_aceptados", "TINYINT(1) NOT NULL DEFAULT 0"],
    ];
    for (const [columna, definicion] of columnas) {
      if (!(await hasColumn(connection, "registros_entrega", columna))) {
        await connection.query(
          `ALTER TABLE registros_entrega ADD COLUMN ${columna} ${definicion}`
        );
      }
    }
  } finally {
    connection.release();
  }
};

/**
 * Punto de entrada único del arranque.
 * Si la base ya está en SCHEMA_VERSION no consulta INFORMATION_SCHEMA:
 * solo lee una fila. Las migraciones se aplican una única vez.
 */
export const ensureSchema = async () => {
  const version = await getSchemaVersion();
  if (version >= SCHEMA_VERSION) {
    return { version, applied: false };
  }

  if (version < 1) await ensureSprint1Schema();
  if (version < 2) await ensureSprint2Schema();
  if (version < 3) await ensureSprint3Schema();
  if (version < 4) await ensureSprint4Schema();
  if (version < 5) await ensureSprint5Schema();
  if (version < 6) await ensureSprint6Schema();
  if (version < 7) await ensureBitacoraSchema();
  if (version < 8) await ensureSprint6AccesosSchema();
  if (version < 9) await ensureEgresosSchema();

  await setSchemaVersion(SCHEMA_VERSION);
  return { version: SCHEMA_VERSION, applied: true, previous: version };
};

export default {
  pool
};
