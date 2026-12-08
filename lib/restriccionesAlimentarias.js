const MAX_RESTRICCIONES = 20;
const MAX_LONGITUD_RESTRICCION = 255;

const normalizarTexto = (valor) =>
    typeof valor === "string" ? valor.trim().replace(/\s+/g, " ") : "";

/**
 * Valida la lista de restricciones médicas/alimentarias de un menor.
 * El formulario envía una restricción por renglón; también acepta arreglos.
 */
export const validarRestriccionesAlimentarias = (valor) => {
    const errores = [];
    const entradas = Array.isArray(valor)
        ? valor
        : typeof valor === "string"
            ? valor.split(/\r?\n/)
            : valor === null || valor === undefined
                ? []
                : null;

    if (entradas === null) {
        return {
            ok: false,
            errores: ["Las restricciones deben enviarse como texto o lista"],
            datos: { restricciones: [] },
        };
    }

    const restricciones = [];
    const vistas = new Set();
    for (const entrada of entradas) {
        if (entrada !== null && entrada !== undefined && typeof entrada !== "string") {
            errores.push("Cada restricción debe ser texto");
            continue;
        }

        const texto = normalizarTexto(entrada);
        if (!texto) continue;
        if (texto.length < 3) {
            errores.push("Cada restricción debe tener al menos 3 caracteres");
            continue;
        }
        if (texto.length > MAX_LONGITUD_RESTRICCION) {
            errores.push(`Cada restricción admite hasta ${MAX_LONGITUD_RESTRICCION} caracteres`);
            continue;
        }

        const clave = texto.toLocaleLowerCase("es-MX");
        if (!vistas.has(clave)) {
            vistas.add(clave);
            restricciones.push(texto);
        }
    }

    if (restricciones.length > MAX_RESTRICCIONES) {
        errores.push(`Registra como máximo ${MAX_RESTRICCIONES} restricciones por menor`);
    }

    return {
        ok: errores.length === 0,
        errores,
        datos: { restricciones: restricciones.slice(0, MAX_RESTRICCIONES) },
    };
};

export const MAX_RESTRICCIONES_ALIMENTARIAS = MAX_RESTRICCIONES;
