// Reconstruye la base de datos desde cero con el esquema canónico.
// Uso: npm run db:rebuild
// Elimina la base indicada en DB_NAME, aplica init_db.sql y carga el seed demo.

import "dotenv/config";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import mysql from "mysql2/promise";

const __dirname = dirname(fileURLToPath(import.meta.url));
const database = process.env.DB_NAME || "tastyapp";

if (!/^[A-Za-z0-9_]+$/.test(database)) {
    console.error(`Nombre de base inválido: ${database}`);
    process.exit(1);
}

const connection = await mysql.createConnection({
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    multipleStatements: true,
});

try {
    console.log(`Eliminando la base ${database}...`);
    await connection.query(`DROP DATABASE IF EXISTS \`${database}\``);
    await connection.query(
        `CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`
    );
    await connection.changeUser({ database });

    console.log("Aplicando database/init_db.sql...");
    const sql = await readFile(join(__dirname, "init_db.sql"), "utf8");
    await connection.query(sql);
    console.log("Esquema canónico aplicado (versión 4).");
} finally {
    await connection.end();
}

console.log("Cargando datos demo...");
execFileSync(process.execPath, [join(__dirname, "seed_demo.js")], {
    stdio: "inherit",
    env: process.env,
});

console.log("Base reconstruida correctamente.");
