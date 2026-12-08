// Pruebas del Sprint 5 de la planeación: bitácora diaria del encargado.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import ejs from "ejs";
import {
    HORA_CIERRE,
    TIPOS_ACTIVIDAD,
    estadoBitacora,
    esFechaISO,
    etiquetaTipoActividad,
    mensajeCierre,
    puedeCerrarBitacora,
    puedeConsultarBitacora,
    puedeGestionarBitacora,
    validarAccidente,
    validarActividad,
} from "../lib/sprint5.js";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const leer = (relativa) => readFileSync(path.join(raiz, relativa), "utf8");

test("el catálogo de actividades no tiene claves repetidas y conserva 'otro'", () => {
    const claves = TIPOS_ACTIVIDAD.map((tipo) => tipo.clave);
    assert.equal(new Set(claves).size, claves.length);
    assert.ok(claves.includes("juego_dirigido"));
    assert.ok(claves.includes("otro"));
});

test("solo el encargado gestiona la bitácora; el administrativo puede consultarla", () => {
    assert.equal(puedeGestionarBitacora("encargado"), true);
    assert.equal(puedeGestionarBitacora("administrativo"), false);
    assert.equal(puedeConsultarBitacora("administrativo"), true);
    assert.equal(puedeConsultarBitacora("enfermeria"), false);
});

test("validarActividad acepta una actividad grupal y normaliza sus datos", () => {
    const resultado = validarActividad({
        tipo_actividad: "Juego_Dirigido",
        descripcion: "  Ronda de canciones en el patio  ",
        menor_id: "",
    });
    assert.equal(resultado.ok, true, resultado.errores.join(" "));
    assert.equal(resultado.datos.tipoActividad, "juego_dirigido");
    assert.equal(resultado.datos.descripcion, "Ronda de canciones en el patio");
    assert.equal(resultado.datos.menorId, null);
});

test("validarActividad rechaza tipo inexistente, descripción corta y menor inválido", () => {
    const tipoInvalido = validarActividad({ tipo_actividad: "inventado", descripcion: "Algo válido" });
    assert.equal(tipoInvalido.ok, false);
    assert.match(tipoInvalido.errores.join(" "), /tipo de actividad/);

    const descripcionCorta = validarActividad({ tipo_actividad: "lectura", descripcion: "abc" });
    assert.equal(descripcionCorta.ok, false);
    assert.match(descripcionCorta.errores.join(" "), /mínimo 5 caracteres/);

    const menorInvalido = validarActividad({
        tipo_actividad: "lectura",
        descripcion: "Cuento grupal",
        menor_id: "abc",
    });
    assert.equal(menorInvalido.ok, false);
    assert.match(menorInvalido.errores.join(" "), /menor seleccionado/);
});

test("validarActividad acepta un menor concreto y lo convierte a número", () => {
    const resultado = validarActividad({
        tipo_actividad: "arte",
        descripcion: "Pintura con témperas",
        menor_id: "12",
    });
    assert.equal(resultado.ok, true);
    assert.equal(resultado.datos.menorId, 12);
});

test("validarAccidente acepta el formulario completo", () => {
    const resultado = validarAccidente({
        menor_id: "4",
        descripcion: "Cayó al correr en el patio y se raspó la rodilla",
        accion_tomada: "Se limpió la herida y se avisó a la tutora",
        evidencia: "Raspadura superficial en rodilla derecha",
        notificacion_requerida: true,
        notificado_a: "Madre del menor",
        hora_evento: "10:35",
    });
    assert.equal(resultado.ok, true, resultado.errores.join(" "));
    assert.equal(resultado.datos.menorId, 4);
    assert.equal(resultado.datos.horaEvento, "10:35:00");
    assert.equal(resultado.datos.notificacionRequerida, true);
});

test("validarAccidente exige menor, descripción y acción tomada", () => {
    const resultado = validarAccidente({});
    assert.equal(resultado.ok, false);
    const texto = resultado.errores.join(" ");
    assert.match(texto, /menor afectado/);
    assert.match(texto, /Describe el accidente/);
    assert.match(texto, /acción tomada/);
});

test("validarAccidente rechaza una hora mal formada", () => {
    const resultado = validarAccidente({
        menor_id: "1",
        descripcion: "Tropezó con una silla",
        accion_tomada: "Se revisó y no hubo lesión",
        hora_evento: "25:99",
    });
    assert.equal(resultado.ok, false);
    assert.match(resultado.errores.join(" "), /formato HH:MM/);
});

test("esFechaISO valida fechas reales y rechaza días inexistentes", () => {
    assert.equal(esFechaISO("2026-11-23"), true);
    assert.equal(esFechaISO("2026-02-29"), false);
    assert.equal(esFechaISO("2024-02-29"), true);
    assert.equal(esFechaISO("23-11-2026"), false);
    assert.equal(esFechaISO(""), false);
});

