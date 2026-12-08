// Sprint 6 de la planeación: control de accesos, tiempos y cierre integral.
// Reglas puras (sin base de datos) para poder probarlas con node:test.
//
// - La entrada de los menores solo se registra entre 08:00 y 09:00 (hora del
//   servidor). La salida después de las 16:00 genera un reporte de entrega
//   tardía y, al tercer reporte, una alerta legal.
// - La administración asigna las actividades del día. El encargado únicamente
//   las marca y anota incidencias o negación de los menores.
// - Todos los tutores están autorizados a recoger por defecto; solo una
//   negación explícita de un tutor principal los bloquea.

import { normalizarHoraEvento } from "./sprint4.js";
import { TIPO_ACTIVIDAD_CLAVES, TIPO_ACTIVIDAD_LABELS } from "./sprint5.js";

export const HORA_ENTRADA_INICIO = "08:00:00";
export const HORA_ENTRADA_FIN = "09:00:00";
export const HORA_ENTRADA_INICIO_TEXTO = "08:00";
export const HORA_ENTRADA_FIN_TEXTO = "09:00";
export const HORA_LIMITE_ENTREGA = "16:00:00";
export const HORA_LIMITE_ENTREGA_TEXTO = "16:00";
export const LIMITE_REPORTES_TARDIOS = 3;

export const mensajeVentanaEntrada = (
    inicioTexto = HORA_ENTRADA_INICIO_TEXTO,
    finTexto = HORA_ENTRADA_FIN_TEXTO
) =>
    `El registro de entrada solo está permitido de ${inicioTexto} a ${finTexto} (hora del servidor).`;

export const MENSAJE_VENTANA_ENTRADA = mensajeVentanaEntrada();

/**
 * Convierte HH:MM o HH:MM:SS a minutos desde medianoche (con fracción de
 * segundo) para comparar de forma estricta. null si la hora no es válida.
 */
export const horaAMinutos = (hora) => {
    const normalizada = normalizarHoraEvento(hora);
    if (!normalizada || normalizada.error) return null;
    const [h, m, s = "0"] = normalizada.split(":");
    return Number(h) * 60 + Number(m) + Number(s) / 60;
};

/** Normaliza una hora de configuración o devuelve el respaldo. */
const horaConfigurada = (valor, respaldo) => {
    const normalizada = normalizarHoraEvento(valor);
    if (!normalizada || normalizada.error) return respaldo;
    return normalizada;
};

/**
 * Ventana de entrada configurable con HORA_ENTRADA_INICIO y HORA_ENTRADA_FIN
 * (HH:MM o HH:MM:SS). Si falta, es inválida o el fin no es posterior al
 * inicio, se usa la ventana por defecto 08:00-09:00.
 */
export const obtenerVentanaEntrada = (env = process.env) => {
    const inicio = horaConfigurada(env?.HORA_ENTRADA_INICIO, HORA_ENTRADA_INICIO);
    const fin = horaConfigurada(env?.HORA_ENTRADA_FIN, HORA_ENTRADA_FIN);
    if (horaAMinutos(fin) <= horaAMinutos(inicio)) {
        return {
            inicio: HORA_ENTRADA_INICIO,
            fin: HORA_ENTRADA_FIN,
            inicioTexto: HORA_ENTRADA_INICIO_TEXTO,
            finTexto: HORA_ENTRADA_FIN_TEXTO,
        };
    }
    return {
        inicio,
        fin,
        inicioTexto: inicio.slice(0, 5),
        finTexto: fin.slice(0, 5),
    };
};

