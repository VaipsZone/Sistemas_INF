// Reglas de alcance por rol del Sprint 3.
// El encargado queda limitado a su grupo; administrativo y enfermería ven todos.

export const ALCANCES = Object.freeze({
    TODOS: "todos",
    GRUPO: "grupo",
    NINGUNO: "ninguno",
});

export const alcancePorRol = (rol) => {
    if (rol === "administrativo" || rol === "enfermeria") return ALCANCES.TODOS;
    if (rol === "encargado") return ALCANCES.GRUPO;
    return ALCANCES.NINGUNO;
};

export const puedeGestionarIngresos = (rol) =>
    rol === "administrativo" || rol === "encargado";

export const puedeGestionarInsumos = (rol) =>
    rol === "administrativo" || rol === "encargado";

export const puedeGestionarMedicamentos = (rol) =>
    rol === "administrativo" || rol === "encargado" || rol === "enfermeria";

/** Grupo asignado al encargado. Un encargado solo puede tener uno. */
export const obtenerGrupoEncargado = async (connection, userId) => {
    const [rows] = await connection.query(
        "SELECT id, clave, nombre FROM grupos WHERE encargado_user_id = ? LIMIT 1",
        [userId]
    );
    return rows[0] ?? null;
};

/** Contexto reutilizable para las consultas y las vistas. */
export const obtenerContextoAlcance = async (connection, user) => {
    const alcance = alcancePorRol(user?.role);
    if (alcance === ALCANCES.GRUPO) {
        const grupo = await obtenerGrupoEncargado(connection, user.id);
        return { alcance, grupo, grupoId: grupo?.id ?? null };
    }
    return { alcance, grupo: null, grupoId: null };
};

/** Fecha actual según MySQL, para que la lógica y la base usen el mismo día. */
export const obtenerHoyBaseDatos = async (connection) => {
    const [rows] = await connection.query(
        "SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS hoy"
    );
    return rows[0]?.hoy ?? null;
};

/**
 * Fragmento SQL para limitar consultas a los menores permitidos.
 * Incluye únicamente menores activos.
 */
export const filtroMenores = (contexto, alias = "m") => {
    if (!contexto || contexto.alcance === ALCANCES.NINGUNO) {
        return { where: "1 = 0", params: [] };
    }
    if (contexto.alcance === ALCANCES.GRUPO) {
        if (!contexto.grupoId) return { where: "1 = 0", params: [] };
        return {
            where: `${alias}.estado = 1 AND ${alias}.grupo_id = ?`,
            params: [contexto.grupoId],
        };
    }
    return { where: `${alias}.estado = 1`, params: [] };
};

/** Menores activos que el usuario puede ver, con su grupo. */
export const listarMenoresVisibles = async (connection, contexto) => {
    const { where, params } = filtroMenores(contexto);
    const [rows] = await connection.query(`
        SELECT m.id, CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS nombre,
               m.grupo_id, g.clave AS grupo_clave, g.nombre AS grupo_nombre
        FROM menor m
        LEFT JOIN grupos g ON g.id = m.grupo_id
        WHERE ${where}
        ORDER BY m.nombre, m.apellido_pat
    `, params);
    return rows;
};

/**
 * Comprueba que el usuario pueda operar sobre un menor concreto.
 * Devuelve { ok, status, error, menor, alcance }.
 */
export const obtenerAccesoMenor = async (connection, user, menorId) => {
    const [rows] = await connection.query(
        "SELECT id, estado, grupo_id FROM menor WHERE id = ?",
        [menorId]
    );
    if (!rows.length) {
        return { ok: false, status: 404, error: "Menor no encontrado" };
    }

    const menor = rows[0];
    if (Number(menor.estado) !== 1) {
        return { ok: false, status: 409, error: "El menor no está activo" };
    }

    const alcance = alcancePorRol(user?.role);
    if (alcance === ALCANCES.NINGUNO) {
        return { ok: false, status: 403, error: "No tienes acceso a este módulo" };
    }

    if (alcance === ALCANCES.GRUPO) {
        const grupo = await obtenerGrupoEncargado(connection, user.id);
        if (!grupo) {
            return { ok: false, status: 409, error: "No tienes un grupo asignado" };
        }
        if (Number(menor.grupo_id) !== Number(grupo.id)) {
            return { ok: false, status: 403, error: "El menor no pertenece al grupo que tienes asignado" };
        }
    }

    return { ok: true, status: 200, error: null, menor, alcance };
};
