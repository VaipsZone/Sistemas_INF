// Datos demo del Sprint 4. Se ejecuta después de database/init_db.sql.
// Uso: npm run db:seed (o automáticamente con npm run db:rebuild)

import "dotenv/config";
import db from "./db.js";
import { auth } from "../lib/auth.js";

const PASSWORD = "TastyApp2026!";

const USUARIOS = [
    { name: "Administración TastyApp", email: "admin@tastyapp.local", role: "administrativo" },
    { name: "Encargado Lactantes", email: "encargado1@tastyapp.local", role: "encargado" },
    { name: "Encargada Maternal 1", email: "encargado2@tastyapp.local", role: "encargado" },
    { name: "Encargado Maternal 2", email: "encargado3@tastyapp.local", role: "encargado" },
    { name: "Encargada Prekínder", email: "encargado4@tastyapp.local", role: "encargado" },
    { name: "Enfermería TastyApp", email: "enfermeria@tastyapp.local", role: "enfermeria" },
];

const FAMILIAS = [
    {
        nombre: "Familia López Ramírez",
        tutores: [
            { nombre: "Carlos", apellido_pat: "López", apellido_mat: "García", curp: "LOGC900101HDFPRR03", telefono: "5512345678", email: "carlos.lopez@tastyapp.local", parentesco: "padre", principal: 1 },
            { nombre: "Ana", apellido_pat: "Ramírez", apellido_mat: "Díaz", curp: "RADA920202MDFMZN04", telefono: "5512345679", email: "ana.ramirez@tastyapp.local", parentesco: "madre", principal: 0 },
            { nombre: "Elena", apellido_pat: "García", apellido_mat: "López", curp: "GALE520412MDFRRT08", telefono: "5512345686", email: "elena.garcia@tastyapp.local", parentesco: "abuela", principal: 0 },
        ],
        menores: [
            { nombre: "Mateo", apellido_pat: "López", apellido_mat: "Ramírez", curp: "LOPM260615MDFPRR01", fecha_nacimiento: "2026-06-15" },
            { nombre: "Sofía", apellido_pat: "López", apellido_mat: "Ramírez", curp: "LOPM250520MDFPRS02", fecha_nacimiento: "2025-05-20" },
        ],
    },
    {
        nombre: "Familia Hernández Cruz",
        tutores: [
            { nombre: "Luis", apellido_pat: "Hernández", apellido_mat: "Soto", curp: "HESL880505HDFRTS07", telefono: "5512345680", email: "luis.hernandez@tastyapp.local", parentesco: "padre", principal: 1 },
            { nombre: "Paola", apellido_pat: "Cruz", apellido_mat: "Méndez", curp: "CRMP900808MDFRNL08", telefono: "5512345681", email: "paola.cruz@tastyapp.local", parentesco: "madre", principal: 0 },
        ],
        menores: [
            { nombre: "Diego", apellido_pat: "Hernández", apellido_mat: "Cruz", curp: "HECD250211HDFRZG05", fecha_nacimiento: "2025-02-11" },
            { nombre: "Valeria", apellido_pat: "Hernández", apellido_mat: "Cruz", curp: "HECV240405MDFRZL06", fecha_nacimiento: "2024-04-05" },
        ],
    },
    {
        nombre: "Familia García Torres",
        tutores: [
            { nombre: "Jorge", apellido_pat: "García", apellido_mat: "Núñez", curp: "GANJ870303HDFRZR11", telefono: "5512345682", email: "jorge.garcia@tastyapp.local", parentesco: "padre", principal: 1 },
            { nombre: "Mónica", apellido_pat: "Torres", apellido_mat: "Vega", curp: "TOVM910909MDFRGN12", telefono: "5512345683", email: "monica.torres@tastyapp.local", parentesco: "madre", principal: 0 },
            { nombre: "Sergio", apellido_pat: "Núñez", apellido_mat: "Vega", curp: "NUVS790916HDFRZG04", telefono: "5512345687", email: "sergio.nunez@tastyapp.local", parentesco: "tio", principal: 0 },
        ],
        menores: [
            { nombre: "Emiliano", apellido_pat: "García", apellido_mat: "Torres", curp: "GATE240122HDFRRL09", fecha_nacimiento: "2024-01-22" },
            { nombre: "Regina", apellido_pat: "García", apellido_mat: "Torres", curp: "GATR230518MDFRRN10", fecha_nacimiento: "2023-05-18" },
        ],
    },
    {
        nombre: "Familia Martínez Ruiz",
        tutores: [
            { nombre: "Raúl", apellido_pat: "Martínez", apellido_mat: "Pérez", curp: "MAPR850707HDFRZL15", telefono: "5512345684", email: "raul.martinez@tastyapp.local", parentesco: "padre", principal: 1 },
            { nombre: "Diana", apellido_pat: "Ruiz", apellido_mat: "Flores", curp: "RUFD930303MDFRZS16", telefono: "5512345685", email: "diana.ruiz@tastyapp.local", parentesco: "madre", principal: 0 },
        ],
        menores: [
            { nombre: "Leonardo", apellido_pat: "Martínez", apellido_mat: "Ruiz", curp: "MARL260410HDFRZN13", fecha_nacimiento: "2026-04-10" },
            { nombre: "Camila", apellido_pat: "Martínez", apellido_mat: "Ruiz", curp: "MARC230109MDFRZM14", fecha_nacimiento: "2023-01-09" },
        ],
    },
];

