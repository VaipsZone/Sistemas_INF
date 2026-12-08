// Sprint 6: autorizaciones de recolección diaria.
// Por defecto todos los tutores relacionados con un menor están autorizados a
// recogerlo. Solo una negación explícita del día (restricciones_recoleccion)
// lo bloquea. El registro de la entrega y los reportes tardíos viven aquí y
// son exclusivos del área administrativa.

import db from "../database/db.js";
import {
    HORA_LIMITE_ENTREGA_TEXTO,
    LIMITE_REPORTES_TARDIOS,
    evaluarAutorizacionRecoleccion,
    evaluarEntrega,
} from "../lib/sprint6.js";

const esAdministrativo = (user) => user?.role === "administrativo";

const enteros = (...valores) =>
    valores.every((valor) => Number.isInteger(valor) && valor > 0);

const textoOpcional = (valor, max) => {
    if (typeof valor !== "string") return null;
    const limpio = valor.trim();
    if (!limpio) return null;
    return limpio.slice(0, max);
};

export const getAutorizaciones = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();

        const [grupos] = await connection.query(`
            SELECT id, clave, nombre, edad_min_meses
            FROM grupos
            ORDER BY edad_min_meses
        `);

        const grupoId = Number(req.query.grupo_id);
        const filtrarPorGrupo = Number.isInteger(grupoId) && grupoId > 0;
        const filtroGrupo = filtrarPorGrupo ? "AND m.grupo_id = ?" : "";
        const params = filtrarPorGrupo ? [grupoId] : [];

        const [menores] = await connection.query(`
            SELECT m.id,
                   CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS nombre,
                   m.grupo_id, g.clave AS grupo_clave, g.nombre AS grupo_nombre
            FROM menor m
            LEFT JOIN grupos g ON g.id = m.grupo_id
            WHERE m.estado = 1
              ${filtroGrupo}
            ORDER BY (g.edad_min_meses IS NULL), g.edad_min_meses, m.nombre, m.apellido_pat
        `, params);

        const [tutores] = await connection.query(`
            SELECT mt.menor_id, t.id, t.nombre, t.apellido_pat, t.apellido_mat,
                   mt.es_principal,
                   (r.id IS NOT NULL) AS denegada,
                   r.motivo
            FROM menor_tutor mt
            JOIN tutores t ON t.id = mt.tutor_id
            JOIN menor m ON m.id = mt.menor_id
            LEFT JOIN restricciones_recoleccion r
              ON r.menor_id = mt.menor_id
             AND r.tutor_id = mt.tutor_id
             AND r.fecha = CURDATE()
            WHERE m.estado = 1
              ${filtroGrupo}
            ORDER BY mt.es_principal DESC, t.nombre, t.apellido_pat
        `, params);

        const tutoresPorMenor = new Map();
        for (const tutor of tutores) {
            const lista = tutoresPorMenor.get(tutor.menor_id) ?? [];
            lista.push({
                ...tutor,
                es_principal: Number(tutor.es_principal) === 1,
                denegada: Number(tutor.denegada) === 1,
            });
            tutoresPorMenor.set(tutor.menor_id, lista);
        }

        const menoresConTutores = menores.map((menor) => {
            const relacionados = tutoresPorMenor.get(menor.id) ?? [];
            return {
                ...menor,
                tutores: relacionados,
                autorizados: relacionados.filter((tutor) => !tutor.denegada).length,
                denegados: relacionados.filter((tutor) => tutor.denegada).length,
            };
        });

        const [denegadasRows] = await connection.query(`
            SELECT COUNT(*) AS total
            FROM restricciones_recoleccion r
            JOIN menor m ON m.id = r.menor_id
            WHERE r.fecha = CURDATE()
              ${filtroGrupo}
        `, params);

        const [alertasRows] = await connection.query(`
            SELECT COUNT(*) AS total FROM (
                SELECT r.menor_id
                FROM reportes_entrega_tardia r
                JOIN menor m ON m.id = r.menor_id
                WHERE 1 = 1
                  ${filtroGrupo}
                GROUP BY r.menor_id
                HAVING COUNT(*) >= ?
            ) alertas
        `, [...params, LIMITE_REPORTES_TARDIOS]);

        const [entregasHoy] = await connection.query(`
            SELECT e.id, DATE_FORMAT(e.hora_entrega, '%H:%i') AS hora,
                   e.es_tardia,
                   CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS menor,
                   CONCAT(t.nombre, ' ', t.apellido_pat, ' ', t.apellido_mat) AS tutor,
                   u.name AS registrado_por_nombre
            FROM registros_entrega e
            JOIN menor m ON m.id = e.menor_id
            JOIN tutores t ON t.id = e.tutor_id
            LEFT JOIN user u ON u.id = e.registrado_por
            WHERE e.fecha = CURDATE()
              ${filtroGrupo}
            ORDER BY e.hora_entrega DESC, e.id DESC
        `, params);

        const [reportesTardios] = await connection.query(`
            SELECT r.id, DATE_FORMAT(r.fecha, '%Y-%m-%d') AS fecha,
                   DATE_FORMAT(r.hora_entrega, '%H:%i') AS hora,
                   r.motivo,
                   CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS menor,
                   CONCAT(t.nombre, ' ', t.apellido_pat, ' ', t.apellido_mat) AS tutor
            FROM reportes_entrega_tardia r
            JOIN menor m ON m.id = r.menor_id
            JOIN tutores t ON t.id = r.tutor_id
            WHERE 1 = 1
              ${filtroGrupo}
            ORDER BY r.fecha DESC, r.id DESC
            LIMIT 20
        `, params);

        const [fechaRows] = await connection.query("SELECT CURDATE() AS hoy");

        res.render("admin/autorizaciones", {
            grupos,
            menores: menoresConTutores,
            entregasHoy,
            reportesTardios,
            fecha: fechaRows[0]?.hoy ?? null,
            horaLimite: HORA_LIMITE_ENTREGA_TEXTO,
            limiteReportes: LIMITE_REPORTES_TARDIOS,
            grupoSeleccionado: filtrarPorGrupo ? grupoId : "",
            resumen: {
                total: menoresConTutores.length,
                conTutores: menoresConTutores.filter((menor) => menor.tutores.length > 0).length,
                denegados: Number(denegadasRows[0]?.total ?? 0),
                sinTutores: menoresConTutores.filter((menor) => menor.tutores.length === 0).length,
                alertasLegales: Number(alertasRows[0]?.total ?? 0),
            },
        });
    } catch (error) {
        console.error("Error obteniendo autorizaciones:", error);
        res.status(500).send("Error interno");
    } finally {
        connection?.release();
    }
};

