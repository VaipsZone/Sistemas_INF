// Sprint 6: actividades asignadas por la administración.
// La administración crea las actividades del día por grupo; el encargado
// únicamente marca el resultado y registra incidencias o negación de menores.
// Todas las fechas y horas se toman del servidor (MySQL), nunca del navegador.

import db from "../database/db.js";
import { TIPOS_ACTIVIDAD } from "../lib/sprint5.js";
import {
    ESTADOS_ACTIVIDAD,
    ESTADO_ACTIVIDAD_LABELS,
    HORA_ENTRADA_FIN,
    HORA_LIMITE_ENTREGA_TEXTO,
    TIPOS_INCIDENCIA,
    TIPO_INCIDENCIA_LABELS,
    badgeEstadoActividad,
    badgeTipoIncidencia,
    etiquetaTipoActividad,
    finDeSemanaISO,
    horaAMinutos,
    validarActividadAsignada,
    validarFechaAsignacion,
    validarIncidenciaActividad,
    validarResultadoActividad,
    resultadoEsDefinitivo,
} from "../lib/sprint6.js";

const esFechaISO = (valor) =>
    typeof valor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(valor);

const idEnteroPositivo = (valor) => {
    const numero = Number(valor);
    return Number.isInteger(numero) && numero > 0 ? numero : null;
};

const obtenerServidor = async (connection) => {
    const [rows] = await connection.query(`
        SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS hoy,
               TIME_FORMAT(CURTIME(), '%H:%i:%s') AS hora
    `);
    return rows[0] ?? { hoy: null, hora: null };
};

const listarGrupos = async (connection) => {
    const [rows] = await connection.query(`
        SELECT g.id, g.clave, g.nombre, g.edad_min_meses, g.edad_max_meses,
               g.encargado_user_id, u.name AS encargado_nombre
        FROM grupos g
        LEFT JOIN user u ON u.id = g.encargado_user_id
        ORDER BY g.edad_min_meses, g.id
    `);
    return rows;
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

const obtenerGrupoEncargado = async (connection, userId) => {
    const [rows] = await connection.query(`
        SELECT id, clave, nombre, edad_min_meses, edad_max_meses
        FROM grupos
        WHERE encargado_user_id = ?
        LIMIT 1
    `, [userId]);
    return rows[0] ?? null;
};

/**
 * Actividad del encargado con pertenencia y fecha del servidor comprobadas.
 * Devuelve { error } cuando la operación debe rechazarse.
 */
const obtenerActividadDelEncargado = async (connection, user, actividadId, grupoId) => {
    const [rows] = await connection.query(`
        SELECT a.id, a.grupo_id, DATE_FORMAT(a.fecha, '%Y-%m-%d') AS fecha
        FROM actividades_asignadas a
        JOIN grupos g ON g.id = a.grupo_id
        WHERE a.id = ? AND g.encargado_user_id = ?
        LIMIT 1
    `, [actividadId, user.id]);
    if (!rows.length) {
        return { error: { status: 404, message: "La actividad no existe o no pertenece a tu grupo" } };
    }
    const actividad = rows[0];
    if (Number(actividad.grupo_id) !== Number(grupoId)) {
        return { error: { status: 403, message: "La actividad no pertenece al grupo que tienes asignado" } };
    }
    return { actividad };
};

export const getAdminActividades = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();
        const servidor = await obtenerServidor(connection);
        const hoy = servidor.hoy;
        const finSemana = finDeSemanaISO(hoy);
        const minutosServidor = horaAMinutos(servidor.hora);
        const puedeAsignarHoy = Boolean(finSemana)
            && minutosServidor !== null
            && minutosServidor < horaAMinutos(HORA_ENTRADA_FIN);
        const fecha = esFechaISO(req.query.fecha) ? req.query.fecha : hoy;

        const grupos = await listarGrupos(connection);

        const [filas] = await connection.query(`
            SELECT a.id, a.grupo_id, DATE_FORMAT(a.fecha, '%Y-%m-%d') AS fecha,
                   a.titulo, a.descripcion, a.tipo_actividad,
                   TIME_FORMAT(a.created_at, '%H:%i') AS hora_creacion,
                   u.name AS creado_por_nombre,
                   g.clave AS grupo_clave, g.nombre AS grupo_nombre,
                   r.estado, r.nota,
                   TIME_FORMAT(r.hora_registro, '%H:%i') AS hora_resultado,
                   ur.name AS registrado_por_nombre,
                   (SELECT COUNT(*) FROM actividades_incidencias i WHERE i.actividad_id = a.id) AS incidencias
            FROM actividades_asignadas a
            JOIN grupos g ON g.id = a.grupo_id
            LEFT JOIN actividades_resultados r ON r.actividad_id = a.id
            LEFT JOIN user u ON u.id = a.creado_por
            LEFT JOIN user ur ON ur.id = r.registrado_por
            WHERE a.fecha = ?
            ORDER BY g.edad_min_meses, a.id
        `, [fecha]);

        const actividades = filas.map((fila) => ({
            ...fila,
            incidencias: Number(fila.incidencias) || 0,
            tipoActividadLabel: etiquetaTipoActividad(fila.tipo_actividad),
            estadoLabel: fila.estado ? (ESTADO_ACTIVIDAD_LABELS[fila.estado] ?? "Sin registrar") : null,
            estadoBadge: fila.estado ? badgeEstadoActividad(fila.estado) : "bg-secondary",
        }));

        res.render("admin/actividades", {
            grupos,
            actividades,
            fecha,
            tiposActividad: TIPOS_ACTIVIDAD,
            hoy,
            finSemana,
            puedeAsignarHoy,
        });
    } catch (error) {
        console.error("Error obteniendo las actividades asignadas:", error);
        res.status(500).send("Error interno");
    } finally {
        connection?.release();
    }
};

