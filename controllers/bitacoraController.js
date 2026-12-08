// Sprint 5 de la planeación: bitácora diaria del encargado.
// Actividades cronológicas, accidentes con evidencia y cierre del día.
// Toda fecha y hora se toma del servidor (MySQL), nunca del navegador.

import db from "../database/db.js";
import { obtenerGrupoEncargado } from "../lib/acceso.js";
import {
    TIPOS_ACTIVIDAD,
    badgeTipoRegistro,
    esFechaISO,
    estadoBitacora,
    etiquetaTipoActividad,
    etiquetaTipoRegistro,
    iconoTipoActividad,
    mensajeCierre,
    puedeCerrarBitacora,
    validarAccidente,
} from "../lib/sprint5.js";

const obtenerServidor = async (connection) => {
    const [rows] = await connection.query(`
        SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS hoy,
               TIME_FORMAT(CURTIME(), '%H:%i:%s') AS hora
    `);
    return rows[0] ?? { hoy: null, hora: null };
};

const obtenerCierre = async (connection, grupoId, fecha) => {
    const [rows] = await connection.query(`
        SELECT DATE_FORMAT(c.fecha, '%Y-%m-%d') AS fecha,
               TIME_FORMAT(c.hora_cierre, '%H:%i') AS hora_cierre,
               u.name AS cerrada_por_nombre
        FROM bitacora_cierres c
        LEFT JOIN user u ON u.id = c.cerrada_por
        WHERE c.grupo_id = ? AND c.fecha = ?
        LIMIT 1
    `, [grupoId, fecha]);
    return rows[0] ?? null;
};

const listarMenoresGrupo = async (connection, grupoId) => {
    const [rows] = await connection.query(`
        SELECT m.id, CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS nombre
        FROM menor m
        WHERE m.grupo_id = ? AND m.estado = 1
        ORDER BY m.nombre, m.apellido_pat
    `, [grupoId]);
    return rows;
};

const listarFechasConRegistros = async (connection, grupoId) => {
    const [rows] = await connection.query(`
        SELECT DATE_FORMAT(fecha, '%Y-%m-%d') AS fecha, COUNT(*) AS total
        FROM bitacora_registros
        WHERE grupo_id = ? AND fecha >= DATE_SUB(CURDATE(), INTERVAL 14 DAY)
        GROUP BY fecha
        ORDER BY fecha DESC
    `, [grupoId]);
    return rows.map((fila) => ({ ...fila, total: Number(fila.total) }));
};

/**
 * Reúne el grupo y la fecha del servidor y comprueba que la jornada admita
 * cambios. Devuelve { error } cuando la operación debe rechazarse.
 */
const prepararOperacion = async (connection, user, fechaSolicitada) => {
    const grupo = await obtenerGrupoEncargado(connection, user.id);
    if (!grupo) {
        return {
            error: {
                status: 409,
                message: "No tienes un grupo asignado. Un administrativo debe asignarte uno.",
            },
        };
    }

    const servidor = await obtenerServidor(connection);
    if (!servidor.hoy) {
        return { error: { status: 500, message: "No se pudo obtener la fecha del servidor" } };
    }

    if (esFechaISO(fechaSolicitada) && fechaSolicitada !== servidor.hoy) {
        return {
            error: {
                status: 409,
                message: "Solo puedes registrar en la bitácora de hoy. Los días anteriores son de solo lectura.",
            },
        };
    }

    const cierre = await obtenerCierre(connection, grupo.id, servidor.hoy);
    const estado = estadoBitacora({ fecha: servidor.hoy, hoy: servidor.hoy, cerrada: Boolean(cierre) });
    if (estado.soloLectura) {
        return { error: { status: 409, message: estado.motivo } };
    }

    return { grupo, servidor, cierre: null };
};

const validarMenorDelGrupo = async (connection, grupoId, menorId) => {
    if (!menorId) return { ok: true };
    const [rows] = await connection.query(
        "SELECT id, estado, grupo_id FROM menor WHERE id = ?", [menorId]
    );
    if (!rows.length) return { ok: false, status: 404, error: "Menor no encontrado" };
    if (Number(rows[0].estado) !== 1) {
        return { ok: false, status: 409, error: "El menor no está activo" };
    }
    if (Number(rows[0].grupo_id) !== Number(grupoId)) {
        return { ok: false, status: 403, error: "El menor no pertenece al grupo que tienes asignado" };
    }
    return { ok: true };
};

