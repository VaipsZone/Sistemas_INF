// Pruebas de las reglas de Sprint 6 (control de accesos, entregas tardías,
// autorización por defecto y actividades asignadas). No tocan la base de datos.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
    HORA_ENTRADA_INICIO,
    HORA_ENTRADA_FIN,
    HORA_LIMITE_ENTREGA,
    LIMITE_REPORTES_TARDIOS,
    MENSAJE_VENTANA_ENTRADA,
    validarVentanaEntrada,
    obtenerVentanaEntrada,
    esEntregaTardia,
    evaluarEntrega,
    evaluarAutorizacionRecoleccion,
    validarActividadAsignada,
    validarResultadoActividad,
    validarIncidenciaActividad,
    validarCambioPassword,
    esPasswordTemporal,
    etiquetaEstadoActividad,
    badgeEstadoActividad,
    etiquetaTipoIncidencia,
    puedeAsignarActividades,
    puedeReportarActividades,
} from "../lib/sprint6.js";

const leer = (ruta) => readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

test("la ventana de entrada es 08:00-09:00 y rechaza el resto del día", () => {
    assert.equal(HORA_ENTRADA_INICIO, "08:00:00");
    assert.equal(HORA_ENTRADA_FIN, "09:00:00");

    assert.equal(validarVentanaEntrada("08:00:00").ok, true);
    assert.equal(validarVentanaEntrada("08:59:59").ok, true);
    assert.equal(validarVentanaEntrada("09:00:00").ok, false);
    assert.equal(validarVentanaEntrada("07:59:59").ok, false);
    assert.equal(validarVentanaEntrada("12:30:00").ok, false);
    assert.equal(validarVentanaEntrada("basura").ok, false);
    assert.equal(validarVentanaEntrada("09:30:00").error, MENSAJE_VENTANA_ENTRADA);
});

test("la ventana de entrada se puede configurar por entorno", () => {
    const ventana = obtenerVentanaEntrada({
        HORA_ENTRADA_INICIO: "07:30",
        HORA_ENTRADA_FIN: "17:00",
    });
    assert.equal(ventana.inicioTexto, "07:30");
    assert.equal(ventana.finTexto, "17:00");
    assert.equal(validarVentanaEntrada("11:41:00", ventana).ok, true);
    assert.equal(validarVentanaEntrada("07:29:59", ventana).ok, false);
    assert.equal(validarVentanaEntrada("17:00:00", ventana).ok, false);
    assert.match(validarVentanaEntrada("18:00:00", ventana).error, /07:30 a 17:00/);
});

test("una ventana inválida vuelve al horario por defecto 08:00-09:00", () => {
    const ventana = obtenerVentanaEntrada({
        HORA_ENTRADA_INICIO: "basura",
        HORA_ENTRADA_FIN: "07:00",
    });
    assert.equal(ventana.inicioTexto, "08:00");
    assert.equal(ventana.finTexto, "09:00");
    assert.equal(validarVentanaEntrada("08:30:00", ventana).ok, true);
    assert.equal(validarVentanaEntrada("09:00:00", ventana).ok, false);
});

test("una entrega es tardía solo después de las 16:00", () => {
    assert.equal(HORA_LIMITE_ENTREGA, "16:00:00");
    assert.equal(esEntregaTardia("15:59:59"), false);
    assert.equal(esEntregaTardia("16:00:00"), false);
    assert.equal(esEntregaTardia("16:00:01"), true);
    assert.equal(esEntregaTardia("18:15:00"), true);
    assert.equal(esEntregaTardia("no-es-hora"), false);
});

test("el tercer reporte tardío activa la alerta legal", () => {
    assert.equal(LIMITE_REPORTES_TARDIOS, 3);

    const primero = evaluarEntrega({ hora: "17:00:00", reportesPrevios: 0 });
    assert.equal(primero.tardia, true);
    assert.equal(primero.generarReporte, true);
    assert.equal(primero.conteo, 1);
    assert.equal(primero.alertaLegal, false);

    const tercero = evaluarEntrega({ hora: "17:00:00", reportesPrevios: 2 });
    assert.equal(tercero.conteo, 3);
    assert.equal(tercero.alertaLegal, true);
    assert.match(tercero.mensaje, /alerta roja/i);

    const puntual = evaluarEntrega({ hora: "15:00:00", reportesPrevios: 2 });
    assert.equal(puntual.tardia, false);
    assert.equal(puntual.generarReporte, false);
    assert.equal(puntual.conteo, 2);
    assert.equal(puntual.alertaLegal, false);
});

test("todos los tutores están autorizados salvo negación explícita", () => {
    assert.deepEqual(evaluarAutorizacionRecoleccion({ relacionado: true, denegada: false }), {
        autorizado: true,
        motivo: null,
    });
    const denegada = evaluarAutorizacionRecoleccion({ relacionado: true, denegada: true });
    assert.equal(denegada.autorizado, false);
    assert.match(denegada.motivo, /negada/i);
    const ajeno = evaluarAutorizacionRecoleccion({ relacionado: false, denegada: false });
    assert.equal(ajeno.autorizado, false);
    assert.match(ajeno.motivo, /no está relacionado/i);
});

test("solo la administración asigna actividades y solo el encargado las reporta", () => {
    assert.equal(puedeAsignarActividades("administrativo"), true);
    assert.equal(puedeAsignarActividades("encargado"), false);
    assert.equal(puedeReportarActividades("encargado"), true);
    assert.equal(puedeReportarActividades("administrativo"), false);
});

