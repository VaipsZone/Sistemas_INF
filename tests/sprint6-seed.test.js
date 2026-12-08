// Sprint 6: las cuentas de tutores/padres se crean en el SEED con su CURP
// como contraseña inicial y quedan marcadas para recordar el cambio.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta) => readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");
const seed = leer("database/seed_demo.js");

test("el SEED define un creador de cuentas de tutor", () => {
    assert.match(seed, /const crearCuentaTutor = async \(tutor\) => \{/);
    assert.match(seed, /auth\.api\.signUpEmail\(\{\s*body: \{ name: nombre, email: tutor\.email, password: passwordInicial \}/);
});

test("la contraseña inicial del tutor es su CURP en mayúsculas", () => {
    assert.match(seed, /const passwordInicial = String\(tutor\.curp \|\| ""\)\.trim\(\)\.toUpperCase\(\)/);
    assert.match(seed, /passwordInicial\.length !== 18/);
});

test("las cuentas de tutor quedan marcadas para cambiar la contraseña", () => {
    assert.match(seed, /UPDATE user SET role = 'tutor', debe_cambiar_password = 1 WHERE id = \?/);
});

test("la cuenta se vincula con su fila de tutores y es idempotente", () => {
    assert.match(seed, /UPDATE tutores SET user_id = \? WHERE id = \?/);
    assert.match(seed, /SELECT id FROM user WHERE email = \?/);
    assert.match(seed, /if \(existentes\.length\) \{[\s\S]*UPDATE user SET role = 'tutor'/);
});

test("el SEED asegura las cuentas de todos los tutores y muestra sus credenciales", () => {
    assert.match(seed, /SELECT id, nombre, apellido_pat, curp, email FROM tutores/);
    assert.match(seed, /for \(const tutor of tutores\) \{\s*await crearCuentaTutor\(tutor\);/);
    assert.match(seed, /contraseña inicial = su CURP/i);
});

test("los tutores demo tienen CURP válida de 18 caracteres", () => {
    const curps = [...seed.matchAll(/curp: "([A-Z0-9]{18})"/g)].map((coincidencia) => coincidencia[1]);
    assert.ok(curps.length >= 8, `se esperaban al menos 8 CURP demo, hay ${curps.length}`);
    for (const curp of curps) {
        assert.equal(curp.length, 18);
    }
});
