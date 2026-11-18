import db from "../database/db.js";
import { auth } from "../lib/auth.js";
import { calcularEdadMeses, fechaISO, formatearEdad, grupoPorEdad, reglaCuatroAnios } from "../lib/edad.js";
import { ESTADOS, getEstadoLabel, puedeEditarMenor, validarMotivo } from "../lib/estatus.js";
import { SINTOMAS } from "../lib/sprint4.js";

const parentTypes = new Set(["padre", "madre", "tutor_principal"]);
const additionalType = "tutor_adicional";
const emailPattern = /^\S+@\S+\.\S+$/;

const withAgeData = (menor) => {
    const edadMeses = calcularEdadMeses(menor.fecha_nacimiento);
    return {
        ...menor,
        estado_label: getEstadoLabel(menor.estado),
        edadMeses,
        edadTexto: formatearEdad(edadMeses),
        grupoSugerido: grupoPorEdad(menor.fecha_nacimiento),
        egreso: reglaCuatroAnios(menor.fecha_nacimiento),
    };
};

const findGrupoId = async (connection, fechaNacimiento) => {
    const clave = grupoPorEdad(fechaNacimiento);
    if (!clave) return null;
    const [grupos] = await connection.query("SELECT id FROM grupos WHERE clave = ? LIMIT 1", [clave]);
    return grupos[0]?.id ?? null;
};

const ensureTutorAccount = async (connection, tutorId, tutor) => {
    const [linked] = await connection.query(
        "SELECT user_id FROM tutores WHERE id = ? FOR UPDATE", [tutorId]
    );
    if (linked[0]?.user_id) return linked[0].user_id;

    const [users] = await connection.query(
        "SELECT id, role FROM user WHERE LOWER(email) = LOWER(?) LIMIT 1", [tutor.email]
    );
    if (users.length) {
        if (users[0].role !== "tutor") {
            throw new Error("El correo del tutor ya pertenece a una cuenta con otro rol");
        }
        await connection.query("UPDATE tutores SET user_id = ? WHERE id = ?", [users[0].id, tutorId]);
        return users[0].id;
    }

    const result = await auth.api.signUpEmail({
        body: {
            name: `${tutor.nombre} ${tutor.apellido_pat} ${tutor.apellido_mat}`.trim(),
            email: tutor.email,
            password: tutor.curp,
        },
    });
    if (!result?.user?.id) {
        throw new Error("No se pudo crear la cuenta del tutor");
    }
    await connection.query("UPDATE user SET role = 'tutor' WHERE id = ?", [result.user.id]);
    await connection.query("UPDATE tutores SET user_id = ? WHERE id = ?", [result.user.id, tutorId]);
    return result.user.id;
};

const text = (value) => typeof value === "string" ? value.trim() : "";

const validateMinor = (body) => {
    const required = ["nombre", "apellido_pat", "apellido_mat", "curp", "fecha_nacimiento", "familia"];
    if (required.some((field) => !text(body[field]))) return "Todos los datos del menor y la familia son obligatorios";
    if (!/^[A-Z0-9]{18}$/i.test(text(body.curp))) return "La CURP debe tener 18 caracteres";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text(body.fecha_nacimiento)) ||
        fechaISO(text(body.fecha_nacimiento)) !== text(body.fecha_nacimiento)) {
        return "La fecha de nacimiento no es válida";
    }
    return null;
};

const normalizeTutors = (value) => {
    const tutors = Array.isArray(value) ? value : [];
    return tutors.map((tutor) => ({
        id: Number.isInteger(Number(tutor.id)) ? Number(tutor.id) : null,
        nombre: text(tutor.nombre),
        apellido_pat: text(tutor.apellido_pat),
        apellido_mat: text(tutor.apellido_mat),
        curp: text(tutor.curp).toUpperCase(),
        telefono: text(tutor.telefono),
        email: text(tutor.email).toLowerCase(),
        tipo_parentesco: text(tutor.tipo_parentesco),
    })).filter((tutor) => Object.values(tutor).some(Boolean));
};

