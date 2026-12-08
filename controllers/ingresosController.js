import db from "../database/db.js";
import {
    filtroMenores,
    listarMenoresVisibles,
    obtenerAccesoMenor,
    obtenerContextoAlcance,
    obtenerHoyBaseDatos,
} from "../lib/acceso.js";
import {
    ESTADO_FISICO_LABELS,
    ESTADO_INGRESO_LABELS,
    validarChecklistIngreso,
} from "../lib/sprint3.js";
import {
    badgeEstadoReporte,
    etiquetaEstadoReporte,
    etiquetasSintomas,
    GRAVEDAD_BADGES,
    GRAVEDAD_LABELS,
    TIPO_EVENTO_LABELS,
} from "../lib/sprint4.js";
import {
    construirResumenDiario,
    obtenerResumenDiario,
} from "../lib/entrega.js";
import {
    mensajeVentanaEntrada,
    obtenerVentanaEntrada,
    validarVentanaEntrada,
} from "../lib/sprint6.js";

// Sprint 6: la ventana de entrada se decide con la hora del servidor de base
// de datos, nunca con datos que pueda enviar el navegador.
const obtenerHoraServidor = async (connection) => {
    const [rows] = await connection.query(
        "SELECT TIME_FORMAT(CURTIME(), '%H:%i:%s') AS hora"
    );
    return rows[0]?.hora ?? null;
};

const resumir = (menores) => ({
    total: menores.length,
    inspeccionados: menores.filter((menor) => menor.ingreso_id).length,
    pendientes: menores.filter((menor) => !menor.ingreso_id).length,
    noIngresados: menores.filter((menor) => menor.estado_ingreso === "no_ingresado").length,
});

export const getIngresos = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();
        const contexto = await obtenerContextoAlcance(connection, req.user);
        const hoy = await obtenerHoyBaseDatos(connection);
        const horaServidor = await obtenerHoraServidor(connection);
        const ventana = obtenerVentanaEntrada();
        const validacionVentana = validarVentanaEntrada(horaServidor, ventana);
        const { where, params } = filtroMenores(contexto);

        const [menores] = await connection.query(`
            SELECT m.id, CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS nombre,
                   g.clave AS grupo_clave,
                   r.id AS ingreso_id, r.estado_fisico, r.estado_ingreso,
                   r.golpes_raspaduras, r.observaciones,
                   DATE_FORMAT(r.fecha, '%Y-%m-%d') AS fecha,
                   u.name AS recibido_por_nombre
            FROM menor m
            LEFT JOIN grupos g ON g.id = m.grupo_id
            LEFT JOIN registros_ingreso r
              ON r.menor_id = m.id AND r.fecha = CURDATE()
            LEFT JOIN user u ON u.id = r.recibido_por
            WHERE ${where}
            ORDER BY m.nombre, m.apellido_pat
        `, params);

        const [medicamentosHoy] = await connection.query(`
            SELECT med.id, med.menor_id, med.medicamento, med.dosis,
                   TIME_FORMAT(med.horario, '%H:%i') AS horario,
                   med.devuelto, u.name AS registrado_por_nombre
            FROM medicamentos med
            JOIN menor m ON m.id = med.menor_id
            LEFT JOIN user u ON u.id = med.registrado_por
            WHERE med.fecha_valida = CURDATE()
              AND ${where}
            ORDER BY med.horario, med.id
        `, params);

        // No existe una entidad de procedimientos; se muestran únicamente
        // reportes de salud cerrados hoy como atenciones de Enfermería.
        const [atencionesHoyBase] = await connection.query(`
            SELECT r.id, r.menor_id, r.sintomas, r.descripcion, r.nota_atencion,
                   DATE_FORMAT(r.fecha_atencion, '%H:%i') AS hora_atencion,
                   ua.name AS atendido_por_nombre
            FROM reportes_salud r
            JOIN menor m ON m.id = r.menor_id
            LEFT JOIN user ua ON ua.id = r.atendido_por
            WHERE r.estado = 'atendido'
              AND r.fecha_atencion >= CURDATE()
              AND r.fecha_atencion < DATE_ADD(CURDATE(), INTERVAL 1 DAY)
              AND ${where}
            ORDER BY r.fecha_atencion DESC, r.id DESC
        `, params);

        const [comidasHoy] = await connection.query(`
            SELECT c.id, c.menor_id, c.comio, c.observacion,
                   u.name AS registrado_por_nombre
            FROM comedor_registros c
            JOIN menor m ON m.id = c.menor_id
            LEFT JOIN user u ON u.id = c.registrado_por
            WHERE c.fecha = CURDATE()
              AND ${where}
            ORDER BY c.id
        `, params);

        // Todos los reportes de salud reportados hoy, sin importar el estado.
        // Los que ya están atendidos también figuran como atenciones cerradas.
        const [incidentesHoyBase] = await connection.query(`
            SELECT r.id, r.menor_id, r.sintomas, r.descripcion, r.estado,
                   r.tipo_evento, r.lugar_evento, r.gravedad,
                   DATE_FORMAT(r.hora_evento, '%H:%i') AS hora_evento
            FROM reportes_salud r
            JOIN menor m ON m.id = r.menor_id
            WHERE r.fecha_reporte >= CURDATE()
              AND r.fecha_reporte < DATE_ADD(CURDATE(), INTERVAL 1 DAY)
              AND ${where}
            ORDER BY r.hora_evento, r.id
        `, params);

        const [conductasHoy] = await connection.query(`
            SELECT r.id, r.menor_id, r.descripcion,
                   DATE_FORMAT(r.hora_evento, '%H:%i') AS hora_evento
            FROM reportes_conducta r
            JOIN menor m ON m.id = r.menor_id
            WHERE r.fecha_reporte >= CURDATE()
              AND r.fecha_reporte < DATE_ADD(CURDATE(), INTERVAL 1 DAY)
              AND ${where}
            ORDER BY r.hora_evento, r.id
        `, params);

        const resumenesDiarios = construirResumenDiario(
            medicamentosHoy,
            atencionesHoyBase.map((atencion) => ({
                ...atencion,
                sintomasTexto: etiquetasSintomas(atencion.sintomas),
            })),
            comidasHoy,
            incidentesHoyBase.map((incidente) => ({
                ...incidente,
                sintomasTexto: etiquetasSintomas(incidente.sintomas),
            })),
            conductasHoy
        );
        const menoresConResumen = menores.map((menor) => ({
            ...menor,
            resumenDiario: obtenerResumenDiario(resumenesDiarios, menor.id),
        }));

        const [historial] = await connection.query(`
            SELECT r.id, DATE_FORMAT(r.fecha, '%Y-%m-%d') AS fecha,
                   CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS menor,
                   g.clave AS grupo_clave,
                   r.estado_fisico, r.golpes_raspaduras, r.observaciones,
                   r.estado_ingreso, u.name AS recibido_por_nombre
            FROM registros_ingreso r
            JOIN menor m ON m.id = r.menor_id
            LEFT JOIN grupos g ON g.id = m.grupo_id
            LEFT JOIN user u ON u.id = r.recibido_por
            WHERE r.fecha >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)
              AND ${where}
            ORDER BY r.fecha DESC, r.id DESC
        `, params);

        res.render("recepcion/ingresos", {
            menores: menoresConResumen,
            historial,
            resumen: resumir(menores),
            contexto,
            grupo: contexto.grupo,
            hoy,
            horaServidor,
            ventanaEntrada: {
                abierta: validacionVentana.ok,
                inicio: ventana.inicioTexto,
                fin: ventana.finTexto,
                mensaje: mensajeVentanaEntrada(ventana.inicioTexto, ventana.finTexto),
            },
            estadoFisicoLabels: ESTADO_FISICO_LABELS,
            estadoIngresoLabels: ESTADO_INGRESO_LABELS,
            estadoReporteLabel: etiquetaEstadoReporte,
            estadoReporteBadge: badgeEstadoReporte,
            tipoEventoLabels: TIPO_EVENTO_LABELS,
            gravedadLabels: GRAVEDAD_LABELS,
            gravedadBadges: GRAVEDAD_BADGES,
        });
    } catch (error) {
        console.error("Error obteniendo ingresos:", error);
        res.status(500).send("Error interno");
    } finally {
        connection?.release();
    }
};

