// Recepción — egresos (salida de menores).
// La credencial digital se valida con la API pública del QR; si el tutor no la
// presenta, el recepcionista usa la alternativa manual y debe verificar la
// identidad por llamada telefónica antes de entregar al menor.

import db from "../database/db.js";
import { verificarTokenCredencial, verificarCodigo } from "../lib/qr.js";
import { estadoTutorDia } from "./validacionController.js";
import { registrarEntrega } from "./autorizacionesController.js";
import { HORA_LIMITE_ENTREGA_TEXTO } from "../lib/sprint6.js";
import { construirResumenDiario, obtenerResumenDiario } from "../lib/entrega.js";

const INSTRUCCION_TELEFONO =
    "Sin credencial digital: el recepcionista debe realizar una llamada telefónica para verificar la identidad de quien recoge al menor antes de registrar la salida.";

/** Pantalla de egresos: lista de tutores para la vía manual y menores por tutor. */
export const getEgresos = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();
        const [tutores] = await connection.query(`
            SELECT t.id, t.curp, t.email, t.telefono,
                   CONCAT(t.nombre, ' ', t.apellido_pat, ' ', t.apellido_mat) AS nombre
            FROM tutores t
            WHERE EXISTS (SELECT 1 FROM menor_tutor mt WHERE mt.tutor_id = t.id)
            ORDER BY nombre
        `);
        const [menores] = await connection.query(`
            SELECT mt.tutor_id, m.id,
                   CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS nombre,
                   mt.tipo_parentesco AS parentesco, mt.es_principal
            FROM menor_tutor mt
            JOIN menor m ON m.id = mt.menor_id
            WHERE m.estado = 1
            ORDER BY mt.es_principal DESC, nombre
        `);
        const [fechaRows] = await connection.query("SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS hoy");
        const [horaRows] = await connection.query("SELECT TIME_FORMAT(CURTIME(), '%H:%i') AS hora");

        const tutoresConMenores = tutores.map((tutor) => ({
            ...tutor,
            menores: menores
                .filter((menor) => Number(menor.tutor_id) === tutor.id)
                .map((menor) => ({ ...menor, es_principal: Number(menor.es_principal) === 1 })),
        }));

        res.render("recepcion/egresos", {
            tutores: tutoresConMenores,
            fecha: fechaRows[0]?.hoy ?? null,
            horaServidor: horaRows[0]?.hora ?? null,
            horaLimite: HORA_LIMITE_ENTREGA_TEXTO,
            instruccionTelefono: INSTRUCCION_TELEFONO,
        });
    } catch (error) {
        console.error("Error obteniendo egresos:", error);
        res.status(500).send("Error interno");
    } finally {
        connection?.release();
    }
};

/**
 * Verificación manual o con tokencopiado del QR.
 * Devuelve el mismo estado que la API, más la instrucción telefónica cuando
 * no se presentó la credencial digital.
 */
export const verificarEgreso = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();
        const [fechaRows] = await connection.query("SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS hoy");
        const hoy = fechaRows[0]?.hoy ?? null;
        const texto = typeof req.body?.valor === "string" ? req.body.valor.trim() : "";
        if (!texto) {
            return res.status(400).json({ error: "Captura la CURP o el token de la credencial" });
        }

        let tutorId = null;
        let credencialDigital = false;

        if (texto.includes("/api/validacion/")) {
            const token = texto.split("/api/validacion/")[1]?.split(/[?\s]/)[0] || "";
            const verificacion = verificarTokenCredencial(decodeURIComponent(token), hoy);
            if (!verificacion.ok) {
                return res.status(401).json({ error: verificacion.error });
            }
            tutorId = verificacion.tutorId;
            credencialDigital = true;
        } else if (texto.includes(".")) {
            const verificacion = verificarTokenCredencial(texto, hoy);
            if (!verificacion.ok) {
                return res.status(401).json({ error: verificacion.error });
            }
            tutorId = verificacion.tutorId;
            credencialDigital = true;
        } else {
            const [rows] = await connection.query(
                "SELECT id FROM tutores WHERE UPPER(curp) = UPPER(?) LIMIT 1",
                [texto.slice(0, 18)]
            );
            if (!rows.length) {
                return res.status(404).json({ error: "No se encontró un tutor con esa CURP" });
            }
            tutorId = rows[0].id;
            if (!verificarCodigo(req.body?.codigo, tutorId, hoy)) {
                return res.status(403).json({ error: "Código de verificación incorrecto. Pídelo al tutor: aparece en su credencial digital." });
            }
        }

        const estado = await estadoTutorDia(connection, tutorId);
        if (!estado) return res.status(404).json({ error: "Tutor no vigente" });

        return res.json({
            ok: true,
            credencialDigital,
            ...estado,
            instruccion: credencialDigital ? null : INSTRUCCION_TELEFONO,
            mensaje: credencialDigital
                ? "Identidad verificada con credencial digital."
                : "Tutor localizado por CURP y código de verificación confirmado. Completa la verificación telefónica antes de entregar.",
        });
    } catch (error) {
        console.error("Error verificando egreso:", error);
        return res.status(500).json({ error: "No se pudo verificar la identidad" });
    } finally {
        connection?.release();
    }
};

