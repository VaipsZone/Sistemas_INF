import { test } from "node:test";
import assert from "node:assert/strict";
import {
    ESTADOS_FISICOS,
    ESTADOS_INGRESO,
    TIPOS_INSUMO,
    parseCantidad,
    validarCantidad,
    estaBajoStock,
    estaAgotado,
    resumenStock,
    formatearCantidad,
    validarChecklistIngreso,
    validarInsumo,
    validarConsumo,
    validarMedicamento,
    horaParaMySQL,
    puedeDevolver,
    esRegistroCerrado,
    etiquetaEstadoFisico,
    etiquetaEstadoIngreso,
    etiquetaDevolucion,
} from "../lib/sprint3.js";

test("las cantidades aceptan enteros y decimales no negativos", () => {
    assert.equal(parseCantidad("10"), 10);
    assert.equal(parseCantidad("2.555"), 2.56);
    assert.equal(parseCantidad("0"), 0);
    assert.equal(parseCantidad("-1"), null);
    assert.equal(parseCantidad("texto"), null);
    assert.equal(parseCantidad(""), null);
});

test("validarCantidad respeta la etiqueta y el cero opcional", () => {
    assert.deepEqual(validarCantidad("3", "La existencia"), { valor: 3, error: null });
    assert.equal(validarCantidad("-2", "La existencia").error, "La existencia debe ser un número mayor o igual a 0");
    assert.equal(validarCantidad("0", "El consumo", { permitirCero: false }).error, "El consumo debe ser mayor que 0");
});

test("la alerta de recursos bajos se activa al llegar al mínimo", () => {
    assert.equal(estaBajoStock(3, 3), true);
    assert.equal(estaBajoStock(2, 3), true);
    assert.equal(estaBajoStock(4, 3), false);
    assert.equal(estaBajoStock("0", "5"), true);
    assert.equal(estaBajoStock("texto", 3), false);
});

test("estaAgotado detecta existencias en cero o negativas", () => {
    assert.equal(estaAgotado(0), true);
    assert.equal(estaAgotado("-1"), true);
    assert.equal(estaAgotado(1), false);
    assert.equal(estaAgotado("texto"), false);
});

test("resumenStock cuenta totales, bajos y agotados", () => {
    const resumen = resumenStock([
        { cantidad_disponible: 10, cantidad_minima: 3 },
        { cantidad_disponible: 3, cantidad_minima: 3 },
        { cantidad_disponible: 0, cantidad_minima: 2 },
    ]);
    assert.deepEqual(resumen, { total: 3, bajos: 2, agotados: 1 });
    assert.deepEqual(resumenStock([]), { total: 0, bajos: 0, agotados: 0 });
});

test("formatearCantidad evita decimales innecesarios", () => {
    assert.equal(formatearCantidad(10), "10");
    assert.equal(formatearCantidad("2.50"), "2.5");
    assert.equal(formatearCantidad(null), "—");
});

test("el checklist de ingreso exige confirmación física", () => {
    const resultado = validarChecklistIngreso({
        estado_fisico: ESTADOS_FISICOS.SIN_NOVEDAD,
        estado_ingreso: ESTADOS_INGRESO.INGRESADO,
    });
    assert.equal(resultado.ok, false);
    assert.ok(resultado.errores.some((error) => error.includes("checklist físic")));
});

test("un ingreso sin novedad con checklist es válido", () => {
    const resultado = validarChecklistIngreso({
        estado_fisico: ESTADOS_FISICOS.SIN_NOVEDAD,
        estado_ingreso: ESTADOS_INGRESO.INGRESADO,
        observaciones: "  Sin novedad  ",
        checklist_fisico: "on",
    });
    assert.equal(resultado.ok, true);
    assert.deepEqual(resultado.datos, {
        estadoFisico: "sin_novedad",
        golpesRaspaduras: null,
        observaciones: "Sin novedad",
        estadoIngreso: "ingresado",
        checklistFisico: true,
    });
});

test("cuando hay golpes se exige una descripción", () => {
    const resultado = validarChecklistIngreso({
        estado_fisico: ESTADOS_FISICOS.CON_GOLPES,
        estado_ingreso: ESTADOS_INGRESO.INGRESADO,
        checklist_fisico: "1",
    });
    assert.equal(resultado.ok, false);
    assert.ok(resultado.errores.some((error) => error.includes("golpes o raspaduras")));
});