const crearUsuario = async ({ name, email, role }) => {
    const [existentes] = await db.pool.query("SELECT id FROM user WHERE email = ?", [email]);
    if (existentes.length) {
        await db.pool.query("UPDATE user SET name = ?, role = ? WHERE id = ?", [name, role, existentes[0].id]);
        return existentes[0].id;
    }
    const resultado = await auth.api.signUpEmail({
        body: { name, email, password: PASSWORD },
    });
    if (!resultado?.user?.id) throw new Error(`No se pudo crear el usuario ${email}`);
    await db.pool.query("UPDATE user SET role = ? WHERE id = ?", [role, resultado.user.id]);
    return resultado.user.id;
};

/**
 * Sprint 6: cada tutor/padre demo tiene una cuenta propia con su correo y
 * contraseña inicial igual a su CURP. La cuenta queda marcada con
 * debe_cambiar_password para que el recordatorio aparezca al iniciar sesión.
 * Es idempotente: si la cuenta ya existe solo garantiza el rol y el vínculo,
 * sin resetear una contraseña que el tutor ya haya cambiado.
 */
const crearCuentaTutor = async (tutor) => {
    if (!tutor.email) return null;
    const nombre = `${tutor.nombre} ${tutor.apellido_pat}`.trim();
    const passwordInicial = String(tutor.curp || "").trim().toUpperCase();
    if (passwordInicial.length !== 18) {
        throw new Error(`CURP inválida para el tutor ${tutor.email}`);
    }

    const [existentes] = await db.pool.query("SELECT id FROM user WHERE email = ?", [tutor.email]);
    let userId;
    if (existentes.length) {
        userId = existentes[0].id;
        await db.pool.query("UPDATE user SET role = 'tutor' WHERE id = ?", [userId]);
    } else {
        const resultado = await auth.api.signUpEmail({
            body: { name: nombre, email: tutor.email, password: passwordInicial },
        });
        if (!resultado?.user?.id) throw new Error(`No se pudo crear la cuenta del tutor ${tutor.email}`);
        userId = resultado.user.id;
        await db.pool.query(
            "UPDATE user SET role = 'tutor', debe_cambiar_password = 1 WHERE id = ?",
            [userId]
        );
    }
    await db.pool.query("UPDATE tutores SET user_id = ? WHERE id = ?", [userId, tutor.id]);
    return userId;
};

