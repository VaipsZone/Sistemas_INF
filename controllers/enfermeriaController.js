import db from "../database/db.js";
import {
    filtroMenores,
    obtenerContextoAlcance,
    obtenerHoyBaseDatos,
} from "../lib/acceso.js";
import {
    badgeEstadoReporte,
    DIAS_ALERTA_SOMATOMETRIA,
    etiquetaEstadoReporte,
    etiquetasSintomas,
    formatearDias,
} from "../lib/sprint4.js";

export const getEnfermeriaDashboard = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();
        const contexto = await obtenerContextoAlcance(connection, req.user);
        const hoy = await obtenerHoyBaseDatos(connection);
        const { where, params } = filtroMenores(contexto);

        const [filasReportes] = await connection.query(`
            SELECT r.id, r.menor_id, r.sintomas, r.descripcion, r.estado,
                   DATE_FORMAT(r.fecha_reporte, '%Y-%m-%d %H:%i') AS fecha_reporte,
                   DATE_FORMAT(r.fecha_atencion, '%Y-%m-%d %H:%i') AS fecha_atencion,
                   CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS menor,
                   g.clave AS grupo_clave,
                   ur.name AS reportado_por_nombre,
                   ua.name AS atendido_por_nombre
            FROM reportes_salud r
            JOIN menor m ON m.id = r.menor_id
            LEFT JOIN grupos g ON g.id = m.grupo_id
            LEFT JOIN user ur ON ur.id = r.reportado_por
            LEFT JOIN user ua ON ua.id = r.atendido_por
            WHERE r.estado IN ('pendiente', 'en_atencion')
              AND ${where}
            ORDER BY FIELD(r.estado, 'pendiente', 'en_atencion'), r.fecha_reporte ASC
            LIMIT 20
        `, params);

        const reportesPendientes = filasReportes.map((fila) => ({
            ...fila,
            sintomasTexto: etiquetasSintomas(fila.sintomas),
            estadoLabel: etiquetaEstadoReporte(fila.estado),
            estadoBadge: badgeEstadoReporte(fila.estado),
        }));

        const [filasEstados] = await connection.query(`
            SELECT SUM(estado = 'pendiente') AS pendientes,
                   SUM(estado = 'en_atencion') AS enAtencion
            FROM reportes_salud
        `);

        const [[filaAtendidos]] = await connection.query(`
            SELECT COUNT(*) AS atendidosHoy,
                   COUNT(DISTINCT menor_id) AS menoresAtendidosHoy
            FROM reportes_salud
            WHERE estado = 'atendido'
              AND DATE(fecha_atencion) = CURDATE()
        `);

        const [[filaMenores]] = await connection.query(
            "SELECT COUNT(*) AS totalMenores FROM menor WHERE estado = 1"
        );

        const [[filaMedicamentos]] = await connection.query(`
            SELECT COUNT(*) AS medicamentosHoy,
                   SUM(devuelto = 0) AS medicamentosPendientes
            FROM medicamentos
            WHERE fecha_valida = CURDATE()
        `);

        const [[filaInsumos]] = await connection.query(`
            SELECT COUNT(*) AS insumosBajos
            FROM insumos i
            JOIN menor m ON m.id = i.menor_id
            WHERE m.estado = 1
              AND i.cantidad_disponible <= i.cantidad_minima
        `);

        // El filtro por antigüedad vive en una tabla derivada para no depender
        // de HAVING sin GROUP BY (ONLY_FULL_GROUP_BY).
        const [filasSomatometrias] = await connection.query(`
            SELECT pendientes.id, pendientes.menor, pendientes.grupo_clave,
                   pendientes.ultima_fecha, pendientes.dias
            FROM (
                SELECT m.id,
                       CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS menor,
                       g.clave AS grupo_clave,
                       DATE_FORMAT(ult.fecha, '%Y-%m-%d') AS ultima_fecha,
                       DATEDIFF(CURDATE(), ult.fecha) AS dias
                FROM menor m
                LEFT JOIN grupos g ON g.id = m.grupo_id
                LEFT JOIN (
                    SELECT menor_id, MAX(fecha) AS fecha
                    FROM somatometrias
                    GROUP BY menor_id
                ) ult ON ult.menor_id = m.id
                WHERE ${where}
            ) pendientes
            WHERE pendientes.dias IS NULL OR pendientes.dias > ?
            ORDER BY (pendientes.dias IS NULL) DESC, pendientes.dias DESC
            LIMIT 10
        `, [...params, DIAS_ALERTA_SOMATOMETRIA]);

        const somatometriasPendientes = filasSomatometrias.map((fila) => {
            const dias = fila.dias === null || fila.dias === undefined ? null : Number(fila.dias);
            return {
                ...fila,
                dias,
                diasTexto: dias === null ? "Sin registro" : formatearDias(dias),
            };
        });

        const [[filaSomatometriasPendientes]] = await connection.query(`
            SELECT COUNT(*) AS total
            FROM (
                SELECT DATEDIFF(CURDATE(), ult.fecha) AS dias
                FROM menor m
                LEFT JOIN (
                    SELECT menor_id, MAX(fecha) AS fecha
                    FROM somatometrias
                    GROUP BY menor_id
                ) ult ON ult.menor_id = m.id
                WHERE ${where}
            ) pendientes
            WHERE pendientes.dias IS NULL OR pendientes.dias > ?
        `, [...params, DIAS_ALERTA_SOMATOMETRIA]);

        res.render("enfermeria/dashboard", {
            hoy,
            contexto,
            grupo: contexto.grupo,
            reportesPendientes,
            somatometriasPendientes,
            kpis: {
                pendientes: Number(filasEstados[0]?.pendientes) || 0,
                enAtencion: Number(filasEstados[0]?.enAtencion) || 0,
                atendidosHoy: Number(filaAtendidos?.atendidosHoy) || 0,
                menoresAtendidosHoy: Number(filaAtendidos?.menoresAtendidosHoy) || 0,
                totalMenores: Number(filaMenores?.totalMenores) || 0,
                medicamentosHoy: Number(filaMedicamentos?.medicamentosHoy) || 0,
                medicamentosPendientes: Number(filaMedicamentos?.medicamentosPendientes) || 0,
                somatometriasPendientes: Number(filaSomatometriasPendientes?.total) || 0,
                insumosBajos: Number(filaInsumos?.insumosBajos) || 0,
            },
        });
    } catch (error) {
        console.error("Error obteniendo el panel de enfermería:", error);
        res.status(500).send("Error interno");
    } finally {
        connection?.release();
    }
};
