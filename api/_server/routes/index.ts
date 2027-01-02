import { Router, type IRouter } from "express";
import healthRouter from "./health.js";
import authRouter from "./auth.js";
import employeesRouter from "./employees.js";
import employeeReportRouter from "./employeeReport.js";
import newslettersRouter from "./newsletters.js";
import newsletterDraftsRouter from "./newsletterDrafts.js";
import newsletterAiRouter from "./newsletterAi.js";
import geminiSettingsRouter from "./geminiSettings.js";
import emailLogsRouter from "./emailLogs.js";
import emailOpensRouter from "./emailOpens.js";
import dashboardRouter from "./dashboard.js";
import adminsRouter from "./admins.js";
import themesRouter from "./themes.js";
import auditLogsRouter from "./auditLogs.js";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(employeesRouter);
router.use(employeeReportRouter);
router.use(newslettersRouter);
router.use(newsletterDraftsRouter);
router.use(newsletterAiRouter);
router.use(geminiSettingsRouter);
router.use(emailLogsRouter);
router.use(emailOpensRouter);
router.use(dashboardRouter);
router.use(adminsRouter);
router.use(themesRouter);
router.use(auditLogsRouter);

export default router;
