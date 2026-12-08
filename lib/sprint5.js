// Sprint 5 de la planeación: bitácora diaria del encargado.
// Actividades cronológicas, accidentes con evidencia y cierre inmutable del día.
// No depende de la base de datos para poder probarse con node:test.

import { normalizarHoraEvento } from "./sprint4.js";

export const MAX_DESCRIPCION = 500;
export const MAX_ACCION = 500;
export const MAX_EVIDENCIA = 500;
export const MAX_NOTIFICADO_A = 150;

/** Hora del servidor a partir de la cual se habilita el cierre de la bitácora. */
export const HORA_CIERRE = "16:00:00";
export const HORA_CIERRE_TEXTO = "16:00";

/** Tipos de actividad que el encargado puede registrar en la línea de tiempo. */
export const TIPOS_ACTIVIDAD = Object.freeze([
    { clave: "juego_dirigido", etiqueta: "Juego dirigido", icono: "bi-puzzle" },
    { clave: "lectura", etiqueta: "Lectura y cuentos", icono: "bi-book" },
    { clave: "arte", etiqueta: "Arte y manualidades", icono: "bi-palette" },
    { clave: "musica", etiqueta: "Música y movimiento", icono: "bi-music-note-beamed" },
    { clave: "psicomotricidad", etiqueta: "Psicomotricidad", icono: "bi-person-arms-up" },
    { clave: "alimentacion", etiqueta: "Alimentación", icono: "bi-egg-fried" },
    { clave: "siesta", etiqueta: "Siesta", icono: "bi-moon-stars" },
    { clave: "higiene", etiqueta: "Higiene", icono: "bi-droplet" },
    { clave: "patio", etiqueta: "Patio y aire libre", icono: "bi-tree" },
    { clave: "otro", etiqueta: "Otra actividad", icono: "bi-three-dots" },
]);

export const TIPO_ACTIVIDAD_CLAVES = Object.freeze(
    TIPOS_ACTIVIDAD.map((tipo) => tipo.clave)
);

export const TIPO_ACTIVIDAD_LABELS = Object.freeze(
    Object.fromEntries(TIPOS_ACTIVIDAD.map((tipo) => [tipo.clave, tipo.etiqueta]))
);

export const TIPO_ACTIVIDAD_ICONOS = Object.freeze(
    Object.fromEntries(TIPOS_ACTIVIDAD.map((tipo) => [tipo.clave, tipo.icono]))
);

export const TIPOS_REGISTRO = Object.freeze(["actividad", "accidente"]);

export const ETIQUETAS_TIPO_REGISTRO = Object.freeze({
    actividad: "Actividad",
    accidente: "Accidente",
});

export const BADGES_TIPO_REGISTRO = Object.freeze({
    actividad: "bg-primary",
    accidente: "bg-danger",
});

/** Solo el encargado de grupo registra y cierra su bitácora. */
export const puedeGestionarBitacora = (rol) => rol === "encargado";

/** El área administrativa puede consultar la bitácora, pero no editarla. */
export const puedeConsultarBitacora = (rol) =>
    rol === "encargado" || rol === "administrativo";

const texto = (valor) => {
    if (typeof valor === "string") return valor.trim();
    if (valor === null || valor === undefined) return "";
    return String(valor).trim();
};

const booleano = (valor) => {
    if (valor === true || valor === 1) return true;
    if (valor === false || valor === 0) return false;
    if (typeof valor !== "string") return null;
    const limpio = valor.trim().toLowerCase();
    if (["1", "true", "on", "si", "sí", "yes"].includes(limpio)) return true;
    if (["0", "false", "off", "no"].includes(limpio)) return false;
    return null;
};

const idPositivo = (valor) => {
    const limpio = texto(valor);
    if (!limpio) return null;
    const numero = Number(limpio);
    return Number.isInteger(numero) && numero > 0 ? numero : NaN;
};

/** Fecha real en formato YYYY-MM-DD. Evita aceptar 2026-02-31. */
export const esFechaISO = (valor) => {
    const limpio = texto(valor);
    const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(limpio);
    if (!partes) return false;
    const [anio, mes, dia] = [Number(partes[1]), Number(partes[2]), Number(partes[3])];
    const fecha = new Date(Date.UTC(anio, mes - 1, dia));
    return (
        fecha.getUTCFullYear() === anio &&
        fecha.getUTCMonth() === mes - 1 &&
        fecha.getUTCDate() === dia
    );
};

/**
 * Valida el registro de una actividad del grupo.
 * El menor es opcional: una actividad puede ser grupal.
 * La fecha y la hora las asigna el servidor.
 */
