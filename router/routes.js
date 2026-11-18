import { Router } from "express";
import { verifySession, requireRole } from "../middleware/auth.js";
import { getDashboard, getUsers, createUser, updateUser, deleteUser } from "../controllers/adminController.js";
import { getMenoresDashboard, getNewMenor, getEditMenor, createMenor, updateMenor, getMenor, darDeBajaMenor, reinscribirMenor } from "../controllers/menoresController.js";
import { getGrupos, asignarEncargado, asignarGrupoMenor, getMiGrupo } from "../controllers/gruposController.js";
import { getAutorizaciones, verifyAutorizacion } from "../controllers/autorizacionesController.js";
import { getTutorDashboard, createTutorAuthorization } from "../controllers/tutorController.js";
import { getMenu } from "../controllers/menuController.js";
import { getIngresos, createIngreso } from "../controllers/ingresosController.js";
import { getInsumos, crearInsumo, ajustarInsumo, registrarConsumo } from "../controllers/insumosController.js";
import { getMedicamentos, crearMedicamento, devolverMedicamento } from "../controllers/medicamentosController.js";
import { getReportes, crearReporte, iniciarAtencion, cerrarReporte } from "../controllers/reportesController.js";
import { getSomatometrias, crearSomatometria } from "../controllers/somatometriasController.js";
import { getComedor, guardarComedor } from "../controllers/comedorController.js";
import { getEnfermeriaDashboard } from "../controllers/enfermeriaController.js";
import { getMenorEncargado } from "../controllers/encargadoMenorController.js";

const router = new Router();

router.get("/", (req, res) => {
  res.render("login");
});

router.get("/login", (req, res) => {
  res.render("login");
});

router.get("/register", (req, res) => {
  res.render("register");
});

router.get("/menu", verifySession, getMenu);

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

router.get("/encargado/grupo", verifySession, requireRole(["encargado"]), getMiGrupo);
router.get("/encargado/autorizaciones", verifySession, requireRole(["encargado"]), getAutorizaciones);
router.post("/encargado/autorizaciones/verificar", verifySession, requireRole(["encargado"]), verifyAutorizacion);

// Sprint 3: recepción diaria, insumos y medicamentos.
router.get("/ingresos", verifySession, requireRole(["administrativo", "encargado"]), getIngresos);
router.post("/ingresos", verifySession, requireRole(["administrativo", "encargado"]), createIngreso);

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
router.post("/reportes-salud/:id/atender", verifySession, requireRole(["enfermeria"]), iniciarAtencion);
router.post("/reportes-salud/:id/cerrar", verifySession, requireRole(["enfermeria"]), cerrarReporte);
router.get("/enfermeria/somatometrias", verifySession, requireRole(["administrativo", "enfermeria"]), getSomatometrias);
router.post("/somatometrias", verifySession, requireRole(["administrativo", "enfermeria"]), crearSomatometria);
router.get("/comedor", verifySession, requireRole(["administrativo", "encargado"]), getComedor);
router.post("/comedor", verifySession, requireRole(["administrativo", "encargado"]), guardarComedor);
router.get("/encargado/menores/:id", verifySession, requireRole(["encargado"]), getMenorEncargado);

router.get("/tutor/dashboard", verifySession, requireRole(["tutor"]), getTutorDashboard);
router.post("/tutor/autorizaciones", verifySession, requireRole(["tutor"]), createTutorAuthorization);

export default router;