/** Parsea una fecha YYYY-MM-DD real; null si el formato o el día no son válidos. */
const fechaISOValidada = (valor) => {
    const texto = String(valor ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return null;
    const fecha = new Date(`${texto}T00:00:00Z`);
    if (Number.isNaN(fecha.getTime())) return null;
    return fecha.toISOString().slice(0, 10) === texto ? fecha : null;
};

/** Sábado de la semana ISO (lunes-domingo); null si la fecha es domingo o inválida. */
export const finDeSemanaISO = (hoy) => {
    const fecha = fechaISOValidada(hoy);
    if (!fecha) return null;
    const dia = fecha.getUTCDay();
    if (dia === 0) return null;
    return new Date(fecha.getTime() + (6 - dia) * 86400000).toISOString().slice(0, 10);
};

/** Asignación: lunes-sábado de esta semana; hoy solo antes de las 09:00 del servidor. */
export const validarFechaAsignacion = ({ fecha, hoy, hora } = {}) => {
    const fechaObj = fechaISOValidada(fecha);
    const hoyObj = fechaISOValidada(hoy);
    if (!fechaObj || !hoyObj) {
        return { ok: false, error: "No se pudo validar la fecha del servidor." };
    }
    const fechaTexto = fechaObj.toISOString().slice(0, 10);
    const hoyTexto = hoyObj.toISOString().slice(0, 10);

    if (fechaObj.getUTCDay() === 0) {
        return { ok: false, error: "Solo se pueden asignar actividades de lunes a sábado." };
    }
    if (fechaTexto < hoyTexto) {
        return { ok: false, error: "No se pueden asignar actividades para fechas pasadas." };
    }
    const fin = finDeSemanaISO(hoyTexto);
    if (!fin || fechaTexto > fin) {
        return { ok: false, error: "Solo se pueden asignar actividades de lunes a sábado de la semana actual." };
    }
    if (fechaTexto === hoyTexto) {
        const minutos = horaAMinutos(hora);
        if (minutos === null) {
            return { ok: false, error: "No se pudo validar la hora del servidor." };
        }
        if (minutos >= horaAMinutos(HORA_ENTRADA_FIN)) {
            return { ok: false, error: "La actividad de hoy solo puede asignarse antes de las 09:00 (hora del servidor)." };
        }
    }
    return { ok: true, error: null };
};

/** Ventana de entrada: inicio <= hora < fin (por defecto 08:00-09:00). */
export const validarVentanaEntrada = (horaServidor, ventana = null) => {
    const minutos = horaAMinutos(horaServidor);
    if (minutos === null) {
        return { ok: false, error: "No se pudo validar la hora del servidor." };
    }
    const inicioTexto = ventana?.inicioTexto ?? HORA_ENTRADA_INICIO_TEXTO;
    const finTexto = ventana?.finTexto ?? HORA_ENTRADA_FIN_TEXTO;
    const inicio = horaAMinutos(ventana?.inicio ?? HORA_ENTRADA_INICIO);
    const fin = horaAMinutos(ventana?.fin ?? HORA_ENTRADA_FIN);
    if (inicio === null || fin === null) {
        return { ok: false, error: "No se pudo validar la hora del servidor." };
    }
    if (minutos < inicio || minutos >= fin) {
        return { ok: false, error: mensajeVentanaEntrada(inicioTexto, finTexto) };
    }
    return { ok: true, error: null };
};

/** Una entrega es tardía solo si ocurre estrictamente después de las 16:00. */
export const esEntregaTardia = (horaServidor) => {
    const minutos = horaAMinutos(horaServidor);
    if (minutos === null) return false;
    return minutos > horaAMinutos(HORA_LIMITE_ENTREGA);
};

/**
 * Evalúa una recolección y decide si corresponde generar un reporte tardío.
 * `reportesPrevios` es el total histórico del menor. Al llegar a 3 se activa
 * la alerta roja para acción legal.
 */
export const evaluarEntrega = ({ hora, reportesPrevios = 0 } = {}) => {
    const previos = Number(reportesPrevios);
    const base = Number.isFinite(previos) && previos > 0 ? Math.floor(previos) : 0;
    const tardia = esEntregaTardia(hora);
    const conteo = tardia ? base + 1 : base;
    return {
        tardia,
        generarReporte: tardia,
        conteo,
        limite: LIMITE_REPORTES_TARDIOS,
        alertaLegal: conteo >= LIMITE_REPORTES_TARDIOS,
        mensaje: tardia
            ? conteo >= LIMITE_REPORTES_TARDIOS
                ? `Entrega tardía registrada (${conteo}/${LIMITE_REPORTES_TARDIOS}). Alerta roja: se requiere acción legal.`
                : `Entrega tardía registrada (${conteo}/${LIMITE_REPORTES_TARDIOS}).`
            : "Entrega registrada dentro del horario.",
    };
};

/**
 * Autorización de recolección: por defecto todos los tutores relacionados
 * pueden recoger. Solo una negación vigente del día lo impide.
 */
export const evaluarAutorizacionRecoleccion = ({ relacionado = false, denegada = false } = {}) => {
    if (!relacionado) {
        return { autorizado: false, motivo: "El tutor no está relacionado con el menor." };
    }
    if (denegada) {
        return {
            autorizado: false,
            motivo: "La autorización fue negada por un tutor principal para el día de hoy.",
        };
    }
    return { autorizado: true, motivo: null };
};

export const puedeAsignarActividades = (rol) => rol === "administrativo";
export const puedeReportarActividades = (rol) => rol === "encargado";

export const ESTADOS_ACTIVIDAD = Object.freeze([
    { clave: "realizada", etiqueta: "Realizada", badge: "bg-success", icono: "bi-check2-circle" },
    { clave: "parcial", etiqueta: "Parcial", badge: "bg-warning text-dark", icono: "bi-circle-half" },
    { clave: "no_realizada", etiqueta: "No realizada", badge: "bg-danger", icono: "bi-x-circle" },
]);

export const ESTADO_ACTIVIDAD_CLAVES = Object.freeze(
    ESTADOS_ACTIVIDAD.map((estado) => estado.clave)
);

export const ESTADO_ACTIVIDAD_LABELS = Object.freeze(
    Object.fromEntries(ESTADOS_ACTIVIDAD.map((estado) => [estado.clave, estado.etiqueta]))
);

export const ESTADO_ACTIVIDAD_BADGES = Object.freeze(
    Object.fromEntries(ESTADOS_ACTIVIDAD.map((estado) => [estado.clave, estado.badge]))
);

export const TIPOS_INCIDENCIA = Object.freeze([
    { clave: "negacion", etiqueta: "Negación del menor", badge: "bg-warning text-dark" },
    { clave: "incidencia", etiqueta: "Incidencia", badge: "bg-danger" },
]);

export const TIPO_INCIDENCIA_CLAVES = Object.freeze(
    TIPOS_INCIDENCIA.map((tipo) => tipo.clave)
);

export const TIPO_INCIDENCIA_LABELS = Object.freeze(
    Object.fromEntries(TIPOS_INCIDENCIA.map((tipo) => [tipo.clave, tipo.etiqueta]))
);

export const TIPO_INCIDENCIA_BADGES = Object.freeze(
    Object.fromEntries(TIPOS_INCIDENCIA.map((tipo) => [tipo.clave, tipo.badge]))
);

export const etiquetaEstadoActividad = (clave) =>
    ESTADO_ACTIVIDAD_LABELS[clave] ?? "Sin registrar";

export const badgeEstadoActividad = (clave) =>
    ESTADO_ACTIVIDAD_BADGES[clave] ?? "bg-secondary";

export const etiquetaTipoIncidencia = (clave) =>
    TIPO_INCIDENCIA_LABELS[clave] ?? "Incidencia";

export const badgeTipoIncidencia = (clave) =>
    TIPO_INCIDENCIA_BADGES[clave] ?? "bg-secondary";

export const MAX_TITULO_ACTIVIDAD = 150;
export const MAX_DESCRIPCION_ACTIVIDAD = 500;
export const MAX_NOTA_ACTIVIDAD = 500;
export const MIN_NOTA = 5;

const texto = (valor) => {
    if (typeof valor === "string") return valor.trim();
    if (valor === null || valor === undefined) return "";
    return String(valor).trim();
};

const idPositivo = (valor) => {
    const limpio = texto(valor);
    if (!limpio) return null;
    const numero = Number(limpio);
    return Number.isInteger(numero) && numero > 0 ? numero : NaN;
};

/**
 * Valida la actividad que la administración asigna al grupo.
 * La fecha es opcional: si falta, el controlador usa la del servidor.
 */
export const validarActividadAsignada = (datos = {}) => {
    const errores = [];
    const titulo = texto(datos.titulo);
    const descripcion = texto(datos.descripcion);
    const tipoActividad = texto(datos.tipo_actividad).toLowerCase();
    const grupoId = idPositivo(datos.grupo_id);
    const fecha = texto(datos.fecha);

    if (titulo.length < 3) {
        errores.push("Escribe un título de al menos 3 caracteres");
    } else if (titulo.length > MAX_TITULO_ACTIVIDAD) {
        errores.push(`El título no puede superar ${MAX_TITULO_ACTIVIDAD} caracteres`);
    }
    if (descripcion.length > MAX_DESCRIPCION_ACTIVIDAD) {
        errores.push(`La descripción no puede superar ${MAX_DESCRIPCION_ACTIVIDAD} caracteres`);
    }
    if (!TIPO_ACTIVIDAD_CLAVES.includes(tipoActividad)) {
        errores.push("Selecciona un tipo de actividad válido");
    }
    if (grupoId === null) {
        errores.push("Selecciona el grupo al que se asigna la actividad");
    } else if (Number.isNaN(grupoId)) {
        errores.push("El grupo seleccionado no es válido");
    }
    if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
        errores.push("La fecha debe tener formato YYYY-MM-DD");
    }

    return {
        ok: errores.length === 0,
        errores,
        datos: {
            titulo: titulo || null,
            descripcion: descripcion || null,
            tipoActividad: TIPO_ACTIVIDAD_CLAVES.includes(tipoActividad) ? tipoActividad : null,
            grupoId: grupoId === null || Number.isNaN(grupoId) ? null : grupoId,
            fecha: fecha || null,
        },
    };
};