test("validarActividadAsignada exige título, tipo y grupo", () => {
    const vacia = validarActividadAsignada({});
    assert.equal(vacia.ok, false);
    assert.ok(vacia.errores.length >= 3);

    const ok = validarActividadAsignada({
        titulo: "Pintura con dedos",
        descripcion: "Actividad sensorial",
        tipo_actividad: "arte",
        grupo_id: "2",
        fecha: "2026-11-25",
    });
    assert.equal(ok.ok, true);
    assert.equal(ok.datos.tipoActividad, "arte");
    assert.equal(ok.datos.grupoId, 2);

    const tipoInvalido = validarActividadAsignada({
        titulo: "Pintura con dedos",
        tipo_actividad: "inventado",
        grupo_id: 1,
    });
    assert.equal(tipoInvalido.ok, false);
    assert.match(tipoInvalido.errores.join(" "), /tipo de actividad válido/i);

    const fechaMala = validarActividadAsignada({
        titulo: "Pintura con dedos",
        tipo_actividad: "arte",
        grupo_id: 1,
        fecha: "25-11-2026",
    });
    assert.equal(fechaMala.ok, false);
});

test("validarResultadoActividad exige explicación si no se realizó", () => {
    assert.equal(validarResultadoActividad({ estado: "realizada" }).ok, true);
    assert.equal(validarResultadoActividad({ estado: "realizada", nota: "" }).ok, true);

    const parcialSinNota = validarResultadoActividad({ estado: "parcial" });
    assert.equal(parcialSinNota.ok, false);
    assert.match(parcialSinNota.errores.join(" "), /Explica/i);

    assert.equal(
        validarResultadoActividad({ estado: "no_realizada", nota: "El grupo no asistió" }).ok,
        true
    );
    assert.equal(validarResultadoActividad({ estado: "otro" }).ok, false);
});

test("validarIncidenciaActividad acepta negación con menor opcional", () => {
    const sinNota = validarIncidenciaActividad({ tipo: "negacion" });
    assert.equal(sinNota.ok, false);

    const ok = validarIncidenciaActividad({
        tipo: "negacion",
        nota: "El menor se negó a participar",
        menor_id: "4",
    });
    assert.equal(ok.ok, true);
    assert.equal(ok.datos.menorId, 4);

    const grupal = validarIncidenciaActividad({
        tipo: "incidencia",
        nota: "Faltó material para la actividad",
    });
    assert.equal(grupal.ok, true);
    assert.equal(grupal.datos.menorId, null);

    assert.equal(validarIncidenciaActividad({ tipo: "otro", nota: "algo" }).ok, false);
});

test("las etiquetas de actividad e incidencia tienen respaldo", () => {
    assert.equal(etiquetaEstadoActividad("realizada"), "Realizada");
    assert.equal(etiquetaEstadoActividad("desconocido"), "Sin registrar");
    assert.equal(badgeEstadoActividad("desconocido"), "bg-secondary");
    assert.equal(etiquetaTipoIncidencia("negacion"), "Negación del menor");
});

test("el cambio de contraseña rechaza CURP, contraseñas cortas y confirmación distinta", () => {
    const curp = "LOGC900101HDFPRR03";
    assert.equal(validarCambioPassword({ actual: curp, nueva: "NuevaClave1", confirmacion: "NuevaClave1", curp }).ok, true);

    const corta = validarCambioPassword({ actual: curp, nueva: "corta", confirmacion: "corta", curp });
    assert.equal(corta.ok, false);

    const distinta = validarCambioPassword({ actual: curp, nueva: "NuevaClave1", confirmacion: "OtraClave1", curp });
    assert.equal(distinta.ok, false);
    assert.match(distinta.errores.join(" "), /no coincide/i);

    const igualCurp = validarCambioPassword({ actual: "OtraClave1", nueva: curp, confirmacion: curp, curp });
    assert.equal(igualCurp.ok, false);
    assert.match(igualCurp.errores.join(" "), /CURP/i);

    const misma = validarCambioPassword({ actual: "NuevaClave1", nueva: "NuevaClave1", confirmacion: "NuevaClave1" });
    assert.equal(misma.ok, false);
});

test("esPasswordTemporal interpreta los valores de la base y del formulario", () => {
    assert.equal(esPasswordTemporal(1), true);
    assert.equal(esPasswordTemporal(0), false);
    assert.equal(esPasswordTemporal("1"), true);
    assert.equal(esPasswordTemporal("true"), true);
    assert.equal(esPasswordTemporal("0"), false);
    assert.equal(esPasswordTemporal(null), false);
});

test("el esquema v8 incluye accesos, entregas y actividades asignadas", () => {
    const sql = leer("database/init_db.sql");
    for (const tabla of [
        "restricciones_recoleccion",
        "registros_entrega",
        "reportes_entrega_tardia",
        "actividades_asignadas",
        "actividades_resultados",
        "actividades_incidencias",
    ]) {
        assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS \`${tabla}\``), `falta ${tabla}`);
    }
    assert.match(sql, /debe_cambiar_password/);
    assert.match(sql, /VALUES \(1, 9\)/);

    const db = leer("database/db.js");
    assert.match(db, /export const SCHEMA_VERSION = 9;/);
    assert.match(db, /export const ensureSprint6AccesosSchema/);
    assert.match(db, /if \(version < 8\) await ensureSprint6AccesosSchema\(\);/);
});
