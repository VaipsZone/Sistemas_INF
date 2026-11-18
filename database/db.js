import 'dotenv/config';
import mysql from 'mysql2/promise';
import { GRUPOS } from '../lib/edad.js';
import { RESTRICCIONES_COMEDOR } from '../lib/sprint4.js';

/** Versión del esquema que espera esta versión del código. */
export const SCHEMA_VERSION = 4;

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

    // US4.3: restricciones precargadas por rango de edad.
    await connection.query(`
      CREATE TABLE IF NOT EXISTS comedor_restricciones (
        id INT NOT NULL AUTO_INCREMENT,
        grupo_id INT NOT NULL,
        restriccion VARCHAR(255) NOT NULL,
        orden TINYINT NOT NULL DEFAULT 1,
        PRIMARY KEY (id),
        UNIQUE KEY restriccion_grupo_texto_unique (grupo_id, restriccion),
        FOREIGN KEY (grupo_id) REFERENCES grupos(id) ON DELETE CASCADE
      ) ENGINE=InnoDB
    `);

    for (const [clave, restricciones] of Object.entries(RESTRICCIONES_COMEDOR)) {
      for (const [indice, restriccion] of restricciones.entries()) {
        await connection.query(`
          INSERT INTO comedor_restricciones (grupo_id, restriccion, orden)
          SELECT g.id, ?, ? FROM grupos g WHERE g.clave = ?
          ON DUPLICATE KEY UPDATE orden = VALUES(orden)
        `, [restriccion, indice + 1, clave]);
      }
    }
  } finally {
    connection.release();
  }
};

const getSchemaVersion = async () => {
  const connection = await pool.getConnection();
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

  await setSchemaVersion(SCHEMA_VERSION);
  return { version: SCHEMA_VERSION, applied: true, previous: version };
};

export default {
  pool
};