/** Valida el resultado que el encargado marca sobre una actividad asignada. */
export const validarResultadoActividad = (datos = {}) => {
    const errores = [];
    const estado = texto(datos.estado).toLowerCase();
    const nota = texto(datos.nota);

    if (!ESTADO_ACTIVIDAD_CLAVES.includes(estado)) {
        errores.push("Selecciona el resultado de la actividad");
    }
    if (estado && estado !== "realizada" && nota.length < MIN_NOTA) {
        errores.push("Explica qué ocurrió con la actividad (mínimo 5 caracteres)");
    }
    if (nota.length > MAX_NOTA_ACTIVIDAD) {
        errores.push(`La nota no puede superar ${MAX_NOTA_ACTIVIDAD} caracteres`);
    }

    return {
        ok: errores.length === 0,
        errores,
        datos: {
            estado: ESTADO_ACTIVIDAD_CLAVES.includes(estado) ? estado : null,
            nota: nota || null,
        },
    };
};

/** Un resultado registrado (cualquier estado) es definitivo; solo caben incidencias posteriores. */
export const resultadoEsDefinitivo = (estado) =>
    ESTADO_ACTIVIDAD_CLAVES.includes(String(estado ?? "").toLowerCase());

/** Valida una incidencia o negación asociada a una actividad y, opcionalmente, a un menor. */
export const validarIncidenciaActividad = (datos = {}) => {
    const errores = [];
    const tipo = texto(datos.tipo).toLowerCase();
    const nota = texto(datos.nota);
    const menorId = idPositivo(datos.menor_id);

    if (!TIPO_INCIDENCIA_CLAVES.includes(tipo)) {
        errores.push("Selecciona el tipo de incidencia");
    }
    if (nota.length < MIN_NOTA) {
        errores.push("Describe la incidencia (mínimo 5 caracteres)");
    } else if (nota.length > MAX_NOTA_ACTIVIDAD) {
        errores.push(`La nota no puede superar ${MAX_NOTA_ACTIVIDAD} caracteres`);
    }
    if (Number.isNaN(menorId)) {
        errores.push("El menor seleccionado no es válido");
    }

    return {
        ok: errores.length === 0,
        errores,
        datos: {
            tipo: TIPO_INCIDENCIA_CLAVES.includes(tipo) ? tipo : null,
            nota: nota || null,
            menorId: Number.isNaN(menorId) ? null : menorId,
        },
    };
};

