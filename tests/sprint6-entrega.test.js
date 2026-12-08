// Pruebas del resumen diario de entrega (sprint 6): las cinco fuentes
// (medicamentos, atenciones, comidas, incidentes y conductas) agrupadas por menor.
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

const comida = (datos = {}) => ({
    id: 100,
    menor_id: 1,
    comio: 1,
    observacion: "Terminó el plato",
    registrado_por_nombre: "Aux. Pérez",
    ...datos,
});

const incidente = (datos = {}) => ({
    id: 200,
    menor_id: 1,
    tipo_evento: "Caída",
    hora_evento: "10:40",
    lugar_evento: "Patio",
    gravedad: "Leve",
    sintomasTexto: "Dolor en rodilla",
    descripcion: "Tropezó con el balón",
    estado: "atendido",
    ...datos,
});

const conducta = (datos = {}) => ({
    id: 300,
    menor_id: 1,
    descripcion: "Compartió sus juguetes",
    hora_evento: "11:20",
    ...datos,
});

test("construirResumenDiario agrupa las cinco fuentes por menor", () => {
    const resumenes = construirResumenDiario(
        [medicamento({ id: 1, menor_id: 1 }), medicamento({ id: 2, menor_id: 2 })],
        [atencion({ id: 10, menor_id: 1 })],
        [comida({ id: 100, menor_id: 2 }), comida({ id: 101, menor_id: 1 })],
        [incidente({ id: 200, menor_id: 2 })],
        [conducta({ id: 300, menor_id: 1 })]
    );

    assert.ok(resumenes instanceof Map);
    assert.equal(resumenes.size, 2);
    assert.deepEqual([...resumenes.keys()].sort((a, b) => a - b), [1, 2]);

    const menor1 = obtenerResumenDiario(resumenes, 1);
    assert.deepEqual(menor1.medicamentos.map((m) => m.id), [1]);
    assert.deepEqual(menor1.atenciones.map((a) => a.id), [10]);
    assert.deepEqual(menor1.comidas.map((c) => c.id), [101]);
    assert.deepEqual(menor1.incidentes, []);
    assert.deepEqual(menor1.conductas.map((c) => c.id), [300]);

    const menor2 = obtenerResumenDiario(resumenes, 2);
    assert.deepEqual(menor2.medicamentos.map((m) => m.id), [2]);
    assert.deepEqual(menor2.atenciones, []);
    assert.deepEqual(menor2.comidas.map((c) => c.id), [100]);
    assert.deepEqual(menor2.incidentes.map((i) => i.id), [200]);
    assert.deepEqual(menor2.conductas, []);
});

test("los totales de cada fuente coinciden con la cantidad real de su arreglo", () => {
    const resumenes = construirResumenDiario(
        Array.from({ length: 3 }, (_, i) => medicamento({ id: i + 1, menor_id: 1 })),
        Array.from({ length: 2 }, (_, i) => atencion({ id: i + 1, menor_id: 1 })),
        Array.from({ length: 4 }, (_, i) => comida({ id: i + 1, menor_id: 1 })),
        Array.from({ length: 5 }, (_, i) => incidente({ id: i + 1, menor_id: 1 })),
        Array.from({ length: 6 }, (_, i) => conducta({ id: i + 1, menor_id: 1 }))
    );

    const resumen = obtenerResumenDiario(resumenes, 1);
    assert.equal(resumen.totalMedicamentos, 3);
    assert.equal(resumen.totalAtenciones, 2);
    assert.equal(resumen.totalComidas, 4);
    assert.equal(resumen.totalIncidentes, 5);
    assert.equal(resumen.totalConductas, 6);

    assert.equal(resumen.totalMedicamentos, resumen.medicamentos.length);
    assert.equal(resumen.totalAtenciones, resumen.atenciones.length);
    assert.equal(resumen.totalComidas, resumen.comidas.length);
    assert.equal(resumen.totalIncidentes, resumen.incidentes.length);
    assert.equal(resumen.totalConductas, resumen.conductas.length);
});

