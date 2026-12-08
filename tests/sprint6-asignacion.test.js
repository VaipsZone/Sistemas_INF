import test from "node:test";
import assert from "node:assert/strict";
import { finDeSemanaISO, validarFechaAsignacion, resultadoEsDefinitivo } from "../lib/sprint6.js";

test("finDeSemanaISO devuelve el sábado de la semana ISO lunes-domingo", () => {
    assert.equal(finDeSemanaISO("2026-11-23"), "2026-11-28");
    assert.equal(finDeSemanaISO("2026-11-25"), "2026-11-28");
});

test("finDeSemanaISO rechaza domingo y fechas inválidas", () => {
    assert.equal(finDeSemanaISO("2026-11-29"), null);
    assert.equal(finDeSemanaISO("2026-02-30"), null);
    assert.equal(finDeSemanaISO("23/11/2026"), null);
});

test("hoy lunes antes de las 09:00 permite asignar para hoy", () => {
    const resultado = validarFechaAsignacion({
        fecha: "2026-11-23",
        hoy: "2026-11-23",
        hora: "08:59:59",
    });
    assert.equal(resultado.ok, true);
    assert.equal(resultado.error, null);
});

test("hoy lunes a las 09:00 ya no permite asignar para hoy", () => {
    const resultado = validarFechaAsignacion({
        fecha: "2026-11-23",
        hoy: "2026-11-23",
        hora: "09:00:00",
    });
    assert.equal(resultado.ok, false);
    assert.match(resultado.error, /antes de las 09:00/);
});

test("los días posteriores de lunes a sábado se pueden asignar a cualquier hora", () => {
    for (const fecha of ["2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28"]) {
        const resultado = validarFechaAsignacion({
            fecha,
            hoy: "2026-11-23",
            hora: "16:45:00",
        });
        assert.equal(resultado.ok, true, `falló ${fecha}`);
    }
});

test("se rechazan domingo, lunes de la semana siguiente y fechas pasadas", () => {
    const base = { hoy: "2026-11-23", hora: "08:00:00" };
    assert.equal(validarFechaAsignacion({ ...base, fecha: "2026-11-29" }).ok, false);
    assert.equal(validarFechaAsignacion({ ...base, fecha: "2026-11-30" }).ok, false);
    assert.equal(validarFechaAsignacion({ ...base, fecha: "2026-11-22" }).ok, false);
});

test("si hoy es domingo no hay fechas válidas", () => {
    const resultado = validarFechaAsignacion({
        fecha: "2026-11-30",
        hoy: "2026-11-29",
        hora: "08:00:00",
    });
    assert.equal(resultado.ok, false);
    assert.match(resultado.error, /semana actual|lunes a sábado/);
});

test("se rechaza una fecha con formato inválido o un día inexistente", () => {
    assert.equal(validarFechaAsignacion({ fecha: "23-11-2026", hoy: "2026-11-23", hora: "08:00:00" }).ok, false);
    assert.equal(validarFechaAsignacion({ fecha: "2026-02-30", hoy: "2026-11-23", hora: "08:00:00" }).ok, false);
});

test("cualquier resultado registrado es definitivo", () => {
    assert.equal(resultadoEsDefinitivo("realizada"), true);
    assert.equal(resultadoEsDefinitivo("parcial"), true);
    assert.equal(resultadoEsDefinitivo("no_realizada"), true);
    assert.equal(resultadoEsDefinitivo(null), false);
    assert.equal(resultadoEsDefinitivo(""), false);
    assert.equal(resultadoEsDefinitivo("desconocido"), false);
});
