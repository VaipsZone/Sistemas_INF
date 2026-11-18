import db from "../database/db.js";
import {
    filtroMenores,
    listarMenoresVisibles,
    obtenerAccesoMenor,
    obtenerContextoAlcance,
} from "../lib/acceso.js";
import {
    TIPOS_INSUMO,
    estaAgotado,
    estaBajoStock,
    formatearCantidad,
    resumenStock,
    validarCantidad,
    validarConsumo,
    validarInsumo,
} from "../lib/sprint3.js";

const enriquecer = (insumo) => ({
    ...insumo,
    bajoStock: estaBajoStock(insumo.cantidad_disponible, insumo.cantidad_minima),
    agotado: estaAgotado(insumo.cantidad_disponible),
    disponibleTexto: formatearCantidad(insumo.cantidad_disponible),
    minimoTexto: formatearCantidad(insumo.cantidad_minima),
    consumoTexto: formatearCantidad(insumo.consumo_diario),
});

export const getInsumos = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();
        const contexto = await obtenerContextoAlcance(connection, req.user);
        const { where, params } = filtroMenores(contexto);

        const [insumos] = await connection.query(`
            SELECT i.id, i.menor_id, i.tipo, i.cantidad_disponible, i.cantidad_minima,
                   i.consumo_diario, i.actualizado_por,
                   DATE_FORMAT(i.updated_at, '%Y-%m-%d %H:%i') AS actualizado_en,
                   CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS menor,
                   g.clave AS grupo_clave, u.name AS actualizado_por_nombre
            FROM insumos i
            JOIN menor m ON m.id = i.menor_id
            LEFT JOIN grupos g ON g.id = m.grupo_id
            LEFT JOIN user u ON u.id = i.actualizado_por
            WHERE ${where}
            ORDER BY (i.cantidad_disponible <= i.cantidad_minima) DESC,
                     m.nombre, m.apellido_pat, i.tipo
        `, params);

        const enriquecidos = insumos.map(enriquecer);
        const menores = await listarMenoresVisibles(connection, contexto);

        res.render("insumos/index", {
            insumos: enriquecidos,
            menores,
            resumen: resumenStock(enriquecidos),
            contexto,
            grupo: contexto.grupo,
            tipos: TIPOS_INSUMO,
        });
    } catch (error) {
        console.error("Error obteniendo insumos:", error);
        res.status(500).send("Error interno");
    } finally {
        connection?.release();
    }
};

export const crearInsumo = async (req, res) => {
    const menorId = Number(req.body.menor_id);
    if (!Number.isInteger(menorId)) {
        return res.status(400).json({ error: "Selecciona un menor válido" });
    }

    const validacion = validarInsumo(req.body);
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
        const [existente] = await connection.query(
            "SELECT id FROM insumos WHERE menor_id = ? AND tipo = ?",
            [menorId, datos.tipo]
        );
        if (existente.length) {
            await connection.rollback();
            return res.status(409).json({
                error: "Ya existe un insumo de ese tipo para el menor. Usa Ajustar o Consumir.",
            });
        }

        const [resultado] = await connection.query(`
            INSERT INTO insumos
              (menor_id, tipo, cantidad_disponible, cantidad_minima, consumo_diario, actualizado_por)
            VALUES (?, ?, ?, ?, ?, ?)
        `, [
            menorId,
            datos.tipo,
            datos.cantidadDisponible,
            datos.cantidadMinima,
            datos.consumoDiario,
            req.user.id,
        ]);

        await connection.commit();
        const bajoStock = estaBajoStock(datos.cantidadDisponible, datos.cantidadMinima);
        res.status(201).json({
            success: true,
            id: resultado.insertId,
            bajoStock,
            message: bajoStock
                ? "Insumo registrado. La existencia ya está en el mínimo: se muestra alerta de recursos bajos."
                : "Insumo registrado correctamente.",
        });
    } catch (error) {
        await connection?.rollback();
        if (error?.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                error: "Ya existe un insumo de ese tipo para el menor. Usa Ajustar o Consumir.",
            });
        }
        console.error("Error creando insumo:", error);
        res.status(500).json({ error: "No se pudo registrar el insumo" });
    } finally {
        connection?.release();
    }
};