export const createIngreso = async (req, res) => {
    const menorId = Number(req.body.menor_id);
    if (!Number.isInteger(menorId)) {
        return res.status(400).json({ error: "Selecciona un menor válido" });
    }

    const validacion = validarChecklistIngreso(req.body);
    if (!validacion.ok) {
        return res.status(400).json({
            error: validacion.errores.join(" "),
            errores: validacion.errores,
        });
    }

    let connection;
    try {
        connection = await db.pool.getConnection();

        const horaServidor = await obtenerHoraServidor(connection);
        const ventana = obtenerVentanaEntrada();
        const validacionVentana = validarVentanaEntrada(horaServidor, ventana);
        if (!validacionVentana.ok) {
            return res.status(403).json({
                error: validacionVentana.error
                    || mensajeVentanaEntrada(ventana.inicioTexto, ventana.finTexto),
            });
        }

        await connection.beginTransaction();

        const acceso = await obtenerAccesoMenor(connection, req.user, menorId);
        if (!acceso.ok) {
            await connection.rollback();
            return res.status(acceso.status).json({ error: acceso.error });
        }

        const [existente] = await connection.query(
            "SELECT id FROM registros_ingreso WHERE menor_id = ? AND fecha = CURDATE()",
            [menorId]
        );
        if (existente.length) {
            await connection.rollback();
            return res.status(409).json({
                error: "El menor ya tiene una inspección física registrada hoy",
            });
        }

        const datos = validacion.datos;
        const [resultado] = await connection.query(`
            INSERT INTO registros_ingreso
              (fecha, menor_id, recibido_por, estado_fisico, golpes_raspaduras,
               observaciones, estado_ingreso, checklist_fisico)
            VALUES (CURDATE(), ?, ?, ?, ?, ?, ?, 1)
        `, [
            menorId,
            req.user.id,
            datos.estadoFisico,
            datos.golpesRaspaduras,
            datos.observaciones,
            datos.estadoIngreso,
        ]);

        await connection.commit();
        res.status(201).json({
            success: true,
            id: resultado.insertId,
            message: datos.estadoIngreso === "ingresado"
                ? "Checklist físico completado. Menor marcado como ingresado."
                : "Checklist físico registrado. El ingreso quedó marcado como no autorizado.",
        });
    } catch (error) {
        await connection?.rollback();
        if (error?.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                error: "El menor ya tiene una inspección física registrada hoy",
            });
        }
        console.error("Error creando ingreso:", error);
        res.status(500).json({ error: "No se pudo registrar el ingreso" });
    } finally {
        connection?.release();
    }
};