export const verifyAutorizacion = async (req, res) => {
    if (!esAdministrativo(req.user)) {
        return res.status(403).json({ error: "Solo el área administrativa puede verificar autorizaciones" });
    }

    const menorId = Number(req.body.menor_id);
    const tutorId = Number(req.body.tutor_id);
    if (!enteros(menorId, tutorId)) {
        return res.status(400).json({ error: "Menor y tutor son obligatorios" });
    }

    let connection;
    try {
        connection = await db.pool.getConnection();
        const [minor] = await connection.query("SELECT estado FROM menor WHERE id = ?", [menorId]);
        if (!minor.length) return res.status(404).json({ error: "Menor no encontrado" });
        if (Number(minor[0].estado) !== 1) {
            return res.status(409).json({ error: "No se puede autorizar un menor inactivo o dado de baja" });
        }

        const [relation] = await connection.query(
            "SELECT 1 FROM menor_tutor WHERE menor_id = ? AND tutor_id = ?", [menorId, tutorId]
        );
        const [restriccion] = await connection.query(`
            SELECT 1 FROM restricciones_recoleccion
            WHERE menor_id = ? AND tutor_id = ? AND fecha = CURDATE()
        `, [menorId, tutorId]);

        const evaluacion = evaluarAutorizacionRecoleccion({
            relacionado: relation.length > 0,
            denegada: restriccion.length > 0,
        });

        if (!evaluacion.autorizado) {
            await connection.query(
                "INSERT INTO intentos_recoleccion (menor_id, tutor_id, fecha_intento, motivo) VALUES (?, ?, CURDATE(), ?)",
                [menorId, tutorId, evaluacion.motivo]
            );
            return res.status(403).json({ error: evaluacion.motivo });
        }

        res.json({ success: true, message: "Recolección autorizada para hoy" });
    } catch (error) {
        console.error("Error registrando autorización:", error);
        res.status(500).json({ error: "No se pudo registrar la autorización" });
    } finally {
        connection?.release();
    }
};

