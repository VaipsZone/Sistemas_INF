import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import ejs from "ejs";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const vistas = [
    "views/enfermeria/reportes.ejs",
    "views/encargado/menorDetalle.ejs",
];

const leer = (relativa) => readFileSync(path.join(raiz, relativa), "utf8");

for (const vista of vistas) {
    test(`la vista ${vista} compila como plantilla EJS`, () => {
        assert.doesNotThrow(() => ejs.compile(leer(vista), { filename: path.join(raiz, vista) }));
    });
}

test("ambas vistas envían el reporte a /reportes-salud como JSON", () => {
    for (const vista of vistas) {
        const plantilla = leer(vista);
        assert.match(plantilla, /\/reportes-salud/, `${vista} debe apuntar a /reportes-salud`);
        assert.match(plantilla, /'Content-Type':\s*'application\/json'/, `${vista} debe enviar JSON`);
    }
});

test("ambas vistas exigen descripción de al menos 5 caracteres cuando se marca 'otro'", () => {
    for (const vista of vistas) {
        const plantilla = leer(vista);
        assert.match(plantilla, /includes\(['"]otro['"]\)/, `${vista} debe validar el síntoma «Otro»`);
        assert.match(plantilla, /length\s*<\s*5/, `${vista} debe exigir un mínimo de 5 caracteres`);
    }
});

test("la vista de enfermería valida que se elija un menor", () => {
    const plantilla = leer("views/enfermeria/reportes.ejs");
    assert.match(plantilla, /if\s*\(!menorId\)/);
    assert.match(plantilla, /menor_id:/);
});

test("la vista del menor permite observar sin síntomas", () => {
    const plantilla = leer("views/encargado/menorDetalle.ejs");
    assert.match(plantilla, /!sintomas\.length\s*&&\s*descripcion\.length\s*<\s*5/);
    assert.match(plantilla, /menor_id:\s*Number\(/);
});