export const getBitacora = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();
        const servidor = await obtenerServidor(connection);
        const grupo = await obtenerGrupoEncargado(connection, req.user.id);

        if (!grupo) {
            return res.render("encargado/bitacora", {
                grupo: null,
                menores: [],
                registros: [],
                resumen: { total: 0, actividades: 0, accidentes: 0, menores: 0 },
                tiposActividad: TIPOS_ACTIVIDAD,
                hoy: servidor.hoy,
                horaServidor: servidor.hora,
                fechaSeleccionada: servidor.hoy,
                esHoy: true,
                soloLectura: true,
                motivoSoloLectura: "No tienes un grupo asignado.",
                cierre: null,
                puedeCerrar: false,
                mensajeCierre: mensajeCierre(servidor.hora),
                fechasConRegistros: [],
            });
        }

        const fechaSeleccionada = esFechaISO(req.query.fecha) ? req.query.fecha : servidor.hoy;
        const cierre = await obtenerCierre(connection, grupo.id, fechaSeleccionada);
        const estado = estadoBitacora({
            fecha: fechaSeleccionada,
            hoy: servidor.hoy,
            cerrada: Boolean(cierre),
        });

        const [filas] = await connection.query(`
            SELECT r.id, r.tipo, r.tipo_actividad, r.descripcion, r.accion_tomada,
                   r.evidencia, r.notificacion_requerida, r.notificado_a,
                   DATE_FORMAT(r.fecha, '%Y-%m-%d') AS fecha,
                   TIME_FORMAT(r.hora_evento, '%H:%i') AS hora_evento,
                   TIME_FORMAT(r.hora_registro, '%H:%i') AS hora_registro,
                   r.menor_id,
                   CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS menor,
                   u.name AS encargado_nombre
            FROM bitacora_registros r
            LEFT JOIN menor m ON m.id = r.menor_id
            LEFT JOIN user u ON u.id = r.encargado_user_id
            WHERE r.grupo_id = ? AND r.fecha = ?
            ORDER BY r.hora_registro DESC, r.id DESC
        `, [grupo.id, fechaSeleccionada]);

        const registros = filas.map((fila) => ({
            ...fila,
            tipoLabel: etiquetaTipoRegistro(fila.tipo),
            tipoBadge: badgeTipoRegistro(fila.tipo),
            tipoActividadLabel: fila.tipo === "actividad"
                ? etiquetaTipoActividad(fila.tipo_actividad)
                : null,
            icono: fila.tipo === "accidente"
                ? "bi-exclamation-triangle"
                : iconoTipoActividad(fila.tipo_actividad),
            notificacionRequerida: Number(fila.notificacion_requerida) === 1,
        }));

        const menores = await listarMenoresGrupo(connection, grupo.id);
        const fechasConRegistros = await listarFechasConRegistros(connection, grupo.id);
        const esHoy = fechaSeleccionada === servidor.hoy;

        res.render("encargado/bitacora", {
            grupo,
            menores,
            registros,
            resumen: {
                total: registros.length,
                actividades: registros.filter((registro) => registro.tipo === "actividad").length,
                accidentes: registros.filter((registro) => registro.tipo === "accidente").length,
                menores: new Set(registros.map((registro) => registro.menor_id).filter(Boolean)).size,
            },
            tiposActividad: TIPOS_ACTIVIDAD,
            hoy: servidor.hoy,
            horaServidor: servidor.hora,
            fechaSeleccionada,
            esHoy,
            soloLectura: estado.soloLectura,
            motivoSoloLectura: estado.motivo,
            cierre,
            puedeCerrar: esHoy && !cierre && puedeCerrarBitacora(servidor.hora),
            mensajeCierre: mensajeCierre(servidor.hora),
            fechasConRegistros,
        });
    } catch (error) {
        console.error("Error obteniendo la bitácora:", error);
        res.status(500).send("Error interno");
    } finally {
        connection?.release();
    }
};