const validateTutors = (tutors) => {
    if (!tutors.length) return "Debe registrar al menos un padre o tutor principal";
    if (!tutors.some((tutor) => parentTypes.has(tutor.tipo_parentesco))) {
        return "Debe registrar al menos un padre o tutor principal";
    }
    if (tutors.filter((tutor) => tutor.tipo_parentesco === additionalType).length > 4) {
        return "Un menor puede tener como máximo cuatro tutores adicionales";
    }
    if (tutors.some((tutor) => !tutor.nombre || !tutor.curp || !tutor.telefono ||
        !tutor.email || !emailPattern.test(tutor.email) ||
        !["padre", "madre", "tutor_principal", additionalType].includes(tutor.tipo_parentesco))) {
        return "Los datos de cada tutor deben estar completos y ser válidos";
    }
    return null;
};

export const getMenoresDashboard = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();
        const [menores] = await connection.query(`
            SELECT m.id, m.nombre, m.apellido_pat, m.apellido_mat, m.curp,
                   DATE_FORMAT(m.fecha_nacimiento, '%Y-%m-%d') AS fecha_nacimiento,
                   m.estado, m.id_gratuito, f.nombre AS familia,
                   m.grupo_id, g.clave AS grupo_clave, g.nombre AS grupo_nombre
            FROM menor m
            LEFT JOIN familia f ON f.id = m.familia_id
            LEFT JOIN grupos g ON g.id = m.grupo_id
            ORDER BY m.nombre, m.apellido_pat
        `);
        res.render("admin/menoresDashboard", { menores: menores.map(withAgeData) });
    } catch (error) {
        console.error("Error obteniendo menores:", error);
        res.status(500).send("Error interno");
    } finally {
        connection?.release();
    }
};

export const getNewMenor = (req, res) => res.render("admin/menorForm");

export const getEditMenor = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();
        const [rows] = await connection.query(`
            SELECT m.id, m.nombre, m.apellido_pat, m.apellido_mat, m.curp,
                   DATE_FORMAT(m.fecha_nacimiento, '%Y-%m-%d') AS fecha_nacimiento,
                   m.estado, m.grupo_id, f.nombre AS familia, g.clave AS grupo_clave
            FROM menor m
            JOIN familia f ON f.id = m.familia_id
            LEFT JOIN grupos g ON g.id = m.grupo_id
            WHERE m.id = ?
        `, [req.params.id]);
        if (!rows.length) return res.status(404).send("Menor no encontrado");
        if (!puedeEditarMenor(rows[0].estado)) {
            return res.redirect(`/admin/menores/${req.params.id}?aviso=baja`);
        }
        const [tutores] = await connection.query(`
            SELECT t.*, mt.tipo_parentesco, mt.es_principal
            FROM tutores t JOIN menor_tutor mt ON mt.tutor_id = t.id
            WHERE mt.menor_id = ? ORDER BY mt.es_principal DESC, t.nombre
        `, [req.params.id]);
        res.render("admin/menorEditForm", { menor: rows[0], tutores });
    } catch (error) {
        console.error("Error cargando edición del menor:", error);
        res.status(500).send("Error interno");
    } finally {
        connection?.release();
    }
};