const main = async () => {
    console.log("Creando usuarios de staff...");
    const staff = {};
    for (const usuario of USUARIOS) {
        staff[usuario.email] = await crearUsuario(usuario);
    }

    const claves = ["1m-1a", "1a-2a", "2a-3a", "3a-4a"];
    const encargados = [
        staff["encargado1@tastyapp.local"],
        staff["encargado2@tastyapp.local"],
        staff["encargado3@tastyapp.local"],
        staff["encargado4@tastyapp.local"],
    ];
    for (const [indice, clave] of claves.entries()) {
        await db.pool.query(
            "UPDATE grupos SET encargado_user_id = ? WHERE clave = ?",
            [encargados[indice], clave]
        );
    }

    const [conteo] = await db.pool.query("SELECT COUNT(*) AS total FROM menor");
    if (Number(conteo[0].total) === 0) {
        console.log("Creando familias, tutores y menores demo...");
        const menoresPorCurp = {};

        for (const familia of FAMILIAS) {
            const [resultadoFamilia] = await db.pool.query(
                "INSERT INTO familia (nombre, contador_ids) VALUES (?, ?)",
                [familia.nombre, familia.menores.length]
            );
            const familiaId = resultadoFamilia.insertId;

            const tutoresIds = [];
            for (const tutor of familia.tutores) {
                const [resultadoTutor] = await db.pool.query(`
                    INSERT INTO tutores (nombre, apellido_pat, apellido_mat, curp, telefono, email)
                    VALUES (?, ?, ?, ?, ?, ?)
                `, [tutor.nombre, tutor.apellido_pat, tutor.apellido_mat, tutor.curp, tutor.telefono, tutor.email]);
                tutoresIds.push({ id: resultadoTutor.insertId, ...tutor });
            }

            for (const menor of familia.menores) {
                const [resultadoMenor] = await db.pool.query(`
                    INSERT INTO menor (nombre, apellido_pat, apellido_mat, curp, fecha_nacimiento, familia_id, estado, id_gratuito)
                    VALUES (?, ?, ?, ?, ?, ?, 1, 1)
                `, [
                    menor.nombre,
                    menor.apellido_pat,
                    menor.apellido_mat,
                    menor.curp,
                    menor.fecha_nacimiento,
                    familiaId,
                ]);
                menoresPorCurp[menor.curp] = resultadoMenor.insertId;

                for (const tutor of tutoresIds) {
                    await db.pool.query(`
                        INSERT INTO menor_tutor (menor_id, tutor_id, tipo_parentesco, es_principal)
                        VALUES (?, ?, ?, ?)
                    `, [resultadoMenor.insertId, tutor.id, tutor.parentesco, tutor.principal]);
                }
            }
        }

        // Asigna el grupo por edad con la misma regla del backend.
        await db.pool.query(`
            UPDATE menor m
            JOIN grupos g
              ON TIMESTAMPDIFF(MONTH, m.fecha_nacimiento, CURDATE())
                 BETWEEN g.edad_min_meses AND g.edad_max_meses
            SET m.grupo_id = g.id
            WHERE m.grupo_id IS NULL
        `);

        const enfermeria = staff["enfermeria@tastyapp.local"];
        const encargadoLactantes = staff["encargado1@tastyapp.local"];
        const m = menoresPorCurp;

        console.log("Creando reportes, somatometrías y comedor demo...");
        await db.pool.query(`
            INSERT INTO reportes_salud
              (menor_id, sintomas, descripcion, estado, reportado_por, fecha_reporte)
            VALUES
              (?, 'fiebre,tos', 'Temperatura de 38.2 °C y tos seca desde la mañana.', 'pendiente', ?, NOW() - INTERVAL 2 HOUR),
              (?, 'diarrea', 'Dos evacuaciones líquidas durante la mañana.', 'en_atencion', ?, NOW() - INTERVAL 3 HOUR),
              (?, 'salpullido', 'Salpullido en brazos y cuello.', 'atendido', ?, NOW() - INTERVAL 1 DAY)
        `, [m["LOPM260615MDFPRR01"], encargadoLactantes, m["LOPM250520MDFPRS02"], encargadoLactantes, m["HECD250211HDFRZG05"], encargadoLactantes]);

        await db.pool.query(`
            UPDATE reportes_salud
            SET estado = 'atendido', atendido_por = ?,
                fecha_atencion = NOW() - INTERVAL 30 MINUTE,
                nota_atencion = 'Se revisó a la menor: hidratación y reposo. Se notificó al tutor.'
            WHERE menor_id = ? AND estado = 'atendido'
        `, [enfermeria, m["HECD250211HDFRZG05"]]);

        await db.pool.query(`
            UPDATE reportes_salud
            SET atendido_por = ?, fecha_atencion = NOW() - INTERVAL 1 HOUR
            WHERE menor_id = ? AND estado = 'en_atencion'
        `, [enfermeria, m["LOPM250520MDFPRS02"]]);

        await db.pool.query(`
            INSERT INTO somatometrias (menor_id, fecha, peso_kg, estatura_cm, observaciones, registrado_por)
            VALUES
              (?, CURDATE(), 7.40, 66.5, 'Control mensual.', ?),
              (?, CURDATE() - INTERVAL 12 DAY, 10.80, 82.0, NULL, ?),
              (?, CURDATE() - INTERVAL 22 DAY, 12.10, 88.5, 'Sin novedad.', ?),
              (?, CURDATE() - INTERVAL 31 DAY, 13.50, 94.0, 'Pendiente de control.', ?),
              (?, CURDATE() - INTERVAL 45 DAY, 14.20, 98.0, NULL, ?)
        `, [
            m["LOPM260615MDFPRR01"], enfermeria,
            m["LOPM250520MDFPRS02"], enfermeria,
            m["HECD250211HDFRZG05"], enfermeria,
            m["HECV240405MDFRZL06"], enfermeria,
            m["GATE240122HDFRRL09"], enfermeria,
        ]);

        await db.pool.query(`
            INSERT INTO comedor_registros (menor_id, fecha, comio, observacion, registrado_por)
            VALUES
              (?, CURDATE(), 1, 'Terminó su porción.', ?),
              (?, CURDATE(), 1, NULL, ?),
              (?, CURDATE(), 0, 'No quiso comer, se le ofreció de nuevo sin éxito.', ?),
              (?, CURDATE(), 1, 'Comió la mitad de la porción.', ?)
            ON DUPLICATE KEY UPDATE comio = VALUES(comio), observacion = VALUES(observacion)
        `, [
            m["LOPM260615MDFPRR01"], encargadoLactantes,
            m["LOPM250520MDFPRS02"], encargadoLactantes,
            m["HECD250211HDFRZG05"], encargadoLactantes,
            m["HECV240405MDFRZL06"], encargadoLactantes,
        ]);

        await db.pool.query(`
            INSERT INTO insumos (menor_id, tipo, cantidad_disponible, cantidad_minima, consumo_diario, actualizado_por)
            VALUES
              (?, 'Pañales', 3, 5, 4, ?),
              (?, 'Leche', 0, 2, 2, ?)
            ON DUPLICATE KEY UPDATE cantidad_disponible = VALUES(cantidad_disponible)
        `, [m["LOPM260615MDFPRR01"], encargadoLactantes, m["LOPM250520MDFPRS02"], encargadoLactantes]);

        console.log("Datos demo creados.");
    } else {
        console.log("La base ya tiene menores: no se duplican los datos demo.");
    }

    // Sprint 6: las cuentas de tutores también se crean en el SEED, con su
    // CURP como contraseña inicial. Se ejecuta siempre (aunque los menores ya
    // existan) para que un seed parcialmente aplicado quede completo.
    console.log("Asegurando cuentas de tutores (contraseña inicial = CURP)...");
    const [tutores] = await db.pool.query(
        "SELECT id, nombre, apellido_pat, curp, email FROM tutores"
    );
    for (const tutor of tutores) {
        await crearCuentaTutor(tutor);
    }

    console.log("\nCredenciales demo:");
    console.log(`  Staff (contraseña ${PASSWORD}):`);
    for (const usuario of USUARIOS) {
        console.log(`    ${usuario.role.padEnd(14)} ${usuario.email}`);
    }
    console.log("  Tutores/padres (contraseña inicial = su CURP; se pedirá cambiarla):");
    for (const tutor of tutores) {
        console.log(`    tutor          ${tutor.email}  ->  ${tutor.curp}`);
    }
    console.log("");
};

main()
    .catch((error) => {
        console.error("Error cargando el seed:", error);
        process.exitCode = 1;
    })
    .finally(async () => {
        await db.pool.end();
    });