export const crearActividadAsignada = async (req, res) => {
    const validacion = validarActividadAsignada(req.body);
    if (!validacion.ok) {
        return res.status(400).json({ error: validacion.errores.join(" "), errores: validacion.errores });
    }

    let connection;
    try {
        connection = await db.pool.getConnection();
        const servidor = await obtenerServidor(connection);
        const { titulo, descripcion, tipoActividad, grupoId, fecha } = validacion.datos;
        const fechaEfectiva = fecha || servidor.hoy;
        const ventanaFecha = validarFechaAsignacion({ fecha: fechaEfectiva, hoy: servidor.hoy, hora: servidor.hora });
        if (!ventanaFecha.ok) {
            return res.status(409).json({ error: ventanaFecha.error });
        }

        const [grupos] = await connection.query(
            "SELECT id FROM grupos WHERE id = ? LIMIT 1", [grupoId]
        );
        if (!grupos.length) {
            return res.status(404).json({ error: "El grupo seleccionado no existe" });
        }

        const [resultado] = await connection.query(`
            INSERT INTO actividades_asignadas
              (grupo_id, fecha, titulo, descripcion, tipo_actividad, creado_por)
            VALUES (?, COALESCE(?, CURDATE()), ?, ?, ?, ?)
        `, [grupoId, fecha, titulo, descripcion, tipoActividad, req.user.id]);

        res.status(201).json({
            success: true,
            message: "Actividad asignada al grupo.",
            id: resultado.insertId,
        });
    } catch (error) {
        console.error("Error creando la actividad asignada:", error);
        res.status(500).json({ error: "No se pudo asignar la actividad" });
    } finally {
        connection?.release();
    }
};

export const eliminarActividadAsignada = async (req, res) => {
    const actividadId = idEnteroPositivo(req.params.id);
    if (!actividadId) {
        return res.status(400).json({ error: "El identificador de la actividad no es válido" });
    }

    let connection;
    try {
        connection = await db.pool.getConnection();
        const [resultado] = await connection.query(
            "DELETE FROM actividades_asignadas WHERE id = ?", [actividadId]
        );
        if (!resultado.affectedRows) {
            return res.status(404).json({ error: "La actividad no existe" });
        }
        res.json({ success: true, message: "Actividad eliminada junto con su resultado e incidencias." });
    } catch (error) {
        console.error("Error eliminando la actividad asignada:", error);
        res.status(500).json({ error: "No se pudo eliminar la actividad" });
    } finally {
        connection?.release();
    }
};

