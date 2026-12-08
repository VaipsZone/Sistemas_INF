// Sprint 4: ficha operativa del menor para el encargado de grupo.
// Es de solo lectura salvo el botón "Reportar a Enfermería".

import db from "../database/db.js";
import { obtenerAccesoMenor } from "../lib/acceso.js";
import {
    SINTOMAS,
    etiquetasSintomas,
    etiquetaEstadoReporte,
    badgeEstadoReporte,
    diasDesde,
    clasificarSomatometria,
    ETIQUETAS_SOMATOMETRIA,
    BADGES_SOMATOMETRIA,
    formatearDias,
    formatearPeso,
    formatearEstatura,
} from "../lib/sprint4.js";
import {
    calcularEdadMeses,
    formatearEdad,
    grupoPorEdad,
    reglaCuatroAnios,
} from "../lib/edad.js";
import {
    badgeGravedad,
    etiquetaGravedad,
    etiquetaTipoEvento,
    GRAVEDADES_EVENTO,
    TIPOS_EVENTO_MEDICO,
} from "../lib/sprint4.js";
import { getEstadoLabel } from "../lib/estatus.js";

export const getMenorEncargado = async (req, res) => {
    const menorId = Number(req.params.id);
    if (!Number.isInteger(menorId)) {
        return res.status(400).send("Menor no válido");
    }

    let connection;
    try {
        connection = await db.pool.getConnection();

        const acceso = await obtenerAccesoMenor(connection, req.user, menorId);
        if (!acceso.ok) {
            return res.status(acceso.status).send(acceso.error);
        }

        const [filas] = await connection.query(`
            SELECT m.id, m.nombre, m.apellido_pat, m.apellido_mat, m.curp,
                   DATE_FORMAT(m.fecha_nacimiento, '%Y-%m-%d') AS fecha_nacimiento,
                   m.estado, m.id_gratuito, f.nombre AS familia,
                   m.grupo_id, g.clave AS grupo_clave, g.nombre AS grupo_nombre
            FROM menor m
            JOIN familia f ON f.id = m.familia_id
            LEFT JOIN grupos g ON g.id = m.grupo_id
            WHERE m.id = ?
        `, [menorId]);

        if (!filas.length) return res.status(404).send("Menor no encontrado");
        const fila = filas[0];

        const edadMeses = calcularEdadMeses(fila.fecha_nacimiento);
        const menor = {
            ...fila,
            estado_label: getEstadoLabel(fila.estado),
            edadMeses,
            edadTexto: formatearEdad(edadMeses),
            grupoSugerido: grupoPorEdad(fila.fecha_nacimiento),
            egreso: reglaCuatroAnios(fila.fecha_nacimiento),
        };

        const [tutores] = await connection.query(`
            SELECT t.*, mt.tipo_parentesco, mt.es_principal
            FROM tutores t
            JOIN menor_tutor mt ON mt.tutor_id = t.id
            WHERE mt.menor_id = ?
            ORDER BY mt.es_principal DESC, t.nombre
        `, [menorId]);

        const [reportesBase] = await connection.query(`
            SELECT r.id, r.sintomas, r.descripcion, r.estado,
                   r.tipo_evento, TIME_FORMAT(r.hora_evento, '%H:%i') AS hora_evento,
                   r.lugar_evento, r.gravedad,
                   DATE_FORMAT(r.fecha_reporte, '%Y-%m-%d %H:%i') AS fecha_reporte,
                   r.nota_atencion, ua.name AS atendido_por_nombre
            FROM reportes_salud r
            LEFT JOIN user ua ON ua.id = r.atendido_por
            WHERE r.menor_id = ?
            ORDER BY r.fecha_reporte DESC, r.id DESC
            LIMIT 10
        `, [menorId]);

        const reportes = reportesBase.map((reporte) => ({
            ...reporte,
            sintomasTexto: etiquetasSintomas(reporte.sintomas),
            estadoLabel: etiquetaEstadoReporte(reporte.estado),
            estadoBadge: badgeEstadoReporte(reporte.estado),
            tipoEventoLabel: etiquetaTipoEvento(reporte.tipo_evento),
            gravedadLabel: etiquetaGravedad(reporte.gravedad),
            gravedadBadge: badgeGravedad(reporte.gravedad),
        }));

        // Conducta: lista aparte; nunca se mezcla con los reportes de salud.
        const [conductas] = await connection.query(`
            SELECT c.id, c.descripcion,
                   TIME_FORMAT(c.hora_evento, '%H:%i') AS hora_evento,
                   DATE_FORMAT(c.fecha_reporte, '%Y-%m-%d %H:%i') AS fecha_reporte,
                   u.name AS reportado_por_nombre
            FROM reportes_conducta c
            LEFT JOIN user u ON u.id = c.reportado_por
            WHERE c.menor_id = ?
            ORDER BY c.fecha_reporte DESC, c.id DESC
            LIMIT 10
        `, [menorId]);

        const [somatometriasBase] = await connection.query(`
            SELECT s.id, DATE_FORMAT(s.fecha, '%Y-%m-%d') AS fecha,
                   s.peso_kg, s.estatura_cm, s.observaciones,
                   u.name AS registrado_por_nombre
            FROM somatometrias s
            LEFT JOIN user u ON u.id = s.registrado_por
            WHERE s.menor_id = ?
            ORDER BY s.fecha DESC, s.id DESC
            LIMIT 10
        `, [menorId]);

        const somatometrias = somatometriasBase.map((registro) => ({
            ...registro,
            pesoTexto: formatearPeso(registro.peso_kg),
            estaturaTexto: formatearEstatura(registro.estatura_cm),
        }));

        let ultimaSomatometria = null;
        if (somatometriasBase.length) {
            const ultima = somatometriasBase[0];
            const dias = diasDesde(ultima.fecha);
            const estado = clasificarSomatometria(dias);
            ultimaSomatometria = {
                fecha: ultima.fecha,
                dias,
                diasTexto: formatearDias(dias),
                estado,
                estadoLabel: ETIQUETAS_SOMATOMETRIA[estado],
                estadoBadge: BADGES_SOMATOMETRIA[estado],
            };
        }

        const [comedor] = await connection.query(`
            SELECT c.comio, c.observacion, u.name AS registrado_por_nombre
            FROM comedor_registros c
            LEFT JOIN user u ON u.id = c.registrado_por
            WHERE c.menor_id = ? AND c.fecha = CURDATE()
            LIMIT 1
        `, [menorId]);

        res.render("encargado/menorDetalle", {
            menor,
            tutores,
            reportes,
            conductas,
            somatometrias,
            ultimaSomatometria,
            comedorHoy: comedor[0] ?? null,
            sintomasCatalogo: SINTOMAS,
            tiposEvento: TIPOS_EVENTO_MEDICO.map((clave) => ({ clave, etiqueta: etiquetaTipoEvento(clave) })),
            gravedades: GRAVEDADES_EVENTO.map((clave) => ({ clave, etiqueta: etiquetaGravedad(clave) })),
        });
    } catch (error) {
        console.error("Error obteniendo la ficha del menor para el encargado:", error);
        res.status(500).send("Error interno");
    } finally {
        connection?.release();
    }
};