test("comida mapea comio a booleano y conserva la observación", () => {
    const resumenes = construirResumenDiario(
        [],
        [],
        [
            comida({ id: 1, comio: 1, observacion: "Todo" }),
            comida({ id: 2, comio: "1", observacion: "Mitad" }),
            comida({ id: 3, comio: 0, observacion: null }),
            comida({ id: 4, comio: "0", observacion: undefined }),
            comida({ id: 5, comio: null, observacion: "Rechazó" }),
            comida({ id: 6, comio: 2 }),
        ],
        [],
        []
    );

    const comidas = obtenerResumenDiario(resumenes, 1).comidas;

    assert.deepEqual(comidas.map((c) => c.comio), [true, true, false, false, false, false]);
    for (const item of comidas) {
        assert.equal(typeof item.comio, "boolean");
    }
    assert.equal(comidas[0].observacion, "Todo");
    assert.equal(comidas[1].observacion, "Mitad");
    assert.equal(comidas[2].observacion, null);
    assert.equal(comidas[3].observacion, null);
    assert.equal(comidas[4].observacion, "Rechazó");
    assert.equal(comidas[5].observacion, "Terminó el plato");
    assert.equal(comidas[0].registradoPor, "Aux. Pérez");
});

test("incidente mapea tipo, hora, lugar, gravedad y estado", () => {
    const resumenes = construirResumenDiario(
        [],
        [],
        [],
        [incidente({ id: 200 })],
        []
    );
    const [item] = obtenerResumenDiario(resumenes, 1).incidentes;

    assert.deepEqual(item, {
        id: 200,
        tipoEvento: "Caída",
        hora: "10:40",
        lugar: "Patio",
        gravedad: "Leve",
        sintomasTexto: "Dolor en rodilla",
        descripcion: "Tropezó con el balón",
        estado: "atendido",
    });
});

test("incidente cae a null en campos opcionales y usa el síntoma por defecto", () => {
    const resumenes = construirResumenDiario(
        [],
        [],
        [],
        [{ id: 201, menor_id: 1 }],
        []
    );
    const [item] = obtenerResumenDiario(resumenes, 1).incidentes;

    assert.equal(item.tipoEvento, null);
    assert.equal(item.hora, null);
    assert.equal(item.lugar, null);
    assert.equal(item.gravedad, null);
    assert.equal(item.estado, null);
    assert.equal(item.descripcion, null);
    assert.equal(item.sintomasTexto, "Sin síntomas registrados");
});

test("incidente mapea la etiqueta de síntomas con precedencia y hora_evento como hora", () => {
    const resumenes = construirResumenDiario(
        [],
        [],
        [],
        [
            incidente({ id: 1, sintomasTexto: "Primero", sintomas_texto: "Segundo", sintomas: "fiebre" }),
            incidente({ id: 2, sintomasTexto: undefined, sintomas_texto: "Segundo", sintomas: "fiebre" }),
            incidente({ id: 3, sintomasTexto: undefined, sintomas_texto: undefined, sintomas: "fiebre" }),
            incidente({ id: 4, hora_evento: undefined, sintomasTexto: undefined, sintomas_texto: undefined, sintomas: undefined }),
        ],
        []
    );
    const incidentes = obtenerResumenDiario(resumenes, 1).incidentes;

    assert.deepEqual(
        incidentes.map((i) => i.sintomasTexto),
        ["Primero", "Segundo", "fiebre", "Sin síntomas registrados"]
    );
    assert.equal(incidentes[3].hora, null);
});

test("conducta mapea hora y descripción", () => {
    const resumenes = construirResumenDiario(
        [],
        [],
        [],
        [],
        [conducta({ id: 300, descripcion: "Ayudó a ordenar", hora_evento: "14:05" })]
    );
    const [item] = obtenerResumenDiario(resumenes, 1).conductas;

    assert.deepEqual(item, {
        id: 300,
        descripcion: "Ayudó a ordenar",
        hora: "14:05",
    });
});

test("conducta cae a null en descripción y hora", () => {
    const resumenes = construirResumenDiario([], [], [], [], [{ id: 301, menor_id: 1 }]);
    const [item] = obtenerResumenDiario(resumenes, 1).conductas;

    assert.equal(item.descripcion, null);
    assert.equal(item.hora, null);
});

