import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import db from "../database/db.js";
import { crearReporte, crearReporteConducta } from "../controllers/reportesController.js";
import {
    normalizarHoraEvento,
    validarEventoMedico,
    validarReporteSalud,
} from "../lib/sprint4.js";
import {
    MAX_DESCRIPCION_CONDUCTA,
    puedeRegistrarConducta,
    validarReporteConducta,
} from "../lib/conducta.js";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const leer = (relativa) => readFileSync(path.join(raiz, relativa), "utf8");

// ---------------------------------------------------------------------------
// Datos del evento médico (reportes_salud)
// ---------------------------------------------------------------------------

test("validarEventoMedico exige tipo accidente_medico u observacion_medica", () => {
    assert.equal(validarEventoMedico({}).ok, false);
    assert.equal(validarEventoMedico({ tipo_evento: "otro" }).ok, false);

    const accidente = validarEventoMedico({ tipo_evento: "accidente_medico" });
    assert.equal(accidente.ok, true);
    assert.equal(accidente.datos.tipoEvento, "accidente_medico");

    const observacion = validarEventoMedico({ tipo_evento: "OBSERVACION_MEDICA" });
    assert.equal(observacion.ok, true);
    assert.equal(observacion.datos.tipoEvento, "observacion_medica");
});

test("validarEventoMedico deja hora, lugar y gravedad como opcionales", () => {
    const resultado = validarEventoMedico({ tipo_evento: "observacion_medica" });
    assert.equal(resultado.ok, true);
    assert.equal(resultado.datos.horaEvento, null);
    assert.equal(resultado.datos.lugarEvento, null);
    assert.equal(resultado.datos.gravedad, null);
});

test("validarEventoMedico acepta HH:MM y normaliza a HH:MM:SS para columna TIME", () => {
    const resultado = validarEventoMedico({ tipo_evento: "accidente_medico", hora_evento: "09:30" });
    assert.equal(resultado.ok, true);
    assert.equal(resultado.datos.horaEvento, "09:30:00");
});

test("normalizarHoraEvento rechaza formatos y horas fuera de rango", () => {
    assert.equal(normalizarHoraEvento(""), null);
    assert.equal(normalizarHoraEvento(undefined), null);
    assert.deepEqual(normalizarHoraEvento("24:00"), { error: true });
    assert.deepEqual(normalizarHoraEvento("9:5"), { error: true });
    assert.deepEqual(normalizarHoraEvento("10:60"), { error: true });
    assert.deepEqual(normalizarHoraEvento("ayer"), { error: true });
    assert.equal(normalizarHoraEvento("23:59"), "23:59:00");
});

test("validarEventoMedico rechaza hora mal formada", () => {
    const resultado = validarEventoMedico({ tipo_evento: "accidente_medico", hora_evento: "25:00" });
    assert.equal(resultado.ok, false);
    assert.match(resultado.errores.join(" "), /HH:MM/);
});

test("validarEventoMedico limita el lugar a 150 caracteres", () => {
    const aceptado = validarEventoMedico({ tipo_evento: "accidente_medico", lugar_evento: "a".repeat(150) });
    assert.equal(aceptado.ok, true);
    const rechazado = validarEventoMedico({ tipo_evento: "accidente_medico", lugar_evento: "a".repeat(151) });
    assert.equal(rechazado.ok, false);
});

test("validarEventoMedico solo acepta gravedades del catálogo", () => {
    for (const gravedad of ["leve", "moderada", "grave"]) {
        assert.equal(validarEventoMedico({ tipo_evento: "accidente_medico", gravedad }).datos.gravedad, gravedad);
    }
    const invalida = validarEventoMedico({ tipo_evento: "accidente_medico", gravedad: "critica" });
    assert.equal(invalida.ok, false);
    assert.equal(invalida.datos.gravedad, null);
});

test("reportes anteriores (v5, sin campos de evento) siguen validando sus síntomas", () => {
    const salud = validarReporteSalud({ sintomas: ["fiebre"], descripcion: "" });
    assert.equal(salud.ok, true);
    assert.deepEqual(salud.datos.sintomas, ["fiebre"]);
});

test("validarReporteSalud sigue limitando la descripción a 500 caracteres", () => {
    assert.equal(validarReporteSalud({ sintomas: ["tos"], descripcion: "x".repeat(500) }).ok, true);
    assert.equal(validarReporteSalud({ sintomas: ["tos"], descripcion: "x".repeat(501) }).ok, false);
});

// ---------------------------------------------------------------------------
// Conducta (reportes_conducta): independiente de los incidentes médicos
// ---------------------------------------------------------------------------

