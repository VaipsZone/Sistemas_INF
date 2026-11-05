import db from "../database/db.js";
import { calcularEdadMeses, grupoPorEdad, reglaCuatroAnios, formatearEdad } from "../lib/edad.js";
import { ESTADOS, getEstadoLabel } from "../lib/estatus.js";

const withAgeData = (menor) => {
    const edadMeses = calcularEdadMeses(menor.fecha_nacimiento);
    return {
        ...menor,
        estado_label: getEstadoLabel(menor.estado),
        edadMeses,
        edadTexto: formatearEdad(edadMeses),
        grupoSugerido: grupoPorEdad(menor.fecha_nacimiento),
        egreso: reglaCuatroAnios(menor.fecha_nacimiento),
    };
};

const grupoSelect = `
    SELECT g.id, g.clave, g.nombre, g.edad_min_meses, g.edad_max_meses,
           g.encargado_user_id, u.name AS encargado_nombre, u.email AS encargado_email,
           (SELECT COUNT(*) FROM menor m WHERE m.grupo_id = g.id AND m.estado = 1) AS total_activos
    FROM grupos g
    LEFT JOIN user u ON u.id = g.encargado_user_id
`;

export const getGrupos = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();
        const [grupos] = await connection.query(`${grupoSelect} ORDER BY g.edad_min_meses`);
        const [encargados] = await connection.query(`
            SELECT u.id, u.name, u.email, g.clave AS grupo_asignado
            FROM user u
            LEFT JOIN grupos g ON g.encargado_user_id = u.id
            WHERE u.role = 'encargado'
            ORDER BY u.name
        `);
        const [menores] = await connection.query(`
            SELECT m.id, CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS nombre,
                   DATE_FORMAT(m.fecha_nacimiento, '%Y-%m-%d') AS fecha_nacimiento,
                   m.estado, m.grupo_id, g.clave AS grupo_clave
            FROM menor m
            LEFT JOIN grupos g ON g.id = m.grupo_id
            WHERE m.estado <> 2
            ORDER BY m.nombre, m.apellido_pat
        `);
        res.render("admin/grupos", {
            grupos,
            encargados,
            menores: menores.map(withAgeData),
        });
    } catch (error) {
        console.error("Error obteniendo grupos:", error);
        res.status(500).send("Error interno");
    } finally {
        connection?.release();
    }
};

export const asignarEncargado = async (req, res) => {
    const grupoId = Number(req.params.id);
    const encargadoId = req.body.encargado_user_id ? String(req.body.encargado_user_id).trim() : null;
    if (!Number.isInteger(grupoId)) return res.status(400).json({ error: "Grupo no válido" });

    let connection;
    try {
        connection = await db.pool.getConnection();
        await connection.beginTransaction();

        const [grupos] = await connection.query(
            "SELECT id FROM grupos WHERE id = ? FOR UPDATE", [grupoId]
        );
        if (!grupos.length) {
            await connection.rollback();
            return res.status(404).json({ error: "Grupo no encontrado" });
        }

        if (encargadoId) {
            const [usuarios] = await connection.query(
                "SELECT id FROM user WHERE id = ? AND role = 'encargado'", [encargadoId]
            );
            if (!usuarios.length) {
                await connection.rollback();
                return res.status(400).json({ error: "El usuario seleccionado no tiene el rol de encargado" });
            }
            // Relación 1:1: un encargado solo puede atender un grupo.
            await connection.query(
                "UPDATE grupos SET encargado_user_id = NULL WHERE encargado_user_id = ? AND id <> ?",
                [encargadoId, grupoId]
            );
        }

        await connection.query(
            "UPDATE grupos SET encargado_user_id = ? WHERE id = ?", [encargadoId, grupoId]
        );
        await connection.commit();
        res.json({
            success: true,
            message: encargadoId ? "Encargado asignado al grupo" : "Encargado retirado del grupo",
        });
    } catch (error) {
        await connection?.rollback();
        console.error("Error asignando encargado:", error);
        res.status(500).json({ error: "No se pudo asignar el encargado" });
    } finally {
        connection?.release();
    }
};

export const asignarGrupoMenor = async (req, res) => {
    const menorId = Number(req.params.id);
    const grupoId = Number(req.body.grupo_id);
    if (!Number.isInteger(menorId) || !Number.isInteger(grupoId)) {
        return res.status(400).json({ error: "Menor y grupo son obligatorios" });
    }

    let connection;
    try {
        connection = await db.pool.getConnection();
        await connection.beginTransaction();
        const [menores] = await connection.query(
            "SELECT id, estado FROM menor WHERE id = ? FOR UPDATE", [menorId]
        );
        if (!menores.length) {
            await connection.rollback();
            return res.status(404).json({ error: "Menor no encontrado" });
        }
        if (Number(menores[0].estado) === ESTADOS.BAJA) {
            await connection.rollback();
            return res.status(409).json({ error: "Un menor dado de baja no puede cambiarse de grupo" });
        }
        const [grupos] = await connection.query("SELECT id FROM grupos WHERE id = ?", [grupoId]);
        if (!grupos.length) {
            await connection.rollback();
            return res.status(400).json({ error: "Grupo no válido" });
        }
        await connection.query("UPDATE menor SET grupo_id = ? WHERE id = ?", [grupoId, menorId]);
        await connection.commit();
        res.json({ success: true, message: "Grupo del menor actualizado" });
    } catch (error) {
        await connection?.rollback();
        console.error("Error asignando grupo al menor:", error);
        res.status(500).json({ error: "No se pudo asignar el grupo" });
    } finally {
        connection?.release();
    }
};

export const getMiGrupo = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();
        const [grupos] = await connection.query(`
            ${grupoSelect}
            WHERE g.encargado_user_id = ?
        `, [req.user.id]);

        if (!grupos.length) {
            return res.render("encargado/grupo", { grupo: null, menores: [] });
        }

        const grupo = grupos[0];
        const [menores] = await connection.query(`
            SELECT m.id, CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS nombre,
                   DATE_FORMAT(m.fecha_nacimiento, '%Y-%m-%d') AS fecha_nacimiento,
                   m.estado, m.grupo_id, g.clave AS grupo_clave
            FROM menor m
            JOIN grupos g ON g.id = m.grupo_id
            WHERE m.grupo_id = ? AND m.estado = 1
            ORDER BY m.nombre, m.apellido_pat
        `, [grupo.id]);

        res.render("encargado/grupo", { grupo, menores: menores.map(withAgeData) });
    } catch (error) {
        console.error("Error obteniendo el grupo del encargado:", error);
        res.status(500).send("Error interno");
    } finally {
        connection?.release();
    }
};