/**
 * Resumen del día de UN menor para mostrarlo antes de confirmar la salida.
 * Reutiliza la misma construcción que el checklist de ingresos (lib/entrega.js).
 */
export const getResumenEgreso = async (req, res) => {
    const menorId = Number(req.query.menor_id);
    if (!Number.isInteger(menorId) || menorId <= 0) {
        return res.status(400).json({ error: "El menor no es válido" });
    }

    let connection;
    try {
        connection = await db.pool.getConnection();
        const [fechaRows] = await connection.query("SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS hoy");
        const [menores] = await connection.query(`
            SELECT m.id, CONCAT(m.nombre, ' ', m.apellido_pat, ' ', m.apellido_mat) AS nombre,
                   g.nombre AS grupo_nombre, g.clave AS grupo_clave
            FROM menor m
            LEFT JOIN grupos g ON g.id = m.grupo_id
            WHERE m.id = ? AND m.estado = 1
        `, [menorId]);
        if (!menores.length) return res.status(404).json({ error: "Menor no encontrado" });

        const [ingresos] = await connection.query(`
            SELECT DATE_FORMAT(fecha, '%Y-%m-%d') AS fecha, estado_fisico,
                   golpes_raspaduras, observaciones, estado_ingreso
            FROM registros_ingreso
            WHERE menor_id = ? AND fecha = CURDATE()
            ORDER BY id DESC LIMIT 1
        `, [menorId]);

        const [medicamentos] = await connection.query(`
            SELECT med.id, med.medicamento, med.dosis, med.horario, med.devuelto,
                   u.name AS registrado_por_nombre
            FROM medicamentos med
            LEFT JOIN user u ON u.id = med.registrado_por
            WHERE med.menor_id = ? AND DATE(med.fecha_valida) = CURDATE()
            ORDER BY med.id
        `, [menorId]);

        const [pendientes] = await connection.query(`
            SELECT med.id, med.medicamento, med.dosis, DATE_FORMAT(med.fecha_valida, '%Y-%m-%d') AS fecha
            FROM medicamentos med
            WHERE med.menor_id = ? AND DATE(med.fecha_valida) < CURDATE() AND med.devuelto = 0
            ORDER BY med.fecha_valida
        `, [menorId]);

        const [comidas] = await connection.query(`
            SELECT com.id, com.comio, com.observacion, u.name AS registrado_por_nombre
            FROM comedor_registros com
            LEFT JOIN user u ON u.id = com.registrado_por
            WHERE com.menor_id = ? AND com.fecha = CURDATE()
            ORDER BY com.id
        `, [menorId]);

        const [atenciones] = await connection.query(`
            SELECT r.id, r.sintomas, r.descripcion, r.nota_atencion,
                   TIME_FORMAT(r.fecha_atencion, '%H:%i') AS hora_atencion,
                   u.name AS atendido_por_nombre
            FROM reportes_salud r
            LEFT JOIN user u ON u.id = r.atendido_por
            WHERE r.menor_id = ? AND r.estado = 'atendido' AND DATE(r.fecha_atencion) = CURDATE()
            ORDER BY r.id
        `, [menorId]);

        const [incidentes] = await connection.query(`
            SELECT r.id, r.tipo_evento, r.descripcion, r.gravedad, r.sintomas,
                   TIME_FORMAT(r.hora_evento, '%H:%i') AS hora_evento,
                   r.lugar_evento, r.estado
            FROM reportes_salud r
            WHERE r.menor_id = ? AND DATE(r.fecha_reporte) = CURDATE()
            ORDER BY r.id
        `, [menorId]);

        const [conductas] = await connection.query(`
            SELECT id, descripcion, TIME_FORMAT(hora_evento, '%H:%i') AS hora_evento
            FROM reportes_conducta
            WHERE menor_id = ? AND DATE(fecha_reporte) = CURDATE()
            ORDER BY id
        `, [menorId]);

        const [actividades] = await connection.query(`
            SELECT aa.id, aa.titulo, aa.descripcion, aa.tipo_actividad,
                   ar.estado, ar.nota, TIME_FORMAT(ar.hora_registro, '%H:%i') AS hora_registro
            FROM actividades_asignadas aa
            JOIN menor m ON m.grupo_id = aa.grupo_id AND m.id = ?
            LEFT JOIN actividades_resultados ar
              ON ar.actividad_id = aa.id AND ar.grupo_id = aa.grupo_id AND ar.fecha = CURDATE()
            WHERE aa.fecha = CURDATE()
            ORDER BY aa.id
        `, [menorId]);

        const [incidenciasActividades] = await connection.query(`
            SELECT ai.id, ai.actividad_id, ai.tipo, ai.nota, aa.titulo AS actividad
            FROM actividades_incidencias ai
            LEFT JOIN actividades_asignadas aa ON aa.id = ai.actividad_id
            WHERE ai.menor_id = ? AND DATE(ai.created_at) = CURDATE()
            ORDER BY ai.id
        `, [menorId]);

        const [accidentes] = await connection.query(`
            SELECT id, tipo, tipo_actividad, descripcion, accion_tomada,
                   TIME_FORMAT(hora_evento, '%H:%i') AS hora_evento
            FROM bitacora_registros
            WHERE menor_id = ? AND fecha = CURDATE()
            ORDER BY id
        `, [menorId]);

        const resumenes = construirResumenDiario(medicamentos, atenciones, comidas, incidentes, conductas);
        const resumen = obtenerResumenDiario(resumenes, menorId);

        return res.json({
            ok: true,
            menor: menores[0],
            fecha: fechaRows[0]?.hoy ?? null,
            ingreso: ingresos[0] ?? null,
            tieneIngreso: Boolean(ingresos[0] && ingresos[0].estado_ingreso === "ingresado"),
            medicamentosPendientes: pendientes,
            tienePendientes: pendientes.length > 0,
            resumen,
            actividades,
            incidencias: incidenciasActividades,
            accidentes,
        });
    } catch (error) {
        console.error("Error obteniendo resumen del menor:", error);
        return res.status(500).json({ error: "No se pudo obtener el resumen del menor" });
    } finally {
        connection?.release();
    }
};