export const createMenor = async (req, res) => {
    const validationError = validateMinor(req.body);
    const tutors = normalizeTutors(req.body.tutores);
    const tutorError = validateTutors(tutors);
    if (validationError || tutorError) return res.status(400).json({ error: validationError || tutorError });

    let connection;
    try {
        connection = await db.pool.getConnection();
        await connection.beginTransaction();
        const [families] = await connection.query(
            "SELECT id, contador_ids FROM familia WHERE nombre = ? FOR UPDATE", [text(req.body.familia)]
        );
        let familyId;
        let idCount;
        if (families.length) {
            familyId = families[0].id;
            idCount = families[0].contador_ids + 1;
            await connection.query("UPDATE familia SET contador_ids = ? WHERE id = ?", [idCount, familyId]);
        } else {
            idCount = 1;
            const [family] = await connection.query(
                "INSERT INTO familia (nombre, contador_ids) VALUES (?, 1)", [text(req.body.familia)]
            );
            familyId = family.insertId;
        }

        const grupoId = await findGrupoId(connection, req.body.fecha_nacimiento);
        const [minor] = await connection.query(`
            INSERT INTO menor
              (nombre, apellido_pat, apellido_mat, curp, fecha_nacimiento, familia_id, estado, id_gratuito, grupo_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
            text(req.body.nombre), text(req.body.apellido_pat), text(req.body.apellido_mat),
            text(req.body.curp).toUpperCase(), text(req.body.fecha_nacimiento), familyId,
            ESTADOS.ACTIVO, idCount <= 5, grupoId,
        ]);

        for (const tutor of tutors) {
            const [existing] = await connection.query(
                "SELECT id FROM tutores WHERE curp = ? LIMIT 1", [tutor.curp]
            );
            let tutorId = existing[0]?.id;
            if (!tutorId) {
                const [created] = await connection.query(`
                    INSERT INTO tutores (nombre, apellido_pat, apellido_mat, curp, telefono, email)
                    VALUES (?, ?, ?, ?, ?, ?)
                `, [tutor.nombre, tutor.apellido_pat, tutor.apellido_mat, tutor.curp, tutor.telefono, tutor.email]);
                tutorId = created.insertId;
            }
            await ensureTutorAccount(connection, tutorId, tutor);
            await connection.query(`
                INSERT INTO menor_tutor (menor_id, tutor_id, tipo_parentesco, es_principal)
                VALUES (?, ?, ?, ?)
            `, [minor.insertId, tutorId, tutor.tipo_parentesco, parentTypes.has(tutor.tipo_parentesco)]);
        }

        await connection.commit();
        const grupoClave = grupoPorEdad(req.body.fecha_nacimiento);
        res.status(201).json({
            success: true,
            id: minor.insertId,
            idGratuito: idCount <= 5,
            grupo: grupoClave,
            egreso: reglaCuatroAnios(req.body.fecha_nacimiento)?.mensaje ?? null,
            message: idCount <= 5 ? "ID registrado sin costo" : "A partir del sexto ID se genera un costo",
        });
    } catch (error) {
        await connection?.rollback();
        console.error("Error registrando menor:", error);
        res.status(500).json({ error: "No se pudo registrar el menor" });
    } finally {
        connection?.release();
    }
};

export const updateMenor = async (req, res) => {
    const validationError = validateMinor(req.body);
    const tutors = normalizeTutors(req.body.tutores);
    const tutorError = validateTutors(tutors);
    if (validationError || tutorError) return res.status(400).json({ error: validationError || tutorError });

    let connection;
    try {
        connection = await db.pool.getConnection();
        await connection.beginTransaction();
        const [minor] = await connection.query(
            `SELECT id, familia_id, estado, grupo_id,
                    DATE_FORMAT(fecha_nacimiento, '%Y-%m-%d') AS fecha_nacimiento
             FROM menor WHERE id = ? FOR UPDATE`, [req.params.id]
        );
        if (!minor.length) {
            await connection.rollback();
            return res.status(404).json({ error: "Menor no encontrado" });
        }
        if (!puedeEditarMenor(minor[0].estado)) {
            await connection.rollback();
            return res.status(409).json({
                error: "El menor está dado de baja. Reinscríbelo antes de editar sus datos.",
            });
        }

        const [families] = await connection.query(
            "SELECT id FROM familia WHERE nombre = ? FOR UPDATE", [text(req.body.familia)]
        );
        let familyId = families[0]?.id;
        if (!familyId) {
            const [family] = await connection.query(
                "INSERT INTO familia (nombre, contador_ids) VALUES (?, 0)", [text(req.body.familia)]
            );
            familyId = family.insertId;
        }

        // Si cambió la fecha de nacimiento, el grupo se recalcula por edad.
        // Si no cambió, se conserva el grupo que el administrativo haya asignado.
        let grupoId = minor[0].grupo_id;
        if (fechaISO(minor[0].fecha_nacimiento) !== text(req.body.fecha_nacimiento)) {
            grupoId = await findGrupoId(connection, req.body.fecha_nacimiento);
        }

        await connection.query(`
            UPDATE menor
            SET nombre = ?, apellido_pat = ?, apellido_mat = ?, curp = ?,
                fecha_nacimiento = ?, familia_id = ?, grupo_id = ?
            WHERE id = ?
        `, [
            text(req.body.nombre), text(req.body.apellido_pat), text(req.body.apellido_mat),
            text(req.body.curp).toUpperCase(), text(req.body.fecha_nacimiento), familyId,
            grupoId, req.params.id,
        ]);

        await connection.query("DELETE FROM menor_tutor WHERE menor_id = ?", [req.params.id]);
        for (const tutor of tutors) {
            let tutorId = tutor.id;
            if (tutorId) {
                const [existing] = await connection.query("SELECT id FROM tutores WHERE id = ?", [tutorId]);
                if (!existing.length) tutorId = null;
            }
            if (!tutorId) {
                const [existing] = await connection.query(
                    "SELECT id FROM tutores WHERE curp = ? LIMIT 1", [tutor.curp]
                );
                tutorId = existing[0]?.id;
            }
            if (tutorId) {
                await connection.query(`
                    UPDATE tutores
                    SET nombre = ?, apellido_pat = ?, apellido_mat = ?, curp = ?, telefono = ?, email = ?
                    WHERE id = ?
                `, [tutor.nombre, tutor.apellido_pat, tutor.apellido_mat, tutor.curp, tutor.telefono, tutor.email, tutorId]);
            } else {
                const [created] = await connection.query(`
                    INSERT INTO tutores (nombre, apellido_pat, apellido_mat, curp, telefono, email)
                    VALUES (?, ?, ?, ?, ?, ?)
                `, [tutor.nombre, tutor.apellido_pat, tutor.apellido_mat, tutor.curp, tutor.telefono, tutor.email]);
                tutorId = created.insertId;
            }
            await ensureTutorAccount(connection, tutorId, tutor);
            await connection.query(`
                INSERT INTO menor_tutor (menor_id, tutor_id, tipo_parentesco, es_principal)
                VALUES (?, ?, ?, ?)
            `, [req.params.id, tutorId, tutor.tipo_parentesco, parentTypes.has(tutor.tipo_parentesco)]);
        }

        await connection.commit();
        res.json({ success: true, message: "Información del menor actualizada" });
    } catch (error) {
        await connection?.rollback();
        console.error("Error actualizando menor:", error);
        res.status(500).json({ error: "No se pudo actualizar el menor" });
    } finally {
        connection?.release();
    }
};

export const getMenor = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();
        const [rows] = await connection.query(`
            SELECT m.id, m.nombre, m.apellido_pat, m.apellido_mat, m.curp,
                   DATE_FORMAT(m.fecha_nacimiento, '%Y-%m-%d') AS fecha_nacimiento,
                   m.estado, m.id_gratuito, f.nombre AS familia,
                   m.grupo_id, g.clave AS grupo_clave, g.nombre AS grupo_nombre
            FROM menor m
            JOIN familia f ON f.id = m.familia_id
            LEFT JOIN grupos g ON g.id = m.grupo_id
            WHERE m.id = ?
        `, [req.params.id]);
        if (!rows.length) return res.status(404).send("Menor no encontrado");

        const [tutores] = await connection.query(`
            SELECT t.*, mt.tipo_parentesco, mt.es_principal
            FROM tutores t JOIN menor_tutor mt ON mt.tutor_id = t.id
            WHERE mt.menor_id = ? ORDER BY mt.es_principal DESC, t.nombre
        `, [req.params.id]);
        const [historial] = await connection.query(`
            SELECT h.id, h.estado_anterior, h.estado_nuevo, h.motivo,
                   DATE_FORMAT(h.fecha, '%Y-%m-%d %H:%i') AS fecha,
                   u.name AS usuario
            FROM historial_estatus_menor h
            LEFT JOIN user u ON u.id = h.usuario_id
            WHERE h.menor_id = ?
            ORDER BY h.fecha DESC, h.id DESC
        `, [req.params.id]);

        res.render("admin/menorDetalle", {
            menor: withAgeData(rows[0]),
            tutores,
            historial: historial.map((registro) => ({
                ...registro,
                estado_anterior_label: getEstadoLabel(registro.estado_anterior),
                estado_nuevo_label: getEstadoLabel(registro.estado_nuevo),
            })),
            puedeEditar: puedeEditarMenor(rows[0].estado),
            avisoBaja: req.query.aviso === "baja",
            sintomasCatalogo: SINTOMAS,
        });
    } catch (error) {
        console.error("Error obteniendo menor:", error);
        res.status(500).send("Error interno");
    } finally {
        connection?.release();
    }
};

export const darDeBajaMenor = async (req, res) => {
    const menorId = Number(req.params.id);
    const motivo = validarMotivo(req.body.motivo);
    if (!Number.isInteger(menorId)) return res.status(400).json({ error: "Menor no válido" });
    if (!motivo) return res.status(400).json({ error: "El motivo de la baja es obligatorio (mínimo 3 caracteres)" });

    let connection;
    try {
        connection = await db.pool.getConnection();
        await connection.beginTransaction();
        const [menores] = await connection.query(
            "SELECT id, estado FROM menor WHERE id = ? FOR UPDATE", [menorId]
        );
        if (!menores.length) {
            await connection.rollback();
            return res.status(404).json({ error: "Menor no encontrado" });
        }
        const estadoAnterior = Number(menores[0].estado);
        if (estadoAnterior === ESTADOS.BAJA) {
            await connection.rollback();
            return res.status(409).json({ error: "El menor ya está dado de baja" });
        }

        await connection.query("UPDATE menor SET estado = ? WHERE id = ?", [ESTADOS.BAJA, menorId]);
        await connection.query(`
            INSERT INTO historial_estatus_menor
              (menor_id, estado_anterior, estado_nuevo, motivo, usuario_id)
            VALUES (?, ?, ?, ?, ?)
        `, [menorId, estadoAnterior, ESTADOS.BAJA, motivo, req.user.id]);
        await connection.commit();
        res.json({
            success: true,
            message: "Menor dado de baja. Su información queda disponible para consulta histórica.",
        });
    } catch (error) {
        await connection?.rollback();
        console.error("Error dando de baja al menor:", error);
        res.status(500).json({ error: "No se pudo dar de baja al menor" });
    } finally {
        connection?.release();
    }
};

export const reinscribirMenor = async (req, res) => {
    const menorId = Number(req.params.id);
    const motivo = validarMotivo(req.body.motivo);
    if (!Number.isInteger(menorId)) return res.status(400).json({ error: "Menor no válido" });
    if (!motivo) return res.status(400).json({ error: "El motivo de la reinscripción es obligatorio (mínimo 3 caracteres)" });

    let connection;
    try {
        connection = await db.pool.getConnection();
        await connection.beginTransaction();
        const [menores] = await connection.query(
            `SELECT id, estado, grupo_id,
                    DATE_FORMAT(fecha_nacimiento, '%Y-%m-%d') AS fecha_nacimiento
             FROM menor WHERE id = ? FOR UPDATE`, [menorId]
        );
        if (!menores.length) {
            await connection.rollback();
            return res.status(404).json({ error: "Menor no encontrado" });
        }
        const estadoAnterior = Number(menores[0].estado);
        if (estadoAnterior === ESTADOS.ACTIVO) {
            await connection.rollback();
            return res.status(409).json({ error: "El menor ya está activo" });
        }

        const grupoId = await findGrupoId(connection, menores[0].fecha_nacimiento);
        await connection.query(
            "UPDATE menor SET estado = ?, grupo_id = ? WHERE id = ?",
            [ESTADOS.ACTIVO, grupoId, menorId]
        );
        await connection.query(`
            INSERT INTO historial_estatus_menor
              (menor_id, estado_anterior, estado_nuevo, motivo, usuario_id)
            VALUES (?, ?, ?, ?, ?)
        `, [menorId, estadoAnterior, ESTADOS.ACTIVO, motivo, req.user.id]);
        await connection.commit();
        res.json({
            success: true,
            message: "Menor reinscrito y activo. Su grupo se actualizó según la edad actual.",
        });
    } catch (error) {
        await connection?.rollback();
        console.error("Error reinscribiendo al menor:", error);
        res.status(500).json({ error: "No se pudo reinscribir al menor" });
    } finally {
        connection?.release();
    }
};
