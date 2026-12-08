// Sprint 6: panel del tutor/padre.
// Todos los tutores están autorizados a recoger por defecto; solo un tutor
// principal puede negar o restablecer la recolección de otro tutor del menor.

import db from "../database/db.js";
import QRCode from "qrcode";
import { emitirTokenCredencial, urlValidacion, codigoVerificacion } from "../lib/qr.js";
import { estadoTutorDia } from "./validacionController.js";

const fechaServidor = async (connection) => {
    const [rows] = await connection.query("SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS hoy");
    return rows[0]?.hoy ?? null;
};

const getTutorForUser = async (connection, user) => {
    const [rows] = await connection.query(
        "SELECT id FROM tutores WHERE user_id = ? OR LOWER(email) = LOWER(?) LIMIT 1",
        [user.id, user.email]
    );
    return rows[0];
};

const enteros = (...valores) => valores.every((valor) => Number.isInteger(valor) && valor > 0);

const textoOpcional = (valor, max) => {
    if (typeof valor !== "string") return null;
    const limpio = valor.trim();
    return limpio ? limpio.slice(0, max) : null;
};

/**
 * Comprueba que el tutor autenticado sea el principal del menor y que el
 * tutor destino esté relacionado. Devuelve { error } cuando debe rechazarse.
 */
const prepararGestion = async (connection, user, menorId, tutorId) => {
    const tutor = await getTutorForUser(connection, user);
    if (!tutor) {
        return { error: { status: 403, message: "Tu cuenta no está vinculada a un tutor" } };
    }

    const [principal] = await connection.query(`
        SELECT 1 FROM menor_tutor
        WHERE menor_id = ? AND tutor_id = ? AND es_principal = 1
    `, [menorId, tutor.id]);
    if (!principal.length) {
        return { error: { status: 403, message: "Solo el tutor principal puede gestionar autorizaciones" } };
    }

    const [minor] = await connection.query("SELECT estado FROM menor WHERE id = ?", [menorId]);
    if (!minor.length) {
        return { error: { status: 404, message: "Menor no encontrado" } };
    }
    if (Number(minor[0].estado) !== 1) {
        return { error: { status: 409, message: "El menor está inactivo o dado de baja" } };
    }

    const [relation] = await connection.query(
        "SELECT 1 FROM menor_tutor WHERE menor_id = ? AND tutor_id = ?", [menorId, tutorId]
    );
    if (!relation.length) {
        return { error: { status: 400, message: "El tutor seleccionado no está relacionado con el menor" } };
    }

    return { tutor };
};

