import test from "node:test";
import assert from "node:assert/strict";
import {
    emitirTokenCredencial,
    verificarTokenCredencial,
    rutaValidacion,
    urlValidacion,
} from "../lib/qr.js";

const HOY = "2026-11-26";

test("el token es opaco: no expone tutor ni fecha en claro", () => {
    const token = emitirTokenCredencial(7, HOY);
    assert.equal(token.includes("2026-11-26"), false);
    assert.equal(token.includes('"t"'), false);
    assert.match(token, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
});

test("verifica firma, tutor y día correctos", () => {
    const token = emitirTokenCredencial(7, HOY);
    const resultado = verificarTokenCredencial(token, HOY);
    assert.equal(resultado.ok, true);
    assert.equal(resultado.tutorId, 7);
    assert.equal(resultado.fecha, HOY);
});

test("el token caduca al cambiar de día", () => {
    const token = emitirTokenCredencial(7, HOY);
    const resultado = verificarTokenCredencial(token, "2026-11-27");
    assert.equal(resultado.ok, false);
    assert.match(resultado.error, /venció/);
});

test("rechaza firma manipulada y tokens ajenos", () => {
    const token = emitirTokenCredencial(7, HOY);
    assert.equal(verificarTokenCredencial(`${token.slice(0, -2)}xx`, HOY).ok, false);
    assert.equal(verificarTokenCredencial("abc.def", HOY).ok, false);
    assert.equal(verificarTokenCredencial("", HOY).ok, false);
    assert.equal(verificarTokenCredencial(null, HOY).ok, false);
});

test("la ruta y la URL de validación apuntan a la API nueva", () => {
    const token = emitirTokenCredencial(7, HOY);
    assert.equal(rutaValidacion(token), `/api/validacion/${token}`);
    const url = urlValidacion({ protocol: "https", get: () => "tastyapp.local" }, token);
    assert.equal(url, `https://tastyapp.local/api/validacion/${token}`);
});
