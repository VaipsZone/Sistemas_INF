import db from "../database/db.js";
import {
    ALCANCES,
    filtroMenores,
    obtenerContextoAlcance,
} from "../lib/acceso.js";

const alertasVacias = { insumosBajos: 0, medicamentosPendientes: 0 };

export const getMenu = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();
        const contexto = await obtenerContextoAlcance(connection, req.user);
        if (contexto.alcance === ALCANCES.NINGUNO) {
            return res.render("menu", { role: req.user.role, alertas: alertasVacias });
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
            alertas: {
                insumosBajos: Number(insumos[0]?.total ?? 0),
                medicamentosPendientes: Number(medicamentos[0]?.total ?? 0),
            },
        });
    } catch (error) {
        console.error("Error calculando alertas del menú:", error);
        res.render("menu", { role: req.user?.role, alertas: alertasVacias });
    } finally {
        connection?.release();
    }
};
