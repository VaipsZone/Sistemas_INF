// Resumen diario individual para la entrega del menor en recepción.
// No existe una tabla de procedimientos: se usan las atenciones de salud
// cerradas del día (reportes_salud) como registro disponible y, por separado,
// todos los incidentes reportados hoy, la alimentación y la conducta.

/** Estructura vacía para un menor sin movimientos hoy. */
export const resumenDiarioVacio = () => ({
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

const normalizarBooleano = (valor) => Number(valor) === 1;

/**
 * Agrupa por menor los movimientos del día.
 * Devuelve un Map<menorId, resumen>.
 *
 * El orden posicional se mantiene por compatibilidad: medicamentos, atenciones
 * cerradas, comidas, incidentes y reportes de conducta.
 */
export const construirResumenDiario = (
    medicamentos = [],
    atenciones = [],
    comidas = [],
    incidentes = [],
    conductas = []
) => {
    const resumenes = new Map();

    const obtener = (menorId) => {
        const clave = Number(menorId);
        if (!resumenes.has(clave)) {
            resumenes.set(clave, resumenDiarioVacio());
        }
        return resumenes.get(clave);
    };

    for (const medicamento of medicamentos) {
        const resumen = obtener(medicamento.menor_id);
        resumen.medicamentos.push({
            id: medicamento.id,
            medicamento: medicamento.medicamento,
            dosis: medicamento.dosis,
            horario: medicamento.horario ?? null,
            devuelto: Number(medicamento.devuelto) === 1,
            registradoPor: medicamento.registrado_por_nombre ?? null,
        });
    }

    for (const atencion of atenciones) {
        const resumen = obtener(atencion.menor_id);
        resumen.atenciones.push({
            id: atencion.id,
            sintomasTexto: atencion.sintomasTexto
                ?? atencion.sintomas_texto
                ?? atencion.sintomas
                ?? "Sin síntomas registrados",
            descripcion: atencion.descripcion ?? null,
            nota: atencion.nota_atencion ?? null,
            hora: atencion.hora_atencion ?? null,
            atendidoPor: atencion.atendido_por_nombre ?? null,
        });
    }

    for (const comida of comidas) {
        const resumen = obtener(comida.menor_id);
        resumen.comidas.push({
            id: comida.id,
            comio: normalizarBooleano(comida.comio),
            observacion: comida.observacion ?? null,
            registradoPor: comida.registrado_por_nombre ?? null,
        });
    }

    for (const incidente of incidentes) {
        const resumen = obtener(incidente.menor_id);
        resumen.incidentes.push({
            id: incidente.id,
            tipoEvento: incidente.tipo_evento ?? null,
            hora: incidente.hora_evento ?? null,
            lugar: incidente.lugar_evento ?? null,
            gravedad: incidente.gravedad ?? null,
            sintomasTexto: incidente.sintomasTexto
                ?? incidente.sintomas_texto
                ?? incidente.sintomas
                ?? "Sin síntomas registrados",
            descripcion: incidente.descripcion ?? null,
            estado: incidente.estado ?? null,
        });
    }

    for (const conducta of conductas) {
        const resumen = obtener(conducta.menor_id);
        resumen.conductas.push({
            id: conducta.id,
            descripcion: conducta.descripcion ?? null,
            hora: conducta.hora_evento ?? null,
        });
    }

    for (const resumen of resumenes.values()) {
        resumen.totalMedicamentos = resumen.medicamentos.length;
        resumen.totalComidas = resumen.comidas.length;
        resumen.totalAtenciones = resumen.atenciones.length;
        resumen.totalIncidentes = resumen.incidentes.length;
        resumen.totalConductas = resumen.conductas.length;
    }

    return resumenes;
};

/** Resumen de un menor concreto; nunca devuelve undefined. */
export const obtenerResumenDiario = (resumenes, menorId) =>
    resumenes.get(Number(menorId)) ?? resumenDiarioVacio();
