// Reglas del Sprint 4: reportes de salud, somatometría y comedor.
// Este archivo no depende de la base de datos para poder probarse con node:test.

/** Catálogo de síntomas que el encargado puede marcar al reportar. */
export const SINTOMAS = Object.freeze([
    { clave: "fiebre", etiqueta: "Fiebre" },
    { clave: "tos", etiqueta: "Tos" },
    { clave: "escurrimiento_nasal", etiqueta: "Escurrimiento nasal" },
    { clave: "dolor_garganta", etiqueta: "Dolor de garganta" },
    { clave: "vomito", etiqueta: "Vómito" },
    { clave: "diarrea", etiqueta: "Diarrea" },
    { clave: "dolor_abdominal", etiqueta: "Dolor abdominal" },
    { clave: "salpullido", etiqueta: "Salpullido" },
    { clave: "ojos_llorosos", etiqueta: "Ojos llorosos o conjuntivitis" },
    { clave: "dolor_cabeza", etiqueta: "Dolor de cabeza" },
    { clave: "golpe", etiqueta: "Golpe o lesión" },
    { clave: "otro", etiqueta: "Otro" },
]);

export const SINTOMA_CLAVES = Object.freeze(SINTOMAS.map((sintoma) => sintoma.clave));

export const SINTOMA_LABELS = Object.freeze(
    Object.fromEntries(SINTOMAS.map((sintoma) => [sintoma.clave, sintoma.etiqueta]))
);

export const ESTADOS_REPORTE = Object.freeze({
    PENDIENTE: "pendiente",
    EN_ATENCION: "en_atencion",
    ATENDIDO: "atendido",
});

export const ESTADO_REPORTE_LABELS = Object.freeze({
    pendiente: "Pendiente",
    en_atencion: "En atención",
    atendido: "Atendido",
});

export const ESTADO_REPORTE_BADGES = Object.freeze({
    pendiente: "bg-warning text-dark",
    en_atencion: "bg-info text-dark",
    atendido: "bg-success",
});

/** Días sin somatometría a partir de los cuales se marca vencida. */
export const DIAS_ALERTA_SOMATOMETRIA = 30;
/** Días sin somatometría a partir de los cuales se marca próxima a vencer. */
export const DIAS_PREVIO_SOMATOMETRIA = 15;

export const RESTRICCIONES_COMEDOR = Object.freeze({
    "1m-1a": Object.freeze([
        "Solo leche materna o fórmula; no ofrecer alimentos sólidos duros.",
        "Sin miel, sal ni azúcar añadida.",
        "No introducir alimentos sin indicación del tutor o pediatra.",
    ]),
    "1a-2a": Object.freeze([
        "Sin frutos secos enteros, uvas enteras, palomitas ni salchichas en rodajas.",
        "Sin miel y evitar alimentos duros que puedan provocar asfixia.",
        "Cortar todos los alimentos en trozos pequeños.",
    ]),
    "2a-3a": Object.freeze([
        "Evitar frituras, refrescos, jugos azucarados, embutidos y comida picante.",
        "Servir porciones pequeñas y cortar los alimentos en trozos manejables.",
        "Sin frutos secos enteros ni alimentos duros.",
    ]),
    "3a-4a": Object.freeze([
        "Evitar frituras, refrescos, dulces excesivos y comida picante.",
        "Ajustar la porción a la edad; no forzar a terminar el plato.",
        "Cortar los alimentos en trozos pequeños.",
    ]),
});

export const puedeReportarSintomas = (rol) =>
    rol === "encargado" || rol === "administrativo";

export const puedeAtenderReportes = (rol) => rol === "enfermeria";

export const puedeRegistrarSomatometria = (rol) =>
    rol === "enfermeria" || rol === "administrativo";

export const puedeRegistrarComedor = (rol) =>
    rol === "encargado" || rol === "administrativo";

const texto = (valor) => {
    if (typeof valor === "string") return valor.trim();
    if (valor === null || valor === undefined) return "";
    return String(valor).trim();
};

const numero = (valor) => {
    if (valor === "" || valor === null || valor === undefined) return null;
    const convertido = Number(valor);
    return Number.isFinite(convertido) ? convertido : null;
};

const booleano = (valor) => {
    if (valor === true || valor === 1) return true;
    if (valor === false || valor === 0) return false;
    if (typeof valor !== "string") return null;
    const limpio = valor.trim().toLowerCase();
    if (["1", "true", "on", "si", "sí", "yes", "comio", "comió"].includes(limpio)) return true;
    if (["0", "false", "off", "no", "no_comio", "no comió"].includes(limpio)) return false;
    return null;
};

/** Acepta un arreglo o una cadena separada por comas y devuelve claves válidas. */
export const normalizarSintomas = (valor) => {
    const bruto = Array.isArray(valor)
        ? valor
        : typeof valor === "string"
            ? valor.split(",")
            : [];
    const vistos = new Set();
    const claves = [];
    for (const item of bruto) {
        const clave = texto(item).toLowerCase();
        if (SINTOMA_CLAVES.includes(clave) && !vistos.has(clave)) {
            vistos.add(clave);
            claves.push(clave);
        }
    }
    return claves;
};

