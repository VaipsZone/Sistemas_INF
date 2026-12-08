import db from "../database/db.js";
import {
    ALCANCES,
    filtroMenores,
    obtenerContextoAlcance,
} from "../lib/acceso.js";
import { esPasswordTemporal } from "../lib/sprint6.js";

const alertasVacias = { insumosBajos: 0, medicamentosPendientes: 0 };

export const getMenu = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();

        // Sprint 6: aviso de contraseña temporal (CURP) para tutores/padres.
        const [passwordRows] = await connection.query(
            "SELECT debe_cambiar_password FROM user WHERE id = ?", [req.user.id]
        );
        const debeCambiarPassword = esPasswordTemporal(passwordRows[0]?.debe_cambiar_password);

        const contexto = await obtenerContextoAlcance(connection, req.user);
        if (contexto.alcance === ALCANCES.NINGUNO) {
            return res.render("menu", {
                role: req.user.role,
                alertas: alertasVacias,
                debeCambiarPassword,
            });
        }

        const { where, params } = filtroMenores(contexto);

        const [insumos] = await connection.query(`
            SELECT COUNT(*) AS total
            FROM insumos i
            JOIN menor m ON m.id = i.menor_id
            WHERE ${where} AND i.cantidad_disponible <= i.cantidad_minima
        `, params);

        const [medicamentos] = await connection.query(`
            SELECT COUNT(*) AS total
            FROM medicamentos med
            JOIN menor m ON m.id = med.menor_id
            WHERE ${where}
              AND med.fecha_valida < CURDATE()
              AND med.devuelto = 0
        `, params);

        res.render("menu", {
            role: req.user.role,
            debeCambiarPassword,
            alertas: {
                insumosBajos: Number(insumos[0]?.total ?? 0),
                medicamentosPendientes: Number(medicamentos[0]?.total ?? 0),
            },
        });
    } catch (error) {
        console.error("Error calculando alertas del menú:", error);
        res.render("menu", { role: req.user?.role, alertas: alertasVacias, debeCambiarPassword: false });
    } finally {
        connection?.release();
    }
};