test("un ingreso no autorizado exige observaciones", () => {
    const resultado = validarChecklistIngreso({
        estado_fisico: ESTADOS_FISICOS.SIN_NOVEDAD,
        estado_ingreso: ESTADOS_INGRESO.NO_INGRESADO,
        checklist_fisico: "true",
    });
    assert.equal(resultado.ok, false);
    assert.ok(resultado.errores.some((error) => error.includes("no se autorizó")));
});

test("el checklist rechaza estados físicos y resultados desconocidos", () => {
    const resultado = validarChecklistIngreso({
        estado_fisico: "otro",
        estado_ingreso: "otro",
        checklist_fisico: "si",
    });
    assert.equal(resultado.ok, false);
    assert.equal(resultado.errores.length, 2);
});

test("validarInsumo normaliza cantidades y exige un tipo", () => {
    const valido = validarInsumo({
        tipo: " Pañales ",
        cantidad_disponible: "10",
        cantidad_minima: "3",
        consumo_diario: "2",
    });
    assert.equal(valido.ok, true);
    assert.deepEqual(valido.datos, {
        tipo: "Pañales",
        cantidadDisponible: 10,
        cantidadMinima: 3,
        consumoDiario: 2,
    });

    const invalido = validarInsumo({ tipo: "x", cantidad_disponible: "-1", cantidad_minima: "3", consumo_diario: "2" });
    assert.equal(invalido.ok, false);
    assert.ok(invalido.errores.length >= 2);
});

test("el consumo no puede superar la existencia ni ser cero", () => {
    assert.equal(validarConsumo(5, 3).ok, true);
    assert.equal(validarConsumo(5, 3).cantidad, 3);
    assert.equal(validarConsumo(5, 6).ok, false);
    assert.match(validarConsumo(5, 6).error, /No hay suficiente existencia/);
    assert.equal(validarConsumo(5, 0).ok, false);
    assert.equal(validarConsumo(5, "").ok, false);
});

test("validarMedicamento exige nombre, dosis y horario HH:MM", () => {
    const valido = validarMedicamento({ medicamento: " Paracetamol ", dosis: "5 ml", horario: "08:30" });
    assert.equal(valido.ok, true);
    assert.deepEqual(valido.datos, { medicamento: "Paracetamol", dosis: "5 ml", horario: "08:30" });

    assert.equal(validarMedicamento({ medicamento: "A", dosis: "", horario: "25:00" }).ok, false);
    assert.equal(validarMedicamento({ medicamento: "Ibuprofeno", dosis: "2 ml", horario: "8:30" }).ok, false);
});

test("horaParaMySQL agrega los segundos", () => {
    assert.equal(horaParaMySQL("08:30"), "08:30:00");
});

test("solo se puede devolver un medicamento del mismo día y pendiente", () => {
    const hoy = "2026-11-09";
    assert.equal(puedeDevolver("2026-11-09", 0, hoy), true);
    assert.equal(puedeDevolver("2026-11-08", 0, hoy), false);
    assert.equal(puedeDevolver("2026-11-09", 1, hoy), false);
    assert.equal(puedeDevolver("fecha-invalida", 0, hoy), false);
});

test("los registros anteriores al día actual se consideran cerrados", () => {
    assert.equal(esRegistroCerrado("2026-11-08", "2026-11-09"), true);
    assert.equal(esRegistroCerrado("2026-11-09", "2026-11-09"), false);
    assert.equal(esRegistroCerrado("texto", "2026-11-09"), true);
});

test("las etiquetas del Sprint 3 son legibles", () => {
    assert.equal(etiquetaEstadoFisico("sin_novedad"), "Sin golpes ni raspaduras");
    assert.equal(etiquetaEstadoFisico("otro"), "Sin registrar");
    assert.equal(etiquetaEstadoIngreso("ingresado"), "Ingresado");
    assert.equal(etiquetaEstadoIngreso("otro"), "Pendiente");
    assert.equal(etiquetaDevolucion(1), "Devuelto al tutor");
    assert.equal(etiquetaDevolucion(0), "Pendiente de devolución");
    assert.ok(TIPOS_INSUMO.includes("Pañales"));
    assert.ok(TIPOS_INSUMO.includes("Leche"));
});
