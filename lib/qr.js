// Credencial digital del tutor: token opaco firmado, sin sesión.
// El QR solo transporta una URL con un token HMAC que el servidor puede
// verificar. El token incluye el día de emisión y deja de ser válido al
// cambiar de día (hora de la base de datos, America/Mexico_City).

import { createHmac, timingSafeEqual } from "node:crypto";

const SECRETO = process.env.JWT_SECRET || process.env.BETTER_AUTH_SECRET || "";
const LONGITUD_MAXIMA = 1024;

const base64url = (valor) => Buffer.from(valor, "utf8").toString("base64url");
const leerBase64url = (valor) => Buffer.from(valor, "base64url").toString("utf8");

const firmaDe = (cuerpo) =>
    createHmac("sha256", SECRETO).update(cuerpo).digest("base64url");

/**
 * Emite un token opaco para un tutor y un día (YYYY-MM-DD).
 * Incluye un nonce para que dos emisiones del mismo día no sean idénticas.
 */
export const emitirTokenCredencial = (tutorId, fecha, nonce = "") => {
    const id = Number(tutorId);
    if (!Number.isInteger(id) || id <= 0) {
        throw new TypeError("El identificador del tutor no es válido");
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha))) {
        throw new TypeError("La fecha de emisión no es válida");
    }
    const nonceFinal = String(nonce || Date.now()).slice(0, 40);
    const cuerpo = base64url(JSON.stringify({ t: id, d: fecha, n: nonceFinal }));
    return `${cuerpo}.${firmaDe(cuerpo)}`;
};

/**
 * Verifica firma, formato, día vigente y longitud del token.
 * Devuelve { ok: true, tutorId, fecha } o { ok: false, error }.
 */
export const verificarTokenCredencial = (token, hoy) => {
    if (typeof token !== "string" || !token || token.length > LONGITUD_MAXIMA) {
        return { ok: false, error: "Credencial no válida" };
    }
    const partes = token.split(".");
    if (partes.length !== 2) return { ok: false, error: "Credencial no válida" };

    const [cuerpo, firma] = partes;
    const esperada = Buffer.from(firmaDe(cuerpo));
    const recibida = Buffer.from(firma);
    if (esperada.length !== recibida.length || !timingSafeEqual(esperada, recibida)) {
        return { ok: false, error: "La firma de la credencial no es válida" };
    }

    let datos;
    try {
        datos = JSON.parse(leerBase64url(cuerpo));
    } catch {
        return { ok: false, error: "Credencial no válida" };
    }

    const tutorId = Number(datos?.t);
    if (!Number.isInteger(tutorId) || tutorId <= 0) {
        return { ok: false, error: "Credencial no válida" };
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(datos?.d))) {
        return { ok: false, error: "Credencial no válida" };
    }
    if (hoy && datos.d !== hoy) {
        return { ok: false, error: "Esta credencial venció; pide al tutor que la renueve hoy" };
    }

    return { ok: true, tutorId, fecha: datos.d };
};

/** Ruta de la API de validación; el QR lleva esta ruta absoluta. */
export const rutaValidacion = (token) => `/api/validacion/${encodeURIComponent(token)}`;

/** URL absoluta a partir de la petición (Express). */
export const urlValidacion = (req, token) => {
    const protocolo = req?.protocol || "http";
    const host = req?.get?.("host") || `localhost:${process.env.PORT || 3001}`;
    return `${protocolo}://${host}${rutaValidacion(token)}`;
};

/**
 * Segundo factor para la verificación manual: código corto derivado del tutor
 * y del día. Aparece en la credencial digital y se valida por teléfono.
 */
export const codigoVerificacion = (tutorId, fecha) => {
    const id = Number(tutorId);
    if (!Number.isInteger(id) || id <= 0) {
        throw new TypeError("El identificador del tutor no es válido");
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha))) {
        throw new TypeError("La fecha no es válida");
    }
    return createHmac("sha256", SECRETO)
        .update(`factor:${id}:${fecha}`)
        .digest("hex")
        .slice(0, 4)
        .toUpperCase();
};

/** Comparación en tiempo constante del código de verificación manual. */
export const verificarCodigo = (codigo, tutorId, fecha) => {
    if (typeof codigo !== "string") return false;
    const esperado = Buffer.from(codigoVerificacion(tutorId, fecha));
    const recibido = Buffer.from(codigo.trim().toUpperCase());
    return esperado.length === recibido.length && timingSafeEqual(esperado, recibido);
};
