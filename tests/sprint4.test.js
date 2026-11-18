import test from "node:test";
import assert from "node:assert/strict";
import {
    SINTOMAS,
    normalizarSintomas,
    etiquetasSintomas,
    validarReporteSalud,
    validarSomatometria,
    validarComedor,
    diasDesde,
    clasificarSomatometria,
    formatearDias,
    formatearPeso,
    formatearEstatura,
    restriccionesDeGrupo,
    puedeReportarSintomas,
    puedeAtenderReportes,
    puedeRegistrarSomatometria,
    puedeRegistrarComedor,
    DIAS_ALERTA_SOMATOMETRIA,
} from "../lib/sprint4.js";

test("el catálogo de síntomas no tiene claves repetidas", () => {
    const claves = SINTOMAS.map((sintoma) => sintoma.clave);
    assert.equal(new Set(claves).size, claves.length);
    assert.ok(claves.includes("fiebre"));
    assert.ok(claves.includes("otro"));
});

test("normalizarSintomas acepta arreglos y cadenas separadas por comas", () => {
    assert.deepEqual(normalizarSintomas(["fiebre", "tos"]), ["fiebre", "tos"]);
    assert.deepEqual(normalizarSintomas("fiebre, tos"), ["fiebre", "tos"]);
    assert.deepEqual(normalizarSintomas("FIEBRE,TOS"), ["fiebre", "tos"]);
});

test("normalizarSintomas descarta valores inválidos y duplicados", () => {
    assert.deepEqual(normalizarSintomas(["fiebre", "fiebre", "inventado", ""]), ["fiebre"]);
    assert.deepEqual(normalizarSintomas(null), []);
    assert.deepEqual(normalizarSintomas(undefined), []);
});

test("etiquetasSintomas devuelve texto legible", () => {
    assert.equal(etiquetasSintomas("fiebre,tos"), "Fiebre, Tos");
    assert.equal(etiquetasSintomas(""), "Sin síntomas registrados");
});

test("validarReporteSalud exige al menos un síntoma", () => {
    const resultado = validarReporteSalud({ sintomas: [], descripcion: "" });
    assert.equal(resultado.ok, false);
    assert.match(resultado.errores.join(" "), /al menos un síntoma/);
});

test("validarReporteSalud exige descripción cuando se marca 'otro'", () => {
    const sinDescripcion = validarReporteSalud({ sintomas: ["otro"] });
    assert.equal(sinDescripcion.ok, false);
    assert.match(sinDescripcion.errores.join(" "), /Otro/);

    const conDescripcion = validarReporteSalud({
        sintomas: ["otro"],
        descripcion: "Dolor en el oído derecho",
    });
    assert.equal(conDescripcion.ok, true);
});

test("validarReporteSalud normaliza y recorta la descripción", () => {
    const resultado = validarReporteSalud({
        sintomas: "fiebre,tos",
        descripcion: "  Fiebre desde la mañana  ",
    });
    assert.equal(resultado.ok, true);
    assert.deepEqual(resultado.datos.sintomas, ["fiebre", "tos"]);
    assert.equal(resultado.datos.descripcion, "Fiebre desde la mañana");
});

test("validarReporteSalud rechaza descripciones mayores a 500 caracteres", () => {
    const resultado = validarReporteSalud({
        sintomas: ["tos"],
        descripcion: "x".repeat(501),
    });
    assert.equal(resultado.ok, false);
    assert.match(resultado.errores.join(" "), /500/);
});

test("validarSomatometria acepta valores dentro del rango y redondea", () => {
    const resultado = validarSomatometria({
        peso_kg: "11.256",
        estatura_cm: "83.44",
        observaciones: "Control",
    });
    assert.equal(resultado.ok, true);
    assert.equal(resultado.datos.pesoKg, 11.26);
    assert.equal(resultado.datos.estaturaCm, 83.4);
});

test("validarSomatometria rechaza peso y estatura fuera de rango", () => {
    const ligero = validarSomatometria({ peso_kg: 0.1, estatura_cm: 10 });
    assert.equal(ligero.ok, false);
    assert.equal(ligero.errores.length, 2);

    const pesado = validarSomatometria({ peso_kg: 90, estatura_cm: 160 });
    assert.equal(pesado.ok, false);
});