export const getActividadesEncargado = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();
        const servidor = await obtenerServidor(connection);
        const grupo = await obtenerGrupoEncargado(connection, req.user.id);

        if (!grupo) {
            return res.render("encargado/actividades", {
                grupo: null,
                actividades: [],
                menores: [],
                fecha: servidor.hoy,
                estados: ESTADOS_ACTIVIDAD,
                tiposIncidencia: TIPOS_INCIDENCIA,
                estadoLabels: ESTADO_ACTIVIDAD_LABELS,
                estadoBadges: Object.fromEntries(
                    ESTADOS_ACTIVIDAD.map((estado) => [estado.clave, estado.badge])
                ),
                incidenciaLabels: TIPO_INCIDENCIA_LABELS,
                incidenciaBadges: Object.fromEntries(
                    TIPOS_INCIDENCIA.map((tipo) => [tipo.clave, tipo.badge])
                ),
                tipoActividadLabel: etiquetaTipoActividad,
                horaLimite: HORA_LIMITE_ENTREGA_TEXTO,
            });
        }

        const [filas] = await connection.query(`
            SELECT a.id, a.titulo, a.descripcion, a.tipo_actividad,
                   DATE_FORMAT(a.fecha, '%Y-%m-%d') AS fecha,
                   r.estado, r.nota,
                   TIME_FORMAT(r.hora_registro, '%H:%i') AS hora_resultado,
                   ur.name AS registrado_por_nombre
            FROM actividades_asignadas a
            LEFT JOIN actividades_resultados r ON r.actividad_id = a.id
            LEFT JOIN user ur ON ur.id = r.registrado_por
            WHERE a.grupo_id = ? AND a.fecha = CURDATE()
            ORDER BY a.id
        `, [grupo.id]);

        const [incidenciasFilas] = await connection.query(`
            SELECT i.id, i.actividad_id, i.menor_id, i.tipo, i.nota,
                   TIME_FORMAT(i.created_at, '%H:%i') AS hora,
                   CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS menor
            FROM actividades_incidencias i
            JOIN actividades_asignadas a ON a.id = i.actividad_id
            LEFT JOIN menor m ON m.id = i.menor_id
            WHERE a.grupo_id = ? AND a.fecha = CURDATE()
            ORDER BY i.id
        `, [grupo.id]);

        const incidenciasPorActividad = new Map();
        for (const incidencia of incidenciasFilas) {
            const clave = Number(incidencia.actividad_id);
            const lista = incidenciasPorActividad.get(clave) ?? [];
            lista.push({
                ...incidencia,
                tipoLabel: TIPO_INCIDENCIA_LABELS[incidencia.tipo] ?? "Incidencia",
                tipoBadge: badgeTipoIncidencia(incidencia.tipo),
            });
            incidenciasPorActividad.set(clave, lista);
        }

        const actividades = filas.map((fila) => ({
            ...fila,
            tipoActividadLabel: etiquetaTipoActividad(fila.tipo_actividad),
            estadoActual: fila.estado ?? null,
            resultadoBloqueado: resultadoEsDefinitivo(fila.estado),
            estadoLabel: fila.estado ? (ESTADO_ACTIVIDAD_LABELS[fila.estado] ?? "Sin registrar") : "Sin registrar",
            estadoBadge: fila.estado ? badgeEstadoActividad(fila.estado) : "bg-secondary",
            incidencias: incidenciasPorActividad.get(Number(fila.id)) ?? [],
        }));

        const menores = await listarMenoresGrupo(connection, grupo.id);

        res.render("encargado/actividades", {
            grupo,
            actividades,
            menores,
            fecha: servidor.hoy,
            estados: ESTADOS_ACTIVIDAD,
            tiposIncidencia: TIPOS_INCIDENCIA,
            estadoLabels: ESTADO_ACTIVIDAD_LABELS,
            estadoBadges: Object.fromEntries(
                ESTADOS_ACTIVIDAD.map((estado) => [estado.clave, estado.badge])
            ),
            incidenciaLabels: TIPO_INCIDENCIA_LABELS,
            incidenciaBadges: Object.fromEntries(
                TIPOS_INCIDENCIA.map((tipo) => [tipo.clave, tipo.badge])
            ),
            tipoActividadLabel: etiquetaTipoActividad,
            horaLimite: HORA_LIMITE_ENTREGA_TEXTO,
        });
    } catch (error) {
        console.error("Error obteniendo las actividades del encargado:", error);
        res.status(500).send("Error interno");
    } finally {
        connection?.release();
    }
};

