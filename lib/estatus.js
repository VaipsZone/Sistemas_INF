// Estados del ciclo de vida del menor.
// Se conservan los valores numéricos para no romper los datos del Sprint 1.

export const ESTADOS = Object.freeze({
    INACTIVO: 0,
    ACTIVO: 1,
    BAJA: 2,
});

export const ESTADO_LABELS = Object.freeze({
    0: "Inactivo",
    1: "Activo",
    2: "Baja",
});

export const getEstadoLabel = (estado) => ESTADO_LABELS[Number(estado)] ?? "Desconocido";

/** Un menor dado de baja solo se puede consultar; no se puede editar. */
export const puedeEditarMenor = (estado) => Number(estado) !== ESTADOS.BAJA;

/** Motivo obligatorio de baja o reinscripción. Devuelve el texto limpio o null. */
export const validarMotivo = (motivo) => {
    const texto = typeof motivo === "string" ? motivo.trim() : "";
    return texto.length >= 3 ? texto : null;
};