/** La etiqueta legible de un tipo de actividad, con respaldo. */
export const etiquetaTipoActividad = (clave) =>
    TIPO_ACTIVIDAD_LABELS[clave] ?? "Otra actividad";

/** Una contraseña inicial igual a la CURP debe cambiarse al iniciar sesión. */
export const esPasswordTemporal = (valor) => {
    if (typeof valor === "number") return valor === 1;
    if (typeof valor === "boolean") return valor;
    const limpio = texto(valor).toLowerCase();
    return limpio === "1" || limpio === "true";
};

/**
 * Valida el cambio de contraseña propio. La nueva debe tener al menos 8
 * caracteres y ser distinta de la actual (y de la CURP cuando se conoce).
 */
export const validarCambioPassword = ({ actual, nueva, confirmacion, curp } = {}) => {
    const errores = [];
    const passwordActual = String(actual ?? "");
    const passwordNueva = String(nueva ?? "");
    const repetida = String(confirmacion ?? "");

    if (!passwordActual) errores.push("Escribe tu contraseña actual");
    if (passwordNueva.length < 8) {
        errores.push("La nueva contraseña debe tener al menos 8 caracteres");
    }
    if (passwordNueva && passwordNueva !== repetida) {
        errores.push("La confirmación no coincide con la nueva contraseña");
    }
    if (passwordNueva && passwordActual && passwordNueva === passwordActual) {
        errores.push("La nueva contraseña debe ser distinta de la actual");
    }
    if (passwordNueva && curp && passwordNueva.trim().toUpperCase() === String(curp).trim().toUpperCase()) {
        errores.push("La nueva contraseña no puede ser tu CURP");
    }

    return { ok: errores.length === 0, errores };
};