const obtenerInsumoConAcceso = async (connection, user, insumoId) => {
    const [rows] = await connection.query(`
        SELECT i.*, m.id AS menor_id, m.estado AS menor_estado, m.grupo_id
        FROM insumos i
        JOIN menor m ON m.id = i.menor_id
        WHERE i.id = ?
        FOR UPDATE
    `, [insumoId]);

    if (!rows.length) {
        return { ok: false, status: 404, error: "Insumo no encontrado" };
    }

    const insumo = rows[0];
    const acceso = await obtenerAccesoMenor(connection, user, insumo.menor_id);
    if (!acceso.ok) return acceso;
    return { ok: true, insumo, menor: acceso.menor };
};

export const ajustarInsumo = async (req, res) => {
    const insumoId = Number(req.params.id);
    if (!Number.isInteger(insumoId)) {
        return res.status(400).json({ error: "Insumo no válido" });
    }

    const cantidad = validarCantidad(req.body.cantidad_disponible, "La cantidad disponible");
    if (cantidad.error) return res.status(400).json({ error: cantidad.error });

    let connection;
    try {
        connection = await db.pool.getConnection();
        await connection.beginTransaction();

        const resultadoAcceso = await obtenerInsumoConAcceso(connection, req.user, insumoId);
        if (!resultadoAcceso.ok) {
            await connection.rollback();
            return res.status(resultadoAcceso.status).json({ error: resultadoAcceso.error });
        }

        await connection.query(
            "UPDATE insumos SET cantidad_disponible = ?, actualizado_por = ? WHERE id = ?",
            [cantidad.valor, req.user.id, insumoId]
        );

        const insumo = resultadoAcceso.insumo;
        await connection.commit();
        const bajoStock = estaBajoStock(cantidad.valor, insumo.cantidad_minima);
        res.json({
            success: true,
            cantidadDisponible: cantidad.valor,
            bajoStock,
            message: bajoStock
                ? "Existencia ajustada. El insumo está en el mínimo: alerta de recursos bajos."
                : "Existencia ajustada correctamente.",
        });
    } catch (error) {
        await connection?.rollback();
        console.error("Error ajustando insumo:", error);
        res.status(500).json({ error: "No se pudo ajustar el insumo" });
    } finally {
        connection?.release();
    }
};

export const registrarConsumo = async (req, res) => {
    const insumoId = Number(req.params.id);
    if (!Number.isInteger(insumoId)) {
        return res.status(400).json({ error: "Insumo no válido" });
    }

    let connection;
    try {
        connection = await db.pool.getConnection();
        await connection.beginTransaction();

        const resultadoAcceso = await obtenerInsumoConAcceso(connection, req.user, insumoId);
        if (!resultadoAcceso.ok) {
            await connection.rollback();
            return res.status(resultadoAcceso.status).json({ error: resultadoAcceso.error });
        }

        const insumo = resultadoAcceso.insumo;
        const solicitada = req.body.cantidad === undefined || req.body.cantidad === ""
            ? insumo.consumo_diario
            : req.body.cantidad;
        const consumo = validarConsumo(insumo.cantidad_disponible, solicitada);
        if (!consumo.ok) {
            await connection.rollback();
            const excedeExistencia = Number(solicitada) > Number(insumo.cantidad_disponible);
            return res.status(excedeExistencia ? 409 : 400).json({
                error: consumo.error,
            });
        }

        const [resultado] = await connection.query(`
            UPDATE insumos
            SET cantidad_disponible = cantidad_disponible - ?, actualizado_por = ?
            WHERE id = ? AND cantidad_disponible >= ?
        `, [consumo.cantidad, req.user.id, insumoId, consumo.cantidad]);

        if (resultado.affectedRows === 0) {
            await connection.rollback();
            return res.status(409).json({
                error: "No se pudo descontar el consumo: la existencia cambiaría a un valor negativo",
            });
        }

        const nuevoDisponible = Number(insumo.cantidad_disponible) - consumo.cantidad;
        await connection.commit();
        const bajoStock = estaBajoStock(nuevoDisponible, insumo.cantidad_minima);
        res.json({
            success: true,
            cantidadDisponible: nuevoDisponible,
            bajoStock,
            message: bajoStock
                ? "Consumo registrado. La existencia llegó al mínimo: alerta de recursos bajos."
                : "Consumo registrado correctamente.",
        });
    } catch (error) {
        await connection?.rollback();
        console.error("Error registrando consumo:", error);
        res.status(500).json({ error: "No se pudo registrar el consumo" });
    } finally {
        connection?.release();
    }
};
