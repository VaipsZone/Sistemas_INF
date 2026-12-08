import { Router } from "express";
import { verifySession, requireRole } from "../middleware/auth.js";
import { getDashboard, getUsers, createUser, updateUser, deleteUser } from "../controllers/adminController.js";
import { getMenoresDashboard, getNewMenor, getEditMenor, createMenor, updateMenor, getMenor, darDeBajaMenor, reinscribirMenor } from "../controllers/menoresController.js";
import { getGrupos, asignarEncargado, asignarGrupoMenor, getMiGrupo } from "../controllers/gruposController.js";
import {
  getAutorizaciones,
  verifyAutorizacion,
  denegarAutorizacion,
  restablecerAutorizacion,
  registrarEntrega,
} from "../controllers/autorizacionesController.js";
import { getTutorDashboard, denegarRecoleccion, restablecerRecoleccion } from "../controllers/tutorController.js";
import { getMenu } from "../controllers/menuController.js";
import { getIngresos, createIngreso } from "../controllers/ingresosController.js";
import { getInsumos, crearInsumo, ajustarInsumo, registrarConsumo } from "../controllers/insumosController.js";
import { getMedicamentos, crearMedicamento, devolverMedicamento } from "../controllers/medicamentosController.js";
import { getReportes, crearReporte, crearReporteConducta, iniciarAtencion, cerrarReporte } from "../controllers/reportesController.js";
import { getSomatometrias, crearSomatometria } from "../controllers/somatometriasController.js";
import { getComedor, guardarComedor } from "../controllers/comedorController.js";
import { getEnfermeriaDashboard } from "../controllers/enfermeriaController.js";
import { getMenorEncargado } from "../controllers/encargadoMenorController.js";
import { getBitacora, crearAccidente, cerrarBitacora } from "../controllers/bitacoraController.js";
import {
  getAdminActividades,
  crearActividadAsignada,
  eliminarActividadAsignada,
  getActividadesEncargado,
  marcarResultado,
  registrarIncidenciaActividad,
} from "../controllers/actividadesController.js";
import { getConfiguracion, cambiarPassword } from "../controllers/configuracionController.js";
import { validarCredencialQR } from "../controllers/validacionController.js";
import { getEgresos, verificarEgreso, getResumenEgreso, registrarSalidaEgresos } from "../controllers/egresosController.js";

const router = new Router();

router.get("/", (req, res) => {
  res.render("login");
});

router.get("/login", (req, res) => {
  res.render("login");
});

// Sprint 6: el registro público está deshabilitado. Las cuentas solo las crea
// la administración (ver main.js, que también bloquea /api/auth/sign-up).
router.get("/register", (req, res) => {
  res.redirect("/login");
});

// API pública de validación de la credencial digital: sin sesión, token firmado.
router.get("/api/validacion/:token", validarCredencialQR);

router.get("/menu", verifySession, getMenu);

// Configuración de la cuenta: cualquier usuario autenticado puede cambiar su contraseña.
router.get("/configuracion", verifySession, getConfiguracion);
router.post("/configuracion/password", verifySession, cambiarPassword);

router.get("/admin/dashboard", verifySession, requireRole(["administrativo"]), getDashboard);

router.get("/admin/users", verifySession, requireRole(["administrativo"]), getUsers);

router.post("/admin/users", verifySession, requireRole(["administrativo"]), createUser);

router.post("/admin/users/:id/edit", verifySession, requireRole(["administrativo"]), updateUser);

router.delete("/admin/users/:id", verifySession, requireRole(["administrativo"]), deleteUser);

router.get("/admin/menores", verifySession, requireRole(["administrativo"]), getMenoresDashboard);
router.get("/admin/menores/nuevo", verifySession, requireRole(["administrativo"]), getNewMenor);
router.post("/admin/menores", verifySession, requireRole(["administrativo"]), createMenor);
router.get("/admin/menores/:id/editar", verifySession, requireRole(["administrativo"]), getEditMenor);
router.post("/admin/menores/:id/asignar-grupo", verifySession, requireRole(["administrativo"]), asignarGrupoMenor);
router.post("/admin/menores/:id/baja", verifySession, requireRole(["administrativo"]), darDeBajaMenor);
router.post("/admin/menores/:id/reinscribir", verifySession, requireRole(["administrativo"]), reinscribirMenor);
router.post("/admin/menores/:id", verifySession, requireRole(["administrativo"]), updateMenor);
router.get("/admin/menores/:id", verifySession, requireRole(["administrativo"]), getMenor);

router.get("/admin/grupos", verifySession, requireRole(["administrativo"]), getGrupos);
router.post("/admin/grupos/:id/asignar-encargado", verifySession, requireRole(["administrativo"]), asignarEncargado);
router.get("/admin/autorizaciones", verifySession, requireRole(["administrativo"]), getAutorizaciones);
router.post("/admin/autorizaciones/verificar", verifySession, requireRole(["administrativo"]), verifyAutorizacion);
router.post("/admin/autorizaciones/denegar", verifySession, requireRole(["administrativo"]), denegarAutorizacion);
router.post("/admin/autorizaciones/restablecer", verifySession, requireRole(["administrativo"]), restablecerAutorizacion);
router.post("/admin/autorizaciones/entrega", verifySession, requireRole(["administrativo"]), registrarEntrega);

