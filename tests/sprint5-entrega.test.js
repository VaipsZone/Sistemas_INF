// Pruebas focales del resumen diario para la entrega del menor (lib/entrega.js).
import test from "node:test";
import assert from "node:assert/strict";
import {
    resumenDiarioVacio,
    construirResumenDiario,
    obtenerResumenDiario,
} from "../lib/entrega.js";

const medicamento = (datos = {}) => ({
    id: 1,
    menor_id: 1,
    medicamento: "Paracetamol",
    dosis: "5 ml",
    horario: "08:30",
    devuelto: 0,
    registrado_por_nombre: "Enf. Rojas",
    ...datos,
});

const atencion = (datos = {}) => ({
    id: 10,
    menor_id: 1,
    sintomasTexto: "Fiebre, Tos",
    descripcion: "Control de fiebre",
    nota_atencion: "Se administró antipirético",
    hora_atencion: "09:15",
    atendido_por_nombre: "Enf. Rojas",
    ...datos,
});

test("resumenDiarioVacio devuelve la estructura esperada y copias independientes", () => {
    const primero = resumenDiarioVacio();
    const segundo = resumenDiarioVacio();

    assert.deepEqual(primero, {
        medicamentos: [],
        comidas: [],
        atenciones: [],
        incidentes: [],
        conductas: [],
        totalMedicamentos: 0,
        totalComidas: 0,
        totalAtenciones: 0,
        totalIncidentes: 0,
        totalConductas: 0,
    });
    assert.notEqual(primero, segundo);
    assert.notEqual(primero.medicamentos, segundo.medicamentos);
    assert.notEqual(primero.atenciones, segundo.atenciones);
});

test("construirResumenDiario sin datos devuelve un Map vacío", () => {
    const resumenes = construirResumenDiario();
    assert.ok(resumenes instanceof Map);
    assert.equal(resumenes.size, 0);
});

test("agrupa medicamentos y atenciones por menor", () => {
    const resumenes = construirResumenDiario(
        [
            medicamento({ id: 1, menor_id: 1, medicamento: "Paracetamol" }),
            medicamento({ id: 2, menor_id: 2, medicamento: "Ibuprofeno" }),
            medicamento({ id: 3, menor_id: 1, medicamento: "Amoxicilina" }),
        ],
        [
            atencion({ id: 10, menor_id: 2 }),
            atencion({ id: 11, menor_id: 1 }),
            atencion({ id: 12, menor_id: 1 }),
        ]
    );

    assert.equal(resumenes.size, 2);

    const menor1 = obtenerResumenDiario(resumenes, 1);
    assert.deepEqual(menor1.medicamentos.map((m) => m.medicamento), ["Paracetamol", "Amoxicilina"]);
    assert.deepEqual(menor1.atenciones.map((a) => a.id), [11, 12]);
    assert.equal(menor1.totalMedicamentos, 2);
    assert.equal(menor1.totalAtenciones, 2);

    const menor2 = obtenerResumenDiario(resumenes, 2);
    assert.deepEqual(menor2.medicamentos.map((m) => m.medicamento), ["Ibuprofeno"]);
    assert.deepEqual(menor2.atenciones.map((a) => a.id), [10]);
    assert.equal(menor2.totalMedicamentos, 1);
    assert.equal(menor2.totalAtenciones, 1);
});

test("un menor con solo atenciones o solo medicamentos conserva totales en cero", () => {
    const resumenes = construirResumenDiario(
        [medicamento({ menor_id: 7 })],
        [atencion({ id: 99, menor_id: 8 })]
    );

    const soloMedicamentos = obtenerResumenDiario(resumenes, 7);
    assert.equal(soloMedicamentos.totalMedicamentos, 1);
    assert.equal(soloMedicamentos.totalAtenciones, 0);
    assert.deepEqual(soloMedicamentos.atenciones, []);

    const soloAtenciones = obtenerResumenDiario(resumenes, 8);
    assert.equal(soloAtenciones.totalMedicamentos, 0);
    assert.equal(soloAtenciones.totalAtenciones, 1);
    assert.deepEqual(soloAtenciones.medicamentos, []);
});

test("mapea los campos de medicamento y conserva el horario HH:MM", () => {
    const resumenes = construirResumenDiario([medicamento({ id: 5, horario: "23:59" })], []);
    const [item] = obtenerResumenDiario(resumenes, 1).medicamentos;

    assert.deepEqual(item, {
        id: 5,
        medicamento: "Paracetamol",
        dosis: "5 ml",
        horario: "23:59",
        devuelto: false,
        registradoPor: "Enf. Rojas",
    });
});

test("horario y registradoPor caen a null cuando faltan", () => {
    const resumenes = construirResumenDiario(
        [{ id: 6, menor_id: 1, medicamento: "Suero", dosis: "100 ml" }],
        []
    );
    const [item] = obtenerResumenDiario(resumenes, 1).medicamentos;

    assert.equal(item.horario, null);
    assert.equal(item.registradoPor, null);
    assert.equal(item.devuelto, false);
});

test("devuelto se normaliza a booleano desde 0/1 numérico o texto", () => {
    const resumenes = construirResumenDiario(
        [
            medicamento({ id: 1, devuelto: 1 }),
            medicamento({ id: 2, devuelto: "1" }),
            medicamento({ id: 3, devuelto: 0 }),
            medicamento({ id: 4, devuelto: "0" }),
            medicamento({ id: 5, devuelto: null }),
            medicamento({ id: 6, devuelto: undefined }),
            medicamento({ id: 7, devuelto: 2 }),
        ],
        []
    );
    const devueltos = obtenerResumenDiario(resumenes, 1).medicamentos.map((m) => m.devuelto);

    assert.deepEqual(devueltos, [true, true, false, false, false, false, false]);
    for (const valor of devueltos) {
        assert.equal(typeof valor, "boolean");
    }
});

