// Reglas del Sprint 3: checklist de ingreso, insumos y medicamentos diarios.
// Este archivo no depende de la base de datos para poder probarse con node:test.

import { fechaISO } from "./edad.js";

export const ESTADOS_FISICOS = Object.freeze({
    SIN_NOVEDAD: "sin_novedad",
    CON_GOLPES: "con_golpes",
});

export const ESTADO_FISICO_LABELS = Object.freeze({
    sin_novedad: "Sin golpes ni raspaduras",
    con_golpes: "Con golpes o raspaduras",
});

export const ESTADOS_INGRESO = Object.freeze({
    INGRESADO: "ingresado",
    NO_INGRESADO: "no_ingresado",
});

export const ESTADO_INGRESO_LABELS = Object.freeze({
    ingresado: "Ingresado",
    no_ingresado: "No ingresado",
});

export const TIPOS_INSUMO = Object.freeze([
    "Pañales",
    "Leche",
    "Toallitas",
    "Cambio de ropa",
    "Medicamento",
    "Otro",
]);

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

const esVerdadero = (valor) => {
    if (valor === true || valor === 1) return true;
    if (typeof valor !== "string") return false;
    return ["1", "true", "on", "si", "sí", "yes"].includes(valor.trim().toLowerCase());
};

/** Convierte una cantidad a número con dos decimales. */
export const parseCantidad = (valor) => {
    const convertido = numero(valor);
    if (convertido === null || convertido < 0) return null;
    return Math.round(convertido * 100) / 100;
};

/**
 * Valida una cantidad no negativa.
 * Devuelve { valor, error }; valor es null cuando hay error.
 */
export const validarCantidad = (valor, etiqueta = "La cantidad", { permitirCero = true } = {}) => {
    const convertido = parseCantidad(valor);
    if (convertido === null) {
        return { valor: null, error: `${etiqueta} debe ser un número mayor o igual a 0` };
    }
    if (!permitirCero && convertido === 0) {
        return { valor: null, error: `${etiqueta} debe ser mayor que 0` };
    }
    return { valor: convertido, error: null };
};

/** Alerta de recursos bajos: la existencia llegó al mínimo o quedó por debajo. */
export const estaBajoStock = (disponible, minimo) => {
    const existencia = numero(disponible);
    const limite = numero(minimo);
    if (existencia === null || limite === null) return false;
    return existencia <= limite;
};

export const estaAgotado = (disponible) => {
    const existencia = numero(disponible);
    return existencia !== null && existencia <= 0;
};

/** Resumen para las tarjetas y la alerta visual de insumos. */
export const resumenStock = (insumos = []) => {
    return insumos.reduce((resumen, insumo) => {
        resumen.total += 1;
        if (estaBajoStock(insumo.cantidad_disponible, insumo.cantidad_minima)) resumen.bajos += 1;
        if (estaAgotado(insumo.cantidad_disponible)) resumen.agotados += 1;
        return resumen;
    }, { total: 0, bajos: 0, agotados: 0 });
};

/** Evita mostrar decimales innecesarios en las vistas. */
export const formatearCantidad = (valor) => {
    const convertido = numero(valor);
    if (convertido === null) return "—";
    return String(Number(convertido.toFixed(2)));
};

/**
 * Valida el checklist físico obligatorio antes de marcar un ingreso.
 * Devuelve { ok, errores, datos }.
 */
export const validarChecklistIngreso = (datos = {}) => {
    const errores = [];
    const estadoFisico = texto(datos.estado_fisico);
    const golpesRaspaduras = texto(datos.golpes_raspaduras);
    const observaciones = texto(datos.observaciones);
    const estadoIngreso = texto(datos.estado_ingreso);

    if (!Object.values(ESTADOS_FISICOS).includes(estadoFisico)) {
        errores.push("Selecciona el estado físico del menor");
    }
    if (estadoFisico === ESTADOS_FISICOS.CON_GOLPES && golpesRaspaduras.length < 3) {
        errores.push("Describe los golpes o raspaduras (mínimo 3 caracteres)");
    }
    if (golpesRaspaduras.length > 255) {
        errores.push("La descripción de golpes no puede superar 255 caracteres");
    }
    if (observaciones.length > 500) {
        errores.push("Las observaciones no pueden superar 500 caracteres");
    }
    if (!Object.values(ESTADOS_INGRESO).includes(estadoIngreso)) {
        errores.push("Selecciona el resultado del ingreso");
    }
    if (estadoIngreso === ESTADOS_INGRESO.NO_INGRESADO && observaciones.length < 3) {
        errores.push("Explica por qué no se autorizó el ingreso (mínimo 3 caracteres)");
    }
    if (!esVerdadero(datos.checklist_fisico)) {
        errores.push("Confirma que realizaste el checklist físico");
    }

    return {
        ok: errores.length === 0,
        errores,
        datos: {
            estadoFisico,
            golpesRaspaduras: golpesRaspaduras || null,
            observaciones: observaciones || null,
            estadoIngreso,
            checklistFisico: true,
        },
    };
};

