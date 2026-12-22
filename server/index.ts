import express from 'express'
import cookieParser from 'cookie-parser'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDiskFullError, query } from './db.js'
import { rememberFault, runHealthChecks } from './health-check.js'
import { warmupInspectionOcr } from './inspection-pdf-ocr.js'
import { migrate } from './migrate.js'
import { seed } from './seed.js'
import { authRoutes } from './routes/users.js'
import { homologationRoutes } from './routes/homologation.js'
import { passwordRoutes } from './routes/passwords.js'
import { materialRoutes } from './routes/materials.js'
import { meterModelRoutes, createMeterModel, updateMeterModel } from './routes/meter-models.js'
import { presentationRoutes, createPresentation } from './routes/presentations.js'
import { softwareRoutes, createSoftware } from './routes/softwares.js'
import {
  createTreinamento,
  createTreinamentoPublico,
  treinamentoRoutes,
  updateTreinamento,
} from './routes/treinamentos.js'
import {
  addTreinamentoEvidencias,
  addTreinamentoPresenca,
  createTreinamentoEvento,
  treinamentoEventoRoutes,
} from './routes/treinamento-eventos.js'
import { documentTemplateRoutes } from './routes/document-templates.js'
import {
  standardCertificateRoutes,
  createStandardCertificate,
  updateStandardCertificate,
  replaceStandardCertificate,
  deleteStandardCertificate,
} from './routes/standard-certificates.js'
import {
  createIrregularityCode,
  deleteIrregularityCode,
  irregularityCodeRoutes,
  updateIrregularityCode,
} from './routes/irregularity-codes.js'
import {
  consolidacaoCargaRoutes,
  createConsolidacaoCargaCliente,
  createConsolidacaoCargaClientesBulk,
} from './routes/consolidacao-carga.js'
import { memoriaMassaNotasRoutes } from './routes/memoria-massa-notas.js'
import {
  consultarEscalaEmail,
  importarEscala,
  listarEscalas,
} from './routes/faturamento-cativos.js'
import { iniciarConsultaEscalaFaturamento } from './faturamento-escala-mail.js'
import {
  downloadIq09Export,
  getIq09Export,
  runIq09Script,
  uploadIq09Spreadsheet,
} from './routes/inventario-iq09.js'
import {
  createInventarioScan,
  deleteInventarioScan,
  listInventarioScans,
} from './routes/inventario-scans.js'
import {
  getInventarioDashboard,
  listInventarioPeriods,
  searchInventarioMedidor,
} from './routes/inventario-consulta.js'
import {
  ratmLaudoRoutes,
  createRatmLaudos,
  getRatmLaudo,
  updateRatmLaudo,
  redoRatmLaudo,
  approveRatmLaudo,
  getRatmAssayDraft,
  saveRatmAssayDraft,
  deleteRatmAssayDraft,
  deleteRatmLaudo,
} from './routes/ratm-laudos.js'
import {
  getSatisfactionSurvey,
  submitSatisfactionSurvey,
} from './routes/satisfaction-survey.js'
import {
  listManualBlocks,
  toggleManualBlock,
  listCalendarMeters,
} from './routes/ensaios-calendar.js'
import {
  createCsd,
  deleteCsd,
  listCsds,
  listInspectionUsers,
  updateCsd,
} from './routes/csds.js'
import { catalogOptionRoutes } from './routes/catalog-options.js'
import { processAssignmentRoutes } from './routes/process-assignments.js'
import { orgCellRoutes } from './routes/org-cells.js'
import { vacationRoutes } from './routes/vacation.js'
import { listAuditLogs } from './routes/audit-logs.js'
import { getLabVisaoDashboard } from './routes/lab-dashboard.js'
import { rejectLabMedicaoViewOnlyMutations } from './lab-view-only.js'
import {
  countMeterSchedules,
  createMeterSchedule,
  createPassiveMeterSchedule,
  createBulkMeterSchedulesImport,
  fixBulkMeterSchedulesCsd,
  fixBulkMeterSchedulesNote,
  fixBulkMeterSchedulesCollaborators,
  fixBulkMeterSchedulesDigits,
  fixBulkMeterSchedulesUsers,
  getAgendamentoDashboard,
  getPontoFocalDashboard,
  lookupFieldPartner,
  listFieldPartners,
  listToiCollaborators,
  listMeterScheduleHistory,
  listMeterSchedules,
  rescheduleMeterSchedule,
  updateMeterSchedule,
  saveDelayJustification,
  dismissDelayMeter,
  cancelMeterSchedule,
  listScheduleExclusions,
} from './routes/meter-schedules.js'
import {
  createDemmDocument,
  deleteDemmDocument,
  downloadDemmDocument,
  getDemmDocumentAnalysis,
  getDemmMetersBase,
  listDemmDocuments,
  listCsdDemmPendencias,
  getCsdDemmHistorico,
  getEntradaCsdDashboard,
  listWeekMeters,
  listMetersWithoutDemm,
  receiveWeekMeter,
  receiveWeekMeterPassive,
  receiveDemmDocumentBulk,
  rejectDemmDocument,
} from './routes/demm-documents.js'
import {
  getMeterRegistryTrailCounts,
  listMeterRegistry,
  getMeterRegistry,
} from './routes/meter-registry.js'
import {
  uploadInspectionDocument,
  downloadInspectionDocument,
  deleteInspectionDocument,
  deleteAllInspectionDocuments,
  listInspectionDocuments,
  listInspectionPhotos,
  uploadInspectionPhotos,
  deleteInspectionPhoto,
  getScheduleEntryComparisons,
  getScheduleExtractedClient,
  listInspectionPendencias,
  listWpaAnalysisMeters,
  listCompletedInspectionAnalyses,
  updateInspectionWpa,
  updateInspectionObservations,
  updateInspectionExtracted,
  updateInspectionDocumentManual,
  adjustScheduleDateFromDocument,
  listScheduleDateAdjustments,
  getDeviationAnalysis,
  markScheduleDatePhysicallyAdjusted,
  completeInspectionAnalysis,
  blockInspectionAnalysis,
  unblockInspectionAnalysis,
  reopenInspectionAnalysis,
} from './routes/meter-inspection-documents.js'
import {
  createSupportTicket,
  listSupportTickets,
  replySupportTicket,
  resetSupportTicketPassword,
} from './routes/support.js'
import {
  createAnalisadorTensao,
  listAnalisadoresTensao,
  listAnalisadorModelos,
  registrarEnsaioAnalisadores,
  getAnalisadorEnsaioMedicoes,
  downloadAnalisadorLaudo,
  downloadAnalisadorEtiquetas,
  downloadPublicAnalisadorCertificado,
  listEnsaiosRealizados,
  decidirEnsaioAnalisador,
  getEnsaioSessaoMedicoes,
  updateEnsaioSessaoMedicoes,
  deleteEnsaioRealizado,
  exportEnsaiosExcel,
} from './routes/analisadores-tensao.js'
import {
  getAlinhamentoPadroes,
  saveAlinhamentoReferencia,
  createAlinhamentoEquipamento,
  deleteAlinhamentoEquipamento,
  saveAlinhamentoMedicoes,
} from './routes/alinhamento-padroes.js'
import {
  getGcDestinacao,
  getGcEnsaio,
  getGcLaudo,
  importGcDestinacoes,
  importGcEnsaio,
  importGcLacres,
  listGcDestinacoes,
  listGcEnsaios,
  releaseGcRetirada,
  saveGcFoto,
  signGcTermo,
} from './routes/grandes-clientes.js'
import { requireAuth, optionalAuth, requireAdmin } from './auth.js'
import { mailRoutes } from './routes/mail.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT ?? 3000)