test("estadoBitacora deja abierto hoy y bloquea el pasado, el futuro y los días cerrados", () => {
    const hoy = "2026-11-23";
    assert.deepEqual(estadoBitacora({ fecha: hoy, hoy }), { soloLectura: false, motivo: null });

    const ayer = estadoBitacora({ fecha: "2026-11-22", hoy });
    assert.equal(ayer.soloLectura, true);
    assert.match(ayer.motivo, /días anteriores/);

    const futuro = estadoBitacora({ fecha: "2026-11-24", hoy });
    assert.equal(futuro.soloLectura, true);
    assert.match(futuro.motivo, /fechas futuras/);

    const cerrada = estadoBitacora({ fecha: hoy, hoy, cerrada: true });
    assert.equal(cerrada.soloLectura, true);
    assert.match(cerrada.motivo, /cerrada/);
});

test("puedeCerrarBitacora usa la hora del servidor y exige las 16:00", () => {
    assert.equal(HORA_CIERRE, "16:00:00");
    assert.equal(puedeCerrarBitacora("15:59:59"), false);
    assert.equal(puedeCerrarBitacora("16:00:00"), true);
    assert.equal(puedeCerrarBitacora("16:00"), true);
    assert.equal(puedeCerrarBitacora("18:30:12"), true);
    assert.equal(puedeCerrarBitacora("no-es-hora"), false);
});

test("mensajeCierre informa la hora límite antes de las 16:00", () => {
    assert.match(mensajeCierre("12:00:00"), /16:00/);
    assert.match(mensajeCierre("16:10:00"), /habilitado/);
});

test("etiquetaTipoActividad devuelve una etiqueta legible", () => {
    assert.equal(etiquetaTipoActividad("lectura"), "Lectura y cuentos");
    assert.equal(etiquetaTipoActividad("desconocida"), "Actividad");
});

const vistas = [
    "views/partials/avatarMenor.ejs",
    "views/admin/autorizaciones.ejs",
    "views/encargado/actividades.ejs",
];

for (const vista of vistas) {
    test(`la vista ${vista} compila como plantilla EJS`, () => {
        assert.doesNotThrow(() => ejs.compile(leer(vista), { filename: path.join(raiz, vista) }));
    });
}

test("las autorizaciones se gestionan únicamente desde el módulo administrativo", () => {
    const plantilla = leer("views/admin/autorizaciones.ejs");
    assert.match(plantilla, /\/admin\/autorizaciones\/(verificar|denegar|restablecer|entrega)/);
    assert.match(plantilla, /avatarMenor/);
    assert.doesNotMatch(plantilla, /\/encargado\/autorizaciones/);
});

test("la bitácora del encargado usa la línea de tiempo, el avatar y el cierre a las 16:00", () => {
    const plantilla = leer("views/encargado/bitacora.ejs");
    assert.match(plantilla, /\/encargado\/bitacora\/accidentes/);
    assert.match(plantilla, /\/encargado\/bitacora\/cerrar/);
    assert.match(plantilla, /avatarMenor/);
    assert.match(plantilla, /timeline/);
    assert.match(plantilla, /16:00|mensajeCierre/);
    assert.match(plantilla, /solo lectura/i);
});

test("la vista antigua de autorizaciones del encargado fue retirada", () => {
    assert.equal(
        leer("router/routes.js").includes("/encargado/autorizaciones"),
        false
    );
});

test("el esquema v7 incluye la bitácora y se encadena en ensureSchema", () => {
    const db = leer("database/db.js");
    assert.match(db, /export const ensureBitacoraSchema/);
    assert.match(db, /if \(version < 7\) await ensureBitacoraSchema\(\);/);

    const sql = leer("database/init_db.sql");
    assert.match(sql, /CREATE TABLE IF NOT EXISTS `bitacora_registros`/);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS `bitacora_cierres`/);
    assert.match(sql, /VALUES \(1, [789]\)/);
});

test("las rutas nuevas del módulo están protegidas por rol", () => {
    const rutas = leer("router/routes.js");
    assert.match(rutas, /"\/admin\/autorizaciones", verifySession, requireRole\(\["administrativo"\]\)/);
    assert.match(rutas, /"\/encargado\/actividades", verifySession, requireRole\(\["encargado"\]\)/);
    assert.match(rutas, /"\/encargado\/bitacora", verifySession, requireRole\(\["encargado"\]\)/);
    assert.match(rutas, /"\/encargado\/bitacora\/accidentes", verifySession, requireRole\(\["encargado"\]\)/);
    assert.match(rutas, /"\/encargado\/bitacora\/cerrar", verifySession, requireRole\(\["encargado"\]\)/);
});
