// Sprint 6: registro diario de conducta. Es independiente de los reportes de
// salud: no se clasifica como incidente médico y no se envía a Enfermería.
// No depende de la base de datos para poder probarse con node:test.

import { normalizarHoraEvento } from "./sprint4.js";

export const MAX_DESCRIPCION_CONDUCTA = 500;

/** Solo el encargado del grupo y el administrativo registran conducta. */
export const puedeRegistrarConducta = (rol) =>
    rol === "encargado" || rol === "administrativo";

/**
 * Valida un registro de conducta. La descripción es obligatoria (hasta 500
 * caracteres tras recortar espacios). La hora del evento es opcional.
 * Devuelve { ok, errores, datos }.
 */
export const validarReporteConducta = (datos = {}) => {
    const errores = [];
    const descripcion = typeof datos.descripcion === "string"
        ? datos.descripcion.trim()
        : String(datos.descripcion ?? "").trim();
    const hora = normalizarHoraEvento(datos.hora_evento);

    if (!descripcion) {
        errores.push("Describe la conducta observada");
    } else if (descripcion.length > MAX_DESCRIPCION_CONDUCTA) {
        errores.push(`La descripción no puede superar ${MAX_DESCRIPCION_CONDUCTA} caracteres`);
    }
    if (hora && hora.error) {
        errores.push("La hora del evento debe tener formato HH:MM");
    }

    return {
        ok: errores.length === 0,
        errores,
        datos: {
            descripcion: descripcion || null,
            horaEvento: hora && !hora.error ? hora : null,
        },
    };
};