export const marcarResultado = async (req, res) => {
    const actividadId = idEnteroPositivo(req.params.id);
    if (!actividadId) {
        return res.status(400).json({ error: "El identificador de la actividad no es válido" });
    }

    const validacion = validarResultadoActividad(req.body);
    if (!validacion.ok) {
        return res.status(400).json({ error: validacion.errores.join(" "), errores: validacion.errores });
    }

    let connection;
    try {
        connection = await db.pool.getConnection();
        const servidor = await obtenerServidor(connection);
        const grupo = await obtenerGrupoEncargado(connection, req.user.id);
        if (!grupo) {
            return res.status(409).json({ error: "No tienes un grupo asignado." });
        }

        const pertenencia = await obtenerActividadDelEncargado(connection, req.user, actividadId, grupo.id);
        if (pertenencia.error) {
            return res.status(pertenencia.error.status).json({ error: pertenencia.error.message });
        }
        if (pertenencia.actividad.fecha !== servidor.hoy) {
            return res.status(409).json({
                error: "Solo puedes marcar el resultado de las actividades de hoy.",
            });
        }

        const [previo] = await connection.query(
            "SELECT estado FROM actividades_resultados WHERE actividad_id = ? LIMIT 1",
            [actividadId]
        );
        if (previo.length && resultadoEsDefinitivo(previo[0].estado)) {
            return res.status(409).json({
                error: "El resultado ya fue registrado; solo puedes agregar incidencias o negaciones.",
            });
        }

        const { estado, nota } = validacion.datos;
        await connection.query(`
            INSERT INTO actividades_resultados
              (actividad_id, grupo_id, fecha, estado, nota, registrado_por, hora_registro)
            VALUES (?, ?, CURDATE(), ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
              actividad_id = actividad_id
        `, [actividadId, grupo.id, estado, nota, req.user.id, servidor.hora]);

        res.json({
            success: true,
            message: "Resultado de la actividad guardado.",
            estado,
            hora_registro: servidor.hora,
        });
    } catch (error) {
        console.error("Error marcando el resultado de la actividad:", error);
        res.status(500).json({ error: "No se pudo guardar el resultado de la actividad" });
    } finally {
        connection?.release();
    }
};

export const registrarIncidenciaActividad = async (req, res) => {
    const actividadId = idEnteroPositivo(req.params.id);
    if (!actividadId) {
        return res.status(400).json({ error: "El identificador de la actividad no es válido" });
    }

    const validacion = validarIncidenciaActividad(req.body);
    if (!validacion.ok) {
        return res.status(400).json({ error: validacion.errores.join(" "), errores: validacion.errores });
    }

    let connection;
    try {
        connection = await db.pool.getConnection();
        const grupo = await obtenerGrupoEncargado(connection, req.user.id);
        if (!grupo) {
            return res.status(409).json({ error: "No tienes un grupo asignado." });
        }

        const pertenencia = await obtenerActividadDelEncargado(connection, req.user, actividadId, grupo.id);
        if (pertenencia.error) {
            return res.status(pertenencia.error.status).json({ error: pertenencia.error.message });
        }

        const { tipo, nota, menorId } = validacion.datos;
        if (menorId) {
            const [menores] = await connection.query(
                "SELECT id, estado, grupo_id FROM menor WHERE id = ?", [menorId]
            );
            if (!menores.length) {
                return res.status(404).json({ error: "Menor no encontrado" });
            }
            if (Number(menores[0].estado) !== 1) {
                return res.status(409).json({ error: "El menor no está activo" });
            }
            if (Number(menores[0].grupo_id) !== Number(grupo.id)) {
                return res.status(403).json({ error: "El menor no pertenece al grupo que tienes asignado" });
            }
        }

        const [resultado] = await connection.query(`
            INSERT INTO actividades_incidencias
              (actividad_id, menor_id, tipo, nota, registrado_por)
            VALUES (?, ?, ?, ?, ?)
        `, [actividadId, menorId, tipo, nota, req.user.id]);

        res.status(201).json({
            success: true,
            message: tipo === "negacion"
                ? "Negación del menor registrada en la actividad."
                : "Incidencia registrada en la actividad.",
            id: resultado.insertId,
        });
    } catch (error) {
        console.error("Error registrando la incidencia de la actividad:", error);
        res.status(500).json({ error: "No se pudo registrar la incidencia" });
    } finally {
        connection?.release();
    }
};
