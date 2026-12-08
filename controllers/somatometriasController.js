import db from "../database/db.js";
import {
    filtroMenores,
    listarMenoresVisibles,
    obtenerAccesoMenor,
    obtenerContextoAlcance,
    obtenerHoyBaseDatos,
} from "../lib/acceso.js";
import {
    BADGES_SOMATOMETRIA,
    clasificarSomatometria,
    ETIQUETAS_SOMATOMETRIA,
    formatearDias,
    formatearEstatura,
    formatearPeso,
    validarSomatometria,
} from "../lib/sprint4.js";

/** Añade etiquetas y textos legibles a una fila de somatometría. */
const decorarSomatometria = (fila) => {
    const dias = fila.dias === null || fila.dias === undefined ? null : Number(fila.dias);
    const estado = clasificarSomatometria(dias);
    return {
        ...fila,
        dias,
        diasTexto: formatearDias(dias),
        estado,
        estadoLabel: ETIQUETAS_SOMATOMETRIA[estado],
        estadoBadge: BADGES_SOMATOMETRIA[estado],
        pesoTexto: formatearPeso(fila.peso_kg),
        estaturaTexto: formatearEstatura(fila.estatura_cm),
    };
};

export const getSomatometrias = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();
        const contexto = await obtenerContextoAlcance(connection, req.user);
        const hoy = await obtenerHoyBaseDatos(connection);
        const menores = await listarMenoresVisibles(connection, contexto);
        const { where, params } = filtroMenores(contexto);

        const [filasUltimas] = await connection.query(`
            SELECT s.menor_id,
                   CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS menor,
                   g.clave AS grupo_clave,
                   DATE_FORMAT(s.fecha, '%Y-%m-%d') AS fecha,
                   s.peso_kg, s.estatura_cm,
                   DATEDIFF(CURDATE(), s.fecha) AS dias,
                   u.name AS registrado_por_nombre
            FROM somatometrias s
            JOIN (
                SELECT menor_id, MAX(fecha) AS fecha
                FROM somatometrias
                GROUP BY menor_id
            ) ult ON ult.menor_id = s.menor_id AND ult.fecha = s.fecha
            JOIN menor m ON m.id = s.menor_id
            LEFT JOIN grupos g ON g.id = m.grupo_id
            LEFT JOIN user u ON u.id = s.registrado_por
            WHERE ${where}
            ORDER BY dias DESC
        `, params);

        const ultimas = filasUltimas.map(decorarSomatometria);

        const porMenor = new Map(ultimas.map((fila) => [Number(fila.menor_id), fila]));
        const pendientes = [];
        for (const menor of menores) {
            const fila = porMenor.get(Number(menor.id));
            if (!fila || fila.estado === "vencida") {
                const dias = fila ? fila.dias : null;
                const estado = fila ? fila.estado : "sin_registro";
                pendientes.push({
                    id: menor.id,
                    nombre: menor.nombre,
                    grupo_clave: menor.grupo_clave ?? null,
                    grupo_nombre: menor.grupo_nombre ?? null,
                    ultima_fecha: fila?.fecha ?? null,
                    dias,
                    diasTexto: formatearDias(dias),
                    estado,
                    estadoLabel: ETIQUETAS_SOMATOMETRIA[estado] ?? null,
                    estadoBadge: BADGES_SOMATOMETRIA[estado] ?? "bg-secondary",
                    pesoTexto: fila ? fila.pesoTexto : null,
                    estaturaTexto: fila ? fila.estaturaTexto : null,
                });
            }
        }

        pendientes.sort((a, b) => {
            if (a.dias === null && b.dias !== null) return -1;
            if (a.dias !== null && b.dias === null) return 1;
            return (b.dias ?? 0) - (a.dias ?? 0);
        });

        // Historial completo, solo de los menores que se muestran como pendientes.
        // Se agrupa por menor para que la tarjeta de detalle no dependa de otra petición.
        const historialPorMenor = {};
        if (pendientes.length) {
            const ids = pendientes.map((pendiente) => Number(pendiente.id));
            const marcadores = ids.map(() => "?").join(", ");
            const [filasHistorial] = await connection.query(`
                SELECT s.id, s.menor_id, s.peso_kg, s.estatura_cm, s.observaciones,
                       DATE_FORMAT(s.fecha, '%Y-%m-%d') AS fecha,
                       u.name AS registrado_por_nombre
                FROM somatometrias s
                LEFT JOIN user u ON u.id = s.registrado_por
                WHERE s.menor_id IN (${marcadores})
                ORDER BY s.fecha DESC, s.id DESC
            `, ids);

            for (const fila of filasHistorial) {
                const clave = String(fila.menor_id);
                if (!historialPorMenor[clave]) historialPorMenor[clave] = [];
                historialPorMenor[clave].push({
                    ...fila,
                    pesoTexto: formatearPeso(fila.peso_kg),
                    estaturaTexto: formatearEstatura(fila.estatura_cm),
                });
            }
        }

        res.render("enfermeria/somatometrias", {
            menores,
            pendientes,
            historialPorMenor,
            contexto,
            grupo: contexto.grupo,
            hoy,
        });
    } catch (error) {
        console.error("Error obteniendo somatometrías:", error);
        res.status(500).send("Error interno");
    } finally {
        connection?.release();
    }
};

export const crearSomatometria = async (req, res) => {
    const menorId = Number(req.body.menor_id);
    if (!Number.isInteger(menorId)) {
        return res.status(400).json({ error: "Selecciona un menor válido" });
    }

    const validacion = validarSomatometria(req.body);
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
        // La fecha la asigna el servidor: un registro por menor y día.
        const [resultado] = await connection.query(`
            INSERT INTO somatometrias
              (menor_id, fecha, peso_kg, estatura_cm, observaciones, registrado_por)
            VALUES (?, CURDATE(), ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
              peso_kg = VALUES(peso_kg),
              estatura_cm = VALUES(estatura_cm),
              observaciones = VALUES(observaciones),
              registrado_por = VALUES(registrado_por)
        `, [
            menorId,
            datos.pesoKg,
            datos.estaturaCm,
            datos.observaciones,
            req.user.id,
        ]);

        await connection.commit();
        res.status(201).json({
            success: true,
            id: resultado.insertId,
            message: "Somatometría registrada para hoy.",
        });
    } catch (error) {
        await connection?.rollback();
        console.error("Error registrando somatometría:", error);
        res.status(500).json({ error: "No se pudo registrar la somatometría" });
    } finally {
        connection?.release();
    }
};