test("puedeRegistrarConducta solo permite a encargado y administrativo", () => {
    assert.equal(puedeRegistrarConducta("encargado"), true);
    assert.equal(puedeRegistrarConducta("administrativo"), true);
    for (const rol of ["enfermeria", "tutor", "client", "admin", "adminTasty", undefined]) {
        assert.equal(puedeRegistrarConducta(rol), false, `${rol} no debe registrar conducta`);
    }
});

test("validarReporteConducta exige descripción no vacía", () => {
    assert.equal(validarReporteConducta({}).ok, false);
    assert.equal(validarReporteConducta({ descripcion: "   " }).ok, false);
});

test("validarReporteConducta respeta el máximo de 500 caracteres", () => {
    assert.equal(MAX_DESCRIPCION_CONDUCTA, 500);
    assert.equal(validarReporteConducta({ descripcion: "c".repeat(500) }).ok, true);
    assert.equal(validarReporteConducta({ descripcion: "c".repeat(501) }).ok, false);
});

test("validarReporteConducta recorta la descripción y la hora es opcional", () => {
    const sinHora = validarReporteConducta({ descripcion: "  Se negó a compartir  " });
    assert.equal(sinHora.ok, true);
    assert.equal(sinHora.datos.descripcion, "Se negó a compartir");
    assert.equal(sinHora.datos.horaEvento, null);

    const conHora = validarReporteConducta({ descripcion: "Empujó a un compañero", hora_evento: "11:15" });
    assert.equal(conHora.ok, true);
    assert.equal(conHora.datos.horaEvento, "11:15:00");
});

test("validarReporteConducta rechaza hora inválida", () => {
    const resultado = validarReporteConducta({ descripcion: "Gritó en el salón", hora_evento: "12:99" });
    assert.equal(resultado.ok, false);
});

test("validarReporteConducta no acepta campos de incidente médico", () => {
    const resultado = validarReporteConducta({
        descripcion: "Gritó en el salón",
        tipo_evento: "accidente_medico",
        sintomas: ["fiebre"],
        gravedad: "grave",
    });
    assert.equal(resultado.ok, true);
    assert.equal(Object.hasOwn(resultado.datos, "tipoEvento"), false);
    assert.equal(Object.hasOwn(resultado.datos, "sintomas"), false);
    assert.equal(Object.hasOwn(resultado.datos, "gravedad"), false);
});

// ---------------------------------------------------------------------------
// Esquema v6 y rutas (comprobación estática: no requiere base de datos)
// ---------------------------------------------------------------------------

test("el esquema apunta a la versión 9 en db.js, init_db.sql y rebuild_db.js", () => {
    assert.match(leer("database/db.js"), /export const SCHEMA_VERSION = 9;/);
    assert.match(leer("database/init_db.sql"), /INSERT IGNORE INTO `schema_version` \(`id`, `version`\) VALUES \(1, 9\);/);
    assert.match(leer("database/rebuild_db.js"), /versión 9/);
});

test("la migración v6 es no destructiva: columnas nullable y tabla nueva", () => {
    const db = leer("database/db.js");
    const inicio = db.indexOf("export const ensureSprint6Schema");
    const fin = db.indexOf("const getSchemaVersion");
    assert.ok(inicio > 0 && fin > inicio, "ensureSprint6Schema debe existir");
    const migracion = db.slice(inicio, fin);
    assert.match(migracion, /tipo_evento ENUM\('accidente_medico', 'observacion_medica'\) NULL/);
    assert.match(migracion, /hora_evento TIME NULL/);
    assert.match(migracion, /lugar_evento VARCHAR\(150\) NULL/);
    assert.match(migracion, /gravedad ENUM\('leve', 'moderada', 'grave'\) NULL/);
    assert.match(migracion, /CREATE TABLE IF NOT EXISTS reportes_conducta/);
    assert.doesNotMatch(migracion, /DROP |TRUNCATE|DELETE FROM|NOT NULL DEFAULT ''/i);
});

test("init_db.sql define reportes_conducta con FK a menor y a user", () => {
    const sql = leer("database/init_db.sql");
    const bloque = /CREATE TABLE IF NOT EXISTS `reportes_conducta`[\s\S]*?\) ENGINE=InnoDB;/.exec(sql);
    assert.ok(bloque, "reportes_conducta debe existir en init_db.sql");
    assert.match(bloque[0], /`descripcion` VARCHAR\(500\) NOT NULL/);
    assert.match(bloque[0], /`fecha_reporte` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP/);
    assert.match(bloque[0], /REFERENCES `menor`\(`id`\)/);
    assert.match(bloque[0], /REFERENCES `user`\(`id`\)/);
});