export const denegarAutorizacion = async (req, res) => {
    if (!esAdministrativo(req.user)) {
        return res.status(403).json({ error: "Solo el área administrativa puede negar autorizaciones" });
    }

    const menorId = Number(req.body.menor_id);
    const tutorId = Number(req.body.tutor_id);
    const motivo = textoOpcional(req.body.motivo, 255);
    if (!enteros(menorId, tutorId)) {
        return res.status(400).json({ error: "Menor y tutor son obligatorios" });
    }

    let connection;
    try {
        connection = await db.pool.getConnection();
        await connection.beginTransaction();

        const [minor] = await connection.query("SELECT estado FROM menor WHERE id = ?", [menorId]);
        if (!minor.length) {
            await connection.rollback();
            return res.status(404).json({ error: "Menor no encontrado" });
        }
        if (Number(minor[0].estado) !== 1) {
            await connection.rollback();
            return res.status(409).json({ error: "No se puede negar la autorización de un menor inactivo" });
        }

        const [relation] = await connection.query(
            "SELECT 1 FROM menor_tutor WHERE menor_id = ? AND tutor_id = ?", [menorId, tutorId]
        );
        if (!relation.length) {
            await connection.rollback();
            return res.status(400).json({ error: "El tutor seleccionado no está relacionado con el menor" });
        }

        await connection.query(`
            INSERT INTO restricciones_recoleccion (menor_id, tutor_id, denegado_por_tutor_id, motivo, fecha)
            VALUES (?, ?, NULL, ?, CURDATE())
            ON DUPLICATE KEY UPDATE motivo = VALUES(motivo), denegado_por_tutor_id = NULL
        `, [menorId, tutorId, motivo]);

        await connection.commit();
        res.status(201).json({ success: true, message: "Autorización de recolección negada para hoy." });
    } catch (error) {
        await connection?.rollback();
        console.error("Error negando autorización:", error);
        res.status(500).json({ error: "No se pudo negar la autorización" });
    } finally {
        connection?.release();
    }
};

export const restablecerAutorizacion = async (req, res) => {
    if (!esAdministrativo(req.user)) {
        return res.status(403).json({ error: "Solo el área administrativa puede restablecer autorizaciones" });
    }

    const menorId = Number(req.body.menor_id);
    const tutorId = Number(req.body.tutor_id);
    if (!enteros(menorId, tutorId)) {
        return res.status(400).json({ error: "Menor y tutor son obligatorios" });
    }

    let connection;
    try {
        connection = await db.pool.getConnection();
        const [resultado] = await connection.query(`
            DELETE FROM restricciones_recoleccion
            WHERE menor_id = ? AND tutor_id = ? AND fecha = CURDATE()
        `, [menorId, tutorId]);

        res.json({
            success: true,
            message: resultado.affectedRows
                ? "Autorización restablecida para hoy."
                : "El tutor ya estaba autorizado para hoy.",
        });
    } catch (error) {
        console.error("Error restableciendo autorización:", error);
        res.status(500).json({ error: "No se pudo restablecer la autorización" });
    } finally {
        connection?.release();
    }
};

/**
 * Registra la salida de un menor. Después de las 16:00 (hora del servidor) la
 * entrega queda marcada como tardía y genera un reporte; al tercero se activa
 * la alerta legal.
 */