test("un incidente atendido coexiste con las atenciones del mismo menor", () => {
    const resumenes = construirResumenDiario(
        [],
        [atencion({ id: 10, menor_id: 5 }), atencion({ id: 11, menor_id: 5 })],
        [],
        [incidente({ id: 200, menor_id: 5, estado: "atendido" })],
        []
    );

    const resumen = obtenerResumenDiario(resumenes, 5);
    assert.equal(resumenes.size, 1);
    assert.equal(resumen.totalAtenciones, 2);
    assert.equal(resumen.totalIncidentes, 1);
    assert.deepEqual(resumen.atenciones.map((a) => a.id), [10, 11]);
    assert.equal(resumen.incidentes[0].id, 200);
    assert.equal(resumen.incidentes[0].estado, "atendido");
    assert.notEqual(resumen.atenciones[0], resumen.incidentes[0]);
});

test("sin argumentos o con arreglos vacíos devuelve un Map vacío", () => {
    const sinArgumentos = construirResumenDiario();
    assert.ok(sinArgumentos instanceof Map);
    assert.equal(sinArgumentos.size, 0);

    const conVacios = construirResumenDiario([], [], [], [], []);
    assert.ok(conVacios instanceof Map);
    assert.equal(conVacios.size, 0);
});

test("un menor sin movimientos devuelve el resumen vacío completo", () => {
    const resumenes = construirResumenDiario([medicamento({ menor_id: 1 })], [], [], [], []);

    const ausente = obtenerResumenDiario(resumenes, 404);
    assert.deepEqual(ausente, resumenDiarioVacio());
    assert.deepEqual(ausente, {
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

    // No debe insertar entradas fantasma en el Map.
    assert.equal(resumenes.size, 1);
});

test("no mezcla los IDs de menores distintos ni los de texto con los numéricos", () => {
    const resumenes = construirResumenDiario(
        [
            medicamento({ id: 1, menor_id: 1 }),
            medicamento({ id: 2, menor_id: "1" }),
            // Menor 11: id distinto que no debe confundirse con el 1.
            medicamento({ id: 3, menor_id: 11 }),
        ],
        [atencion({ id: 10, menor_id: "1" })],
        [comida({ id: 100, menor_id: 1 })],
        [incidente({ id: 200, menor_id: "1" })],
        [conducta({ id: 301, menor_id: 1 })]
    );

    // "1" y 1 son el mismo menor: los cinco arreglos quedan en la misma entrada.
    assert.equal(resumenes.size, 2);
    const menor1 = obtenerResumenDiario(resumenes, 1);
    assert.deepEqual(menor1.medicamentos.map((m) => m.id), [1, 2]);
    assert.deepEqual(menor1.atenciones.map((a) => a.id), [10]);
    assert.deepEqual(menor1.comidas.map((c) => c.id), [100]);
    assert.deepEqual(menor1.incidentes.map((i) => i.id), [200]);
    assert.deepEqual(menor1.conductas.map((c) => c.id), [301]);

    // El menor 11 no arrastra nada del 1 ni viceversa.
    const menor11 = obtenerResumenDiario(resumenes, 11);
    assert.equal(menor11.totalMedicamentos, 1);
    assert.deepEqual(menor11.medicamentos.map((m) => m.id), [3]);
    assert.deepEqual(menor11.atenciones, []);
    assert.deepEqual(menor11.comidas, []);
    assert.deepEqual(menor11.incidentes, []);
    assert.deepEqual(menor11.conductas, []);

    assert.notEqual(menor1.medicamentos, menor11.medicamentos);
});

test("construirResumenDiario no reutiliza los objetos de entrada de ninguna fuente", () => {
    const entradas = {
        medicamento: medicamento({ id: 1 }),
        atencion: atencion({ id: 10 }),
        comida: comida({ id: 100 }),
        incidente: incidente({ id: 200 }),
        conducta: conducta({ id: 300 }),
    };
    const resumen = obtenerResumenDiario(
        construirResumenDiario(
            [entradas.medicamento],
            [entradas.atencion],
            [entradas.comida],
            [entradas.incidente],
            [entradas.conducta]
        ),
        1
    );

    assert.notEqual(resumen.medicamentos[0], entradas.medicamento);
    assert.notEqual(resumen.atenciones[0], entradas.atencion);
    assert.notEqual(resumen.comidas[0], entradas.comida);
    assert.notEqual(resumen.incidentes[0], entradas.incidente);
    assert.notEqual(resumen.conductas[0], entradas.conducta);
});