export const validarActividad = (datos = {}) => {
    const errores = [];
    const tipoActividad = texto(datos.tipo_actividad).toLowerCase();
    const descripcion = texto(datos.descripcion);
    const menorId = idPositivo(datos.menor_id);

    if (!TIPO_ACTIVIDAD_CLAVES.includes(tipoActividad)) {
        errores.push("Selecciona el tipo de actividad");
    }
    if (descripcion.length < 5) {
        errores.push("Describe la actividad (mínimo 5 caracteres)");
    } else if (descripcion.length > MAX_DESCRIPCION) {
        errores.push(`La descripción no puede superar ${MAX_DESCRIPCION} caracteres`);
    }
    if (Number.isNaN(menorId)) {
        errores.push("El menor seleccionado no es válido");
    }

    return {
        ok: errores.length === 0,
        errores,
        datos: {
            tipoActividad: TIPO_ACTIVIDAD_CLAVES.includes(tipoActividad) ? tipoActividad : null,
            descripcion: descripcion || null,
            menorId: Number.isNaN(menorId) ? null : menorId,
        },
    };
};

/**
 * Valida el formulario especial de accidentes.
 * El menor afectado, la descripción y la acción tomada son obligatorios.
 */
export const validarAccidente = (datos = {}) => {
    const errores = [];
    const menorId = idPositivo(datos.menor_id);
    const descripcion = texto(datos.descripcion);
    const accionTomada = texto(datos.accion_tomada);
    const evidencia = texto(datos.evidencia);
    const notificadoA = texto(datos.notificado_a);
    const hora = normalizarHoraEvento(datos.hora_evento);
    const notificacionRequerida = booleano(datos.notificacion_requerida) ?? true;

    if (menorId === null) {
        errores.push("Selecciona al menor afectado");
    } else if (Number.isNaN(menorId)) {
        errores.push("El menor afectado no es válido");
    }
    if (descripcion.length < 5) {
        errores.push("Describe el accidente (mínimo 5 caracteres)");
    } else if (descripcion.length > MAX_DESCRIPCION) {
        errores.push(`La descripción no puede superar ${MAX_DESCRIPCION} caracteres`);
    }
    if (accionTomada.length < 3) {
        errores.push("Registra la acción tomada (mínimo 3 caracteres)");
    } else if (accionTomada.length > MAX_ACCION) {
        errores.push(`La acción tomada no puede superar ${MAX_ACCION} caracteres`);
    }
    if (evidencia.length > MAX_EVIDENCIA) {
        errores.push(`La evidencia descriptiva no puede superar ${MAX_EVIDENCIA} caracteres`);
    }
    if (notificadoA.length > MAX_NOTIFICADO_A) {
        errores.push(`La notificación no puede superar ${MAX_NOTIFICADO_A} caracteres`);
    }
    if (hora && hora.error) {
        errores.push("La hora del accidente debe tener formato HH:MM");
    }

    return {
        ok: errores.length === 0,
        errores,
        datos: {
            menorId: Number.isNaN(menorId) ? null : menorId,
            descripcion: descripcion || null,
            accionTomada: accionTomada || null,
            evidencia: evidencia || null,
            notificacionRequerida,
            notificadoA: notificadoA || null,
            horaEvento: hora && !hora.error ? hora : null,
        },
    };
};

/**
 * Determina si la bitácora de una fecha admite cambios.
 * Los días anteriores y las jornadas cerradas son de solo lectura.
 */
export const estadoBitacora = ({ fecha, hoy, cerrada = false } = {}) => {
    if (!esFechaISO(fecha) || !esFechaISO(hoy)) {
        return {
            soloLectura: true,
            motivo: "No se pudo determinar la fecha de la bitácora.",
        };
    }
    if (fecha < hoy) {
        return {
            soloLectura: true,
            motivo: "El historial de días anteriores es de solo lectura.",
        };
    }
    if (fecha > hoy) {
        return {
            soloLectura: true,
            motivo: "No puedes consultar ni registrar fechas futuras.",
        };
    }
    if (cerrada) {
        return {
            soloLectura: true,
            motivo: "La bitácora de hoy ya está cerrada y no admite cambios.",
        };
    }
    return { soloLectura: false, motivo: null };
};

/** El cierre usa la hora del servidor. Antes de las 16:00 no está permitido. */
export const puedeCerrarBitacora = (horaServidor) => {
    const hora = normalizarHoraEvento(horaServidor);
    if (!hora || hora.error) return false;
    return hora >= HORA_CIERRE;
};

export const etiquetaTipoActividad = (clave) =>
    TIPO_ACTIVIDAD_LABELS[clave] ?? "Actividad";

export const iconoTipoActividad = (clave) =>
    TIPO_ACTIVIDAD_ICONOS[clave] ?? "bi-three-dots";

export const etiquetaTipoRegistro = (tipo) =>
    ETIQUETAS_TIPO_REGISTRO[tipo] ?? "Registro";

export const badgeTipoRegistro = (tipo) =>
    BADGES_TIPO_REGISTRO[tipo] ?? "bg-secondary";

/** Texto del contador de cierre, sin depender del reloj del navegador. */
export const mensajeCierre = (horaServidor) => {
    if (puedeCerrarBitacora(horaServidor)) {
        return "El cierre está habilitado. Al cerrar, la bitácora de hoy quedará en solo lectura.";
    }
    return `El cierre se habilita a las ${HORA_CIERRE_TEXTO} (hora del servidor).`;
};