export const etiquetasSintomas = (valor) => {
    const claves = normalizarSintomas(valor);
    if (!claves.length) return "Sin síntomas registrados";
    return claves.map((clave) => SINTOMA_LABELS[clave] ?? clave).join(", ");
};

export const etiquetaEstadoReporte = (estado) =>
    ESTADO_REPORTE_LABELS[estado] ?? "Pendiente";

export const badgeEstadoReporte = (estado) =>
    ESTADO_REPORTE_BADGES[estado] ?? "bg-secondary";

/**
 * Valida un reporte de síntomas enviado por encargado o administrativo.
 * Devuelve { ok, errores, datos }.
 */
export const validarReporteSalud = (datos = {}) => {
    const errores = [];
    const sintomas = normalizarSintomas(datos.sintomas);
    const descripcion = texto(datos.descripcion);

    if (!sintomas.length) {
        errores.push("Selecciona al menos un síntoma");
    }
    if (sintomas.includes("otro") && descripcion.length < 5) {
        errores.push("Describe el síntoma marcado como 'Otro' (mínimo 5 caracteres)");
    }
    if (descripcion.length > 500) {
        errores.push("La descripción no puede superar 500 caracteres");
    }

    return {
        ok: errores.length === 0,
        errores,
        datos: { sintomas, descripcion: descripcion || null },
    };
};

/** Valida una somatometría. La fecha siempre la asigna el servidor. */
export const validarSomatometria = (datos = {}) => {
    const errores = [];
    const peso = numero(datos.peso_kg);
    const estatura = numero(datos.estatura_cm);
    const observaciones = texto(datos.observaciones);

    if (peso === null || peso <= 0) {
        errores.push("El peso debe ser un número mayor que 0");
    } else if (peso < 0.5 || peso > 80) {
        errores.push("El peso debe estar entre 0.5 y 80 kg");
    }

    if (estatura === null || estatura <= 0) {
        errores.push("La estatura debe ser un número mayor que 0");
    } else if (estatura < 20 || estatura > 150) {
        errores.push("La estatura debe estar entre 20 y 150 cm");
    }

    if (observaciones.length > 500) {
        errores.push("Las observaciones no pueden superar 500 caracteres");
    }

    return {
        ok: errores.length === 0,
        errores,
        datos: {
            pesoKg: peso === null ? null : Math.round(peso * 100) / 100,
            estaturaCm: estatura === null ? null : Math.round(estatura * 10) / 10,
            observaciones: observaciones || null,
        },
    };
};

/** Valida el registro diario de comedor. */
export const validarComedor = (datos = {}) => {
    const errores = [];
    const comio = booleano(datos.comio);
    const observacion = texto(datos.observacion);

    if (comio === null) {
        errores.push("Indica si el menor comió o no comió");
    }
    if (comio === false && observacion.length < 3) {
        errores.push("Explica por qué no comió (mínimo 3 caracteres)");
    }
    if (observacion.length > 500) {
        errores.push("La observación no puede superar 500 caracteres");
    }

    return {
        ok: errores.length === 0,
        errores,
        datos: { comio, observacion: observacion || null },
    };
};

/** Días completos entre una fecha DATE y hoy. Devuelve null si la fecha no es válida. */
export const diasDesde = (fecha, hoy = new Date()) => {
    const valor = texto(fecha).slice(0, 10);
    const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
    if (!partes) return null;
    const desde = Date.UTC(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3]));
    const referencia = Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), hoy.getUTCDate());
    if (Number.isNaN(desde) || Number.isNaN(referencia)) return null;
    return Math.max(0, Math.round((referencia - desde) / 86400000));
};

/**
 * Clasifica la antigüedad de la última somatometría:
 * sin_registro, al_dia, proxima o vencida.
 */
export const clasificarSomatometria = (dias) => {
    if (dias === null || dias === undefined) return "sin_registro";
    if (dias > DIAS_ALERTA_SOMATOMETRIA) return "vencida";
    if (dias >= DIAS_PREVIO_SOMATOMETRIA) return "proxima";
    return "al_dia";
};

export const ETIQUETAS_SOMATOMETRIA = Object.freeze({
    sin_registro: "Sin registro",
    al_dia: "Al día",
    proxima: "Próxima a vencer",
    vencida: "Vencida",
});

export const BADGES_SOMATOMETRIA = Object.freeze({
    sin_registro: "bg-secondary",
    al_dia: "bg-success",
    proxima: "bg-warning text-dark",
    vencida: "bg-danger",
});

export const formatearDias = (dias) => {
    if (dias === null || dias === undefined) return "Sin registro";
    if (dias === 0) return "Hoy";
    if (dias === 1) return "Hace 1 día";
    return `Hace ${dias} días`;
};

export const formatearPeso = (valor) => {
    const convertido = numero(valor);
    return convertido === null ? "—" : `${Number(convertido.toFixed(2))} kg`;
};

export const formatearEstatura = (valor) => {
    const convertido = numero(valor);
    return convertido === null ? "—" : `${Number(convertido.toFixed(1))} cm`;
};

/** Restricciones del comedor para una clave de grupo (fallback: arreglo vacío). */
export const restriccionesDeGrupo = (clave) => {
    const restricciones = RESTRICCIONES_COMEDOR[texto(clave)];
    return Array.isArray(restricciones) ? [...restricciones] : [];
};
