import db from "../database/db.js";
import {
    filtroMenores,
    listarMenoresVisibles,
    obtenerAccesoMenor,
    obtenerContextoAlcance,
    obtenerHoyBaseDatos,
} from "../lib/acceso.js";
import {
    ESTADO_FISICO_LABELS,
    ESTADO_INGRESO_LABELS,
    validarChecklistIngreso,
} from "../lib/sprint3.js";

const resumir = (menores) => ({
    total: menores.length,
    inspeccionados: menores.filter((menor) => menor.ingreso_id).length,
    pendientes: menores.filter((menor) => !menor.ingreso_id).length,
    noIngresados: menores.filter((menor) => menor.estado_ingreso === "no_ingresado").length,
});

export const getIngresos = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();
        const contexto = await obtenerContextoAlcance(connection, req.user);
        const hoy = await obtenerHoyBaseDatos(connection);
        const { where, params } = filtroMenores(contexto);

        const [menores] = await connection.query(`
            SELECT m.id, CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS nombre,
                   g.clave AS grupo_clave,
                   r.id AS ingreso_id, r.estado_fisico, r.estado_ingreso,
                   r.golpes_raspaduras, r.observaciones,
                   DATE_FORMAT(r.fecha, '%Y-%m-%d') AS fecha,
                   u.name AS recibido_por_nombre
            FROM menor m
            LEFT JOIN grupos g ON g.id = m.grupo_id
            LEFT JOIN registros_ingreso r
              ON r.menor_id = m.id AND r.fecha = CURDATE()
            LEFT JOIN user u ON u.id = r.recibido_por
            WHERE ${where}
            ORDER BY m.nombre, m.apellido_pat
        `, params);

        const [historial] = await connection.query(`
            SELECT r.id, DATE_FORMAT(r.fecha, '%Y-%m-%d') AS fecha,
                   CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS menor,
                   g.clave AS grupo_clave,
                   r.estado_fisico, r.golpes_raspaduras, r.observaciones,
                   r.estado_ingreso, u.name AS recibido_por_nombre
            FROM registros_ingreso r
            JOIN menor m ON m.id = r.menor_id
            LEFT JOIN grupos g ON g.id = m.grupo_id
            LEFT JOIN user u ON u.id = r.recibido_por
            WHERE r.fecha >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)
              AND ${where}
            ORDER BY r.fecha DESC, r.id DESC
        `, params);

        res.render("recepcion/ingresos", {
            menores,
            historial,
            resumen: resumir(menores),
            contexto,
            grupo: contexto.grupo,
            hoy,
            estadoFisicoLabels: ESTADO_FISICO_LABELS,
            estadoIngresoLabels: ESTADO_INGRESO_LABELS,
        });
    } catch (error) {
        console.error("Error obteniendo ingresos:", error);
        res.status(500).send("Error interno");
    } finally {
        connection?.release();
    }
};

export const createIngreso = async (req, res) => {
    const menorId = Number(req.body.menor_id);
    if (!Number.isInteger(menorId)) {
        return res.status(400).json({ error: "Selecciona un menor válido" });
    }

    const validacion = validarChecklistIngreso(req.body);
    if (!validacion.ok) {
        return res.status(400).json({
            error: validacion.errores.join(" "),
            errores: validacion.errores,
        });
    }

    let connection;
    try {
        connection = await db.pool.getConnection();
        await connection.beginTransaction();

        const acceso = await obtenerAccesoMenor(connection, req.user, menorId);
        if (!acceso.ok) {
            await connection.rollback();
            return res.status(acceso.status).json({ error: acceso.error });
        }

        const [existente] = await connection.query(
            "SELECT id FROM registros_ingreso WHERE menor_id = ? AND fecha = CURDATE()",
            [menorId]
        );
        if (existente.length) {
            await connection.rollback();
            return res.status(409).json({
                error: "El menor ya tiene una inspección física registrada hoy",
            });
        }

        const datos = validacion.datos;
        const [resultado] = await connection.query(`
            INSERT INTO registros_ingreso
              (fecha, menor_id, recibido_por, estado_fisico, golpes_raspaduras,
               observaciones, estado_ingreso, checklist_fisico)
            VALUES (CURDATE(), ?, ?, ?, ?, ?, ?, 1)
        `, [
            menorId,
            req.user.id,
            datos.estadoFisico,
            datos.golpesRaspaduras,
            datos.observaciones,
            datos.estadoIngreso,
        ]);

        await connection.commit();
        res.status(201).json({
            success: true,
            id: resultado.insertId,
            message: datos.estadoIngreso === "ingresado"
                ? "Checklist físico completado. Menor marcado como ingresado."
                : "Checklist físico registrado. El ingreso quedó marcado como no autorizado.",
        });
    } catch (error) {
        await connection?.rollback();
        if (error?.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                error: "El menor ya tiene una inspección física registrada hoy",
            });
        }
        console.error("Error creando ingreso:", error);
        res.status(500).json({ error: "No se pudo registrar el ingreso" });
    } finally {
        connection?.release();
    }
};
