import db from "../database/db.js";
import {
    filtroMenores,
    obtenerAccesoMenor,
    obtenerContextoAlcance,
    obtenerHoyBaseDatos,
} from "../lib/acceso.js";
import {
    badgeEstadoReporte,
    ESTADOS_REPORTE,
    etiquetaEstadoReporte,
    etiquetasSintomas,
    validarReporteSalud,
} from "../lib/sprint4.js";

export const getReportes = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();
        const contexto = await obtenerContextoAlcance(connection, req.user);
        const hoy = await obtenerHoyBaseDatos(connection);
        const { where, params } = filtroMenores(contexto);

        const [filas] = await connection.query(`
            SELECT r.id, r.menor_id, r.sintomas, r.descripcion, r.estado,
                   DATE_FORMAT(r.fecha_reporte, '%Y-%m-%d %H:%i') AS fecha_reporte,
                   DATE_FORMAT(r.fecha_atencion, '%Y-%m-%d %H:%i') AS fecha_atencion,
                   r.nota_atencion,
                   CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS menor,
                   g.clave AS grupo_clave,
                   ur.name AS reportado_por_nombre,
                   ua.name AS atendido_por_nombre
            FROM reportes_salud r
            JOIN menor m ON m.id = r.menor_id
            LEFT JOIN grupos g ON g.id = m.grupo_id
            LEFT JOIN user ur ON ur.id = r.reportado_por
            LEFT JOIN user ua ON ua.id = r.atendido_por
            WHERE ${where}
            ORDER BY FIELD(r.estado, 'pendiente', 'en_atencion', 'atendido'),
                     r.fecha_reporte DESC
            LIMIT 200
        `, params);

        const reportes = filas.map((fila) => ({
            ...fila,
            sintomasTexto: etiquetasSintomas(fila.sintomas),
            estadoLabel: etiquetaEstadoReporte(fila.estado),
            estadoBadge: badgeEstadoReporte(fila.estado),
        }));

        let pendientes = 0;
        let enAtencion = 0;
        let atendidosHoy = 0;
        const [[contadores]] = await connection.query(`
            SELECT COALESCE(SUM(r.estado = 'pendiente'), 0) AS pendientes,
                   COALESCE(SUM(r.estado = 'en_atencion'), 0) AS enAtencion,
                   COALESCE(SUM(r.estado = 'atendido' AND DATE(r.fecha_atencion) = CURDATE()), 0) AS atendidosHoy
            FROM reportes_salud r
            JOIN menor m ON m.id = r.menor_id
            WHERE ${where}
        `, params);

        pendientes = Number(contadores?.pendientes) || 0;
        enAtencion = Number(contadores?.enAtencion) || 0;
        atendidosHoy = Number(contadores?.atendidosHoy) || 0;

        res.render("enfermeria/reportes", {
            reportes,
            contadores: { pendientes, enAtencion, atendidosHoy },
            contexto,
            grupo: contexto.grupo,
            hoy,
        });
    } catch (error) {
        console.error("Error obteniendo reportes de salud:", error);
        res.status(500).send("Error interno");
    } finally {
        connection?.release();
    }
};

export const crearReporte = async (req, res) => {
    const menorId = Number(req.body.menor_id);
    if (!Number.isInteger(menorId)) {
        return res.status(400).json({ error: "Selecciona un menor válido" });
    }

    const validacion = validarReporteSalud(req.body);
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

        const datos = validacion.datos;
        // El estado y la fecha los asigna la base: nunca se confía en el navegador.
        const [resultado] = await connection.query(`
            INSERT INTO reportes_salud (menor_id, sintomas, descripcion, reportado_por)
            VALUES (?, ?, ?, ?)
        `, [
            menorId,
            datos.sintomas.join(","),
            datos.descripcion,
            req.user.id,
        ]);

        await connection.commit();
        res.status(201).json({
            success: true,
            id: resultado.insertId,
            message: "Reporte enviado a Enfermería.",
        });
    } catch (error) {
        await connection?.rollback();
        console.error("Error creando reporte de salud:", error);
        res.status(500).json({ error: "No se pudo enviar el reporte" });
    } finally {
        connection?.release();
    }
};

export const iniciarAtencion = async (req, res) => {
    const reporteId = Number(req.params.id);
    if (!Number.isInteger(reporteId)) {
        return res.status(400).json({ error: "Reporte no válido" });
    }

    let connection;
    try {
        connection = await db.pool.getConnection();
        await connection.beginTransaction();

        const [rows] = await connection.query(
            "SELECT id, menor_id, estado FROM reportes_salud WHERE id = ? FOR UPDATE",
            [reporteId]
        );

        if (!rows.length) {
            await connection.rollback();
            return res.status(404).json({ error: "Reporte no encontrado" });
        }

        const reporte = rows[0];
        if (reporte.estado === ESTADOS_REPORTE.ATENDIDO) {
            await connection.rollback();
            return res.status(409).json({ error: "El reporte ya fue atendido" });
        }

        if (reporte.estado === ESTADOS_REPORTE.EN_ATENCION) {
            await connection.commit();
            return res.json({
                success: true,
                message: "El reporte ya está en atención.",
            });
        }

        await connection.query(`
            UPDATE reportes_salud
            SET estado = 'en_atencion', atendido_por = ?, fecha_atencion = NOW()
            WHERE id = ?
        `, [req.user.id, reporteId]);

        await connection.commit();
        res.json({ success: true, message: "Reporte tomado por Enfermería." });
    } catch (error) {
        await connection?.rollback();
        console.error("Error iniciando atención del reporte:", error);
        res.status(500).json({ error: "No se pudo iniciar la atención" });
    } finally {
        connection?.release();
    }
};

export const cerrarReporte = async (req, res) => {
    const reporteId = Number(req.params.id);
    if (!Number.isInteger(reporteId)) {
        return res.status(400).json({ error: "Reporte no válido" });
    }

    const nota = typeof req.body?.nota === "string" ? req.body.nota.trim() : "";
    if (nota.length < 5 || nota.length > 500) {
        return res.status(400).json({
            error: "Escribe una nota de atención de al menos 5 caracteres",
        });
    }

    let connection;
    try {
        connection = await db.pool.getConnection();
        await connection.beginTransaction();

        const [rows] = await connection.query(
            "SELECT id, menor_id, estado FROM reportes_salud WHERE id = ? FOR UPDATE",
            [reporteId]
        );

        if (!rows.length) {
            await connection.rollback();
            return res.status(404).json({ error: "Reporte no encontrado" });
        }

        if (rows[0].estado === ESTADOS_REPORTE.ATENDIDO) {
            await connection.rollback();
            return res.status(409).json({ error: "El reporte ya fue cerrado" });
        }

        await connection.query(`
            UPDATE reportes_salud
            SET estado = 'atendido', nota_atencion = ?, atendido_por = ?, fecha_atencion = NOW()
            WHERE id = ?
        `, [nota, req.user.id, reporteId]);

        await connection.commit();
        res.json({
            success: true,
            message: "Reporte cerrado y notificado al encargado.",
        });
    } catch (error) {
        await connection?.rollback();
        console.error("Error cerrando reporte de salud:", error);
        res.status(500).json({ error: "No se pudo cerrar el reporte" });
    } finally {
        connection?.release();
    }
};
