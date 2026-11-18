import { test } from "node:test";
import assert from "node:assert/strict";
import {
    ALCANCES,
    alcancePorRol,
    puedeGestionarIngresos,
    puedeGestionarInsumos,
    puedeGestionarMedicamentos,
    filtroMenores,
} from "../lib/acceso.js";

test("administrativo y enfermería ven todos los menores", () => {
    assert.equal(alcancePorRol("administrativo"), ALCANCES.TODOS);
    assert.equal(alcancePorRol("enfermeria"), ALCANCES.TODOS);
});

test("el encargado queda limitado a su grupo", () => {
    assert.equal(alcancePorRol("encargado"), ALCANCES.GRUPO);
});

test("los roles ajenos no tienen alcance", () => {
    assert.equal(alcancePorRol("tutor"), ALCANCES.NINGUNO);
    assert.equal(alcancePorRol(undefined), ALCANCES.NINGUNO);
});

test("los permisos por módulo coinciden con las rutas", () => {
    assert.equal(puedeGestionarIngresos("administrativo"), true);
    assert.equal(puedeGestionarIngresos("encargado"), true);
    assert.equal(puedeGestionarIngresos("enfermeria"), false);
    assert.equal(puedeGestionarInsumos("administrativo"), true);
    assert.equal(puedeGestionarInsumos("encargado"), true);
    assert.equal(puedeGestionarInsumos("enfermeria"), false);
    assert.equal(puedeGestionarMedicamentos("administrativo"), true);
    assert.equal(puedeGestionarMedicamentos("encargado"), true);
    assert.equal(puedeGestionarMedicamentos("enfermeria"), true);
    assert.equal(puedeGestionarMedicamentos("tutor"), false);
});

test("filtroMenores genera SQL y parámetros según el alcance", () => {
    assert.deepEqual(filtroMenores({ alcance: ALCANCES.TODOS }), {
        where: "m.estado = 1",
        params: [],
    });
    assert.deepEqual(filtroMenores({ alcance: ALCANCES.GRUPO, grupoId: 7 }), {
        where: "m.estado = 1 AND m.grupo_id = ?",
        params: [7],
    });
    assert.deepEqual(filtroMenores({ alcance: ALCANCES.GRUPO, grupoId: null }), {
        where: "1 = 0",
        params: [],
    });
    assert.deepEqual(filtroMenores({ alcance: ALCANCES.NINGUNO }), {
        where: "1 = 0",
        params: [],
    });
    assert.equal(filtroMenores({ alcance: ALCANCES.TODOS }, "menor").where, "menor.estado = 1");
});
