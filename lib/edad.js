// Reglas de edad y grupos de TastyApp.
// Este archivo no depende de la base de datos para poder probarse con node:test.

export const GRUPOS = [
    { clave: "1m-1a", nombre: "Lactantes (1 mes a 1 año)", edadMinMeses: 0, edadMaxMeses: 11 },
    { clave: "1a-2a", nombre: "Maternal 1 (1 a 2 años)", edadMinMeses: 12, edadMaxMeses: 23 },
    { clave: "2a-3a", nombre: "Maternal 2 (2 a 3 años)", edadMinMeses: 24, edadMaxMeses: 35 },
    { clave: "3a-4a", nombre: "Prekínder (3 a 4 años)", edadMinMeses: 36, edadMaxMeses: 47 },
];

const pad = (value) => String(value).padStart(2, "0");

/**
 * Convierte un Date o un texto YYYY-MM-DD en una fecha local sin hora.
 * Devuelve null si la fecha no existe (por ejemplo 2025-02-30).
 */
export const parseFecha = (valor) => {
    if (valor instanceof Date) {
        if (Number.isNaN(valor.getTime())) return null;
        return new Date(valor.getFullYear(), valor.getMonth(), valor.getDate());
    }
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(valor ?? ""));
    if (!match) return null;
    const anio = Number(match[1]);
    const mes = Number(match[2]) - 1;
    const dia = Number(match[3]);
    const fecha = new Date(anio, mes, dia);
    if (fecha.getFullYear() !== anio || fecha.getMonth() !== mes || fecha.getDate() !== dia) return null;
    return fecha;
};

/** Devuelve la fecha en formato YYYY-MM-DD o cadena vacía si no es válida. */
export const fechaISO = (valor) => {
    const fecha = parseFecha(valor);
    if (!fecha) return "";
    return `${fecha.getFullYear()}-${pad(fecha.getMonth() + 1)}-${pad(fecha.getDate())}`;
};

/** Edad cumplida en meses según la fecha del servidor. */
export const calcularEdadMeses = (fechaNacimiento, fechaReferencia = new Date()) => {
    const nacimiento = parseFecha(fechaNacimiento);
    const referencia = parseFecha(fechaReferencia);
    if (!nacimiento || !referencia) return null;

    let meses = (referencia.getFullYear() - nacimiento.getFullYear()) * 12;
    meses += referencia.getMonth() - nacimiento.getMonth();
    if (referencia.getDate() < nacimiento.getDate()) meses -= 1;
    return Math.max(0, meses);
};

/** Clave del grupo que corresponde a la edad del menor. null si ya tiene 4 años o más. */
export const grupoPorEdad = (fechaNacimiento, fechaReferencia = new Date()) => {
    const meses = calcularEdadMeses(fechaNacimiento, fechaReferencia);
    if (meses === null) return null;
    return GRUPOS.find((grupo) => meses >= grupo.edadMinMeses && meses <= grupo.edadMaxMeses)?.clave ?? null;
};

export const grupoPorClave = (clave) => GRUPOS.find((grupo) => grupo.clave === clave) ?? null;

/** Texto legible para una cantidad de meses. */
export const formatearEdad = (meses) => {
    if (meses === null || meses === undefined || Number.isNaN(Number(meses))) return "Sin fecha válida";
    const total = Number(meses);
    const anios = Math.floor(total / 12);
    const resto = total % 12;
    const textoAnios = `${anios} año${anios === 1 ? "" : "s"}`;
    const textoMeses = `${resto} mes${resto === 1 ? "" : "es"}`;
    if (anios === 0) return textoMeses;
    if (resto === 0) return textoAnios;
    return `${textoAnios} y ${textoMeses}`;
};

/**
 * Regla "4 años y verano".
 * Compara la fecha en la que el menor cumple cuatro años contra el 1 de agosto de ese mismo año.
 * - Si cumple antes de agosto: "Permitido hasta Agosto".
 * - Si cumple en agosto o después: "Egreso a Kinder".
 */
export const reglaCuatroAnios = (fechaNacimiento, fechaReferencia = new Date()) => {
    const nacimiento = parseFecha(fechaNacimiento);
    if (!nacimiento) return null;
    if (!parseFecha(fechaReferencia)) return null;

    const cumpleCuatro = new Date(nacimiento.getFullYear() + 4, nacimiento.getMonth(), nacimiento.getDate());
    const agosto = new Date(cumpleCuatro.getFullYear(), 7, 1);
    const antesDeAgosto = cumpleCuatro.getTime() < agosto.getTime();

    if (antesDeAgosto) {
        return {
            estado: "permitido_hasta_agosto",
            mensaje: `Permitido hasta Agosto ${cumpleCuatro.getFullYear()}`,
            cumpleCuatro: fechaISO(cumpleCuatro),
            fechaLimite: fechaISO(agosto),
        };
    }

    return {
        estado: "egreso_kinder",
        mensaje: "Egreso a Kinder",
        cumpleCuatro: fechaISO(cumpleCuatro),
        fechaLimite: fechaISO(agosto),
    };
};