function wrap(
  handler: express.RequestHandler | express.RequestHandler[],
): express.RequestHandler[] {
  return Array.isArray(handler) ? handler : [handler]
}

async function start() {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL não configurada.')
    process.exit(1)
  }

  const app = express()

  const allowedOrigins = (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean)

  app.use((req, res, next) => {
    const origin = req.headers.origin
    if (origin && (allowedOrigins.length === 0 || allowedOrigins.includes(origin))) {
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Access-Control-Allow-Credentials', 'true')
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
    if (req.method === 'OPTIONS') {
      res.sendStatus(204)
      return
    }
    next()
  })

  app.use(express.json({ limit: '320mb' }))
  app.use(cookieParser())

  app.get('/api/health', async (_req, res) => {
    try {
      res.json(await runHealthChecks())
    } catch (error) {
      rememberFault(error)
      const fault = error instanceof Error ? error.message.split('\n')[0].slice(0, 180) : 'falha'
      res.status(200).json({ ok: false, error: fault })
    }
  })

  app.get('/api/mail/status', ...wrap(mailRoutes.status))
  app.post('/api/mail/test', ...wrap(mailRoutes.test))

  app.post('/api/auth/login', wrap(authRoutes.login))
  app.post('/api/auth/complete-password-reset', wrap(authRoutes.completePasswordReset))
  app.post('/api/auth/register', wrap(authRoutes.register))
  app.get('/api/auth/me', ...wrap(authRoutes.me))
  app.post('/api/auth/logout', ...wrap(authRoutes.logout))
  app.post('/api/auth/embed-token', ...wrap(authRoutes.createEmbedToken))
  app.post('/api/auth/sso-exchange', wrap(authRoutes.exchangeSsoToken))
  app.get('/api/users', ...wrap(authRoutes.listUsers))
  app.get('/api/users/by-registration/:registration', ...wrap(authRoutes.lookupUserByRegistration))
  app.post('/api/users/profile-photos', ...wrap(authRoutes.listUserProfilePhotos))
  app.patch('/api/users/:id/approve', ...wrap(authRoutes.approveUser))
  app.patch('/api/users/:id/reject', ...wrap(authRoutes.rejectUser))
  app.patch('/api/users/:id/pending', ...wrap(authRoutes.resetUserToPending))
  app.patch('/api/users/:id', ...wrap(authRoutes.updateUser))
  app.delete('/api/users/:id', ...wrap(authRoutes.deleteUser))
  app.delete('/api/users/:id/permanent', ...wrap(authRoutes.permanentlyDeleteRejectedUser))

  app.get('/api/homologation-requests', ...wrap(homologationRoutes.list))
  app.post('/api/homologation-requests', ...wrap(homologationRoutes.create))

  app.get('/api/password-records', ...wrap(passwordRoutes.list))
  app.get('/api/manufacturers', ...wrap(passwordRoutes.manufacturers))
  app.post('/api/manufacturers', ...wrap(passwordRoutes.addManufacturer))
  app.post('/api/password-records/generate', ...wrap(passwordRoutes.generate))
  app.post('/api/password-records/import-sheet', ...wrap(passwordRoutes.importSheet))
  app.post('/api/password-records/passive', ...wrap(passwordRoutes.createPassive))
  app.post('/api/password-records/delete', ...wrap(passwordRoutes.deleteRecords))

  app.get('/api/materials', ...wrap(materialRoutes.list))
  app.post('/api/materials', ...wrap(materialRoutes.create))
  app.patch('/api/materials/:id', ...wrap(materialRoutes.update))

  app.get('/api/meter-models', ...wrap(meterModelRoutes.list))
  app.get(
    '/api/meter-models/unregistered',
    ...wrap(meterModelRoutes.listUnregistered),
  )
  app.post(
    '/api/meter-models',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    createMeterModel,
  )
  app.patch(
    '/api/meter-models/:id',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    updateMeterModel,
  )
  app.post('/api/meter-models/passive', ...wrap(meterModelRoutes.createPassive))

  app.get('/api/presentations', ...wrap(presentationRoutes.list))
  app.post(
    '/api/presentations',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    createPresentation,
  )
  app.get('/api/presentations/:id/attachment', ...wrap(presentationRoutes.attachment))

  app.get('/api/softwares', ...wrap(softwareRoutes.list))
  app.post(
    '/api/softwares',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    createSoftware,
  )
  app.get('/api/softwares/downloads', ...wrap(softwareRoutes.downloads))
  app.post('/api/softwares/:id/download-log', ...wrap(softwareRoutes.logDownload))
  app.get('/api/softwares/:id/download', ...wrap(softwareRoutes.download))
  app.get('/api/softwares/:id/attachment', ...wrap(softwareRoutes.attachment))

  app.get('/api/treinamentos', ...wrap(treinamentoRoutes.list))
  app.get('/api/treinamentos/publicos', ...wrap(treinamentoRoutes.listPublicos))
  app.post(
    '/api/treinamentos/publicos',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    createTreinamentoPublico,
  )
  app.post(
    '/api/treinamentos',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    createTreinamento,
  )
  app.put(
    '/api/treinamentos/:treinamentoId',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    updateTreinamento,
  )
  app.get('/api/treinamentos/:treinamentoId/historico', ...wrap(treinamentoRoutes.historico))
  app.get('/api/treinamentos/arquivos/:arquivoId', ...wrap(treinamentoRoutes.download))
  app.get('/api/treinamentos/:treinamentoId/eventos', ...wrap(treinamentoEventoRoutes.list))
  app.post(
    '/api/treinamentos/:treinamentoId/eventos',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    createTreinamentoEvento,
  )
  app.post(
    '/api/treinamentos/eventos/:eventoId/evidencias',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    addTreinamentoEvidencias,
  )
  app.post('/api/treinamentos/eventos/:eventoId/cancelar', ...wrap(treinamentoEventoRoutes.cancel))
  app.post(
    '/api/treinamentos/eventos/:eventoId/presenca',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    addTreinamentoPresenca,
  )
  app.get('/api/treinamentos/eventos/midias/:tipo/:midiaId', ...wrap(treinamentoEventoRoutes.midia))
  app.get(
    '/api/treinamentos/eventos/:eventoId/presenca-digital',
    ...wrap(treinamentoEventoRoutes.listaDigital),
  )
  app.get('/api/public/treinamento-checkin/:token', ...wrap(treinamentoEventoRoutes.publicGet))
  app.get(
    '/api/public/treinamento-checkin/:token/comprovante',
    ...wrap(treinamentoEventoRoutes.publicComprovante),
  )
  app.post('/api/public/treinamento-checkin/:token', ...wrap(treinamentoEventoRoutes.publicPost))

  app.get('/api/document-templates', ...wrap(documentTemplateRoutes.list))
  app.post('/api/document-templates', ...wrap(documentTemplateRoutes.create))
  app.put('/api/document-templates/:id', ...wrap(documentTemplateRoutes.update))
  app.delete('/api/document-templates/:id', ...wrap(documentTemplateRoutes.remove))

  app.get('/api/standard-certificates', ...wrap(standardCertificateRoutes.list))
  app.post(
    '/api/standard-certificates',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    createStandardCertificate,
  )
  app.get('/api/standard-certificates/:id/pdf', ...wrap(standardCertificateRoutes.pdf))
  app.patch(
    '/api/standard-certificates/:id',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    updateStandardCertificate,
  )
  app.patch(
    '/api/standard-certificates/:id/replace',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    replaceStandardCertificate,
  )
  app.delete(
    '/api/standard-certificates/:id',
    requireAuth,
    requireAdmin,
    deleteStandardCertificate,
  )

  app.get('/api/irregularity-codes', ...wrap(irregularityCodeRoutes.list))
  app.post(
    '/api/irregularity-codes',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    createIrregularityCode,
  )
  app.patch(
    '/api/irregularity-codes/:id',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    updateIrregularityCode,
  )
  app.delete(
    '/api/irregularity-codes/:id',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    deleteIrregularityCode,
  )

  app.get('/api/consolidacao-carga/clientes', ...wrap(consolidacaoCargaRoutes.list))
  app.post(
    '/api/consolidacao-carga/clientes',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    createConsolidacaoCargaCliente,
  )
  app.post(
    '/api/consolidacao-carga/clientes/bulk',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    createConsolidacaoCargaClientesBulk,
  )

  app.get('/api/faturamento-cativos/escala', requireAuth, listarEscalas)
  app.post('/api/faturamento-cativos/escala/importar', requireAuth, importarEscala)
  app.post('/api/faturamento-cativos/escala/consultar-email', requireAuth, consultarEscalaEmail)
  app.get('/api/memoria-massa/notas', requireAuth, memoriaMassaNotasRoutes.list)
  app.post('/api/memoria-massa/notas/bulk', requireAuth, memoriaMassaNotasRoutes.createBulk)
  app.patch(
    '/api/memoria-massa/notas/:id/status',
    requireAuth,
    memoriaMassaNotasRoutes.updateStatus,
  )
  app.delete('/api/memoria-massa/notas/:id', requireAuth, memoriaMassaNotasRoutes.remove)

  app.get('/api/inventario/periodos', requireAuth, listInventarioPeriods)
  app.get('/api/inventario/medidor', requireAuth, searchInventarioMedidor)
  app.get('/api/inventario/dashboard', requireAuth, getInventarioDashboard)
  app.get('/api/inventario/iq09/:monthKey/download', requireAuth, downloadIq09Export)
  app.get('/api/inventario/iq09/:monthKey', requireAuth, getIq09Export)
  app.post(
    '/api/inventario/iq09/run',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    runIq09Script,
  )
  app.post(
    '/api/inventario/iq09/upload',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    uploadIq09Spreadsheet,
  )
  app.get('/api/inventario/scans/:monthKey', requireAuth, listInventarioScans)
  app.post(
    '/api/inventario/scans',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    createInventarioScan,
  )
  app.delete(
    '/api/inventario/scans/:id',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    deleteInventarioScan,
  )

  app.get('/api/ratm-laudos', ...wrap(ratmLaudoRoutes.list))
  app.get('/api/ratm-laudos/excel', ...wrap(ratmLaudoRoutes.excel))
  app.get('/api/ratm-laudos/:id', requireAuth, getRatmLaudo)
  app.post(
    '/api/ratm-laudos',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    createRatmLaudos,
  )
  app.patch(
    '/api/ratm-laudos/:id',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    updateRatmLaudo,
  )
  app.post(
    '/api/ratm-laudos/:id/redo',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    redoRatmLaudo,
  )
  app.patch(
    '/api/ratm-laudos/:id/approve',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    approveRatmLaudo,
  )
  app.delete('/api/ratm-laudos/:id', requireAuth, requireAdmin, deleteRatmLaudo)
  app.get('/api/ratm-laudos/:id/pdf', ...wrap(ratmLaudoRoutes.pdf))
  app.get('/api/ratm-laudos/:id/pdf/:filename', ...wrap(ratmLaudoRoutes.pdf))
  app.get('/api/ratm-assay-drafts', requireAuth, getRatmAssayDraft)
  app.put(
    '/api/ratm-assay-drafts',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    saveRatmAssayDraft,
  )
  app.delete('/api/ratm-assay-drafts', requireAuth, rejectLabMedicaoViewOnlyMutations, deleteRatmAssayDraft)

  app.get('/api/public/pesquisa/:laudoId', getSatisfactionSurvey)
  app.post('/api/public/pesquisa/:laudoId', submitSatisfactionSurvey)

  app.get('/api/ensaios-calendar/manual-blocks', requireAuth, listManualBlocks)
  app.get('/api/ensaios-calendar/meters', requireAuth, listCalendarMeters)
  app.post(
    '/api/ensaios-calendar/manual-blocks',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    toggleManualBlock,
  )

  app.get('/api/csds', requireAuth, listCsds)
  app.post('/api/csds', requireAuth, rejectLabMedicaoViewOnlyMutations, createCsd)
  app.patch('/api/csds/:id', requireAuth, rejectLabMedicaoViewOnlyMutations, updateCsd)
  app.delete('/api/csds/:id', requireAuth, rejectLabMedicaoViewOnlyMutations, deleteCsd)
  app.get('/api/field-team/inspection-users', requireAuth, listInspectionUsers)

  app.get('/api/catalog-options', ...catalogOptionRoutes.list)
  app.post('/api/catalog-options', ...catalogOptionRoutes.create)
  app.delete('/api/catalog-options/:id', ...catalogOptionRoutes.remove)

  app.get('/api/process-assignments', ...wrap(processAssignmentRoutes.list))
  app.get('/api/process-assignments/for-user', ...wrap(processAssignmentRoutes.listForUser))
  app.put('/api/process-assignments', ...wrap(processAssignmentRoutes.upsert))

  app.get('/api/org-cells', ...wrap(orgCellRoutes.list))
  app.post('/api/org-area', ...wrap(orgCellRoutes.createArea))
  app.patch('/api/org-area', ...wrap(orgCellRoutes.updateArea))
  app.patch('/api/org-area/:id', ...wrap(orgCellRoutes.updateArea))
  app.post('/api/org-cells', ...wrap(orgCellRoutes.create))
  app.patch('/api/org-cells/:id', ...wrap(orgCellRoutes.update))
  app.delete('/api/org-cells/:id', ...wrap(orgCellRoutes.remove))

  app.get('/api/agenda/vacations', ...wrap(vacationRoutes.getMine))
  app.get(
    '/api/agenda/substitute-candidates',
    ...wrap(vacationRoutes.listSubstituteCandidates),
  )
  app.put('/api/agenda/vacations', ...wrap(vacationRoutes.upsertMine))
  app.post('/api/agenda/absences', ...wrap(vacationRoutes.createAbsence))
  app.delete('/api/agenda/absences/:id', ...wrap(vacationRoutes.deleteAbsence))

  app.get('/api/audit-logs', requireAuth, listAuditLogs)

  app.get('/api/meter-schedules', requireAuth, listMeterSchedules)
  app.get('/api/meter-schedules/count', requireAuth, countMeterSchedules)
  app.get('/api/meter-schedules/partners', requireAuth, listFieldPartners)
  app.get('/api/meter-schedules/partners/lookup', requireAuth, lookupFieldPartner)
  app.get('/api/meter-schedules/toi-collaborators', requireAuth, listToiCollaborators)
  app.get('/api/meter-schedules/history', requireAuth, listMeterScheduleHistory)
  app.get('/api/meter-schedules/ponto-focal-dashboard', requireAuth, getPontoFocalDashboard)
  app.get('/api/meter-schedules/agendamento-dashboard', requireAuth, getAgendamentoDashboard)
  app.get('/api/meter-schedules/lab-dashboard', requireAuth, getLabVisaoDashboard)
  app.post('/api/meter-schedules', requireAuth, createMeterSchedule)
  app.post(
    '/api/meter-schedules/bulk-import',
    requireAuth,
    requireAdmin,
    createBulkMeterSchedulesImport,
  )
  app.post(
    '/api/meter-schedules/bulk-fix-csd',
    requireAuth,
    requireAdmin,
    fixBulkMeterSchedulesCsd,
  )
  app.post(
    '/api/meter-schedules/bulk-fix-note',
    requireAuth,
    requireAdmin,
    fixBulkMeterSchedulesNote,
  )
  app.post(
    '/api/meter-schedules/bulk-fix-collaborators',
    requireAuth,
    requireAdmin,
    fixBulkMeterSchedulesCollaborators,
  )
  app.post(
    '/api/meter-schedules/bulk-fix-digits',
    requireAuth,
    requireAdmin,
    fixBulkMeterSchedulesDigits,
  )
  app.post(
    '/api/meter-schedules/bulk-fix-users',
    requireAuth,
    requireAdmin,
    fixBulkMeterSchedulesUsers,
  )
  app.post(
    '/api/meter-schedules/passivo',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    createPassiveMeterSchedule,
  )
  app.post(
    '/api/meter-schedules/:id/reschedule',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    rescheduleMeterSchedule,
  )
  app.patch(
    '/api/meter-schedules/:id',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    updateMeterSchedule,
  )
  app.put(
    '/api/meter-schedules/:id/delay-justification',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    saveDelayJustification,
  )
  app.put(
    '/api/meter-schedules/:id/delay-dismissal',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    dismissDelayMeter,
  )
  app.put(
    '/api/meter-schedules/:id/cancel',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    cancelMeterSchedule,
  )
  app.get('/api/meter-registry/trail-counts', requireAuth, getMeterRegistryTrailCounts)
  app.get('/api/meter-registry/list', requireAuth, listMeterRegistry)
  app.get('/api/meter-registry', requireAuth, getMeterRegistry)

  app.get('/api/meter-schedules/inspection-pendencias', requireAuth, listInspectionPendencias)
  app.get('/api/meter-schedules/wpa-analysis', requireAuth, listWpaAnalysisMeters)
  app.get(
    '/api/meter-schedules/inspection-analyses',
    requireAuth,
    listCompletedInspectionAnalyses,
  )
  app.get('/api/meter-schedules/date-adjustments', requireAuth, listScheduleDateAdjustments)
  app.get('/api/meter-schedules/deviation-analysis', requireAuth, getDeviationAnalysis)
  app.get('/api/meter-schedules/exclusions', requireAuth, listScheduleExclusions)
  app.post(
    '/api/meter-schedules/date-adjustments/:id/physical',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    markScheduleDatePhysicallyAdjusted,
  )
  app.get(
    '/api/meter-schedules/:id/entry-comparisons',
    requireAuth,
    getScheduleEntryComparisons,
  )
  app.get(
    '/api/meter-schedules/:id/extracted-client',
    requireAuth,
    getScheduleExtractedClient,
  )
  app.get(
    '/api/meter-schedules/:id/inspection-documents',
    requireAuth,
    listInspectionDocuments,
  )
  app.delete(
    '/api/meter-schedules/:id/inspection-documents',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    deleteAllInspectionDocuments,
  )
  app.post(
    '/api/meter-schedules/:id/inspection-document',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    (req, res, next) => {
      req.setTimeout(300_000)
      res.setTimeout(300_000)
      next()
    },
    uploadInspectionDocument,
  )
  app.get(
    '/api/meter-schedules/:id/inspection-document/:docType',
    requireAuth,
    downloadInspectionDocument,
  )
  app.delete(
    '/api/meter-schedules/:id/inspection-document/:docType',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    deleteInspectionDocument,
  )
  app.get(
    '/api/meter-schedules/:id/inspection-photos',
    requireAuth,
    listInspectionPhotos,
  )
  app.post(
    '/api/meter-schedules/:id/inspection-photos',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    uploadInspectionPhotos,
  )
  app.delete(
    '/api/meter-schedules/:id/inspection-photos/:photoId',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    deleteInspectionPhoto,
  )
  app.patch(
    '/api/meter-schedules/:id/inspection-wpa',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    updateInspectionWpa,
  )
  app.patch(
    '/api/meter-schedules/:id/inspection-extracted',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    updateInspectionExtracted,
  )
  app.patch(
    '/api/meter-schedules/:id/inspection-document-manual',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    updateInspectionDocumentManual,
  )
  app.patch(
    '/api/meter-schedules/:id/inspection-observations',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    updateInspectionObservations,
  )
  app.post(
    '/api/meter-schedules/:id/complete-inspection-analysis',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    completeInspectionAnalysis,
  )
  app.post(
    '/api/meter-schedules/:id/block-inspection-analysis',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    blockInspectionAnalysis,
  )
  app.post(
    '/api/meter-schedules/:id/unblock-inspection-analysis',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    unblockInspectionAnalysis,
  )
  app.post(
    '/api/meter-schedules/:id/reopen-inspection-analysis',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    reopenInspectionAnalysis,
  )
  app.post(
    '/api/meter-schedules/:id/adjust-schedule-date',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    adjustScheduleDateFromDocument,
  )

  app.post('/api/demm-documents', requireAuth, rejectLabMedicaoViewOnlyMutations, createDemmDocument)
  app.get('/api/demm-documents', requireAuth, listDemmDocuments)
  app.get('/api/demm-documents/meters-base', requireAuth, getDemmMetersBase)
  app.delete(
    '/api/demm-documents/:id',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    deleteDemmDocument,
  )
  app.get('/api/demm-documents/:id/analysis', requireAuth, getDemmDocumentAnalysis)
  app.get('/api/demm-documents/:id/file', requireAuth, downloadDemmDocument)
  app.post(
    '/api/demm-documents/:id/receive-bulk',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    receiveDemmDocumentBulk,
  )
  app.post(
    '/api/demm-documents/:id/reject',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    rejectDemmDocument,
  )
  app.get('/api/csds/demm-pendencias', requireAuth, listCsdDemmPendencias)
  app.get('/api/csds/demm-historico', requireAuth, getCsdDemmHistorico)
  app.get('/api/csds/entrada-dashboard', requireAuth, getEntradaCsdDashboard)
  app.get('/api/demm-week-meters', requireAuth, listWeekMeters)
  app.get('/api/demm-meters-without-demm', requireAuth, listMetersWithoutDemm)
  app.post(
    '/api/demm-week-meters/receive',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    receiveWeekMeter,
  )
  app.post(
    '/api/demm-week-meters/receive-passive',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    receiveWeekMeterPassive,
  )

  app.get('/api/support-tickets', requireAuth, listSupportTickets)
  app.post('/api/support-tickets', optionalAuth, createSupportTicket)
  app.patch(
    '/api/support-tickets/:id/reply',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    replySupportTicket,
  )
  app.post(
    '/api/support-tickets/:id/reset-password',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    resetSupportTicketPassword,
  )

  app.get('/api/analisadores-tensao/modelos', requireAuth, listAnalisadorModelos)
  app.get('/api/analisadores-tensao', requireAuth, listAnalisadoresTensao)
  app.post(
    '/api/analisadores-tensao',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    createAnalisadorTensao,
  )
  app.post(
    '/api/analisadores-tensao/ensaio',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    registrarEnsaioAnalisadores,
  )
  app.get('/api/analisadores-tensao/:id/medicoes', requireAuth, getAnalisadorEnsaioMedicoes)
  app.get('/api/public/analisador-certificado/:analisadorId/:ensaioId', downloadPublicAnalisadorCertificado)
  app.get('/api/analisadores-tensao/:id/laudo', requireAuth, downloadAnalisadorLaudo)
  app.post(
    '/api/analisadores-tensao/etiquetas',
    requireAuth,
    downloadAnalisadorEtiquetas,
  )
  app.get('/api/analisadores-tensao/ensaios', requireAuth, listEnsaiosRealizados)
  app.post(
    '/api/analisadores-tensao/ensaios/:ensaioId/decisao',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    decidirEnsaioAnalisador,
  )
  app.get('/api/analisadores-tensao/ensaios/excel', requireAuth, exportEnsaiosExcel)
  app.get('/api/analisadores-tensao/ensaios/:ensaioId', requireAuth, getEnsaioSessaoMedicoes)
  app.put(
    '/api/analisadores-tensao/ensaios/:ensaioId/medicoes',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    updateEnsaioSessaoMedicoes,
  )
  app.delete(
    '/api/analisadores-tensao/ensaios/:ensaioId',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    deleteEnsaioRealizado,
  )

  app.get('/api/alinhamento-padroes', requireAuth, getAlinhamentoPadroes)
  app.put(
    '/api/alinhamento-padroes/referencia',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    saveAlinhamentoReferencia,
  )
  app.post(
    '/api/alinhamento-padroes/equipamentos',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    createAlinhamentoEquipamento,
  )
  app.delete(
    '/api/alinhamento-padroes/equipamentos/:id',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    deleteAlinhamentoEquipamento,
  )
  app.put(
    '/api/alinhamento-padroes/medicoes',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    saveAlinhamentoMedicoes,
  )

  app.get('/api/grandes-clientes/ensaios', requireAuth, listGcEnsaios)
  app.post(
    '/api/grandes-clientes/ensaios',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    importGcEnsaio,
  )
  app.post(
    '/api/grandes-clientes/lacres',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    importGcLacres,
  )
  app.get('/api/grandes-clientes/ensaios/:id', requireAuth, getGcEnsaio)
  app.post(
    '/api/grandes-clientes/ensaios/:ensaioId/medidores/:meterId/fotos',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    saveGcFoto,
  )
  app.get(
    '/api/grandes-clientes/ensaios/:ensaioId/medidores/:meterId/laudo',
    requireAuth,
    getGcLaudo,
  )
  app.get('/api/grandes-clientes/destinacoes', requireAuth, listGcDestinacoes)
  app.post(
    '/api/grandes-clientes/destinacoes',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    importGcDestinacoes,
  )
  app.get('/api/grandes-clientes/destinacoes/:id', requireAuth, getGcDestinacao)
  app.post(
    '/api/grandes-clientes/destinacoes/:id/termo',
    requireAuth,
    rejectLabMedicaoViewOnlyMutations,
    signGcTermo,
  )
  app.post(
    '/api/grandes-clientes/destinacoes/:id/liberar',
    requireAuth,
    releaseGcRetirada,
  )

  const distPath = path.resolve(__dirname, '../../dist')
  app.use(
    express.static(distPath, {
      setHeaders(res, filePath) {
        if (filePath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate')
        }
      },
    }),
  )
  app.get(/^(?!\/api).*/, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate')
    res.sendFile(path.join(distPath, 'index.html'))
  })

  app.use(
    (
      error: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      console.error('Erro não tratado na API:', error)
      rememberFault(error)
      if (res.headersSent) {
        return
      }
      const status =
        error && typeof error === 'object' && 'status' in error
          ? Number((error as { status?: unknown }).status)
          : 500
      if (status === 413) {
        res.status(413).json({
          error: 'O arquivo enviado é grande demais. Reduza a foto e tente novamente.',
        })
        return
      }
      if (isDiskFullError(error)) {
        res.status(503).json({
          error:
            'O armazenamento do portal está cheio e o agendamento não foi gravado. Tente novamente em alguns minutos.',
        })
        return
      }
      const faultMessage = error instanceof Error ? error.message : ''
      if (
        /timeout expired|timeout exceeded when trying to connect|Connection terminated|ECONNREFUSED|ENOTFOUND|the database system is (starting up|in recovery)/i.test(
          faultMessage,
        )
      ) {
        res.status(503).json({
          error: 'O banco do portal não está respondendo. Tente novamente em alguns minutos.',
        })
        return
      }
      res.status(500).json({ error: 'Erro interno do servidor.' })
    },
  )

  await new Promise<void>((resolve, reject) => {
    const server = app.listen(PORT, '0.0.0.0', () => {
      console.log(`Servidor rodando na porta ${PORT}`)
      resolve()
    })
    server.on('error', reject)
  })

  try {
    await migrate()
    await seed()
    console.log('Banco de dados pronto.')
    iniciarConsultaEscalaFaturamento()
    void warmupInspectionOcr().catch((error) => {
      console.error('Falha ao pré-carregar OCR de inspeção:', error)
    })
  } catch (error) {
    console.error('Falha ao preparar o banco. O site continua no ar.', error)
    if (isDiskFullError(error)) {
      console.error(
        'Disco do Postgres cheio (53100). O portal segue no ar; gravações novas podem falhar até haver espaço.',
      )
    }
    try {
      const sizes = await query<{ table: string; total: string }>(
        `SELECT relname AS table, pg_size_pretty(pg_total_relation_size(relid)) AS total
         FROM pg_catalog.pg_statio_user_tables
         ORDER BY pg_total_relation_size(relid) DESC
         LIMIT 15`,
      )
      console.error('Uso das tabelas:', sizes.rows)
    } catch (sizeError) {
      console.error('Não foi possível listar o tamanho das tabelas:', sizeError)
    }
  }
}

start().catch((error) => {
  console.error('Falha ao iniciar servidor:', error)
  process.exit(1)
})
