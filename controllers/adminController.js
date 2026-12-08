import db from "../database/db.js";
import { auth } from "../lib/auth.js";
const allowedRoles = new Set(["administrativo", "encargado", "enfermeria", "tutor"]);
const emailPattern = /^\S+@\S+\.\S+$/;

const validateUser = ({ username, email, password, curp, requirePassword = false }) => {
    if (!username || username.trim().length < 3) return "El usuario debe tener al menos 3 caracteres";
    if (!email || !emailPattern.test(email.trim())) return "El email no es válido";
    if (curp !== undefined && !/^[A-Z0-9]{18}$/i.test(curp.trim())) return "La CURP debe tener 18 caracteres";
    if (requirePassword && (!password || password.length < 8)) return "La contraseña debe tener al menos 8 caracteres";
    return null;
};

const findDuplicate = async (connection, username, email, id = null) => {
    const query = id
        ? "SELECT id FROM user WHERE (name = ? OR email = ?) AND id <> ? LIMIT 1"
        : "SELECT id FROM user WHERE name = ? OR email = ? LIMIT 1";
    const params = id ? [username, email, id] : [username, email];
    const [rows] = await connection.query(query, params);
    return rows.length > 0;
};

export const createUser = async (req, res) => {
    const { username, email, password, curp, rol = "encargado" } = req.body;
    let connection;
    try {
        const initialPassword = rol === "tutor" ? String(curp || "").trim().toUpperCase() : password;
        const validationError = validateUser({
            username, email, password: initialPassword, curp: rol === "tutor" ? curp : undefined,
            requirePassword: true,
        });
        if (validationError) return res.status(400).json({ error: validationError });
        if (!allowedRoles.has(rol)) return res.status(400).json({ error: "Rol no válido" });
        connection = await db.pool.getConnection();
        if (await findDuplicate(connection, username.trim(), email.trim())) {
            return res.status(409).json({ error: "El usuario o email ya está registrado" });
        }

        const result = await auth.api.signUpEmail({
            body: {
                name: username.trim(),
                email: email.trim(),
                password: initialPassword,
            },
        });

        if (!result?.user?.id) {
            return res.status(400).json({ error: "No se pudo crear el usuario" });
        }

        // Los tutores entran con su CURP como contraseña temporal: se marca la
        // cuenta para pedirle el cambio al iniciar sesión.
        await connection.query(
            "UPDATE user SET role = ?, debe_cambiar_password = ? WHERE id = ?",
            [rol, rol === "tutor" ? 1 : 0, result.user.id]
        );
        if (rol === "tutor") {
            await connection.query(
                "UPDATE tutores SET user_id = ? WHERE user_id IS NULL AND (UPPER(curp) = ? OR LOWER(email) = LOWER(?))",
                [result.user.id, initialPassword, email.trim()]
            );
        }

        res.status(201).json({ success: true, id: result.user.id });
    } catch (error) {
        console.error("Error creating user:", error);
        res.status(500).json({ error: "Error interno" });
    } finally {
        connection?.release();
    }
};

// Render dashboard page with users list and Sprint 6 summary
export const getDashboard = async (req, res) => {
    let connection;
    try {
        connection = await db.pool.getConnection();
        const [users] = await connection.query(
            "SELECT id AS log_id, name AS Usuario, email AS Email, role AS Rol FROM user"
        );

        const [menoresActivos] = await connection.query(
            "SELECT COUNT(*) AS total FROM menor WHERE estado = 1"
        );
        const [usuariosPorRol] = await connection.query(
            "SELECT role, COUNT(*) AS total FROM user GROUP BY role ORDER BY role"
        );
        const [actividadesHoy] = await connection.query(
            "SELECT COUNT(*) AS total FROM actividades_asignadas WHERE fecha = CURDATE()"
        );
        const [reportesTardios] = await connection.query(
            "SELECT COUNT(*) AS total FROM reportes_entrega_tardia"
        );
        const [alertasLegales] = await connection.query(`
            SELECT COUNT(*) AS total FROM (
                SELECT menor_id FROM reportes_entrega_tardia
                GROUP BY menor_id HAVING COUNT(*) >= 3
            ) alertas
        `);
        const [entregasHoy] = await connection.query(
            "SELECT COUNT(*) AS total FROM registros_entrega WHERE fecha = CURDATE()"
        );
        const [gruposSinEncargado] = await connection.query(
            "SELECT COUNT(*) AS total FROM grupos WHERE encargado_user_id IS NULL"
        );

        res.render("admin/dashboard", {
            users,
            resumen: {
                menoresActivos: Number(menoresActivos[0]?.total ?? 0),
                usuariosPorRol: usuariosPorRol.map((fila) => ({
                    role: fila.role,
                    total: Number(fila.total),
                })),
                actividadesHoy: Number(actividadesHoy[0]?.total ?? 0),
                reportesTardios: Number(reportesTardios[0]?.total ?? 0),
                alertasLegales: Number(alertasLegales[0]?.total ?? 0),
                entregasHoy: Number(entregasHoy[0]?.total ?? 0),
                gruposSinEncargado: Number(gruposSinEncargado[0]?.total ?? 0),
            },
        });
    } catch (error) {
        console.error("Error fetching users:", error);
        res.status(500).send("Error interno");
    } finally {
        connection?.release();
    }
};