/** Reutiliza la lógica de entrega (horario, negaciones, reportes tardíos) y valida las nuevas garantías. */
export const registrarSalidaEgresos = async (req, res) => {
    let connection;
    try {
        const tutorId = Number(req.body?.tutor_id);
        const menorId = Number(req.body?.menor_id);
        if (!Number.isInteger(tutorId) || tutorId <= 0 || !Number.isInteger(menorId) || menorId <= 0) {
            return res.status(400).json({ error: "Menor y tutor son obligatorios" });
        }
        const digital = req.body?.credencial_digital === true || req.body?.credencial_digital === "true";
        connection = await db.pool.getConnection();
        const [fechaRows] = await connection.query("SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS hoy");
        const hoy = fechaRows[0]?.hoy;
        if (!digital && !verificarCodigo(req.body?.codigo, tutorId, hoy)) {
            return res.status(403).json({ error: "Código de verificación incorrecto; vuelve a verificar la identidad" });
        }

        const [pendientes] = await connection.query(`
            SELECT COUNT(*) AS total FROM medicamentos
            WHERE menor_id = ? AND DATE(fecha_valida) < CURDATE() AND devuelto = 0
        `, [menorId]);
        const acepto = req.body?.pendientes_aceptados === true || req.body?.pendientes_aceptados === "true";
        if (Number(pendientes[0]?.total ?? 0) > 0 && !acepto) {
            return res.status(409).json({ error: "El menor tiene medicamentos pendientes de devolución; confirma la alerta antes de registrar la salida" });
        }

        const tercero = req.body?.es_tercero === true || req.body?.es_tercero === "true";
        if (tercero) {
            const nombre = typeof req.body.tercero_nombre === "string" ? req.body.tercero_nombre.trim() : "";
            const documento = typeof req.body.tercero_documento === "string" ? req.body.tercero_documento.trim() : "";
            if (nombre.length < 3 || documento.length < 4) {
                return res.status(400).json({ error: "Captura el nombre y documento de quien recoge al menor" });
            }
        }

        const cuerpo = {
            ...req.body,
            codigo_verificacion: digital ? null : String(req.body.codigo).trim().toUpperCase(),
            medicamentos_pendientes_aceptados: acepto ? 1 : 0,
        };
        return registrarEntrega({ user: req.user, body: cuerpo }, res);
    } catch (error) {
        console.error("Error registrando salida:", error);
        return res.status(500).json({ error: "No se pudo registrar la salida" });
    } finally {
        connection?.release();
    }
};