test("la ruta POST /reportes-conducta exige sesión y rol encargado/administrativo", () => {
    const rutas = leer("router/routes.js");
    assert.match(
        rutas,
        /router\.post\("\/reportes-conducta",\s*verifySession,\s*requireRole\(\["administrativo",\s*"encargado"\]\),\s*crearReporteConducta\)/
    );
});

test("crearReporteConducta valida acceso al menor y usa transacción", () => {
    const controlador = leer("controllers/reportesController.js");
    const bloque = /export const crearReporteConducta[\s\S]*?\r?\n\};\r?\n/.exec(controlador);
    assert.ok(bloque, "crearReporteConducta debe existir");
    assert.match(bloque[0], /obtenerAccesoMenor\(connection, req\.user, menorId\)/);
    assert.match(bloque[0], /beginTransaction\(\)/);
    assert.match(bloque[0], /commit\(\)/);
    assert.doesNotMatch(bloque[0], /fecha_reporte/, "la fecha la asigna la base de datos");
    assert.doesNotMatch(bloque[0], /reportes_salud/, "la conducta no se envía a Enfermería");
});

// ---------------------------------------------------------------------------
// Vistas: campos del evento médico y registro de conducta
// ---------------------------------------------------------------------------

test("el formulario admin de enfermería captura tipo obligatorio y envía los campos del evento", () => {
    const vista = leer("views/enfermeria/reportes.ejs");
    assert.match(vista, /<select[^>]*name="tipo_evento"[^>]*required/);
    assert.match(vista, /name="hora_evento"/);
    assert.match(vista, /name="lugar_evento"/);
    assert.match(vista, /name="gravedad"/);
    assert.match(vista, /tipo_evento: tipoEvento/);
    assert.match(vista, /lugar_evento: lugarEvento/);
});

test("el modal del encargado captura tipo obligatorio y envía los campos del evento", () => {
    const vista = leer("views/encargado/menorDetalle.ejs");
    assert.match(vista, /<select[^>]*name="tipo_evento"[^>]*required/);
    assert.match(vista, /tipo_evento: tipoEvento/);
});