test("mapea los campos y etiquetas de atención", () => {
    const resumenes = construirResumenDiario([], [atencion()]);
    const [item] = obtenerResumenDiario(resumenes, 1).atenciones;

    assert.deepEqual(item, {
        id: 10,
        sintomasTexto: "Fiebre, Tos",
        descripcion: "Control de fiebre",
        nota: "Se administró antipirético",
        hora: "09:15",
        atendidoPor: "Enf. Rojas",
    });
});

test("la etiqueta de síntomas respeta la precedencia sintomasTexto > sintomas_texto > sintomas", () => {
    const resumenes = construirResumenDiario(
        [],
        [
            atencion({ id: 1, sintomasTexto: "Prioritario", sintomas_texto: "Segundo", sintomas: "fiebre" }),
            atencion({ id: 2, sintomasTexto: undefined, sintomas_texto: "Segundo", sintomas: "fiebre" }),
            atencion({ id: 3, sintomasTexto: undefined, sintomas_texto: undefined, sintomas: "fiebre" }),
            atencion({ id: 4, sintomasTexto: undefined, sintomas_texto: undefined, sintomas: undefined }),
        ]
    );

    assert.deepEqual(
        obtenerResumenDiario(resumenes, 1).atenciones.map((a) => a.sintomasTexto),
        ["Prioritario", "Segundo", "fiebre", "Sin síntomas registrados"]
    );
});

test("los campos opcionales de atención caen a null", () => {
    const resumenes = construirResumenDiario(
        [],
        [{ id: 20, menor_id: 3 }]
    );
    const [item] = obtenerResumenDiario(resumenes, 3).atenciones;

    assert.equal(item.descripcion, null);
    assert.equal(item.nota, null);
    assert.equal(item.hora, null);
    assert.equal(item.atendidoPor, null);
    assert.equal(item.sintomasTexto, "Sin síntomas registrados");
});

test("totales coinciden con la cantidad real de cada arreglo", () => {
    const medicamentos = Array.from({ length: 4 }, (_, indice) =>
        medicamento({ id: indice + 1, menor_id: 1 })
    );
    const atenciones = Array.from({ length: 3 }, (_, indice) =>
        atencion({ id: indice + 1, menor_id: 1 })
    );

    const resumen = obtenerResumenDiario(construirResumenDiario(medicamentos, atenciones), 1);

    assert.equal(resumen.medicamentos.length, 4);
    assert.equal(resumen.atenciones.length, 3);
    assert.equal(resumen.totalMedicamentos, resumen.medicamentos.length);
    assert.equal(resumen.totalAtenciones, resumen.atenciones.length);
});

test("obtenerResumenDiario devuelve un resumen vacío si el menor no existe", () => {
    const resumenes = construirResumenDiario([medicamento({ menor_id: 1 })], []);

    const ausente = obtenerResumenDiario(resumenes, 404);
    assert.deepEqual(ausente, resumenDiarioVacio());

    // No debe insertar entradas fantasma en el Map.
    assert.equal(resumenes.size, 1);
    // Cada llamada entrega un objeto nuevo y no compartido.
    assert.notEqual(obtenerResumenDiario(resumenes, 404), obtenerResumenDiario(resumenes, 404));
});

test("obtenerResumenDiario acepta ids numéricos o en texto pero no mezcla menores distintos", () => {
    const resumenes = construirResumenDiario(
        [
            medicamento({ id: 1, menor_id: 1 }),
            medicamento({ id: 2, menor_id: "1" }),
            medicamento({ id: 3, menor_id: 11 }),
            medicamento({ id: 4, menor_id: "11" }),
        ],
        []
    );

    // "1" y 1 son el mismo menor.
    assert.equal(resumenes.size, 2);
    assert.equal(obtenerResumenDiario(resumenes, "1").totalMedicamentos, 2);
    assert.equal(obtenerResumenDiario(resumenes, 11).totalMedicamentos, 2);

    // El id 1 no arrastra los registros del 11 ni viceversa.
    assert.deepEqual(
        obtenerResumenDiario(resumenes, 1).medicamentos.map((m) => m.id),
        [1, 2]
    );
    assert.deepEqual(
        obtenerResumenDiario(resumenes, 11).medicamentos.map((m) => m.id),
        [3, 4]
    );
});

test("el resumen de un menor no se contamina con atenciones de otro", () => {
    const resumenes = construirResumenDiario(
        [medicamento({ id: 1, menor_id: 2 })],
        [atencion({ id: 50, menor_id: 3 })]
    );

    const menor2 = obtenerResumenDiario(resumenes, 2);
    const menor3 = obtenerResumenDiario(resumenes, 3);

    assert.deepEqual(menor2.atenciones, []);
    assert.equal(menor2.totalAtenciones, 0);
    assert.deepEqual(menor3.medicamentos, []);
    assert.equal(menor3.totalMedicamentos, 0);
    assert.notEqual(menor2.medicamentos, menor3.medicamentos);
    assert.notEqual(menor2.atenciones, menor3.atenciones);
});

test("construirResumenDiario no reutiliza los objetos de entrada", () => {
    const entradaMedicamento = medicamento({ id: 1 });
    const entradaAtencion = atencion({ id: 10 });
    const resumenes = construirResumenDiario([entradaMedicamento], [entradaAtencion]);
    const resumen = obtenerResumenDiario(resumenes, 1);

    assert.notEqual(resumen.medicamentos[0], entradaMedicamento);
    assert.notEqual(resumen.atenciones[0], entradaAtencion);
});
