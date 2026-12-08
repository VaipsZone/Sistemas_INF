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
    puedeReportarSintomas,
    puedeAtenderReportes,
    puedeRegistrarSomatometria,
    puedeRegistrarComedor,
    DIAS_ALERTA_SOMATOMETRIA,
} from "../lib/sprint4.js";
import {
    validarRestriccionesAlimentarias,
    MAX_RESTRICCIONES_ALIMENTARIAS,
} from "../lib/restriccionesAlimentarias.js";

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

test("validarReporteSalud acepta observación o accidente sin síntomas con descripción suficiente", () => {
    const resultado = validarReporteSalud({
        sintomas: [],
        descripcion: "Se cayó en el patio y se raspó la rodilla",
    });
    assert.equal(resultado.ok, true);
    assert.equal(resultado.errores.length, 0);
    assert.deepEqual(resultado.datos.sintomas, []);
    assert.equal(resultado.datos.descripcion, "Se cayó en el patio y se raspó la rodilla");
});

test("validarReporteSalud rechaza observación sin síntomas con descripción demasiado corta", () => {
    const resultado = validarReporteSalud({ sintomas: [], descripcion: "abcd" });
    assert.equal(resultado.ok, false);
    assert.match(resultado.errores.join(" "), /al menos un síntoma/);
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

test("validarRestriccionesAlimentarias normaliza espacios y deduplica sin distinguir mayúsculas", () => {
    const resultado = validarRestriccionesAlimentarias([
        "  Frutos   secos ",
        "frutos secos",
        "Lactosa",
    ]);
    assert.equal(resultado.ok, true);
    assert.equal(resultado.errores.length, 0);
    assert.deepEqual(resultado.datos.restricciones, ["Frutos secos", "Lactosa"]);
});

test("validarRestriccionesAlimentarias acepta texto separado por renglones", () => {
    const resultado = validarRestriccionesAlimentarias("Frutos secos\r\n  Lactosa  \n\nfrutos secos");
    assert.equal(resultado.ok, true);
    assert.deepEqual(resultado.datos.restricciones, ["Frutos secos", "Lactosa"]);
});

test("validarRestriccionesAlimentarias acepta una lista vacía", () => {
    for (const valor of [[], "", "   ", null, undefined]) {
        const resultado = validarRestriccionesAlimentarias(valor);
        assert.equal(resultado.ok, true);
        assert.deepEqual(resultado.datos.restricciones, []);
    }
});

test("validarRestriccionesAlimentarias rechaza valores que no son texto", () => {
    const enLista = validarRestriccionesAlimentarias(["Lactosa", 42, {}]);
    assert.equal(enLista.ok, false);
    assert.match(enLista.errores.join(" "), /debe ser texto/);
    assert.deepEqual(enLista.datos.restricciones, ["Lactosa"]);

    const noLista = validarRestriccionesAlimentarias(42);
    assert.equal(noLista.ok, false);
    assert.match(noLista.errores.join(" "), /texto o lista/);
});

test("validarRestriccionesAlimentarias rechaza restricciones demasiado largas", () => {
    const resultado = validarRestriccionesAlimentarias(["Lactosa", "x".repeat(256)]);
    assert.equal(resultado.ok, false);
    assert.match(resultado.errores.join(" "), /255/);
    assert.deepEqual(resultado.datos.restricciones, ["Lactosa"]);
});

test("validarRestriccionesAlimentarias limita la cantidad de entradas", () => {
    assert.equal(MAX_RESTRICCIONES_ALIMENTARIAS, 20);

    const justas = validarRestriccionesAlimentarias(
        Array.from({ length: 20 }, (_, i) => `Restricción ${i + 1}`),
    );
    assert.equal(justas.ok, true);
    assert.equal(justas.datos.restricciones.length, 20);

    const excedidas = validarRestriccionesAlimentarias(
        Array.from({ length: 21 }, (_, i) => `Restricción ${i + 1}`),
    );
    assert.equal(excedidas.ok, false);
    assert.match(excedidas.errores.join(" "), /máximo 20/);
    assert.equal(excedidas.datos.restricciones.length, 20);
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