/** Valida los datos de un insumo nuevo. */
export const validarInsumo = (datos = {}) => {
    const errores = [];
    const tipo = texto(datos.tipo);

    if (tipo.length < 2) errores.push("El tipo de insumo debe tener al menos 2 caracteres");
    if (tipo.length > 60) errores.push("El tipo de insumo no puede superar 60 caracteres");

    const disponible = validarCantidad(datos.cantidad_disponible, "La cantidad disponible");
    const minima = validarCantidad(datos.cantidad_minima, "La cantidad mínima");
    const consumo = validarCantidad(datos.consumo_diario, "El consumo diario");

    for (const resultado of [disponible, minima, consumo]) {
        if (resultado.error) errores.push(resultado.error);
    }

    return {
        ok: errores.length === 0,
        errores,
        datos: {
            tipo,
            cantidadDisponible: disponible.valor,
            cantidadMinima: minima.valor,
            consumoDiario: consumo.valor,
        },
    };
};

/** Valida un consumo contra la existencia actual. */
export const validarConsumo = (disponible, cantidad) => {
    const existencia = numero(disponible);
    const cantidadNumero = numero(cantidad);

    if (existencia === null || existencia < 0) {
        return { ok: false, error: "La existencia actual no es válida" };
    }
    if (cantidadNumero === null || cantidadNumero <= 0) {
        return { ok: false, error: "El consumo debe ser mayor que 0" };
    }
    if (cantidadNumero > existencia) {
        return { ok: false, error: `No hay suficiente existencia. Disponible: ${formatearCantidad(existencia)}` };
    }
    return { ok: true, error: null, cantidad: Math.round(cantidadNumero * 100) / 100 };
};

/** Valida un medicamento que se registrará para el día actual. */
export const validarMedicamento = (datos = {}) => {
    const errores = [];
    const medicamento = texto(datos.medicamento);
    const dosis = texto(datos.dosis);
    const horario = texto(datos.horario);

    if (medicamento.length < 2) errores.push("El nombre del medicamento debe tener al menos 2 caracteres");
    if (medicamento.length > 120) errores.push("El nombre del medicamento no puede superar 120 caracteres");
    if (!dosis) errores.push("La dosis es obligatoria");
    if (dosis.length > 80) errores.push("La dosis no puede superar 80 caracteres");
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(horario)) {
        errores.push("El horario debe tener el formato HH:MM");
    }

    return {
        ok: errores.length === 0,
        errores,
        datos: { medicamento, dosis, horario },
    };
};

/** MySQL espera HH:MM:SS en una columna TIME. */
export const horaParaMySQL = (horario) => `${texto(horario)}:00`;

/** Un medicamento solo puede devolverse el mismo día en que se registró. */
export const puedeDevolver = (fechaValida, devuelto, hoy = new Date()) => {
    const fecha = fechaISO(fechaValida);
    const referencia = fechaISO(hoy);
    if (!fecha || !referencia) return false;
    return fecha === referencia && Number(devuelto) !== 1;
};

/** Un registro anterior al día actual está cerrado y no se puede editar. */
export const esRegistroCerrado = (fechaValida, hoy = new Date()) => {
    const fecha = fechaISO(fechaValida);
    const referencia = fechaISO(hoy);
    if (!fecha || !referencia) return true;
    return fecha < referencia;
};

export const etiquetaEstadoFisico = (estado) => ESTADO_FISICO_LABELS[estado] ?? "Sin registrar";
export const etiquetaEstadoIngreso = (estado) => ESTADO_INGRESO_LABELS[estado] ?? "Pendiente";
export const etiquetaDevolucion = (devuelto) =>
    Number(devuelto) === 1 ? "Devuelto al tutor" : "Pendiente de devolución";