export const getTutorDashboard = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();
        const tutor = await getTutorForUser(connection, req.user);
        if (!tutor) return res.status(403).send("Tu cuenta no está vinculada a un tutor");
        await connection.query("UPDATE tutores SET user_id = ? WHERE id = ? AND user_id IS NULL", [req.user.id, tutor.id]);

        const [datosTutor] = await connection.query(`
            SELECT id, nombre, apellido_pat, apellido_mat, curp, telefono, email
            FROM tutores WHERE id = ? LIMIT 1
        `, [tutor.id]);

        const fecha = await fechaServidor(connection);
        const [menores] = await connection.query(`
            SELECT m.id, m.foto,
                   CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS nombre,
                   mt.tipo_parentesco AS parentesco,
                   mt.es_principal,
                   NOT EXISTS (
                     SELECT 1 FROM restricciones_recoleccion r
                     WHERE r.menor_id = m.id AND r.tutor_id = ? AND r.fecha = CURDATE()
                   ) AS puede_recoger_hoy
            FROM menor_tutor mt
            JOIN menor m ON m.id = mt.menor_id
            WHERE mt.tutor_id = ? AND m.estado = 1
            ORDER BY nombre
        `, [tutor.id, tutor.id]);

        const [relaciones] = await connection.query(`
            SELECT mt.menor_id, mt.es_principal, t.id,
                   CONCAT(t.nombre, ' ', t.apellido_pat, ' ', t.apellido_mat) AS nombre,
                   (r.id IS NOT NULL) AS denegada
            FROM menor_tutor mt
            JOIN tutores t ON t.id = mt.tutor_id
            LEFT JOIN restricciones_recoleccion r
              ON r.menor_id = mt.menor_id
             AND r.tutor_id = mt.tutor_id
             AND r.fecha = CURDATE()
            WHERE mt.menor_id IN (
                SELECT menor_id FROM menor_tutor WHERE tutor_id = ?
            )
            ORDER BY mt.es_principal DESC, nombre
        `, [tutor.id]);

        const tutorsByMinor = new Map();
        for (const relation of relaciones) {
            const lista = tutorsByMinor.get(relation.menor_id) ?? [];
            lista.push({
                ...relation,
                es_principal: Number(relation.es_principal) === 1,
                denegada: Number(relation.denegada) === 1,
            });
            tutorsByMinor.set(relation.menor_id, lista);
        }

        for (const menor of menores) {
            menor.es_principal = Number(menor.es_principal) === 1;
            menor.puede_recoger_hoy = Number(menor.puede_recoger_hoy) === 1;
            menor.tutores = tutorsByMinor.get(menor.id) || [];
        }

        const estadoDia = await estadoTutorDia(connection, tutor.id);
        const fechaCredencial = estadoDia?.fecha || fecha || (await fechaServidor(connection));
        const token = emitirTokenCredencial(tutor.id, fechaCredencial);
        const url = urlValidacion(req, token);
        const qrSvg = await QRCode.toString(url, {
            type: "svg",
            margin: 1,
            width: 180,
            color: { dark: "#123a56", light: "#ffffff" },
        });
        const datos = datosTutor[0] ?? {};
        const credencial = {
            nombre: [datos.nombre, datos.apellido_pat, datos.apellido_mat].filter(Boolean).join(" "),
            curp: datos.curp ?? "",
            correo: datos.email ?? req.user?.email ?? "",
            telefono: datos.telefono ?? "",
            foto: datos.foto ?? null,
            fecha: fechaCredencial,
            estado: estadoDia?.estado ?? "autorizado",
            autorizado: estadoDia?.autorizado ?? true,
            menores: (estadoDia?.menores ?? menores).map((menor) => ({
                id: menor.id,
                nombre: menor.nombre,
                parentesco: menor.parentesco ?? "",
            })),
            url,
            qrSvg,
            codigo: codigoVerificacion(tutor.id, fechaCredencial),
        };

        res.render("tutor/dashboard", {
            menores,
            tutorId: tutor.id,
            puedeGestionar: true,
            fecha,
            credencial,
        });
    } catch (error) {
        console.error("Error obteniendo dashboard del tutor:", error);
        res.status(500).send("Error interno");
    } finally {
        connection?.release();
    }
};

export const denegarRecoleccion = async (req, res) => {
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

        const gestion = await prepararGestion(connection, req.user, menorId, tutorId);
        if (gestion.error) {
            await connection.rollback();
            return res.status(gestion.error.status).json({ error: gestion.error.message });
        }

        await connection.query(`
            INSERT INTO restricciones_recoleccion (menor_id, tutor_id, denegado_por_tutor_id, motivo, fecha)
            VALUES (?, ?, ?, ?, CURDATE())
            ON DUPLICATE KEY UPDATE
              motivo = VALUES(motivo),
              denegado_por_tutor_id = VALUES(denegado_por_tutor_id)
        `, [menorId, tutorId, gestion.tutor.id, motivo]);

        await connection.commit();
        res.status(201).json({ success: true, message: "Recolección negada a este tutor para hoy." });
    } catch (error) {
        await connection?.rollback();
        console.error("Error negando recolección:", error);
        res.status(500).json({ error: "No se pudo negar la recolección" });
    } finally {
        connection?.release();
    }
};

export const restablecerRecoleccion = async (req, res) => {
    const menorId = Number(req.body.menor_id);
    const tutorId = Number(req.body.tutor_id);
    if (!enteros(menorId, tutorId)) {
        return res.status(400).json({ error: "Menor y tutor son obligatorios" });
    }

    let connection;
    try {
        connection = await db.pool.getConnection();
        await connection.beginTransaction();

        const gestion = await prepararGestion(connection, req.user, menorId, tutorId);
        if (gestion.error) {
            await connection.rollback();
            return res.status(gestion.error.status).json({ error: gestion.error.message });
        }

        const [resultado] = await connection.query(`
            DELETE FROM restricciones_recoleccion
            WHERE menor_id = ? AND tutor_id = ? AND fecha = CURDATE()
        `, [menorId, tutorId]);

        await connection.commit();
        res.json({
            success: true,
            message: resultado.affectedRows
                ? "Recolección restablecida para este tutor hoy."
                : "El tutor ya estaba autorizado para hoy.",
        });
    } catch (error) {
        await connection?.rollback();
        console.error("Error restableciendo recolección:", error);
        res.status(500).json({ error: "No se pudo restablecer la recolección" });
    } finally {
        connection?.release();
    }
};