// API JSON de usuarios con filtro server-side por rol y búsqueda por nombre/correo.
const ROLES_FILTRABLES = new Set(["administrativo", "encargado", "enfermeria", "tutor"]);

export const getUsers = async (req, res) => {
    let connection;
    try {
        const rol = typeof req.query.rol === "string" ? req.query.rol.trim().toLowerCase() : "";
        const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
        const filtros = [];
        const params = [];
        if (ROLES_FILTRABLES.has(rol)) {
            filtros.push("role = ?");
            params.push(rol);
        }
        if (q) {
            filtros.push("(LOWER(name) LIKE LOWER(?) OR LOWER(email) LIKE LOWER(?))");
            const patron = `%${q.slice(0, 100)}%`;
            params.push(patron, patron);
        }
        const where = filtros.length ? `WHERE ${filtros.join(" AND ")}` : "";
        connection = await db.pool.getConnection();
        const [users] = await connection.query(
            `SELECT id AS log_id, name AS Usuario, email AS Email, role AS Rol
             FROM user ${where}
             ORDER BY name, email`,
            params
        );
        res.json(users);
    } catch (error) {
        console.error("Error fetching users:", error);
        res.status(500).json({ error: "Error interno" });
    } finally {
        connection?.release();
    }
};

// Update user (username, email, role, optionally password)
export const updateUser = async (req, res) => {
    const { id } = req.params;
    const { username, email, rol, password } = req.body;
    let connection;

    try {
        const validationError = validateUser({ username, email });
        if (validationError) return res.status(400).json({ error: validationError });
        if (!allowedRoles.has(rol)) return res.status(400).json({ error: "Rol no válido" });
        connection = await db.pool.getConnection();
        if (await findDuplicate(connection, username.trim(), email.trim(), id)) {
            return res.status(409).json({ error: "El usuario o email ya está registrado" });
        }

        if (password) return res.status(400).json({ error: "La contraseña debe cambiarse mediante Better Auth" });

        const query = "UPDATE user SET name = ?, email = ?, role = ? WHERE id = ?";

        await connection.query(query, [username.trim(), email.trim(), rol, id]);
        res.json({ success: true });
    } catch (error) {
        console.error("Error updating user:", error);
        res.status(500).json({ error: "Error interno" });
    } finally {
        connection?.release();
    }
};

// Delete user
export const deleteUser = async (req, res) => {
    const { id } = req.params;
    let connection;

    try {
        connection = await db.pool.getConnection();
        // Also delete related profile and phones (if any) - assuming cascade or manual
        await connection.query("DELETE FROM session WHERE userId = ?", [id]);
        await connection.query("DELETE FROM account WHERE userId = ?", [id]);
        const [result] = await connection.query("DELETE FROM user WHERE id = ?", [id]);
        if (result.affectedRows === 0) return res.status(404).json({ error: "Usuario no encontrado" });
        res.json({ success: true });
    } catch (error) {
        console.error("Error deleting user:", error);
        res.status(500).json({ error: "Error interno" });
    } finally {
        connection?.release();
    }
};