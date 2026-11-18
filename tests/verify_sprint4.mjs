// Verificación manual del Sprint 4 contra un servidor en ejecución.
// Uso:
//   1) npm run dev
//   2) node tests/verify_sprint4.mjs
// No forma parte de `npm test` (no coincide con *.test.*).

import "dotenv/config";
import assert from "node:assert/strict";
import mysql from "mysql2/promise";

const BASE = process.env.BASE_URL || `http://localhost:${process.env.PORT || 3001}`;
const PASSWORD = "TastyApp2026!";

const esperarServidor = async () => {
    for (let intento = 1; intento <= 30; intento += 1) {
        try {
            const respuesta = await fetch(`${BASE}/login`);
            if (respuesta.ok) return;
        } catch {
            // El servidor aún no escucha.
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
    }
    throw new Error(`El servidor no respondió en ${BASE}`);
};

const login = async (email) => {
    const respuesta = await fetch(`${BASE}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: BASE },
        body: JSON.stringify({ email, password: PASSWORD }),
    });
    assert.equal(respuesta.status, 200, `Login falló para ${email}`);
    const cookies = respuesta.headers.getSetCookie?.() ?? [];
    assert.ok(cookies.length, `Sin cookie de sesión para ${email}`);
    return cookies.map((cookie) => cookie.split(";")[0]).join("; ");
};

const pedir = async (cookie, ruta, opciones = {}) => {
    const respuesta = await fetch(`${BASE}${ruta}`, {
        ...opciones,
        headers: { Cookie: cookie, ...(opciones.headers ?? {}) },
        redirect: "manual",
    });
    const texto = await respuesta.text();
    return { status: respuesta.status, texto, json: safeJson(texto) };
};

const safeJson = (texto) => {
    try {
        return JSON.parse(texto);
    } catch {
        return null;
    }
};

const postJson = (cookie, ruta, body) =>
    pedir(cookie, ruta, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });

const pruebas = [];
const probar = async (nombre, fn) => {
    try {
        await fn();
        pruebas.push({ nombre, ok: true });
        console.log(`OK   ${nombre}`);
    } catch (error) {
        pruebas.push({ nombre, ok: false, error: error.message });
        console.log(`FALLÓ ${nombre} :: ${error.message}`);
    }
};

await esperarServidor();
console.log(`Servidor disponible en ${BASE}\n`);

const admin = await login("admin@tastyapp.local");
const enfermeria = await login("enfermeria@tastyapp.local");
const encargado = await login("encargado2@tastyapp.local");

const db = await mysql.createConnection({
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "tastyapp",
});

await probar("admin abre la ficha del menor con el botón de reporte", async () => {
    const r = await pedir(admin, "/admin/menores/1");
    assert.equal(r.status, 200);
    assert.match(r.texto, /Reportar a Enfermería/);
});

await probar("admin reporta síntomas y se crea el reporte pendiente", async () => {
    const r = await postJson(admin, "/reportes-salud", {
        menor_id: 2,
        sintomas: ["tos", "fiebre"],
        descripcion: "Verificación automática del Sprint 4.",
    });
    assert.equal(r.status, 201, r.texto);
    assert.equal(r.json?.success, true);
    const [filas] = await db.query(
        "SELECT estado FROM reportes_salud WHERE id = ?",
        [r.json.id]
    );
    assert.equal(filas[0].estado, "pendiente");
    globalThis.reporteId = r.json.id;
});

await probar("enfermería ve el dashboard y el reporte pendiente", async () => {
    const r = await pedir(enfermeria, "/enfermeria/dashboard");
    assert.equal(r.status, 200);
    assert.match(r.texto, /Dashboard de Enfermería/i);
    const [filas] = await db.query(
        "SELECT COUNT(*) AS total FROM reportes_salud WHERE estado IN ('pendiente','en_atencion')"
    );
    assert.ok(Number(filas[0].total) >= 1);
});

await probar("enfermería toma el reporte", async () => {
    const r = await postJson(enfermeria, `/reportes-salud/${globalThis.reporteId}/atender`, {});
    assert.equal(r.status, 200, r.texto);
    const [filas] = await db.query(
        "SELECT estado FROM reportes_salud WHERE id = ?",
        [globalThis.reporteId]
    );
    assert.equal(filas[0].estado, "en_atencion");
});

await probar("enfermería cierra el reporte con nota", async () => {
    const r = await postJson(enfermeria, `/reportes-salud/${globalThis.reporteId}/cerrar`, {
        nota: "Se revisó al menor y se notificó al tutor.",
    });
    assert.equal(r.status, 200, r.texto);
    const [filas] = await db.query(
        "SELECT estado, nota_atencion, atendido_por FROM reportes_salud WHERE id = ?",
        [globalThis.reporteId]
    );
    assert.equal(filas[0].estado, "atendido");
    assert.match(filas[0].nota_atencion, /Se revisó/);
    assert.ok(filas[0].atendido_por);
});

await probar("enfermería registra somatometría y el contador de días funciona", async () => {
    const r = await postJson(enfermeria, "/somatometrias", {
        menor_id: 2,
        peso_kg: 11.2,
        estatura_cm: 83.4,
        observaciones: "Verificación automática.",
    });
    assert.equal(r.status, 201, r.texto);
    const [filas] = await db.query(
        "SELECT peso_kg, estatura_cm FROM somatometrias WHERE menor_id = 2 AND fecha = CURDATE()"
    );
    assert.equal(filas.length, 1);
    assert.equal(Number(filas[0].peso_kg), 11.2);
    assert.equal(Number(filas[0].estatura_cm), 83.4);

    const pagina = await pedir(enfermeria, "/enfermeria/somatometrias");
    assert.equal(pagina.status, 200);
    assert.match(pagina.texto, /11.2 kg/);
});

await probar("el encargado abre la ficha de un menor de su grupo", async () => {
    const r = await pedir(encargado, "/encargado/menores/2");
    assert.equal(r.status, 200);
    assert.match(r.texto, /Reportar a Enfermería/);
    assert.match(r.texto, /Sofía/);
});

await probar("el encargado no puede abrir un menor de otro grupo", async () => {
    const r = await pedir(encargado, "/encargado/menores/1");
    assert.equal(r.status, 403, r.texto);
});

await probar("el encargado reporta síntomas desde su ficha", async () => {
    const r = await postJson(encargado, "/reportes-salud", {
        menor_id: 3,
        sintomas: ["salpullido"],
        descripcion: "Verificación automática del encargado.",
    });
    assert.equal(r.status, 201, r.texto);
});

await probar("el encargado registra comedor y ve solo su grupo", async () => {
    const r = await postJson(encargado, "/comedor", {
        menor_id: 2,
        comio: "0",
        observacion: "No comió durante la verificación.",
    });
    assert.equal(r.status, 200, r.texto);

    const pagina = await pedir(encargado, "/comedor");
    assert.equal(pagina.status, 200);
    assert.match(pagina.texto, /Sofía/);
    assert.doesNotMatch(pagina.texto, /Mateo/);
    assert.match(pagina.texto, /Restricciones del grupo|Sin frutos secos enteros/);
});

await probar("el administrativo ve el comedor global", async () => {
    const r = await pedir(admin, "/comedor");
    assert.equal(r.status, 200);
    assert.match(r.texto, /Mateo/);
    assert.match(r.texto, /Sofía/);
});

await probar("un encargado no accede al dashboard de enfermería", async () => {
    const r = await pedir(encargado, "/enfermeria/dashboard");
    assert.equal(r.status, 403);
});

await probar("un encargado no puede atender reportes", async () => {
    const r = await postJson(encargado, `/reportes-salud/${globalThis.reporteId}/atender`, {});
    assert.equal(r.status, 403);
});

await db.end();

const fallidas = pruebas.filter((prueba) => !prueba.ok);
console.log(`\n${pruebas.length - fallidas.length}/${pruebas.length} comprobaciones aprobadas.`);
if (fallidas.length) {
    console.error("Fallaron:", fallidas.map((prueba) => prueba.nombre).join(" | "));
    process.exitCode = 1;
}