// Sprint 6: actividades asignadas por la administración.
router.get("/admin/actividades", verifySession, requireRole(["administrativo"]), getAdminActividades);
router.post("/admin/actividades", verifySession, requireRole(["administrativo"]), crearActividadAsignada);
router.post("/admin/actividades/:id/eliminar", verifySession, requireRole(["administrativo"]), eliminarActividadAsignada);

// Sprint 5 / 6: bitácora del encargado (actividades asignadas + accidentes + cierre).
router.get("/encargado/grupo", verifySession, requireRole(["encargado"]), getMiGrupo);
router.get("/encargado/actividades", verifySession, requireRole(["encargado"]), getActividadesEncargado);
router.post("/encargado/actividades/:id/resultado", verifySession, requireRole(["encargado"]), marcarResultado);
router.post("/encargado/actividades/:id/incidencia", verifySession, requireRole(["encargado"]), registrarIncidenciaActividad);
router.get("/encargado/bitacora", verifySession, requireRole(["encargado"]), getBitacora);
router.post("/encargado/bitacora/accidentes", verifySession, requireRole(["encargado"]), crearAccidente);
router.post("/encargado/bitacora/cerrar", verifySession, requireRole(["encargado"]), cerrarBitacora);

// Sprint 3: recepción diaria, insumos y medicamentos.
router.get("/ingresos", verifySession, requireRole(["administrativo", "encargado"]), getIngresos);
router.post("/ingresos", verifySession, requireRole(["administrativo", "encargado"]), createIngreso);

// Recepción — egresos: credencial QR, alternativa manual y registro de salida.
router.get("/recepcion/egresos", verifySession, requireRole(["administrativo"]), getEgresos);
router.post("/recepcion/egresos/verificar", verifySession, requireRole(["administrativo"]), verificarEgreso);
router.get("/recepcion/egresos/resumen", verifySession, requireRole(["administrativo"]), getResumenEgreso);
router.post("/recepcion/egresos/entrega", verifySession, requireRole(["administrativo"]), registrarSalidaEgresos);

router.get("/insumos", verifySession, requireRole(["administrativo", "encargado"]), getInsumos);
router.post("/insumos", verifySession, requireRole(["administrativo", "encargado"]), crearInsumo);
router.post("/insumos/:id/ajustar", verifySession, requireRole(["administrativo", "encargado"]), ajustarInsumo);
router.post("/insumos/:id/consumo", verifySession, requireRole(["administrativo", "encargado"]), registrarConsumo);

router.get("/medicamentos", verifySession, requireRole(["administrativo", "encargado", "enfermeria"]), getMedicamentos);
router.post("/medicamentos", verifySession, requireRole(["administrativo", "encargado", "enfermeria"]), crearMedicamento);
router.post("/medicamentos/:id/devolver", verifySession, requireRole(["administrativo", "encargado", "enfermeria"]), devolverMedicamento);

// Sprint 4: enfermería y comedor.
router.get("/enfermeria/dashboard", verifySession, requireRole(["administrativo", "enfermeria"]), getEnfermeriaDashboard);
router.get("/enfermeria/reportes", verifySession, requireRole(["administrativo", "enfermeria"]), getReportes);
router.post("/reportes-salud", verifySession, requireRole(["administrativo", "encargado"]), crearReporte);
router.post("/reportes-conducta", verifySession, requireRole(["administrativo", "encargado"]), crearReporteConducta);
router.post("/reportes-salud/:id/atender", verifySession, requireRole(["enfermeria"]), iniciarAtencion);
router.post("/reportes-salud/:id/cerrar", verifySession, requireRole(["enfermeria"]), cerrarReporte);
router.get("/enfermeria/somatometrias", verifySession, requireRole(["administrativo", "enfermeria"]), getSomatometrias);
router.post("/somatometrias", verifySession, requireRole(["administrativo", "enfermeria"]), crearSomatometria);
router.get("/comedor", verifySession, requireRole(["administrativo", "encargado"]), getComedor);
router.post("/comedor", verifySession, requireRole(["administrativo", "encargado"]), guardarComedor);
router.get("/encargado/menores/:id", verifySession, requireRole(["encargado"]), getMenorEncargado);

// Sprint 6: el tutor gestiona las restricciones; ya no registra autorizaciones diarias.
router.get("/tutor/dashboard", verifySession, requireRole(["tutor"]), getTutorDashboard);
router.post("/tutor/recoleccion/denegar", verifySession, requireRole(["tutor"]), denegarRecoleccion);
router.post("/tutor/recoleccion/restablecer", verifySession, requireRole(["tutor"]), restablecerRecoleccion);

export default router;
