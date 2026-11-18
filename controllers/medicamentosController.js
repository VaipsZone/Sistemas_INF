import db from "../database/db.js";
import {
    filtroMenores,
    listarMenoresVisibles,
    obtenerAccesoMenor,
    obtenerContextoAlcance,
    obtenerHoyBaseDatos,
} from "../lib/acceso.js";
import {
    horaParaMySQL,
    validarMedicamento,
} from "../lib/sprint3.js";

export const getMedicamentos = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();
        const contexto = await obtenerContextoAlcance(connection, req.user);
        const hoy = await obtenerHoyBaseDatos(connection);
        const { where, params } = filtroMenores(contexto);

        const [medicamentosHoy] = await connection.query(`
            SELECT med.id, med.menor_id, med.medicamento, med.dosis,
                   TIME_FORMAT(med.horario, '%H:%i') AS horario,
                   DATE_FORMAT(med.fecha_valida, '%Y-%m-%d') AS fecha_valida,
                   med.devuelto, DATE_FORMAT(med.fecha_devolucion, '%Y-%m-%d %H:%i') AS fecha_devolucion,
                   CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS menor,
                   g.clave AS grupo_clave,
                   u.name AS registrado_por_nombre, uv.name AS devuelto_por_nombre
            FROM medicamentos med
            JOIN menor m ON m.id = med.menor_id
            LEFT JOIN grupos g ON g.id = m.grupo_id
            LEFT JOIN user u ON u.id = med.registrado_por
            LEFT JOIN user uv ON uv.id = med.devuelto_por
            WHERE med.fecha_valida = CURDATE()
              AND ${where}
            ORDER BY med.horario, m.nombre, m.apellido_pat
        `, params);

        const [pendientesAnteriores] = await connection.query(`
            SELECT med.id, med.menor_id, med.medicamento, med.dosis,
                   TIME_FORMAT(med.horario, '%H:%i') AS horario,
                   DATE_FORMAT(med.fecha_valida, '%Y-%m-%d') AS fecha_valida,
                   CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS menor,
                   g.clave AS grupo_clave, u.name AS registrado_por_nombre
            FROM medicamentos med
            JOIN menor m ON m.id = med.menor_id
            LEFT JOIN grupos g ON g.id = m.grupo_id
            LEFT JOIN user u ON u.id = med.registrado_por
            WHERE med.fecha_valida < CURDATE()
              AND med.devuelto = 0
              AND ${where}
            ORDER BY med.fecha_valida DESC, med.horario
        `, params);

        const [historial] = await connection.query(`
            SELECT med.id, med.medicamento, med.dosis,
                   TIME_FORMAT(med.horario, '%H:%i') AS horario,
                   DATE_FORMAT(med.fecha_valida, '%Y-%m-%d') AS fecha_valida,
                   med.devuelto, DATE_FORMAT(med.fecha_devolucion, '%Y-%m-%d %H:%i') AS fecha_devolucion,
                   CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS menor,
                   g.clave AS grupo_clave,
                   u.name AS registrado_por_nombre, uv.name AS devuelto_por_nombre
            FROM medicamentos med
            JOIN menor m ON m.id = med.menor_id
            LEFT JOIN grupos g ON g.id = m.grupo_id
            LEFT JOIN user u ON u.id = med.registrado_por
            LEFT JOIN user uv ON uv.id = med.devuelto_por
            WHERE med.fecha_valida >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)
              AND ${where}
            ORDER BY med.fecha_valida DESC, med.horario DESC
        `, params);

        const menores = await listarMenoresVisibles(connection, contexto);

        res.render("enfermeria/medicamentos", {
            medicamentosHoy,
            pendientesAnteriores,
            historial,
            menores,
            contexto,
            grupo: contexto.grupo,
            hoy,
        });
    } catch (error) {
        console.error("Error obteniendo medicamentos:", error);
        res.status(500).send("Error interno");
    } finally {
        connection?.release();
    }
};

export const crearMedicamento = async (req, res) => {
    const menorId = Number(req.body.menor_id);
    if (!Number.isInteger(menorId)) {
        return res.status(400).json({ error: "Selecciona un menor válido" });
    }

    const validacion = validarMedicamento(req.body);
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
        // La fecha nunca se toma del navegador: solo es válida para hoy.
        const [resultado] = await connection.query(`
            INSERT INTO medicamentos
              (menor_id, medicamento, dosis, horario, fecha_valida, registrado_por, devuelto)
            VALUES (?, ?, ?, ?, CURDATE(), ?, 0)
        `, [
            menorId,
            datos.medicamento,
            datos.dosis,
            horaParaMySQL(datos.horario),
            req.user.id,
        ]);

        await connection.commit();
        res.status(201).json({
            success: true,
            id: resultado.insertId,
            message: "Medicamento registrado solo para el día de hoy.",
        });
    } catch (error) {
        await connection?.rollback();
        console.error("Error creando medicamento:", error);
        res.status(500).json({ error: "No se pudo registrar el medicamento" });
    } finally {
        connection?.release();
    }
};

export const devolverMedicamento = async (req, res) => {
    const medicamentoId = Number(req.params.id);
    if (!Number.isInteger(medicamentoId)) {
        return res.status(400).json({ error: "Medicamento no válido" });
    }

    let connection;
    try {
        connection = await db.pool.getConnection();
        await connection.beginTransaction();

        const [rows] = await connection.query(`
            SELECT med.id, med.menor_id, med.devuelto,
                   DATE_FORMAT(med.fecha_valida, '%Y-%m-%d') AS fecha_valida,
                   (med.fecha_valida = CURDATE()) AS es_hoy
            FROM medicamentos med
            JOIN menor m ON m.id = med.menor_id
            WHERE med.id = ?
            FOR UPDATE
        `, [medicamentoId]);

        if (!rows.length) {
            await connection.rollback();
            return res.status(404).json({ error: "Medicamento no encontrado" });
        }

        const medicamento = rows[0];
        const acceso = await obtenerAccesoMenor(connection, req.user, medicamento.menor_id);
        if (!acceso.ok) {
            await connection.rollback();
            return res.status(acceso.status).json({ error: acceso.error });
        }

        if (Number(medicamento.devuelto) === 1) {
            await connection.rollback();
            return res.status(409).json({ error: "El medicamento ya fue marcado como devuelto" });
        }
        if (Number(medicamento.es_hoy) !== 1) {
            await connection.rollback();
            return res.status(409).json({
                error: "El registro está cerrado: solo se puede devolver un medicamento del día actual",
            });
        }

        await connection.query(`
            UPDATE medicamentos
            SET devuelto = 1, devuelto_por = ?, fecha_devolucion = NOW()
            WHERE id = ?
        `, [req.user.id, medicamentoId]);

        await connection.commit();
        res.json({
            success: true,
            message: "Medicamento marcado como devuelto al tutor.",
        });
    } catch (error) {
        await connection?.rollback();
        console.error("Error devolviendo medicamento:", error);
        res.status(500).json({ error: "No se pudo registrar la devolución" });
    } finally {
        connection?.release();
    }
};
