// Sprint 4: registro diario de comedor y restricciones por grupo de edad.

import db from "../database/db.js";
import {
    filtroMenores,
    listarMenoresVisibles,
    obtenerAccesoMenor,
    obtenerContextoAlcance,
    obtenerHoyBaseDatos,
} from "../lib/acceso.js";
import { validarComedor } from "../lib/sprint4.js";
import { validarRestriccionesAlimentarias } from "../lib/restriccionesAlimentarias.js";

const etiquetaComio = (comio) => (Number(comio) === 1 ? "Comió" : "No comió");

const esAdministrativo = (user) => user?.role === "administrativo";

export const getComedor = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();
        const contexto = await obtenerContextoAlcance(connection, req.user);
        const hoy = await obtenerHoyBaseDatos(connection);
        const menoresBase = await listarMenoresVisibles(connection, contexto);

        const { where, params } = filtroMenores(contexto, "m");

        const [restricciones] = await connection.query(`
            SELECT r.menor_id, r.restriccion
            FROM menor_restricciones_alimentarias r
            JOIN menor m ON m.id = r.menor_id
            WHERE ${where}
            ORDER BY r.menor_id, r.id
        `, params);

        const [registrosHoy] = await connection.query(`
            SELECT c.menor_id, c.comio, c.observacion,
                   u.name AS registrado_por_nombre
            FROM comedor_registros c
            JOIN menor m ON m.id = c.menor_id
            LEFT JOIN user u ON u.id = c.registrado_por
            WHERE c.fecha = CURDATE()
              AND ${where}
        `, params);

        const [historialBase] = await connection.query(`
            SELECT c.id, DATE_FORMAT(c.fecha, '%Y-%m-%d') AS fecha,
                   c.comio, c.observacion,
                   CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS menor,
                   g.clave AS grupo_clave,
                   u.name AS registrado_por_nombre
            FROM comedor_registros c
            JOIN menor m ON m.id = c.menor_id
            LEFT JOIN grupos g ON g.id = m.grupo_id
            LEFT JOIN user u ON u.id = c.registrado_por
            WHERE c.fecha >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)
              AND ${where}
            ORDER BY c.fecha DESC, m.nombre, m.apellido_pat
        `, params);

        const restriccionesPorMenor = new Map();
        for (const fila of restricciones) {
            const lista = restriccionesPorMenor.get(fila.menor_id) ?? [];
            lista.push(fila.restriccion);
            restriccionesPorMenor.set(fila.menor_id, lista);
        }

        const registrosPorMenor = new Map(
            registrosHoy.map((registro) => [registro.menor_id, registro])
        );

        const menores = menoresBase.map((menor) => {
            const registro = registrosPorMenor.get(menor.id) ?? null;
            return {
                ...menor,
                restricciones: restriccionesPorMenor.get(menor.id) ?? [],
                registro,
                comio: registro ? Number(registro.comio) : null,
            };
        });

        const comieron = menores.filter((menor) => menor.comio === 1).length;
        const noComieron = menores.filter((menor) => menor.comio === 0).length;

        res.render("comedor/index", {
            hoy,
            contexto,
            grupo: contexto.grupo,
            menores,
            historial: historialBase.map((registro) => ({
                ...registro,
                comioLabel: etiquetaComio(registro.comio),
            })),
            resumen: {
                total: menores.length,
                comieron,
                noComieron,
                pendientes: menores.length - comieron - noComieron,
            },
            puedeEditarRestricciones: esAdministrativo(req.user),
        });
    } catch (error) {
        console.error("Error obteniendo el comedor:", error);
        res.status(500).send("Error interno");
    } finally {
        connection?.release();
    }
};

/**
 * Reemplaza la lista de restricciones médicas individuales de un menor.
 * Solo el personal administrativo puede registrar indicaciones médicas.
 */
const guardarRestriccionesMenor = async (req, res) => {
    if (!esAdministrativo(req.user)) {
        return res.status(403).json({
            error: "Solo el personal administrativo puede registrar restricciones médicas",
        });
    }

    const menorId = Number(req.body.menor_id);
    if (!Number.isInteger(menorId)) {
        return res.status(400).json({ error: "Selecciona un menor válido" });
    }

    const validacion = validarRestriccionesAlimentarias(req.body.restricciones);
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

        await connection.query(
            "DELETE FROM menor_restricciones_alimentarias WHERE menor_id = ?",
            [menorId]
        );

        for (const restriccion of validacion.datos.restricciones) {
            await connection.query(
                `INSERT INTO menor_restricciones_alimentarias
                   (menor_id, restriccion, registrado_por)
                 VALUES (?, ?, ?)`,
                [menorId, restriccion, req.user.id]
            );
        }

        await connection.commit();
        res.json({
            success: true,
            message: validacion.datos.restricciones.length
                ? "Restricciones médicas guardadas."
                : "Se eliminaron las restricciones médicas del menor.",
        });
    } catch (error) {
        await connection?.rollback();
        console.error("Error guardando restricciones alimentarias:", error);
        res.status(500).json({
            error: "No se pudieron guardar las restricciones médicas",
        });
    } finally {
        connection?.release();
    }
};

export const guardarComedor = async (req, res) => {
    if (req.body.accion === "restricciones") {
        return guardarRestriccionesMenor(req, res);
    }

    const menorId = Number(req.body.menor_id);
    if (!Number.isInteger(menorId)) {
        return res.status(400).json({ error: "Selecciona un menor válido" });
    }

    const validacion = validarComedor(req.body);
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

        const { comio, observacion } = validacion.datos;
        await connection.query(`
            INSERT INTO comedor_registros
              (menor_id, fecha, comio, observacion, registrado_por)
            VALUES (?, CURDATE(), ?, ?, ?)
            ON DUPLICATE KEY UPDATE
              comio = VALUES(comio),
              observacion = VALUES(observacion),
              registrado_por = VALUES(registrado_por)
        `, [menorId, comio ? 1 : 0, observacion, req.user.id]);

        await connection.commit();
        res.json({
            success: true,
            message: comio
                ? "Registro guardado: comió."
                : "Registro guardado: no comió.",
        });
    } catch (error) {
        await connection?.rollback();
        console.error("Error guardando el comedor:", error);
        res.status(500).json({ error: "No se pudo guardar el registro de comedor" });
    } finally {
        connection?.release();
    }
};
