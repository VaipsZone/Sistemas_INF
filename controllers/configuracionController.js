// Sprint 6: configuración de la cuenta.
// Permite a cualquier usuario (en especial a los tutores, cuya contraseña
// inicial es su CURP) cambiar su propia contraseña.

import db from "../database/db.js";
import { auth } from "../lib/auth.js";
import { fromNodeHeaders } from "better-auth/node";
import { esPasswordTemporal, validarCambioPassword } from "../lib/sprint6.js";

export const getConfiguracion = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();
        const [rows] = await connection.query(
            "SELECT debe_cambiar_password FROM user WHERE id = ?", [req.user.id]
        );
        res.render("configuracion/index", {
            debeCambiarPassword: esPasswordTemporal(rows[0]?.debe_cambiar_password),
            role: req.user.role,
            user: req.user,
        });
    } catch (error) {
        console.error("Error obteniendo la configuración:", error);
        res.status(500).send("Error interno");
    } finally {
        connection?.release();
    }
};

export const cambiarPassword = async (req, res) => {
    const { actual, nueva, confirmacion } = req.body;
    let connection;
    try {
        connection = await db.pool.getConnection();

        let curp = null;
        if (req.user.role === "tutor") {
            const [tutores] = await connection.query(
                "SELECT curp FROM tutores WHERE user_id = ? OR LOWER(email) = LOWER(?) LIMIT 1",
                [req.user.id, req.user.email]
            );
            curp = tutores[0]?.curp ?? null;
        }

        const validacion = validarCambioPassword({ actual, nueva, confirmacion, curp });
        if (!validacion.ok) {
            return res.status(400).json({ error: validacion.errores.join(" "), errores: validacion.errores });
        }

        try {
            await auth.api.changePassword({
                body: {
                    currentPassword: String(actual),
                    newPassword: String(nueva),
                    revokeOtherSessions: true,
                },
                headers: fromNodeHeaders(req.headers),
            });
        } catch (error) {
            console.error("Error cambiando la contraseña:", error);
            return res.status(400).json({
                error: "La contraseña actual no es correcta o no se pudo cambiar.",
            });
        }

        await connection.query(
            "UPDATE user SET debe_cambiar_password = 0 WHERE id = ?", [req.user.id]
        );

        res.json({ success: true, message: "Contraseña actualizada correctamente" });
    } catch (error) {
        console.error("Error en el cambio de contraseña:", error);
        res.status(500).json({ error: "No se pudo cambiar la contraseña" });
    } finally {
        connection?.release();
    }
};