test("el formulario de conducta del encargado no envía campos médicos", () => {
    const vista = leer("views/encargado/menorDetalle.ejs");
    const inicio = vista.indexOf("const conductaForm");
    assert.ok(inicio > 0);
    const bloque = vista.slice(inicio);
    assert.match(bloque, /fetch\('\/reportes-conducta'/);
    assert.doesNotMatch(bloque, /tipo_evento|gravedad|sintomas/);
});

// ---------------------------------------------------------------------------
// Comportamiento de los endpoints con una conexión simulada (sin MySQL)
// ---------------------------------------------------------------------------

const crearRespuesta = () => ({
    statusCode: 200,
    body: null,
    status(codigo) {
        this.statusCode = codigo;
        return this;
    },
    json(cuerpo) {
        this.body = cuerpo;
        return this;
    },
});

const poolSimulado = (conexion) => {
    const pool = {
        llamadas: 0,
        getConnection: async () => {
            pool.llamadas += 1;
            return conexion;
        },
    };
    return pool;
};

const conexionSimulada = ({ menor = { id: 5, estado: 1, grupo_id: 2 }, grupo = { id: 2 } } = {}) => {
    const consultas = [];
    return {
        consultas,
        async beginTransaction() { consultas.push(["BEGIN", []]); },
        async commit() { consultas.push(["COMMIT", []]); },
        async rollback() { consultas.push(["ROLLBACK", []]); },
        release() {},
        async query(sql, params = []) {
            consultas.push([sql, params]);
            if (sql.includes("FROM menor WHERE id")) return [menor ? [menor] : []];
            if (sql.includes("FROM grupos WHERE encargado_user_id")) return [grupo ? [grupo] : []];
            if (sql.includes("INSERT INTO")) return [{ insertId: 77 }];
            return [[]];
        },
    };
};

const conPool = async (pool, fn) => {
    const original = db.pool;
    db.pool = pool;
    try {
        await fn();
    } finally {
        db.pool = original;
    }
};

test("crearReporteConducta responde 403 a enfermería sin tocar la base", async () => {
    const pool = poolSimulado(conexionSimulada());
    await conPool(pool, async () => {
        const res = crearRespuesta();
        await crearReporteConducta({ user: { id: "u-enf", role: "enfermeria" }, body: { menor_id: "5", descripcion: "Gritó" } }, res);
        assert.equal(res.statusCode, 403);
    });
    assert.equal(pool.llamadas, 0);
});

test("crearReporteConducta rechaza descripción vacía o mayor a 500 sin tocar la base", async () => {
    const pool = poolSimulado(conexionSimulada());
    await conPool(pool, async () => {
        const vacia = crearRespuesta();
        await crearReporteConducta({ user: { id: "u-enc", role: "encargado" }, body: { menor_id: "5", descripcion: "   " } }, vacia);
        assert.equal(vacia.statusCode, 400);
        assert.match(vacia.body.error, /Describe/);

        const larga = crearRespuesta();
        await crearReporteConducta({ user: { id: "u-enc", role: "encargado" }, body: { menor_id: "5", descripcion: "c".repeat(501) } }, larga);
        assert.equal(larga.statusCode, 400);
    });
    assert.equal(pool.llamadas, 0);
});

test("crearReporteConducta rechaza un menor_id que no es entero", async () => {
    const pool = poolSimulado(conexionSimulada());
    await conPool(pool, async () => {
        const res = crearRespuesta();
        await crearReporteConducta({ user: { id: "u-enc", role: "encargado" }, body: { menor_id: "abc", descripcion: "Gritó" } }, res);
        assert.equal(res.statusCode, 400);
    });
    assert.equal(pool.llamadas, 0);
});

test("crearReporteConducta guarda en su grupo con hora opcional y sin tocar reportes_salud", async () => {
    const conexion = conexionSimulada();
    const pool = poolSimulado(conexion);
    await conPool(pool, async () => {
        const res = crearRespuesta();
        await crearReporteConducta({
            user: { id: "u-enc", role: "encargado" },
            body: { menor_id: "5", descripcion: "  Empujó a un compañero  ", hora_evento: "11:15" },
        }, res);
        assert.equal(res.statusCode, 201);
        assert.equal(res.body.success, true);
    });
    const insert = conexion.consultas.find(([sql]) => sql.includes("INSERT INTO reportes_conducta"));
    assert.ok(insert, "debe insertar en reportes_conducta");
    assert.deepEqual(insert[1], [5, "Empujó a un compañero", "11:15:00", "u-enc"]);
    assert.equal(conexion.consultas.some(([sql]) => sql.includes("reportes_salud")), false);
    assert.equal(conexion.consultas.at(-1)[0], "COMMIT");
});

test("crearReporteConducta bloquea a un encargado fuera de su grupo", async () => {
    const conexion = conexionSimulada({ menor: { id: 5, estado: 1, grupo_id: 9 }, grupo: { id: 2 } });
    const pool = poolSimulado(conexion);
    await conPool(pool, async () => {
        const res = crearRespuesta();
        await crearReporteConducta({ user: { id: "u-enc", role: "encargado" }, body: { menor_id: "5", descripcion: "Gritó" } }, res);
        assert.equal(res.statusCode, 403);
    });
    assert.equal(conexion.consultas.some(([sql]) => sql.includes("INSERT INTO")), false);
    assert.equal(conexion.consultas.at(-1)[0], "ROLLBACK");
});

test("crearReporteConducta responde 404 si el menor no existe", async () => {
    const pool = poolSimulado(conexionSimulada({ menor: null }));
    await conPool(pool, async () => {
        const res = crearRespuesta();
        await crearReporteConducta({ user: { id: "u-adm", role: "administrativo" }, body: { menor_id: "5", descripcion: "Gritó" } }, res);
        assert.equal(res.statusCode, 404);
    });
});

test("crearReporte exige tipo de evento antes de tocar la base", async () => {
    const pool = poolSimulado(conexionSimulada());
    await conPool(pool, async () => {
        const res = crearRespuesta();
        await crearReporte({
            user: { id: "u-adm", role: "administrativo" },
            body: { menor_id: "5", sintomas: ["golpe"], descripcion: "Se cayó en el patio" },
        }, res);
        assert.equal(res.statusCode, 400);
        assert.match(res.body.error, /accidente médico u observación médica/);
    });
    assert.equal(pool.llamadas, 0);
});

test("crearReporte guarda el evento médico con hora, lugar y gravedad normalizados", async () => {
    const conexion = conexionSimulada();
    const pool = poolSimulado(conexion);
    await conPool(pool, async () => {
        const res = crearRespuesta();
        await crearReporte({
            user: { id: "u-adm", role: "administrativo" },
            body: {
                menor_id: "5",
                descripcion: "Se cayó en el patio",
                tipo_evento: "accidente_medico",
                hora_evento: "09:30",
                lugar_evento: "Patio",
                gravedad: "leve",
            },
        }, res);
        assert.equal(res.statusCode, 201);
    });
    const insert = conexion.consultas.find(([sql]) => sql.includes("INSERT INTO reportes_salud"));
    assert.ok(insert, "debe insertar en reportes_salud");
    assert.deepEqual(insert[1], [5, "", "Se cayó en el patio", "accidente_medico", "09:30:00", "Patio", "leve", "u-adm"]);
});