export const registrarEntrega = async (req, res) => {
    if (!esAdministrativo(req.user)) {
        return res.status(403).json({ error: "Solo el área administrativa puede registrar entregas" });
    }

    const menorId = Number(req.body.menor_id);
    const tutorId = Number(req.body.tutor_id);
    const motivo = textoOpcional(req.body.motivo, 255);
    if (!enteros(menorId, tutorId)) {
        return res.status(400).json({ error: "Menor y tutor son obligatorios" });
    }

    let connection;
    try {
        connection = await db.pool.getConnection();
        await connection.beginTransaction();

        const [minor] = await connection.query("SELECT estado FROM menor WHERE id = ?", [menorId]);
        if (!minor.length) {
            await connection.rollback();
            return res.status(404).json({ error: "Menor no encontrado" });
        }
        if (Number(minor[0].estado) !== 1) {
            await connection.rollback();
            return res.status(409).json({ error: "El menor está inactivo o dado de baja" });
        }

        const [relation] = await connection.query(
            "SELECT 1 FROM menor_tutor WHERE menor_id = ? AND tutor_id = ?", [menorId, tutorId]
        );
        if (!relation.length) {
            await connection.rollback();
            return res.status(400).json({ error: "El tutor seleccionado no está relacionado con el menor" });
        }

        // Un egreso solo existe si ese menor fue ingresado hoy.
        const [ingreso] = await connection.query(`
            SELECT 1 FROM registros_ingreso
            WHERE menor_id = ? AND fecha = CURDATE() AND estado_ingreso = 'ingresado'
            LIMIT 1
        `, [menorId]);
        if (!ingreso.length) {
            await connection.rollback();
            return res.status(409).json({ error: "El menor no tiene un ingreso registrado hoy; regístralo antes de autorizar la salida" });
        }

        const [restriccion] = await connection.query(`
            SELECT 1 FROM restricciones_recoleccion
            WHERE menor_id = ? AND tutor_id = ? AND fecha = CURDATE()
        `, [menorId, tutorId]);
        if (restriccion.length) {
            await connection.rollback();
            return res.status(403).json({ error: "La autorización de este tutor fue negada para hoy" });
        }

        const [horaRows] = await connection.query(
            "SELECT TIME_FORMAT(CURTIME(), '%H:%i:%s') AS hora"
        );
        const hora = horaRows[0]?.hora ?? null;

        const [previosRows] = await connection.query(
            "SELECT COUNT(*) AS total FROM reportes_entrega_tardia WHERE menor_id = ?", [menorId]
        );
        const evaluacion = evaluarEntrega({
            hora,
            reportesPrevios: Number(previosRows[0]?.total ?? 0),
        });
        if (evaluacion.tardia && !motivo) {
            await connection.rollback();
            return res.status(400).json({ error: "Las entregas después de las 16:00 requieren un motivo" });
        }

        const esTercero = req.body.es_tercero === true || req.body.es_tercero === "true";
        const terceroNombre = esTercero ? textoOpcional(req.body.tercero_nombre, 150) : null;
        const terceroDocumento = esTercero ? textoOpcional(req.body.tercero_documento, 50) : null;
        const terceroParentesco = esTercero ? textoOpcional(req.body.tercero_parentesco, 50) : null;
        const codigoVerificacionGuardado = textoOpcional(req.body.codigo_verificacion, 10);

        await connection.query(`
            INSERT INTO registros_entrega
              (menor_id, tutor_id, fecha, hora_entrega, es_tardia, registrado_por,
               tercero_nombre, tercero_documento, tercero_parentesco,
               codigo_verificacion, medicamentos_pendientes_aceptados)
            VALUES (?, ?, CURDATE(), ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
            menorId, tutorId, hora, evaluacion.tardia ? 1 : 0, req.user.id,
            terceroNombre, terceroDocumento, terceroParentesco,
            codigoVerificacionGuardado,
            req.body.medicamentos_pendientes_aceptados ? 1 : 0,
        ]);

        if (evaluacion.generarReporte) {
            await connection.query(`
                INSERT INTO reportes_entrega_tardia
                  (menor_id, tutor_id, fecha, hora_entrega, motivo, reportado_por)
                VALUES (?, ?, CURDATE(), ?, ?, ?)
            `, [
                menorId,
                tutorId,
                hora,
                motivo || "Entrega fuera del horario (después de las 16:00)",
                req.user.id,
            ]);
        }

        await connection.commit();
        res.status(201).json({
            success: true,
            tardia: evaluacion.tardia,
            conteo: evaluacion.conteo,
            alertaLegal: evaluacion.alertaLegal,
            mensaje: evaluacion.mensaje,
        });
    } catch (error) {
        await connection?.rollback();
        if (error?.code === "ER_DUP_ENTRY") {
            return res.status(409).json({ error: "El menor ya tiene una salida registrada hoy" });
        }
        console.error("Error registrando entrega:", error);
        res.status(500).json({ error: "No se pudo registrar la entrega" });
    } finally {
        connection?.release();
    }
};