test("validarSomatometria rechaza valores vacíos", () => {
    const resultado = validarSomatometria({});
    assert.equal(resultado.ok, false);
    assert.match(resultado.errores.join(" "), /peso/i);
    assert.match(resultado.errores.join(" "), /estatura/i);
});

test("validarComedor interpreta el checkbox y exige observación si no comió", () => {
    assert.equal(validarComedor({ comio: "1" }).ok, true);
    assert.equal(validarComedor({ comio: true }).ok, true);
    assert.equal(validarComedor({ comio: "0", observacion: "No" }).ok, false);
    assert.equal(validarComedor({ comio: "0", observacion: "No quiso comer" }).ok, true);
    assert.equal(validarComedor({ comio: "0", observacion: "No quiso comer" }).datos.comio, false);
});

test("validarComedor rechaza un valor ambiguo", () => {
    const resultado = validarComedor({ comio: "tal vez" });
    assert.equal(resultado.ok, false);
    assert.match(resultado.errores.join(" "), /Indica si/);
});

test("diasDesde calcula días completos con fechas UTC", () => {
    const hoy = new Date("2026-11-18T23:59:00Z");
    assert.equal(diasDesde("2026-11-18", hoy), 0);
    assert.equal(diasDesde("2026-11-17", hoy), 1);
    assert.equal(diasDesde("2026-10-19", hoy), 30);
    assert.equal(diasDesde("2026-11-18 10:00:00", hoy), 0);
});

test("diasDesde rechaza fechas inválidas", () => {
    assert.equal(diasDesde(""), null);
    assert.equal(diasDesde(null), null);
    assert.equal(diasDesde("18/11/2026"), null);
});

test("clasificarSomatometria aplica los umbrales de 15 y 30 días", () => {
    assert.equal(clasificarSomatometria(null), "sin_registro");
    assert.equal(clasificarSomatometria(0), "al_dia");
    assert.equal(clasificarSomatometria(14), "al_dia");
    assert.equal(clasificarSomatometria(15), "proxima");
    assert.equal(clasificarSomatometria(DIAS_ALERTA_SOMATOMETRIA), "proxima");
    assert.equal(clasificarSomatometria(31), "vencida");
});

test("formateadores muestran unidades y textos claros", () => {
    assert.equal(formatearDias(0), "Hoy");
    assert.equal(formatearDias(1), "Hace 1 día");
    assert.equal(formatearDias(30), "Hace 30 días");
    assert.equal(formatearDias(null), "Sin registro");
    assert.equal(formatearPeso(11.2), "11.2 kg");
    assert.equal(formatearEstatura(83.44), "83.4 cm");
    assert.equal(formatearPeso(null), "—");
});

test("restriccionesDeGrupo devuelve copia de las restricciones del grupo", () => {
    const restricciones = restriccionesDeGrupo("1a-2a");
    assert.ok(restricciones.length >= 3);
    assert.ok(restricciones.some((texto) => /frutos secos/i.test(texto)));
    restricciones.push("mutación local");
    assert.notEqual(restriccionesDeGrupo("1a-2a").length, restricciones.length);
    assert.deepEqual(restriccionesDeGrupo("inexistente"), []);
});

test("los permisos del Sprint 4 coinciden con las rutas", () => {
    assert.equal(puedeReportarSintomas("encargado"), true);
    assert.equal(puedeReportarSintomas("administrativo"), true);
    assert.equal(puedeReportarSintomas("enfermeria"), false);
    assert.equal(puedeAtenderReportes("enfermeria"), true);
    assert.equal(puedeAtenderReportes("administrativo"), false);
    assert.equal(puedeRegistrarSomatometria("enfermeria"), true);
    assert.equal(puedeRegistrarSomatometria("encargado"), false);
    assert.equal(puedeRegistrarComedor("encargado"), true);
    assert.equal(puedeRegistrarComedor("enfermeria"), false);
});