export const crearAccidente = async (req, res) => {
    const validacion = validarAccidente(req.body);
    if (!validacion.ok) {
        return res.status(400).json({ error: validacion.errores.join(" "), errores: validacion.errores });
    }

    let connection;
    try {
        connection = await db.pool.getConnection();
        const preparacion = await prepararOperacion(connection, req.user, req.body.fecha);
        if (preparacion.error) {
            return res.status(preparacion.error.status).json({ error: preparacion.error.message });
        }

        const { grupo, servidor } = preparacion;
        const {
            menorId,
            descripcion,
            accionTomada,
            evidencia,
            notificacionRequerida,
            notificadoA,
            horaEvento,
        } = validacion.datos;

        const acceso = await validarMenorDelGrupo(connection, grupo.id, menorId);
        if (!acceso.ok) {
            return res.status(acceso.status).json({ error: acceso.error });
        }

        await connection.beginTransaction();
        await connection.query(`
            INSERT INTO bitacora_registros
              (grupo_id, menor_id, tipo, tipo_actividad, descripcion, accion_tomada,
               evidencia, notificacion_requerida, notificado_a, hora_evento,
               fecha, hora_registro, encargado_user_id)
            VALUES (?, ?, 'accidente', NULL, ?, ?, ?, ?, ?, ?, ?, CURTIME(), ?)
        `, [
            grupo.id,
            menorId,
            descripcion,
            accionTomada,
            evidencia,
            notificacionRequerida ? 1 : 0,
            notificadoA,
            horaEvento ?? servidor.hora,
            servidor.hoy,
            req.user.id,
        ]);
        await connection.commit();

        res.json({
            success: true,
            message: "Accidente registrado con su acción tomada y evidencia.",
        });
    } catch (error) {
        await connection?.rollback();
        console.error("Error registrando accidente:", error);
        res.status(500).json({ error: "No se pudo registrar el accidente" });
    } finally {
        connection?.release();
    }
};

export const cerrarBitacora = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();
        await connection.beginTransaction();

        const [grupos] = await connection.query(
            "SELECT id, clave FROM grupos WHERE encargado_user_id = ? LIMIT 1 FOR UPDATE",
            [req.user.id]
        );
        if (!grupos.length) {
            await connection.rollback();
            return res.status(409).json({ error: "No tienes un grupo asignado." });
        }
        const grupo = grupos[0];
        const servidor = await obtenerServidor(connection);

        if (esFechaISO(req.body.fecha) && req.body.fecha !== servidor.hoy) {
            await connection.rollback();
            return res.status(409).json({
                error: "Solo puedes cerrar la bitácora de hoy. Los días anteriores ya son de solo lectura.",
            });
        }

        if (!puedeCerrarBitacora(servidor.hora)) {
            await connection.rollback();
            return res.status(409).json({
                error: `El cierre se habilita a las 16:00 (hora del servidor). Hora actual: ${servidor.hora}.`,
            });
        }

        const cierreExistente = await obtenerCierre(connection, grupo.id, servidor.hoy);
        if (cierreExistente) {
            await connection.rollback();
            return res.status(409).json({ error: "La bitácora de hoy ya está cerrada." });
        }

        // US5.2: el día del menor afectado solo puede cerrarse si el accidente
        // reportado a Enfermería ya tiene su registro obligatorio en la bitácora.
        const [bloqueos] = await connection.query(`
            SELECT DISTINCT CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS menor
            FROM reportes_salud r
            JOIN menor m ON m.id = r.menor_id
            WHERE m.grupo_id = ?
              AND DATE(r.fecha_reporte) = CURDATE()
              AND r.tipo_evento = 'accidente_medico'
              AND NOT EXISTS (
                SELECT 1
                FROM bitacora_registros b
                WHERE b.menor_id = r.menor_id
                  AND b.fecha = CURDATE()
                  AND b.tipo = 'accidente'
              )
            ORDER BY menor
        `, [grupo.id]);

        if (bloqueos.length) {
            await connection.rollback();
            return res.status(409).json({
                error: "No se puede cerrar la jornada: faltan accidentes obligatorios de menores afectados.",
                bloqueos: bloqueos.map((fila) => fila.menor),
            });
        }

        await connection.query(`
            INSERT INTO bitacora_cierres (grupo_id, fecha, cerrada_por, hora_cierre)
            VALUES (?, CURDATE(), ?, CURTIME())
        `, [grupo.id, req.user.id]);
        await connection.commit();

        res.json({
            success: true,
            message: "Jornada cerrada. La bitácora de hoy quedó en solo lectura.",
        });
    } catch (error) {
        await connection?.rollback();
        console.error("Error cerrando la bitácora:", error);
        res.status(500).json({ error: "No se pudo cerrar la bitácora" });
    } finally {
        connection?.release();
    }
};
