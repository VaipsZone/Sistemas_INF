// API pública de validación de la credencial digital (sin sesión).
// El QR transporta únicamente un token firmado; el servidor resuelve el tutor,
// el día vigente y las negaciones de recolección de ese día.

import db from "../database/db.js";
import { verificarTokenCredencial } from "../lib/qr.js";

/** Estado de un tutor para el día actual, reutilizable por egresos y el panel del tutor. */
export const estadoTutorDia = async (connection, tutorId) => {
    const [fechaRows] = await connection.query("SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS hoy");
    const hoy = fechaRows[0]?.hoy ?? null;

    const [tutores] = await connection.query(`
        SELECT t.id, t.curp, t.telefono, t.email,
               CONCAT(t.nombre, ' ', t.apellido_pat, ' ', t.apellido_mat) AS nombre,
               u.name AS usuario
        FROM tutores t
        LEFT JOIN user u ON u.id = t.user_id
        WHERE t.id = ?
    `, [tutorId]);
    if (!tutores.length) return null;

    const [menores] = await connection.query(`
        SELECT m.id, CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS nombre,
               mt.tipo_parentesco AS parentesco, mt.es_principal
        FROM menor_tutor mt
        JOIN menor m ON m.id = mt.menor_id
        WHERE mt.tutor_id = ? AND m.estado = 1
        ORDER BY mt.es_principal DESC, nombre
    `, [tutorId]);

    const [negaciones] = await connection.query(`
        SELECT r.menor_id, r.motivo,
               CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS menor
        FROM restricciones_recoleccion r
        JOIN menor m ON m.id = r.menor_id
        WHERE r.tutor_id = ? AND r.fecha = CURDATE()
        ORDER BY menor
    `, [tutorId]);

    const negados = negaciones.map((fila) => Number(fila.menor_id));
    const activos = menores.map((menor) => Number(menor.id));
    const parcial = negados.some((id) => activos.includes(id)) && negados.length < activos.length;
    const estado = negados.length === 0 ? "autorizado" : parcial ? "parcial" : "negado";

    return {
        tutor: {
            ...tutores[0],
            nombre: tutores[0].nombre,
        },
        fecha: hoy,
        menores: menores.map((menor) => ({
            ...menor,
            es_principal: Number(menor.es_principal) === 1,
            autorizado: !negados.includes(Number(menor.id)),
        })),
        negaciones,
        estado,
        autorizado: negados.length === 0,
    };
};

/** GET /api/validacion/:token — sin sesión, responde JSON. */
export const validarCredencialQR = async (req, res) => {
    res.set("Cache-Control", "no-store");
    let connection;
    try {
        connection = await db.pool.getConnection();
        const [fechaRows] = await connection.query("SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS hoy");
        const hoy = fechaRows[0]?.hoy ?? null;

        const verificacion = verificarTokenCredencial(req.params.token, hoy);
        if (!verificacion.ok) {
            return res.status(401).json({ ok: false, error: verificacion.error });
        }

        const estado = await estadoTutorDia(connection, verificacion.tutorId);
        if (!estado) {
            return res.status(404).json({ ok: false, error: "La credencial no corresponde a un tutor vigente" });
        }

        const mensaje = estado.autorizado
            ? "Credencial vigente: el tutor está autorizado para recoger a sus menores hoy."
            : `Credencial vigente, pero con recolección negada hoy${estado.negaciones.length ? `: ${estado.negaciones.map((n) => n.menor).join(", ")}` : ""}. Verifica antes de entregar.`;

        return res.json({
            ok: true,
            estado: estado.estado,
            autorizado: estado.autorizado,
            fecha: estado.fecha,
            tutor: estado.tutor,
            menores: estado.menores,
            negaciones: estado.negaciones,
            mensaje,
        });
    } catch (error) {
        console.error("Error validando credencial QR:", error);
        return res.status(500).json({ ok: false, error: "No se pudo validar la credencial" });
    } finally {
        connection?.release();
    }
};
