export type UserRole = 'admin' | 'compras' | 'field'
export type ApprovalStatus = 'approved' | 'pending' | 'rejected'
export type VacationStatus = 'ok' | 'pendente' | 'bloqueado' | 'em_ausencia' | 'em_ferias'
export type AbsenceType =
  | 'ferias'
  | 'licenca'
  | 'afastamento'
  | 'atestado'
  | 'treinamento'
  | 'outro'

export type VacationCoverFor = {
  userId: string
  name: string
  registration: string
  vacationStart: string
  vacationEnd: string
  absenceType?: AbsenceType
  absenceTypeLabel?: string
  sources: string[]
}

export type AppUser = {
  id: string
  name: string
  registration: string
  email: string
  role: UserRole
  approvalStatus: ApprovalStatus
  requestedAt: string
  approvedAt?: string
  rejectedAt?: string | null
  rejectionReason?: string
  approvedByUserId?: string | null
  approvedByName?: string
  approvedByRegistration?: string
  birthDate: string
  jobTitle: string
  cpf: string
  personalDescription: string
  hobby: string
  workArea?: string
  workSubtype?: string
  whatsapp?: string
  employmentType?: string
  thirdPartyCompany?: string
  locality?: string
  edpUnit?: string
  profilePhoto?: string
  hasProfilePhoto?: boolean
  accessAreas?: string[]
  accessProcesses?: string[]
  /** Visível apenas para o administrador (não vem no login do próprio usuário). */
  password?: string
  vacationStatus?: VacationStatus
  vacationDeadlineAt?: string | null
  vacationRequiredSince?: string | null
  nextVacationStart?: string | null
  nextVacationEnd?: string | null
  activeAbsenceType?: AbsenceType | null
  activeAbsenceTypeLabel?: string | null
  activeAbsenceStart?: string | null
  activeAbsenceEnd?: string | null
  vacationSubstituteUserId?: string | null
  vacationSubstituteName?: string | null
  coveringFor?: VacationCoverFor[]
}

export type VacationPeriod = {
  id: number
  startDate: string
  endDate: string
  absenceType?: AbsenceType
  absenceTypeLabel?: string
  justification?: string
  attachment?: string
  attachmentName?: string
  substituteUserId?: string | null
  substituteName?: string | null
  substituteRegistration?: string | null
  createdAt: string
  updatedAt: string
}

export type AgendaSubstituteCandidate = {
  id: string
  name: string
  registration: string
}

export type VacationAgendaResponse = {
  periods: VacationPeriod[]
  vacationStatus: VacationStatus
  vacationDeadlineAt: string | null
  vacationRequiredSince: string | null
  nextVacation: VacationPeriod | null
  activeAbsence?: VacationPeriod | null
  vacationSubstituteUserId?: string | null
  vacationSubstituteName?: string | null
  coveringFor?: VacationCoverFor[]
  period?: VacationPeriod | null
}

export type ProcessRole = 'executor1' | 'executor2' | 'executor3'

export type ProcessExecutorSlot = {
  userId: string | null
  name: string | null
  registration: string | null
  actingUserId?: string | null
  actingName?: string | null
  coveredBySubstitute?: boolean
}

export type OrgCellStatus = 'pendente' | 'ativa'

export type OrgCellDto = {
  id: string
  areaId: string
  label: string
  description: string
  responsibleUserId: string | null
  responsibleName: string | null
  responsibleRegistration: string | null
  substituteUserId: string | null
  substituteName: string | null
  substituteRegistration: string | null
  status: OrgCellStatus
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export type OrgAreaDto = {
  id: string
  label: string
  description: string
  responsibleUserId: string | null
  responsibleName: string | null
  responsibleRegistration: string | null
  substituteUserId: string | null
  substituteName: string | null
  substituteRegistration: string | null
  status: OrgCellStatus
  updatedAt: string
}

export type OrgStructureResponse = {
  areas: OrgAreaDto[]
  area: OrgAreaDto | null
  cells: OrgCellDto[]
}

export type ProcessAssignment = {
  processKey: string
  area: string
  process: string
  executor1: ProcessExecutorSlot
  executor2: ProcessExecutorSlot
  executor3: ProcessExecutorSlot
}

export type CatalogKey =
  | 'cargo'
  | 'area'
  | 'tipo'
  | 'terceira'
  | 'localidade'
  | 'escopo_csd'

export type CatalogOption = {
  id: number
  catalogKey: CatalogKey
  value: string
  sortOrder: number
  label: string
}

export type CatalogGroup = {
  key: CatalogKey
  label: string
  options: CatalogOption[]
}

export type HomologationRequestItem = {
  equipmentType: string
  materialCode: string
  quantity: number
  description: string
}

export type HomologationRequest = {
  id: string
  requesterUserId: string
  requesterName: string
  requesterRegistration: string
  requesterEmail: string
  requesterArea: 'Compras'
  orderNumber: string
  manufacturer: string
  items: HomologationRequestItem[]
  justification: string
  requestedAt: string
  status: 'Recebido'
}

export type PasswordType = 'alphanumeric' | 'letters' | 'numbers'

export type PasswordRecord = {
  id: string
  meter: string
  password: string
  passwordAk?: string
  passwordEk?: string
  passwordLls?: string
  passwordComplement?: string
  passwordHex?: string
  passwordExtras?: Array<{ label: string; value: string }>
  masterPassword?: string
  manufacturer: string
  materialType: string
  orderNumber: string
  passwordType: PasswordType
  digits: number
  source?: 'generated' | 'passivo'
  isPassive?: boolean
  createdAt: string
}

export type MaterialRecord = {
  id?: number
  material: string
  oldCode: string
  newCode: string
  description: string
  manufacturer: string
  prefix: string
  equipmentType: string
}

export type MeterModelRecord = {
  id: number
  name: string
  manufacturer: string
  meterType: string
  description: string
  voltage: string
  current: string
  wiresElements: string
  accuracyClass: string
  constant: string
  source?: 'cadastrado' | 'passivo'
  createdAt: string
  createdByUserId?: string | null
  createdByName?: string
  createdByRegistration?: string
  updatedAt?: string | null
  updatedByUserId?: string | null
  updatedByName?: string
  updatedByRegistration?: string
}

export type UnregisteredMeterModelRecord = {
  id: number
  name: string
  manufacturer: string
  meterType: string
  voltage: string
  current: string
  wiresElements: string
  accuracyClass: string
  constant: string
  status: 'invalid' | 'duplicate'
  reason: string
  createdAt: string
  createdByUserId?: string | null
  createdByName?: string
  createdByRegistration?: string
}

export type PresentationRecord = {
  id: number
  name: string
  description: string
  link: string
  attachmentName: string
  hasAttachment: boolean
  createdAt: string
  createdByUserId?: string | null
  createdByName?: string
  createdByRegistration?: string
}

export type StandardCertificateRecord = {
  id: number
  assetNumber: string
  serial: string
  model: string
  manufacturer: string
  accuracyClass: string
  certificateNumber: string
  certificateType: 'Padrão' | 'Hipot'
  calibratedOn: string
  validUntil: string
  preventiveBlockMonths: number | null
  pdfName: string
  createdAt: string
}

export type DocumentTemplateFieldType = 'text' | 'textarea' | 'date' | 'number'

export type DocumentTemplateField = {
  key: string
  label: string
  type: DocumentTemplateFieldType
}

export type DocumentTemplateConfig = {
  code: string
  title: string
  subtitle: string
  fields: DocumentTemplateField[]
  showFieldsTable: boolean
  body: string
  signatures: string[]
  footer: string
}

export type DocumentTemplateRecord = {
  id: number
  name: string
  config: DocumentTemplateConfig
  createdAt: string
  updatedAt: string
  createdByUserId: string | null
  createdByName: string
}

export type SoftwareDownloadRecord = {
  id: number
  softwareId: number
  softwareName: string
  versionLabel: string
  userName: string
  userRegistration: string
  kind: 'arquivo' | 'link'
  downloadedAt: string
}

export type TreinamentoArquivoRecord = {
  id: number
  name: string
}

export type TreinamentoEventoArquivo = {
  id: number
  name: string
}

export type TreinamentoCheckinRecord = {
  id: number
  nome: string
  matricula: string
  whatsapp: string
  createdAt: string
}

export type TreinamentoConteudoRecord = {
  revisaoId: number
  name: string
  description: string
  audience: string
  arquivos: TreinamentoArquivoRecord[]
}

export type TreinamentoRevisaoRecord = {
  id: number
  name: string
  description: string
  audience: string
  createdAt: string
  createdByName: string
  createdByRegistration: string
  arquivos: TreinamentoArquivoRecord[]
  mudancas: string[]
}

export type TreinamentoEventoRecord = {
  id: number
  treinamentoId: number
  data: string
  horario: string
  horarioFim?: string
  modalidade: 'presencial' | 'online' | 'hibrido'
  aplicadorNome: string
  aplicadorMatricula: string
  shareToken: string
  revisaoId?: number | null
  createdAt: string
  cancelado?: boolean
  canceladoEm?: string | null
  justificativaCancelamento?: string
  evidencias: TreinamentoEventoArquivo[]
  presencas: TreinamentoEventoArquivo[]
  checkins: TreinamentoCheckinRecord[]
  conteudo?: TreinamentoConteudoRecord | null
}

export type TreinamentoRecord = {
  id: number
  name: string
  description: string
  audience?: string
  coverPhoto?: string
  createdAt: string
  createdByName?: string
  createdByRegistration?: string
  arquivos: TreinamentoArquivoRecord[]
  proximaTurmaData?: string | null
  proximaTurmaHorario?: string | null
  proximaTurmaHorarioFim?: string | null
  proximaTurmaToken?: string | null
  proximaTurmaInscritos?: number
}

export type SoftwareRecord = {
  id: number
  name: string
  description: string
  versionLabel: string
  attachmentName: string
  linkUrl: string
  hasAttachment: boolean
  createdAt: string
  createdByUserId?: string | null
  createdByName?: string
  createdByRegistration?: string
}

export type IrregularityCodeRecord = {
  id: number
  code: string
  name: string
  description: string
  createdAt: string
  updatedAt: string
}

export type ConsolidacaoCargaClienteRecord = {
  id: number
  nomeCliente: string
  instalacao: string
  dataDenuncia: string
  dataPrevistaMigracao: string
  nota: string
  createdAt: string
  createdByUserId?: string | null
  createdByName?: string
  createdByRegistration?: string
}

export type MemoriaMassaNotaStatus = 'pendente' | 'executada' | 'conferida' | 'baixada'

export type MemoriaMassaNotaRecord = {
  id: number
  nota: string
  instalacao: string
  cliente: string
  observacao: string
  detalhes?: Record<string, string>
  status: MemoriaMassaNotaStatus
  createdAt: string
  createdByUserId?: string | null
  createdByName?: string
  createdByRegistration?: string
  updatedAt: string
}

export type RatmLaudoRecord = {
  id: string
  ratmNumber: number
  meter: string
  client: string
  createdAt: string
  status: 'Pendente' | 'Aprovado' | 'Reprovado'
  formData: Record<string, unknown>
  createdByUserId?: string | null
  createdByName?: string
  createdByRegistration?: string
  installation?: string
  toi?: string
  note?: string
  revokedAt?: string | null
  approvedAt?: string | null
  approvedByUserId?: string | null
  approvedByName?: string
  approvedByRegistration?: string
}

export type CsdRecord = {
  id: string
  name: string
  address: string
  cities: string[]
  responsibleUserId: string | null
  responsibleName: string | null
  responsibleRegistration: string | null
  status: 'ativa' | 'pendente'
  createdAt: string
}

export type FieldTeamUserOption = {
  id: string
  name: string
  registration: string
}

export type AuditLogRecord = {
  id: string
  occurredAt: string
  userId: string | null
  userRegistration: string | null
  userRole: string | null
  action: string
  entityType: string
  entityId: string | null
  summary: string | null
  ipAddress: string | null
  userAgent: string | null
  oldData: Record<string, unknown> | null
  newData: Record<string, unknown> | null
  metadata: Record<string, unknown>
}

export type EnsaiosManualBlock = {
  date: string
  reason: string
}

export type EnsaiosCalendarMeterStatus = 'Agendado' | 'Recebido' | 'Ensaiado'

export type EnsaiosCalendarMeter = {
  id: string
  meter: string
  csd: string
  trailStep: string
  scheduledAt: string
  scheduledDate: string
  status: EnsaiosCalendarMeterStatus
}

export type MeterRegistryRecord = {
  meter: string
  installation: string
  toi: string
  note: string
  csd: string
  client: string
  status: string
  trailStep: string
  manufacturer: string
  model: string
  ratmNumber: string | null
  deliveredBy: string | null
  schedulingNotes: string
  availableAt: string | null
  scheduledAt: string | null
  receivedAt: string | null
}

export type MeterScheduleHistoryRecord = {
  id: string
  occurredAt: string
  userId: string | null
  userRegistration: string | null
  userName: string | null
  userRole: string | null
  action: string
  entityType: string
  entityId: string | null
  summary: string | null
  justification: string
  oldData: Record<string, unknown> | null
  newData: Record<string, unknown> | null
  metadata: Record<string, unknown>
}

export type PontoFocalLateMeter = {
  id: string
  meter: string
  installation: string
  toi: string
  note: string
  csd: string
  scheduledAt: string
  scheduledAtLabel: string
  deliveryDeadlineLabel: string
  daysLate: number
  delayJustification: string
  dismissedAt?: string | null
}

export type AgendamentoDashboardData = {
  total: number
  averageDays: number | null
  years: number[]
  monthly: Array<{
    monthKey: string
    label: string
    total: number
    avgDays: number | null
  }>
  yearly: Array<{
    year: number
    total: number
    avgDays: number | null
  }>
}

export type LabVisaoMonth = {
  month: number
  agendado: number
  ensaiado: number
  ensaiadoAntecipado: number
  prazoSum: number
  prazoCount: number
  tmaSum: number
  tmaCount: number
  atrasados: number
  aReceber: number
  recebidoComAtraso: number
  recebidoSemAtraso: number
}

export type LabVisaoDashboardData = {
  year: number
  years: number[]
  next30: {
    scheduled: number
    availabilityPercent: number | null
  }
  prazoAtendimento: {
    days: number | null
    label: string | null
  }
  monthly: LabVisaoMonth[]
  inspecoes: Array<{ date: string; total: number }>
  ensaiosPorDia: Array<{ date: string; userId: string; name: string; total: number }>
  tmaEnsaios: Array<{ meter: string; date: string; days: number }>
  filaEspera: Array<{ meter: string; days: number }>
}

export type PontoFocalDashboardData = {
  csdNames: string[]
  current: {
    total: number
    late: number
    onTimePending: number
    deliveredOnTime: number
    deliveredLate: number
    delayedOverall: number
    onTimeOverall: number
    lateProportion: number
    onTimeProportion: number
    delayedOverallProportion: number
    onTimeOverallProportion: number
  }
  delay: {
    maxDays: number
    averageDays: number
    delayedCount: number
  }
  monthly: Array<{
    monthKey: string
    label: string
    late: number
    onTime: number
    deliveredOnTime: number
    onTimePending: number
    total: number
    lateProportion: number
    onTimeProportion: number
  }>
  lateMeters: PontoFocalLateMeter[]
  dismissedLateMeters?: PontoFocalLateMeter[]
}

export type MeterScheduleRecord = {
  id: string
  meter: string
  installation: string
  toi: string
  note: string
  csd: string
  clientPresent: 'sim' | 'nao'
  schedulingNotes: string
  toiCollaborator1Name?: string
  toiCollaborator1Registration?: string
  toiCollaborator2Name?: string
  toiCollaborator2Registration?: string
  toiTeamReason?: string
  partnerUserId?: string | null
  partnerName?: string
  partnerRegistration?: string
  envelopePhoto?: string
  envelopeSeal?: string
  scheduledByName?: string
  schedulingDate?: string | null
  scheduledAt: string
  scheduledAtLabel: string
  deliveryDeadlineAt?: string
  deliveryDeadlineLabel?: string
  isLate?: boolean
  delayJustification?: string
  trailStep: string
  source: string
  createdAt: string
  createdByUserId: string | null
  createdByRegistration: string | null
  createdByName?: string
  demmDocumentId: string | null
  demmFileName: string | null
  demmDocumentNumber?: string | null
  demmMeterCount: number
  registryStatus?: string
  receivedAt?: string | null
  inspectionAnalysisCompleted?: boolean
  analysisBlockReason?: string
  installationTypedWrong?: boolean
  previousInstallation?: string
  installationMark?: 'wrong' | 'adjusted' | null
  toiTypedWrong?: boolean
  previousToi?: string
  toiMark?: 'wrong' | 'adjusted' | null
  noteTypedWrong?: boolean
  previousNote?: string
  noteMark?: 'wrong' | 'adjusted' | null
  csdTypedWrong?: boolean
  previousCsd?: string
  csdMark?: 'wrong' | 'adjusted' | null
}

export type FieldPartnerOption = {
  id: string
  name: string
  registration: string
  label: string
}

export type FieldPartnerLookupResult =
  | { ok: true; partner: FieldPartnerOption }
  | { ok: false; reason: string; message: string }

export type SupportTicketRecord = {
  id: string
  ticketNumber: string
  requesterUserId: string | null
  requesterName: string
  requesterRegistration: string
  requesterWhatsapp: string
  subject: string
  message: string
  status: 'aberto' | 'respondido' | 'fechado'
  response: string
  respondedByUserId: string | null
  respondedByName: string
  respondedAt: string | null
  createdAt: string
  updatedAt: string
}

export type AnalisadorModeloCatalogEntry = {
  modelo: string
  fabricante: string
  classe: string
  vn: string
  vmax: string
  instrumento: string
}

export type AnalisadorTensaoRecord = {
  id: string
  equipmentNumber: string
  numeroSerie: string
  identificacaoLaudo: string
  modelo: string
  fabricante: string
  classe: string
  vn: string
  vmax: string
  instrumento: string
  primeiraCalibracao: boolean
  dataUltimaCalibracao: string | null
  resultadoUltimaCalibracao: 'Aprovado' | 'Reprovado' | null
  createdByUserId: string | null
  createdByName: string | null
  createdByRegistration: string | null
  createdAt: string
}

export type EnsaioMedicaoRecord = {
  voltage: '127V' | '220V'
  testeNumero: number
  padraoFaseA: string
  padraoFaseB: string
  padraoFaseC: string
  equipamentoFaseA: string
  equipamentoFaseB: string
  equipamentoFaseC: string
}

export type EnsaioSessaoRecord = {
  ensaioId: string
  analisadorId: string
  numeroSerie: string
  identificacaoLaudo?: string
  createdAt: string
  createdByUserId: string | null
  createdByName: string | null
  createdByRegistration: string | null
  resultado: 'Aprovado' | 'Reprovado' | null
  approvalStatus: 'Pendente' | 'Aprovado' | 'Reprovado'
  approvalJustification: string
  decidedAt: string | null
  decidedByUserId: string | null
  decidedByName: string | null
}

export type EnsaioSessaoMedicaoRecord = EnsaioMedicaoRecord & {
  id: number
  numeroSerie: string
  realizadoPor?: string
}

export type AlinhamentoReferenciaRecord = {
  id: string
  fabricante: string
  modelo: string
  classe: string
  tensaoNominal: string
  correnteNominal: string
  frequencia: string
  khKe: string
  portariaInmetro: string
  numeroSerie: string
  updatedAt: string
}

export type AlinhamentoEquipamentoRecord = {
  id: string
  identificacao: string
  codigo: string
  createdAt: string
}

export type AlinhamentoPosicaoRecord = {
  posicao: number
  nominal: string
  indutiva: string
  pequena: string
}

export type AlinhamentoMedicaoRecord = {
  id: string
  equipamentoId: string
  ano: number
  mes: number
  emManutencao: boolean
  posicoes: AlinhamentoPosicaoRecord[]
}

export type AlinhamentoPadroesSnapshot = {
  referencia: AlinhamentoReferenciaRecord | null
  equipamentos: AlinhamentoEquipamentoRecord[]
  medicoes: AlinhamentoMedicaoRecord[]
}

export type DemmDocumentRecord = {
  id: string
  meterScheduleId: string | null
  meter: string
  fileName: string
  documentNumber: string | null
  emissionDate: string | null
  csdId: string | null
  csdName: string | null
  extractedMeters: DemmMeterAnalysisRecord[]
  meterCount: number
  scheduledCount: number
  bulkEntryReady?: boolean
  hasBlockedMeters?: boolean
  blockedMeterCount?: number
  liberadoCount?: number
  entryGivenCount?: number
  allEntryGiven?: boolean
  rejectedAt?: string | null
  rejectedByUserId?: string | null
  rejectedByName?: string
  createdAt: string
  createdByUserId: string | null
  createdByRegistration: string | null
}

export type InspectionDocumentType = 'toi' | 'comunicado' | 'ambos'

export type InspectionPhotoRecord = {
  id: string
  fileName: string
  photoData: string
  createdAt: string
}

export type InspectionDocumentConference = {
  campoMeter: string | null
  campoLacre: string | null
  campoCoverSeal: string | null
  campoCoverSeal2?: string | null
  campoReading: string | null
  campoScheduleDate: string | null
  scheduleMeter: string | null
  scheduleMeterOriginal?: string | null
  scheduleMeterAdjusted?: boolean
  scheduleLacre: string | null
  scheduleCoverSeal: string | null
  scheduleReading: string | null
  scheduleScheduleDate: string | null
  labMeter: string | null
  labLacre: string | null
  labCoverSeal: string | null
  labReading: string | null
  labScheduleDate: string | null
  scheduleDateAdjusted?: boolean
}

export type ScheduleDateAdjustmentRecord = {
  id: string
  meterScheduleId: string
  meter: string
  kind: string
  description: string
  scheduledLabel: string
  documentLabel: string
  previousScheduledAt: string
  adjustedScheduledAt: string
  collaborator1Name: string
  collaborator1Registration: string
  collaborator2Name: string
  collaborator2Registration: string
  createdAt: string
  createdByUserId: string | null
  createdByName: string | null
  createdByRegistration: string | null
  physicallyAdjustedAt: string | null
  physicallyAdjustedByUserId: string | null
  physicallyAdjustedByName: string | null
  physicallyAdjustedByRegistration: string | null
}

export type ScheduleExclusionRecord = {
  id: string
  meter: string
  installation: string
  csd: string
  trailStep: string
  kind: 'schedule_cancelled' | 'late_list_dismissed'
  kindLabel: string
  justification: string
  excludedAt: string
  excludedByName: string | null
  excludedByRegistration: string | null
}

export type InspectionDocumentRecord = {
  id: string
  meterScheduleId: string
  docType: InspectionDocumentType
  fileName: string
  extractedMeter: string | null
  extractedMeterRetirado?: string | null
  extractedLacre: string | null
  extractedCoverSeal?: string | null
  extractedCoverSeal2?: string | null
    extractedReading?: string | null
    extractedScheduledAt?: string | null
    extractedClient?: string | null
  registeredMeter?: string | null
  registeredLacre?: string | null
  registeredCoverSeal?: string | null
  registeredReading?: string | null
  meterMatches?: boolean | null
  meterRetiradoMatches?: boolean | null
  lacreMatches?: boolean | null
  coverSealMatches?: boolean | null
  readingMatches?: boolean | null
  blocked: boolean
  blockReason: string | null
  documentManual?: boolean
  createdAt: string
  createdByUserId: string | null
  createdByName?: string | null
  createdByRegistration: string | null
  complete: boolean
  hasToi: boolean
  hasComunicado: boolean
}

export type EntryFieldMatch = {
  registered: string | null
  document: string | null
  matches: boolean | null
}

export type ScheduleEntryComparisons = {
  scheduleDate: EntryFieldMatch
  installation: EntryFieldMatch
  toi: EntryFieldMatch
  note: EntryFieldMatch
  csd: EntryFieldMatch
  partner: EntryFieldMatch
  collaborator1: EntryFieldMatch
  collaborator2: EntryFieldMatch
  clientPresent: EntryFieldMatch
  deliveryDeadline: EntryFieldMatch
  schedulingNotes: EntryFieldMatch
  scheduleSource: string
  excludeCollaboratorChecks: boolean
}

export type InspectionAnalysisActivity = {
  id: string
  meter: string
  completedAt: string
  completedByUserId: string | null
  completedByName: string | null
}

export type MeterInspectionPendenciaRecord = {
  id: string
  meter: string
  installation: string
  toi?: string
  note?: string
  csd: string
  scheduledAt: string
  trailStep: string
  responsibleUserId: string | null
  responsibleName: string | null
  responsibleRegistration: string | null
  responsibleWorkSubtype: string | null
  missingToi: boolean
  missingComunicado: boolean
  hasToi?: boolean
  hasComunicado?: boolean
  anyBlocked?: boolean
  blockReasons?: string | null
}

export type MeterInspectionDocumentadoRecord = MeterInspectionPendenciaRecord & {
  hasToi: boolean
  hasComunicado: boolean
  anyBlocked: boolean
  blockReasons: string | null
  analysisCompletedAt?: string | null
  analysisCompletedByName?: string | null
  analysisBlocked?: boolean
  analysisBlockReason?: string | null
  analysisBlockedAt?: string | null
  hasDocument?: boolean
  csmPhysicalOnly?: boolean
}

export type MeterInspectionSummary = {
  hasToi: boolean
  hasComunicado: boolean
  anyBlocked: boolean
  blockReasons: string | null
  analysisBlocked?: boolean
}

export type DemmWeekStatus = 'entregue' | 'pendente' | 'nao_entregue' | 'retroativo'

export type CsdDemmPendenciaRecord = {
  id: string
  name: string
  responsibleUserId: string | null
  responsibleName: string | null
  responsibleRegistration: string | null
  responsibleWorkSubtype: string | null
  status: DemmWeekStatus
}

export type CsdDemmHistoricoRecord = {
  id: string
  name: string
  responsibleUserId: string | null
  responsibleName: string | null
  responsibleRegistration: string | null
  responsibleWorkSubtype: string | null
  weeks: Array<{ weekStart: string; status: DemmWeekStatus }>
}

export type CsdDemmHistoricoWeek = { weekStart: string; weekDeadline: string }

export type EntradaCsdDashboardRecord = {
  csdId: string
  csdName: string
  responsibleName: string | null
  scheduledTotal: number
  lateNow: number
  deliveredLate: number
  deliveredOnTime: number
  onTimePending: number
  delayedOverall: number
  lateProportion: number
  avgSlaDays: number | null
  slaSampleCount: number
  demmMetersTotal: number
  unscheduledMeters: number
  unscheduledProportion: number
  score: number
  rank: number | null
}

export type EntradaCsdDashboardData = {
  summary: {
    scheduledTotal: number
    delayedOverall: number
    unscheduledMeters: number
    demmMetersTotal: number
    avgScore: number | null
  }
  csds: EntradaCsdDashboardRecord[]
  rankings: {
    byScore: EntradaCsdDashboardRecord[]
    byLate: EntradaCsdDashboardRecord[]
    bySla: EntradaCsdDashboardRecord[]
    byUnscheduled: EntradaCsdDashboardRecord[]
  }
}

export type WeekMeterStatus = 'nao_agendado' | 'sem_documento_inspecao' | 'bloqueado' | 'liberado'

export type MeterWithoutDemmRecord = {
  id: string
  meter: string
  csd: string | null
  installation: string | null
  toi: string | null
  note: string | null
  scheduledAt: string
  scheduledAtLabel: string | null
}

export type WeekMeterRecord = {
  meter: string
  csdId: string | null
  csdName: string | null
  demmDocumentNumber: string | null
  scheduleId: string | null
  scheduledAtLabel: string | null
  sourceFiles: string[]
  status: WeekMeterStatus
  hasToi: boolean
  hasComunicado: boolean
  blockReason: string | null
}

export type DemmMeterAnalysisRecord = {
  meter: string
  scheduled: boolean
  scheduleId: string | null
  scheduledAtLabel: string | null
  appStatus?: 'nao_agendado' | 'agendado' | 'recebido' | 'ensaiado' | 'aprovado'
  blocked?: boolean
  analyzed?: boolean
  sourceFiles?: string[]
}

export type DemmUploadConflictRecord = {
  meter: string
  reason: 'demm_registered' | 'entrada_given'
  detail: string
}

export type DemmAnalysisResponse = {
  id: string
  fileName: string
  analysis: {
    meters: DemmMeterAnalysisRecord[]
    total: number
    scheduledCount: number
  }
}

export type GcTestPoint = { test: string; energy: string; value: string }

export type GcEnsaioRecord = {
  id: string
  title: string
  operatorName: string
  sourceFile: string
  createdAt: string | null
  createdByName: string | null
  meterCount: number
}

export type GcEnsaioMeter = {
  id: string
  meter: string
  meterName: string
  position: number
  validation: string
  tests: GcTestPoint[]
  seal1: string
  seal2: string
  photos: Array<'medidor' | 'tampa' | 'extra'>
}

export type GcLaudo = {
  id: string
  meter: string
  meterName: string
  position: number
  validation: string
  tests: GcTestPoint[]
  seal1: string
  seal2: string
  sealSourceFile: string
  title: string
  operatorName: string
  sourceFile: string
  createdAt: string | null
  createdByName: string | null
  photos: Array<{ kind: 'medidor' | 'tampa' | 'extra'; label: string; fileName: string; dataUrl: string }>
}

export type GcWithdrawalStatus = 'disponivel' | 'aguardando_sab' | 'retirada'

export type GcDestinacaoRecord = {
  id: string
  clientName: string
  installation: string
  ns: string
  meter: string
  calibratedOn: string
  simplified: string
  category: string
  voltage: string
  rtp: string
  rtc: string
  maxDemand: string
  address: string
  city: string
  remotas: string
  remoteCollection: string
  withdrawnByNote: string
  sourceFile: string
  withdrawalStatus: GcWithdrawalStatus
  signerName: string
  signedAt: string | null
  signedByUserId: string | null
  releasedAt: string | null
  releasedByName: string
  withdrawnAt: string | null
  importedAt: string | null
  hasSignature: boolean
  signatureData?: string
}

class ApiError extends Error {
  status: number
  conflicts?: DemmUploadConflictRecord[]

  constructor(status: number, message: string, conflicts?: DemmUploadConflictRecord[]) {
    super(message)
    this.status = status
    this.conflicts = conflicts
  }
}

async function request<T>(
  path: string,
  options: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const { timeoutMs = 60_000, ...fetchOptions } = options
  const controller = new AbortController()
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetch(path, {
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(fetchOptions.headers ?? {}),
      },
      ...fetchOptions,
      signal: controller.signal,
    })

    const payload = (await response.json().catch(() => ({}))) as {
      error?: string
      conflicts?: DemmUploadConflictRecord[]
    }

    if (!response.ok) {
      throw new ApiError(
        response.status,
        payload.error ?? 'Erro ao comunicar com o servidor.',
        payload.conflicts,
      )
    }

    return payload as T
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new ApiError(0, 'Tempo limite excedido ao comunicar com o servidor.')
    }
    throw error
  } finally {
    window.clearTimeout(timeoutId)
  }
}

export type EscalaFaturamentoMes = {
  ano: number
  mes: number
  dataLeitura: string | null
  dataFaturamento: string | null
  origem: string
  assunto: string
  remetente: string
  recebidoEm: string | null
  arquivoNome: string
  colunas: string[]
  linhas: Record<string, string>[]
  importadoEm: string
  importadoPor: string
  observacao?: string
}

export type EscalaEmailStatus = {
  configurado: boolean
  provedor: 'microsoft' | 'imap' | null
  caixa: string | null
  ultimaConsulta: string | null
  ultimoErro: string | null
  ultimaMensagem: string | null
}

export const api = {
  me: () => request<{ user: AppUser }>('/api/auth/me'),
  getVacationAgenda: () => request<VacationAgendaResponse>('/api/agenda/vacations'),
  listAgendaSubstituteCandidates: () =>
    request<{ users: AgendaSubstituteCandidate[] }>('/api/agenda/substitute-candidates'),
  saveVacationPeriod: (payload: {
    startDate: string
    endDate: string
    substituteUserId: string
  }) =>
    request<VacationAgendaResponse>('/api/agenda/vacations', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  createAbsencePeriod: (payload: {
    startDate: string
    endDate: string
    absenceType: AbsenceType
    justification: string
    attachment: string
    attachmentName?: string
    substituteUserId: string
  }) =>
    request<VacationAgendaResponse>('/api/agenda/absences', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteAbsencePeriod: (id: number) =>
    request<VacationAgendaResponse>(`/api/agenda/absences/${id}`, {
      method: 'DELETE',
    }),
  login: (registration: string, password: string) =>
    request<
      | { user: AppUser; token?: string; requiresPasswordReset?: false }
      | { requiresPasswordReset: true; registration: string; name: string }
    >('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ registration, password }),
    }),
  completePasswordReset: (registration: string, password: string) =>
    request<{ user: AppUser; token?: string }>('/api/auth/complete-password-reset', {
      method: 'POST',
      body: JSON.stringify({ registration, password }),
    }),
  exchangeSsoToken: (ssoToken: string) =>
    request<{ user: AppUser }>('/api/auth/sso-exchange', {
      method: 'POST',
      body: JSON.stringify({ ssoToken }),
    }),
  createEmbedToken: () =>
    request<{ ssoToken: string }>('/api/auth/embed-token', {
      method: 'POST',
    }),
  register: (payload: {
    name: string
    registration: string
    birthDate: string
    email: string
    jobTitle: string
    cpf: string
    password: string
    personalDescription?: string
    hobby?: string
    whatsapp?: string
    employmentType?: string
    thirdPartyCompany?: string
    workArea?: string
    workSubtype?: string
    locality?: string
    edpUnit?: string
    profilePhoto?: string
  }) =>
    request<{ user: AppUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  logout: () =>
    request<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    }),
  listUsers: () => request<{ users: AppUser[] }>('/api/users'),
  lookupUserByRegistration: (registration: string) =>
    request<{ name: string; registration: string }>(
      `/api/users/by-registration/${encodeURIComponent(registration)}`,
    ),
  listUserProfilePhotos: (ids: string[]) =>
    request<{ photos: Record<string, string> }>('/api/users/profile-photos', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),
  approveUser: (
    id: string,
    payload?: {
      thirdPartyCompany?: string
      workSubtype?: string
      accessAreas?: string[]
      accessProcesses?: string[]
    },
  ) =>
    request<{ user: AppUser }>(`/api/users/${id}/approve`, {
      method: 'PATCH',
      body: JSON.stringify(payload ?? {}),
    }),
  rejectUser: (id: string, payload: { reason: string }) =>
    request<{ ok: boolean; id: string; emailSent?: boolean; warning?: string }>(
      `/api/users/${id}/reject`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    ),
  resetUserToPending: (id: string) =>
    request<{ user: AppUser }>(`/api/users/${id}/pending`, {
      method: 'PATCH',
      body: JSON.stringify({}),
    }),
  updateUser: (
    id: string,
    payload: {
      name: string
      registration: string
      email: string
      whatsapp: string
      birthDate: string
      cpf: string
      jobTitle: string
      workArea: string
      employmentType: string
      edpUnit: string
      locality: string
      thirdPartyCompany: string
      workSubtype: string
      accessAreas: string[]
      accessProcesses: string[]
      personalDescription: string
      hobby: string
      profilePhoto: string
      password?: string
    },
  ) =>
    request<{ user: AppUser }>(`/api/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteUser: (id: string, payload: { reason: string }) =>
    request<{ ok: boolean; id: string; user: AppUser }>(`/api/users/${id}`, {
      method: 'DELETE',
      body: JSON.stringify(payload),
    }),
  permanentlyDeleteUser: (id: string) =>
    request<{ ok: boolean; id: string }>(`/api/users/${id}/permanent`, {
      method: 'DELETE',
    }),
  listProcessAssignments: () =>
    request<{ assignments: ProcessAssignment[] }>('/api/process-assignments'),
  listAssignedProcessesForUser: (userId?: string) => {
    const query = userId ? `?userId=${encodeURIComponent(userId)}` : ''
    return request<{
      processes: Array<{
        processKey: string
        area: string
        process: string
        roles: string[]
      }>
    }>(`/api/process-assignments/for-user${query}`)
  },
  upsertProcessAssignment: (payload: {
    processKey: string
    role: ProcessRole
    userId: string | null
  }) =>
    request<{ assignments: ProcessAssignment[] }>('/api/process-assignments', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  listOrgCells: () => request<OrgStructureResponse>('/api/org-cells'),
  createOrgArea: (payload: {
    label: string
    description?: string
    responsibleUserId?: string | null
    substituteUserId?: string | null
  }) =>
    request<OrgStructureResponse & { createdArea: OrgAreaDto | null }>('/api/org-area', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateOrgArea: (
    areaId: string,
    payload: {
      label?: string
      responsibleUserId?: string | null
      substituteUserId?: string | null
    },
  ) =>
    request<OrgStructureResponse>(`/api/org-area/${encodeURIComponent(areaId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  createOrgCell: (payload: {
    areaId?: string
    label: string
    description?: string
    responsibleUserId?: string | null
    substituteUserId?: string | null
  }) =>
    request<OrgStructureResponse & { cell: OrgCellDto | null }>('/api/org-cells', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateOrgCell: (
    id: string,
    payload: {
      description?: string
      responsibleUserId?: string | null
      substituteUserId?: string | null
    },
  ) =>
    request<OrgStructureResponse & { cell: OrgCellDto | null }>(
      `/api/org-cells/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    ),
  deleteOrgCell: (id: string) =>
    request<OrgStructureResponse>(`/api/org-cells/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  listCatalogOptions: () => request<{ catalogs: CatalogGroup[] }>('/api/catalog-options'),
  createCatalogOption: (payload: { catalogKey: CatalogKey; value: string }) =>
    request<{ option: CatalogOption }>('/api/catalog-options', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteCatalogOption: (id: number) =>
    request<{ ok: boolean; id: number }>(`/api/catalog-options/${id}`, {
      method: 'DELETE',
    }),
  listHomologationRequests: () =>
    request<{ requests: HomologationRequest[] }>('/api/homologation-requests'),
  createHomologationRequest: (payload: {
    orderNumber: string
    manufacturer: string
    items: HomologationRequestItem[]
    justification: string
  }) =>
    request<{ request: HomologationRequest }>('/api/homologation-requests', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listPasswordRecords: () => request<{ records: PasswordRecord[] }>('/api/password-records'),
  listManufacturers: () => request<{ manufacturers: string[] }>('/api/manufacturers'),
  addManufacturer: (name: string) =>
    request<{ name: string }>('/api/manufacturers', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  importPasswordSheet: (payload: { fileName: string; fileBase64: string }) =>
    request<{
      fileName: string
      fileBase64: string
      model: string
      passwordSummary: string
      masterDigits: number
      generatedCount: number
      existingCount: number
      skipped?: Array<{ name: string; reason: string }>
      records: PasswordRecord[]
    }>('/api/password-records/import-sheet', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  generatePasswords: (payload: {
    meters: string[]
    passwordDigits: number
    passwordType: PasswordType
    manufacturer: string
    materialType: string
    orderNumber: string
  }) =>
    request<{
      results: Array<{
        meter: string
        password: string
        status: 'generated' | 'duplicate'
        createdAt: string
      }>
      records: PasswordRecord[]
    }>('/api/password-records/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createPassivePasswords: (payload: {
    records: Array<{
      meter: string
      password: string
      manufacturer?: string
      materialType?: string
      orderNumber?: string
      passwordType?: PasswordType | ''
      digits?: number
    }>
    manufacturer?: string
    materialType?: string
    orderNumber?: string
    passwordType?: PasswordType | ''
  }) =>
    request<{
      results: Array<{
        meter: string
        password: string
        status: 'created' | 'duplicate' | 'invalid'
        error?: string
      }>
      records: PasswordRecord[]
      createdCount: number
      duplicateCount: number
      invalidCount: number
    }>('/api/password-records/passive', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deletePasswordRecords: (ids: string[]) =>
    request<{ deletedIds: string[] }>('/api/password-records/delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),
  listMaterials: () => request<{ materials: MaterialRecord[] }>('/api/materials'),
  createMaterial: (payload: Omit<MaterialRecord, 'id'>) =>
    request<{ material: MaterialRecord }>('/api/materials', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateMaterial: (id: number, payload: Omit<MaterialRecord, 'id'>) =>
    request<{ material: MaterialRecord }>(`/api/materials/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  listMeterModels: () => request<{ models: MeterModelRecord[] }>('/api/meter-models'),
  listUnregisteredMeterModels: () =>
    request<{ records: UnregisteredMeterModelRecord[] }>(
      '/api/meter-models/unregistered',
    ),
  createMeterModel: (payload: {
    name: string
    manufacturer: string
    meterType: string
    description?: string
    voltage?: string
    current?: string
    wiresElements?: string
    accuracyClass?: string
    constant?: string
    source?: 'cadastrado' | 'passivo'
  }) =>
    request<{ model: MeterModelRecord }>('/api/meter-models', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateMeterModel: (
    id: number,
    payload: {
      name: string
      manufacturer: string
      meterType: string
      description?: string
      voltage?: string
      current?: string
      wiresElements?: string
      accuracyClass?: string
      constant?: string
    },
  ) =>
    request<{ model: MeterModelRecord }>(`/api/meter-models/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  createPassiveMeterModels: (payload: {
    records: Array<{
      name: string
      manufacturer?: string
      meterType?: string
      voltage?: string
      current?: string
      wiresElements?: string
      accuracyClass?: string
      constant?: string
    }>
    manufacturer?: string
    meterType?: string
  }) =>
    request<{
      results: Array<{
        name: string
        manufacturer: string
        meterType: string
        voltage: string
        current: string
        wiresElements: string
        accuracyClass: string
        constant: string
        status: 'created' | 'duplicate' | 'invalid'
        error?: string
      }>
      models: MeterModelRecord[]
      createdCount: number
      duplicateCount: number
      invalidCount: number
      unregisteredCount: number
    }>('/api/meter-models/passive', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listPresentations: () =>
    request<{ presentations: PresentationRecord[] }>('/api/presentations'),
  createPresentation: (payload: {
    name: string
    description: string
    link?: string
    attachment?: string
    attachmentName?: string
  }) =>
    request<{ presentation: PresentationRecord }>('/api/presentations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getPresentationAttachment: (id: number) =>
    request<{ attachment: string; attachmentName: string }>(
      `/api/presentations/${id}/attachment`,
    ),
  listDocumentTemplates: () =>
    request<{ templates: DocumentTemplateRecord[] }>('/api/document-templates'),
  createDocumentTemplate: (payload: { name: string; config: DocumentTemplateConfig }) =>
    request<{ template: DocumentTemplateRecord }>('/api/document-templates', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateDocumentTemplate: (
    id: number,
    payload: { name: string; config: DocumentTemplateConfig },
  ) =>
    request<{ template: DocumentTemplateRecord }>(`/api/document-templates/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteDocumentTemplate: (id: number) =>
    request<{ ok: boolean }>(`/api/document-templates/${id}`, { method: 'DELETE' }),
  listTreinamentos: () => request<{ treinamentos: TreinamentoRecord[] }>('/api/treinamentos'),
  listTreinamentoPublicos: () =>
    request<{ publicos: { id: number; name: string }[] }>('/api/treinamentos/publicos'),
  createTreinamentoPublico: (name: string) =>
    request<{ publico: { id: number; name: string } }>('/api/treinamentos/publicos', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  createTreinamento: (payload: {
    name: string
    description: string
    audience: string
    coverPhoto: string
    files: { name: string; dataUrl: string }[]
  }) =>
    request<{ treinamento: TreinamentoRecord }>('/api/treinamentos', {
      method: 'POST',
      body: JSON.stringify(payload),
      timeoutMs: 180_000,
    }),
  updateTreinamento: (
    id: number,
    payload: {
      name: string
      description: string
      audience: string
      coverPhoto?: string
      manterArquivoIds: number[]
      files: { name: string; dataUrl: string }[]
    },
  ) =>
    request<{ treinamento: TreinamentoRecord }>(`/api/treinamentos/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
      timeoutMs: 180_000,
    }),
  listTreinamentoHistorico: (id: number) =>
    request<{ revisoes: TreinamentoRevisaoRecord[] }>(`/api/treinamentos/${id}/historico`),
  downloadTreinamentoArquivo: async (id: number, filename: string) => {
    const response = await fetch(`/api/treinamentos/arquivos/${id}`, { credentials: 'include' })
    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as { error?: string }
      throw new ApiError(response.status, payload.error ?? 'Não foi possível baixar o arquivo.')
    }
    const blob = await response.blob()
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename || 'arquivo'
    link.rel = 'noopener'
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1500)
  },
  listTreinamentoEventos: (treinamentoId: number) =>
    request<{ eventos: TreinamentoEventoRecord[] }>(`/api/treinamentos/${treinamentoId}/eventos`),
  createTreinamentoEvento: (
    treinamentoId: number,
    payload: {
      data: string
      horario: string
      horarioFim: string
      modalidade: 'presencial' | 'online' | 'hibrido'
      aplicadorNome: string
      aplicadorMatricula: string
    },
  ) =>
    request<{ evento: TreinamentoEventoRecord }>(`/api/treinamentos/${treinamentoId}/eventos`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  addTreinamentoEvidencias: (eventoId: number, files: { name: string; dataUrl: string }[]) =>
    request<{ evento: TreinamentoEventoRecord }>(`/api/treinamentos/eventos/${eventoId}/evidencias`, {
      method: 'POST',
      body: JSON.stringify({ files }),
      timeoutMs: 180_000,
    }),
  cancelTreinamentoEvento: (eventoId: number, justificativa: string) =>
    request<{ evento: TreinamentoEventoRecord }>(`/api/treinamentos/eventos/${eventoId}/cancelar`, {
      method: 'POST',
      body: JSON.stringify({ justificativa }),
    }),
  addTreinamentoPresenca: (eventoId: number, files: { name: string; dataUrl: string }[]) =>
    request<{ evento: TreinamentoEventoRecord }>(`/api/treinamentos/eventos/${eventoId}/presenca`, {
      method: 'POST',
      body: JSON.stringify({ files }),
      timeoutMs: 180_000,
    }),
  downloadTreinamentoPresencaDigital: async (eventoId: number) => {
    const response = await fetch(`/api/treinamentos/eventos/${eventoId}/presenca-digital`, {
      credentials: 'include',
    })
    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as { error?: string }
      throw new ApiError(response.status, payload.error ?? 'Não foi possível baixar a lista de presença.')
    }
    const blob = await response.blob()
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'lista-presenca-digital.pdf'
    link.rel = 'noopener'
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1500)
  },
  downloadTreinamentoEventoMidia: async (
    tipo: 'evidencias' | 'presenca',
    id: number,
    filename: string,
  ) => {
    const response = await fetch(`/api/treinamentos/eventos/midias/${tipo}/${id}`, {
      credentials: 'include',
    })
    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as { error?: string }
      throw new ApiError(response.status, payload.error ?? 'Não foi possível baixar o arquivo.')
    }
    const blob = await response.blob()
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename || 'arquivo'
    link.rel = 'noopener'
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1500)
  },
  listSoftwares: () => request<{ softwares: SoftwareRecord[] }>('/api/softwares'),
  listSoftwareDownloads: () =>
    request<{ downloads: SoftwareDownloadRecord[] }>('/api/softwares/downloads'),
  registerSoftwareLinkDownload: (id: number) =>
    request<{ download: SoftwareDownloadRecord }>(`/api/softwares/${id}/download-log`, {
      method: 'POST',
    }),
  createSoftware: (payload: {
    name: string
    description?: string
    versionLabel?: string
    attachment?: string
    attachmentName?: string
    linkUrl?: string
  }) =>
    request<{ software: SoftwareRecord }>('/api/softwares', {
      method: 'POST',
      body: JSON.stringify(payload),
      timeoutMs: 180_000,
    }),
  getSoftwareAttachment: (id: number) =>
    request<{ attachment: string; attachmentName: string }>(
      `/api/softwares/${id}/attachment`,
    ),
  listStandardCertificates: () =>
    request<{ certificates: StandardCertificateRecord[] }>('/api/standard-certificates'),
  createStandardCertificate: (payload: {
    assetNumber: string
    serial: string
    model: string
    manufacturer: string
    accuracyClass: string
    certificateNumber: string
    certificateType: 'Padrão' | 'Hipot'
    calibratedOn: string
    validUntil: string
    preventiveBlockMonths: number | null
    pdf: string
    pdfName: string
  }) =>
    request<{ certificate: StandardCertificateRecord }>('/api/standard-certificates', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateStandardCertificate: (
    id: number,
    payload: {
      assetNumber: string
      serial: string
      model: string
      manufacturer: string
      accuracyClass: string
      certificateNumber: string
      certificateType: 'Padrão' | 'Hipot'
      calibratedOn: string
      validUntil: string
      preventiveBlockMonths: number | null
      pdf?: string
      pdfName?: string
    },
  ) =>
    request<{ certificate: StandardCertificateRecord }>(`/api/standard-certificates/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  replaceStandardCertificate: (
    id: number,
    payload: {
      certificateNumber: string
      calibratedOn: string
      validUntil: string
      pdf: string
      pdfName: string
    },
  ) =>
    request<{ certificate: StandardCertificateRecord }>(
      `/api/standard-certificates/${id}/replace`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    ),
  getStandardCertificatePdf: (id: number) =>
    request<{ pdf: string; pdfName: string }>(`/api/standard-certificates/${id}/pdf`),
  deleteStandardCertificate: (id: number) =>
    request<{ ok: true; id: number }>(`/api/standard-certificates/${id}`, {
      method: 'DELETE',
    }),
  listIrregularityCodes: () =>
    request<{ codes: IrregularityCodeRecord[] }>('/api/irregularity-codes'),
  createIrregularityCode: (payload: { code: string; name: string; description?: string }) =>
    request<{ code: IrregularityCodeRecord }>('/api/irregularity-codes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateIrregularityCode: (
    id: number,
    payload: { code: string; name: string; description?: string },
  ) =>
    request<{ code: IrregularityCodeRecord }>(`/api/irregularity-codes/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteIrregularityCode: (id: number) =>
    request<{ ok: true; id: number }>(`/api/irregularity-codes/${id}`, {
      method: 'DELETE',
    }),
  listConsolidacaoCargaClientes: () =>
    request<{ clients: ConsolidacaoCargaClienteRecord[] }>(
      '/api/consolidacao-carga/clientes',
    ),
  createConsolidacaoCargaCliente: (payload: {
    nomeCliente: string
    instalacao: string
    dataDenuncia: string
    dataPrevistaMigracao: string
    nota: string
  }) =>
    request<{ client: ConsolidacaoCargaClienteRecord }>(
      '/api/consolidacao-carga/clientes',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  createConsolidacaoCargaClientesBulk: (
    clients: Array<{
      nomeCliente: string
      instalacao: string
      dataDenuncia: string
      dataPrevistaMigracao: string
      nota: string
    }>,
  ) =>
    request<{
      clients: ConsolidacaoCargaClienteRecord[]
      createdCount: number
      errorCount: number
      errors: Array<{ index: number; error: string }>
    }>('/api/consolidacao-carga/clientes/bulk', {
      method: 'POST',
      body: JSON.stringify({ clients }),
    }),
  listMemoriaMassaNotas: (params?: { status?: MemoriaMassaNotaStatus; search?: string }) => {
    const search = new URLSearchParams()
    if (params?.status) search.set('status', params.status)
    if (params?.search) search.set('search', params.search)
    const queryString = search.toString()
    return request<{
      notas: MemoriaMassaNotaRecord[]
      total: number
      counts: Record<MemoriaMassaNotaStatus, number>
    }>(`/api/memoria-massa/notas${queryString ? `?${queryString}` : ''}`)
  },
  createMemoriaMassaNotasBulk: (
    notas: Array<{
      nota: string
      instalacao?: string
      cliente?: string
      observacao?: string
      detalhes?: Record<string, string>
    }>,
  ) =>
    request<{
      notas: MemoriaMassaNotaRecord[]
      inserted: number
      updated?: string[]
      skippedDuplicates: string[]
      errors: string[]
    }>('/api/memoria-massa/notas/bulk', {
      method: 'POST',
      body: JSON.stringify({ notas }),
    }),
  updateMemoriaMassaNotaStatus: (id: number, status: MemoriaMassaNotaStatus) =>
    request<{ nota: MemoriaMassaNotaRecord }>(`/api/memoria-massa/notas/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  deleteMemoriaMassaNota: (id: number) =>
    request<{ ok: boolean; id: number; nota: string }>(`/api/memoria-massa/notas/${id}`, {
      method: 'DELETE',
    }),
  runIq09Script: (payload: { monthKey: string }) =>
    request<{
      ok: boolean
      mode: 'accepted' | 'executed' | 'imported'
      message: string
      output?: string
      monthKey: string
      columns: string[]
      rows: Record<string, string>[]
      sourceFile?: string
      updatedAt?: string | null
    }>('/api/inventario/iq09/run', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  uploadIq09Spreadsheet: (payload: {
    monthKey: string
    fileName: string
    fileBase64: string
  }) =>
    request<{
      ok: boolean
      mode: 'uploaded'
      message: string
      monthKey: string
      columns: string[]
      rows: Record<string, string>[]
      sourceFile?: string
      updatedAt?: string | null
    }>('/api/inventario/iq09/upload', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  downloadIq09Export: async (monthKey: string) => {
    const response = await fetch(
      `/api/inventario/iq09/${encodeURIComponent(monthKey)}/download`,
      { credentials: 'include' },
    )
    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as { error?: string }
      throw new ApiError(
        response.status,
        payload.error ?? 'Não foi possível baixar a planilha IQ09.',
      )
    }
    const blob = await response.blob()
    const disposition = response.headers.get('Content-Disposition')
    const match = disposition?.match(/filename="([^"]+)"/)
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = match?.[1] ?? `IQ09-${monthKey}.xlsx`
    link.rel = 'noopener'
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1500)
  },
  getIq09Export: (monthKey: string) =>
    request<{
      monthKey: string
      columns: string[]
      rows: Record<string, string>[]
      sourceFile: string
      updatedAt: string | null
    }>(`/api/inventario/iq09/${encodeURIComponent(monthKey)}`),
  listInventarioScans: (monthKey: string) =>
    request<{
      monthKey: string
      items: Array<{
        id: string
        serial: string
        material: string
        description: string
        matched: boolean
        registeredAt: string
      }>
    }>(`/api/inventario/scans/${encodeURIComponent(monthKey)}`),
  createInventarioScan: (payload: { monthKey: string; serial: string }) =>
    request<{
      item: {
        id: string
        serial: string
        material: string
        description: string
        matched: boolean
        registeredAt: string
      }
    }>('/api/inventario/scans', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteInventarioScan: (id: string) =>
    request<{ ok: boolean; id: string }>(
      `/api/inventario/scans/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    ),
  listInventarioPeriods: () =>
    request<{ monthKeys: string[] }>('/api/inventario/periodos'),
  searchInventarioMedidor: (serial: string) =>
    request<{
      serial: string
      items: Array<{
        monthKey: string
        inIq09: boolean
        serialized: boolean
        material: string
        description: string
        registeredAt: string | null
      }>
    }>(`/api/inventario/medidor?serial=${encodeURIComponent(serial)}`),
  getInventarioDashboard: () =>
    request<{
      months: Array<{
        monthKey: string
        total: number
        found: number
        fora: number
        percent: number | null
      }>
      official: Array<{
        monthKey: string
        total: number
        found: number
        fora: number
        percent: number | null
      }>
    }>('/api/inventario/dashboard'),
  deleteRatmAssayDraft: (meter: string) =>
    request<{ ok: true }>(`/api/ratm-assay-drafts?meter=${encodeURIComponent(meter)}`, {
      method: 'DELETE',
    }),
  getRatmAssayDraft: (meter: string) =>
    request<{
      draft: { meter: string; formData: Record<string, unknown>; updatedAt: string } | null
    }>(`/api/ratm-assay-drafts?meter=${encodeURIComponent(meter)}`),
  saveRatmAssayDraft: (meter: string, formData: Record<string, unknown>) =>
    request<{ ok: true }>('/api/ratm-assay-drafts', {
      method: 'PUT',
      body: JSON.stringify({ meter, formData }),
    }),
  downloadApprovedRatmLaudosExcel: async () => {
    const response = await fetch('/api/ratm-laudos/excel', { credentials: 'include' })
    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as { error?: string }
      throw new ApiError(
        response.status,
        payload.error ?? 'Não foi possível baixar a planilha dos relatórios aprovados.',
      )
    }
    const blob = await response.blob()
    const disposition = response.headers.get('Content-Disposition')
    const match = disposition?.match(/filename="([^"]+)"/)
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = match?.[1] ?? 'relatorios-aprovados.xlsx'
    link.rel = 'noopener'
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1500)
  },
  listRatmLaudos: (meter?: string, options?: { includeForm?: boolean }) => {
    const search = new URLSearchParams()
    if (meter?.trim()) search.set('meter', meter.trim())
    if (options?.includeForm) search.set('includeForm', '1')
    const queryString = search.toString()
    return request<{ laudos: RatmLaudoRecord[] }>(
      `/api/ratm-laudos${queryString ? `?${queryString}` : ''}`,
    )
  },
  getRatmLaudo: (id: string) =>
    request<{ laudo: RatmLaudoRecord }>(`/api/ratm-laudos/${encodeURIComponent(id)}`),
  createRatmLaudos: (forms: Record<string, unknown>[], replacePending = false) =>
    request<{ laudos: RatmLaudoRecord[] }>('/api/ratm-laudos', {
      method: 'POST',
      body: JSON.stringify({ forms, replacePending }),
      timeoutMs: 5 * 60 * 1000,
    }),
  updateRatmLaudo: (id: string, formData: Record<string, unknown>) =>
    request<{ laudo: RatmLaudoRecord }>(`/api/ratm-laudos/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ formData }),
      timeoutMs: 5 * 60 * 1000,
    }),
  redoRatmLaudo: (id: string, formData: Record<string, unknown>) =>
    request<{ laudo: RatmLaudoRecord; revokedLaudo: RatmLaudoRecord }>(
      `/api/ratm-laudos/${encodeURIComponent(id)}/redo`,
      {
        method: 'POST',
        body: JSON.stringify({ formData }),
        timeoutMs: 5 * 60 * 1000,
      },
    ),
  approveRatmLaudo: (
    id: string,
    payload: {
      clientPresent: 'Sim' | 'Não'
      satisfactionWhatsapp?: string
      clientCpf?: string
      clientDocumentPhoto?: string
      clientSignature?: string
    },
  ) =>
    request<{ laudo: RatmLaudoRecord }>(`/api/ratm-laudos/${encodeURIComponent(id)}/approve`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteRatmLaudo: (id: string) =>
    request<{ ok: true; id: string }>(`/api/ratm-laudos/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  listEnsaiosManualBlocks: () =>
    request<{ blocks: EnsaiosManualBlock[] }>('/api/ensaios-calendar/manual-blocks'),
  listEnsaiosCalendarMeters: (from: string, to: string) => {
    const search = new URLSearchParams({ from, to })
    return request<{ meters: EnsaiosCalendarMeter[] }>(
      `/api/ensaios-calendar/meters?${search.toString()}`,
    )
  },
  toggleEnsaiosManualBlock: (date: string, reason?: string) =>
    request<{ blocks: EnsaiosManualBlock[]; blocked: boolean }>(
      '/api/ensaios-calendar/manual-blocks',
      {
        method: 'POST',
        body: JSON.stringify({ date, reason }),
      },
    ),
  listCsds: () => request<{ csds: CsdRecord[] }>('/api/csds'),
  createCsd: (payload: {
    name: string
    address: string
    cities: string[]
    responsibleUserId?: string | null
  }) =>
    request<{ csd: CsdRecord }>('/api/csds', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateCsd: (
    id: string,
    payload: {
      responsibleUserId?: string | null
      cities?: string[]
    },
  ) =>
    request<{ csd: CsdRecord }>(`/api/csds/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteCsd: (id: string) =>
    request<{ ok: boolean; id: string; name: string }>(`/api/csds/${id}`, {
      method: 'DELETE',
    }),
  listFieldTeamInspectionUsers: () =>
    request<{ users: FieldTeamUserOption[] }>('/api/field-team/inspection-users'),
  listAuditLogs: (params?: { limit?: number; offset?: number; entityType?: string; action?: string }) => {
    const search = new URLSearchParams()
    if (params?.limit) search.set('limit', String(params.limit))
    if (params?.offset) search.set('offset', String(params.offset))
    if (params?.entityType) search.set('entityType', params.entityType)
    if (params?.action) search.set('action', params.action)
    const queryString = search.toString()
    return request<{ logs: AuditLogRecord[]; total: number; limit: number; offset: number }>(
      `/api/audit-logs${queryString ? `?${queryString}` : ''}`,
    )
  },
  listMeterSchedules: (
    trailStep?: string,
    options?: {
      mine?: boolean
      gallery?: boolean
      forUserId?: string
      meter?: string
      allTrailSteps?: boolean
      excludeAnalyzed?: boolean
    },
  ) => {
    const search = new URLSearchParams()
    if (options?.meter) search.set('meter', options.meter)
    else if (options?.gallery) search.set('gallery', '1')
    else if (options?.allTrailSteps) search.set('allTrailSteps', '1')
    else if (trailStep) search.set('trailStep', trailStep)
    if (options?.excludeAnalyzed) search.set('excludeAnalyzed', '1')
    if (options?.mine) search.set('mine', '1')
    if (options?.forUserId) search.set('forUserId', options.forUserId)
    const queryString = search.toString()
    return request<{ schedules: MeterScheduleRecord[]; total: number }>(
      `/api/meter-schedules${queryString ? `?${queryString}` : ''}`,
    )
  },
  listMeterScheduleHistory: (meter: string, limit = 100) => {
    const search = new URLSearchParams()
    search.set('meter', meter)
    search.set('limit', String(limit))
    return request<{
      meter: string
      history: MeterScheduleHistoryRecord[]
      total: number
    }>(`/api/meter-schedules/history?${search.toString()}`)
  },
  getAgendamentoDashboard: () =>
    request<AgendamentoDashboardData>('/api/meter-schedules/agendamento-dashboard'),
  getLabVisaoDashboard: (year: number) =>
    request<LabVisaoDashboardData>(`/api/meter-schedules/lab-dashboard?year=${year}`),
  getPontoFocalDashboard: (forUserId?: string, options?: { fromToday?: boolean }) => {
    const search = new URLSearchParams()
    if (forUserId) search.set('forUserId', forUserId)
    if (options?.fromToday) search.set('fromToday', '1')
    const queryString = search.toString()
    return request<PontoFocalDashboardData>(
      `/api/meter-schedules/ponto-focal-dashboard${queryString ? `?${queryString}` : ''}`,
    )
  },
  rescheduleMeterSchedule: (id: string, payload: { scheduledAt: string; justification: string }) =>
    request<{ schedule: MeterScheduleRecord }>(`/api/meter-schedules/${id}/reschedule`, {
      method: 'POST',
      body: JSON.stringify(payload),
      timeoutMs: 10 * 60 * 1000,
    }),
  updateMeterSchedule: (
    id: string,
    payload: {
      installation: string
      toi: string
      note: string
      csd: string
    },
  ) =>
    request<{ schedule: MeterScheduleRecord }>(`/api/meter-schedules/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  saveDelayJustification: (id: string, justification: string) =>
    request<{ schedule: MeterScheduleRecord }>(`/api/meter-schedules/${id}/delay-justification`, {
      method: 'PUT',
      body: JSON.stringify({ justification }),
    }),
  dismissDelayMeter: (id: string) =>
    request<{ schedule: MeterScheduleRecord }>(`/api/meter-schedules/${id}/delay-dismissal`, {
      method: 'PUT',
    }),
  cancelMeterSchedule: (id: string, justification: string) =>
    request<{ schedule: MeterScheduleRecord }>(`/api/meter-schedules/${id}/cancel`, {
      method: 'PUT',
      body: JSON.stringify({ justification }),
    }),
  countMeterSchedules: (trailStep?: string) => {
    const search = new URLSearchParams()
    if (trailStep) search.set('trailStep', trailStep)
    const queryString = search.toString()
    return request<{ total: number; trailStep: string }>(
      `/api/meter-schedules/count${queryString ? `?${queryString}` : ''}`,
    )
  },
  getMeterRegistryTrailCounts: () =>
    request<{ counts: Record<string, number> }>('/api/meter-registry/trail-counts'),
  listMeterRegistry: (params?: {
    search?: string
    status?: string
    received?: boolean
    limit?: number
    offset?: number
  }) => {
    const search = new URLSearchParams()
    if (params?.search?.trim()) search.set('search', params.search.trim())
    if (params?.status?.trim()) search.set('status', params.status.trim())
    if (params?.received) search.set('received', '1')
    if (params?.limit != null) search.set('limit', String(params.limit))
    if (params?.offset != null) search.set('offset', String(params.offset))
    const queryString = search.toString()
    return request<{
      meters: MeterRegistryRecord[]
      total: number
      limit: number
      offset: number
    }>(`/api/meter-registry/list${queryString ? `?${queryString}` : ''}`)
  },
  getMeterRegistry: (meter: string) => {
    const search = new URLSearchParams({ meter })
    return request<{ meter: string; registry: MeterRegistryRecord | null }>(
      `/api/meter-registry?${search.toString()}`,
    )
  },
  createMeterSchedule: (payload: {
    meter: string
    installation: string
    toi: string
    note: string
    csd: string
    clientPresent?: 'sim' | 'nao'
    schedulingNotes?: string
    partnerUserId?: string
    envelopePhoto: string
    envelopeSeal: string
    toiCollaborator1Name?: string
    toiCollaborator1Registration?: string
    toiCollaborator2Name?: string
    toiCollaborator2Registration?: string
    toiTeamReason?: string
  }) =>
    request<{ schedule: MeterScheduleRecord }>('/api/meter-schedules', {
      method: 'POST',
      body: JSON.stringify(payload),
      timeoutMs: 10 * 60 * 1000,
    }),
  createPassiveMeterSchedule: (payload: {
    meter: string
    installation?: string
    toi?: string
    note?: string
    csd: string
    schedulingNotes?: string
    scheduledByName?: string
    schedulingDate?: string
    scheduledAt: string
    toiCollaborator1Name: string
    toiCollaborator1Registration: string
    toiCollaborator2Name: string
    toiCollaborator2Registration: string
  }) =>
    request<{ schedule: MeterScheduleRecord }>('/api/meter-schedules/passivo', {
      method: 'POST',
      body: JSON.stringify(payload),
      timeoutMs: 10 * 60 * 1000,
    }),
  listFieldPartners: () =>
    request<{ partners: FieldPartnerOption[] }>('/api/meter-schedules/partners'),
  lookupFieldPartner: (registration: string) => {
    const search = new URLSearchParams({ registration })
    return request<FieldPartnerLookupResult>(
      `/api/meter-schedules/partners/lookup?${search.toString()}`,
    )
  },
  listToiCollaborators: () =>
    request<{ users: FieldPartnerOption[] }>('/api/meter-schedules/toi-collaborators'),
  createDemmDocument: (payload: {
    meterScheduleId?: string
    fileName: string
    fileBase64: string
    csdId: string
    targetWeekStart?: string
  }) =>
    request<{
      document: DemmDocumentRecord
      analysis: DemmAnalysisResponse['analysis']
      replacedDemmCount?: number
    }>('/api/demm-documents', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listDemmDocuments: () => request<{ documents: DemmDocumentRecord[] }>('/api/demm-documents'),
  listCsdDemmPendencias: () =>
    request<{
      weekStart: string
      weekDeadline: string
      csds: CsdDemmPendenciaRecord[]
      pendingCount: number
    }>('/api/csds/demm-pendencias'),
  getCsdDemmHistorico: () =>
    request<{ weeks: CsdDemmHistoricoWeek[]; csds: CsdDemmHistoricoRecord[] }>(
      '/api/csds/demm-historico',
    ),
  getEntradaCsdDashboard: () =>
    request<EntradaCsdDashboardData>('/api/csds/entrada-dashboard'),
  listWeekMeters: () =>
    request<{ meters: WeekMeterRecord[]; total: number }>('/api/demm-week-meters'),
  listMetersWithoutDemm: () =>
    request<{ meters: MeterWithoutDemmRecord[]; total: number }>('/api/demm-meters-without-demm'),
  receiveWeekMeter: (payload: { meter: string; scheduleId?: string | null }) =>
    request<{ ok: true; meter: string; scheduleId: string; receivedAt: string }>(
      '/api/demm-week-meters/receive',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  receiveWeekMeterPassive: (payload: {
    meter: string
    scheduleId?: string | null
    receivedAt: string
  }) =>
    request<{ ok: true; meter: string; scheduleId: string; receivedAt: string; passive: true }>(
      '/api/demm-week-meters/receive-passive',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  uploadInspectionDocument: (
    meterScheduleId: string,
    payload: { fileName: string; fileBase64: string },
  ) =>
    request<{ document: InspectionDocumentRecord }>(
      `/api/meter-schedules/${meterScheduleId}/inspection-document`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
        timeoutMs: 10 * 60 * 1000,
      },
    ),
  reprocessInspectionDocument: (
    meterScheduleId: string,
    payload: { fileName: string; fileBase64: string },
  ) =>
    request<{ document: InspectionDocumentRecord }>(
      `/api/meter-schedules/${meterScheduleId}/inspection-document`,
      {
        method: 'POST',
        body: JSON.stringify({ ...payload, reprocessWrongImport: true }),
        timeoutMs: 10 * 60 * 1000,
      },
    ),
  deleteInspectionDocument: (meterScheduleId: string, docType: InspectionDocumentType) =>
    request<{ ok: true; meterScheduleId: string }>(
      `/api/meter-schedules/${meterScheduleId}/inspection-document/${docType}`,
      { method: 'DELETE' },
    ),
  deleteAllInspectionDocuments: (meterScheduleId: string) =>
    request<{ ok: true; meterScheduleId: string; deleted: number }>(
      `/api/meter-schedules/${meterScheduleId}/inspection-documents`,
      { method: 'DELETE' },
    ),
  getInspectionDocumentFileUrl: (meterScheduleId: string, docType: InspectionDocumentType) =>
    `/api/meter-schedules/${meterScheduleId}/inspection-document/${docType}`,
  getInspectionDocumentDownloadUrl: (
    meterScheduleId: string,
    docType: InspectionDocumentType,
  ) =>
    `/api/meter-schedules/${meterScheduleId}/inspection-document/${docType}?download=1`,
  listInspectionDocuments: (meterScheduleId: string) =>
    request<{
      meter: string
      registeredInstallation?: string | null
      registeredNote?: string | null
      registeredToi?: string | null
      registeredCsd?: string | null
      installationMark?: 'wrong' | 'adjusted' | null
      previousInstallation?: string | null
      toiMark?: 'wrong' | 'adjusted' | null
      previousToi?: string | null
      noteMark?: 'wrong' | 'adjusted' | null
      previousNote?: string | null
      registeredLacre: string | null
      registeredCoverSeal: string | null
      registeredReading: string | null
      envelopePhoto?: string | null
      conference?: InspectionDocumentConference
      meterScheduleId: string
      documents: InspectionDocumentRecord[]
      complete: boolean
      hasToi: boolean
      hasComunicado: boolean
      canDelete: boolean
      deleteBlockedReason: string | null
      photos?: InspectionPhotoRecord[]
      canManagePhotos?: boolean
      canEditWpa?: boolean
      observations?: string
      documentObservations?: string
      analysisCompleted?: boolean
      analysisCompletedAt?: string | null
      analysisBlocked?: boolean
      analysisBlockReason?: string | null
      analysisBlockedAt?: string | null
      csmPhysicalOnly?: boolean
    }>(`/api/meter-schedules/${meterScheduleId}/inspection-documents`),
  updateInspectionObservations: (meterScheduleId: string, observations: string) =>
    request<{ ok: true; observations: string }>(
      `/api/meter-schedules/${meterScheduleId}/inspection-observations`,
      {
        method: 'PATCH',
        body: JSON.stringify({ observations }),
      },
    ),
  updateInspectionWpa: (
    meterScheduleId: string,
    payload: {
      meter: string
      lacre: string
      coverSeal: string
      coverSeal2?: string
      reading: string
      scheduleLacre: string
      scheduleMeter?: string
    },
  ) =>
    request<{
      ok: true
      conference: {
        campoMeter: string | null
        campoLacre: string | null
        campoCoverSeal: string | null
        campoCoverSeal2?: string | null
        campoReading: string | null
        scheduleLacre: string | null
        scheduleMeter?: string | null
        scheduleMeterOriginal?: string | null
        scheduleMeterAdjusted?: boolean
      }
    }>(`/api/meter-schedules/${meterScheduleId}/inspection-wpa`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  completeInspectionAnalysis: (
    meterScheduleId: string,
    payload?: { csmPhysicalOnly?: boolean },
  ) =>
    request<{ ok: true; completedAt: string }>(
      `/api/meter-schedules/${meterScheduleId}/complete-inspection-analysis`,
      { method: 'POST', body: JSON.stringify(payload ?? {}) },
    ),
  blockInspectionAnalysis: (meterScheduleId: string, reason: string) =>
    request<{ ok: true; blockedAt: string; reason: string }>(
      `/api/meter-schedules/${meterScheduleId}/block-inspection-analysis`,
      { method: 'POST', body: JSON.stringify({ reason }) },
    ),
  unblockInspectionAnalysis: (meterScheduleId: string) =>
    request<{ ok: true }>(
      `/api/meter-schedules/${meterScheduleId}/unblock-inspection-analysis`,
      { method: 'POST' },
    ),
  reopenInspectionAnalysis: (meterScheduleId: string) =>
    request<{ ok: true }>(
      `/api/meter-schedules/${meterScheduleId}/reopen-inspection-analysis`,
      { method: 'POST' },
    ),
  updateInspectionDocumentManual: (meterScheduleId: string, manual: boolean) =>
    request<{ ok: true; manual: boolean }>(
      `/api/meter-schedules/${meterScheduleId}/inspection-document-manual`,
      { method: 'PATCH', body: JSON.stringify({ manual }) },
    ),
  updateInspectionExtracted: (
    meterScheduleId: string,
    payload: {
      docType: InspectionDocumentType
      meter: string
      lacre: string
      coverSeal: string
      coverSeal2?: string
      reading: string
      scheduledAt: string
    },
  ) =>
    request<{
      ok: true
      document: {
        extractedMeter: string | null
        extractedMeterRetirado: string | null
        extractedLacre: string | null
        extractedCoverSeal: string | null
        extractedCoverSeal2?: string | null
        extractedReading: string | null
        extractedScheduledAt: string | null
        blocked: boolean
        blockReason: string | null
      }
    }>(`/api/meter-schedules/${meterScheduleId}/inspection-extracted`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  adjustScheduleDateFromDocument: (meterScheduleId: string, docType?: InspectionDocumentType) =>
    request<{ ok: true; scheduleDateLabel: string }>(
      `/api/meter-schedules/${meterScheduleId}/adjust-schedule-date`,
      {
        method: 'POST',
        body: JSON.stringify({ docType }),
      },
    ),
  listScheduleDateAdjustments: (
    scope: 'all' | 'mine' = 'all',
    kind?: string,
    forUserId?: string,
  ) => {
    const search = new URLSearchParams({ scope })
    if (kind) search.set('kind', kind)
    if (forUserId) search.set('forUserId', forUserId)
    return request<{
      adjustments: ScheduleDateAdjustmentRecord[]
      history: ScheduleDateAdjustmentRecord[]
      total: number
      historyTotal: number
    }>(`/api/meter-schedules/date-adjustments?${search.toString()}`)
  },
  markScheduleDatePhysicallyAdjusted: (id: string) =>
    request<{ ok: true; adjustment: ScheduleDateAdjustmentRecord }>(
      `/api/meter-schedules/date-adjustments/${encodeURIComponent(id)}/physical`,
      { method: 'POST' },
    ),
  listScheduleExclusions: () =>
    request<{ exclusions: ScheduleExclusionRecord[]; total: number }>(
      '/api/meter-schedules/exclusions',
    ),
  getDeviationAnalysis: () =>
    request<{
      pending: number
      adjusted: number
      exclusions: number
      byType: Array<{ label: string; pending: number; adjusted: number }>
      byPerson: Array<{ label: string; pending: number; adjusted: number }>
      byExclusionJustification: Array<{ label: string; total: number }>
    }>('/api/meter-schedules/deviation-analysis'),
  listInspectionPhotos: (meterScheduleId: string) =>
    request<{ photos: InspectionPhotoRecord[] }>(
      `/api/meter-schedules/${meterScheduleId}/inspection-photos`,
    ),
  uploadInspectionPhotos: (
    meterScheduleId: string,
    photos: Array<{ fileName: string; photoData: string }>,
  ) =>
    request<{ photos: InspectionPhotoRecord[] }>(
      `/api/meter-schedules/${meterScheduleId}/inspection-photos`,
      {
        method: 'POST',
        body: JSON.stringify({ photos }),
      },
    ),
  deleteInspectionPhoto: (meterScheduleId: string, photoId: string) =>
    request<{ ok: true; photos: InspectionPhotoRecord[] }>(
      `/api/meter-schedules/${meterScheduleId}/inspection-photos/${photoId}`,
      { method: 'DELETE' },
    ),
  getScheduleEntryComparisons: (meterScheduleId: string) =>
    request<{
      meterScheduleId: string
      comparisons: ScheduleEntryComparisons
      extractedClient?: string | null
      extractedLacre?: string | null
      extractedReading?: string | null
    }>(`/api/meter-schedules/${meterScheduleId}/entry-comparisons`, {
      timeoutMs: 3 * 60 * 1000,
    }),
  getScheduleExtractedClient: (meterScheduleId: string) =>
    request<{
      extractedClient?: string | null
      extractedReading?: string | null
      pending?: boolean
    }>(
      `/api/meter-schedules/${meterScheduleId}/extracted-client`,
      { timeoutMs: 30_000 },
    ),
  listCompletedInspectionAnalyses: () =>
    request<{ analyses: InspectionAnalysisActivity[] }>('/api/meter-schedules/inspection-analyses'),
  listInspectionPendencias: (forUserId?: string) => {
    const search = new URLSearchParams()
    if (forUserId) search.set('forUserId', forUserId)
    const queryString = search.toString()
    return request<{
      pendencias: MeterInspectionPendenciaRecord[]
      pendingCount: number
      documentados: MeterInspectionDocumentadoRecord[]
      byScheduleId: Record<string, MeterInspectionSummary>
    }>(`/api/meter-schedules/inspection-pendencias${queryString ? `?${queryString}` : ''}`)
  },
  listWpaAnalysisMeters: (
    forUserId?: string,
    status: boolean | 'analyzed' | 'blocked' = false,
  ) => {
    const search = new URLSearchParams()
    if (forUserId) search.set('forUserId', forUserId)
    if (status === true || status === 'analyzed') search.set('status', 'analyzed')
    if (status === 'blocked') search.set('status', 'blocked')
    const queryString = search.toString()
    return request<{ meters: MeterInspectionDocumentadoRecord[] }>(
      `/api/meter-schedules/wpa-analysis${queryString ? `?${queryString}` : ''}`,
    )
  },
  getDemmMetersBase: () =>
    request<{ meters: DemmMeterAnalysisRecord[]; total: number; scheduledCount: number }>(
      '/api/demm-documents/meters-base',
    ),
  getDemmDocumentAnalysis: (id: string) =>
    request<DemmAnalysisResponse>(`/api/demm-documents/${id}/analysis`),
  deleteDemmDocument: (id: string) =>
    request<{ ok: true; id: string; fileName: string }>(`/api/demm-documents/${id}`, {
      method: 'DELETE',
    }),
  receiveDemmDocumentBulk: (id: string) =>
    request<{
      ok: true
      documentId: string
      receivedCount: number
      received: string[]
      receivedAt: string
    }>(`/api/demm-documents/${id}/receive-bulk`, {
      method: 'POST',
    }),
  rejectDemmDocument: (id: string) =>
    request<{
      ok: true
      id: string
      rejectedAt: string
      rejectedByName: string
      blockedMeters: string[]
    }>(`/api/demm-documents/${id}/reject`, {
      method: 'POST',
    }),
  getDemmDocumentFileUrl: (id: string) => `/api/demm-documents/${id}/file`,
  listSupportTickets: (params?: { mine?: boolean }) => {
    const search = new URLSearchParams()
    if (params?.mine) search.set('mine', '1')
    const queryString = search.toString()
    return request<{ tickets: SupportTicketRecord[] }>(
      `/api/support-tickets${queryString ? `?${queryString}` : ''}`,
    )
  },
  createSupportTicket: (payload: {
    subject?: string
    message: string
    name?: string
    registration?: string
    whatsapp?: string
  }) =>
    request<{ ticket: SupportTicketRecord }>('/api/support-tickets', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  replySupportTicket: (id: string, payload: { response: string }) =>
    request<{ ticket: SupportTicketRecord }>(`/api/support-tickets/${id}/reply`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  resetSupportTicketPassword: (id: string) =>
    request<{ ticket: SupportTicketRecord; userName: string; registration: string }>(
      `/api/support-tickets/${id}/reset-password`,
      { method: 'POST' },
    ),
  listAnalisadorModelos: () =>
    request<{ modelos: AnalisadorModeloCatalogEntry[] }>('/api/analisadores-tensao/modelos'),
  listAnalisadoresTensao: () =>
    request<{ analisadores: AnalisadorTensaoRecord[] }>('/api/analisadores-tensao'),
  createAnalisadorTensao: (payload: {
    numeroSerie: string
    modelo: string
    primeiraCalibracao: boolean
    dataUltimaCalibracao?: string
    resultadoUltimaCalibracao?: 'Aprovado' | 'Reprovado'
  }) =>
    request<{ analisador: AnalisadorTensaoRecord }>('/api/analisadores-tensao', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  registrarEnsaioAnalisadores: (payload: {
    rows: Array<{
      analisadorId: string
      voltage: '127V' | '220V'
      testeNumero: number
      padraoFaseA: number
      padraoFaseB: number
      padraoFaseC: number
      equipamentoFaseA: number
      equipamentoFaseB: number
      equipamentoFaseC: number
    }>
  }) =>
    request<{ analisadores: AnalisadorTensaoRecord[] }>('/api/analisadores-tensao/ensaio', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getAnalisadorEnsaioMedicoes: (id: string) =>
    request<{ ensaioId: string | null; realizadoPor: string | null; medicoes: EnsaioMedicaoRecord[] }>(
      `/api/analisadores-tensao/${id}/medicoes`,
    ),
  fetchAnalisadorLaudo: async (id: string, ensaioId?: string | null) => {
    const search = ensaioId ? `?${new URLSearchParams({ ensaioId }).toString()}` : ''
    const response = await fetch(
      `/api/analisadores-tensao/${encodeURIComponent(id)}/laudo${search}`,
      {
        credentials: 'include',
      },
    )
    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as { error?: string }
      throw new ApiError(response.status, payload.error ?? 'Não foi possível gerar o certificado.')
    }
    const blob = await response.blob()
    const disposition = response.headers.get('Content-Disposition')
    const match = disposition?.match(/filename="([^"]+)"/)
    return {
      blob,
      filename: match?.[1] ?? 'Certificado_calibracao.pdf',
      identificacaoLaudo: response.headers.get('X-Identificacao-Laudo')?.trim() ?? '',
    }
  },
  downloadAnalisadorLaudo: async (id: string, ensaioId?: string | null) => {
    const { blob, filename } = await api.fetchAnalisadorLaudo(id, ensaioId)
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.rel = 'noopener'
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  },
  openAnalisadorEtiquetas: async (
    ensaios: Array<{ analisadorId: string; ensaioId: string }>,
  ) => {
    const response = await fetch('/api/analisadores-tensao/etiquetas', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ensaios }),
    })
    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as { error?: string }
      throw new ApiError(response.status, payload.error ?? 'Não foi possível gerar as etiquetas.')
    }
    const blob = await response.blob()
    const url = URL.createObjectURL(blob)
    const popup = window.open(url, '_blank', 'noopener')
    if (!popup) {
      const link = document.createElement('a')
      link.href = url
      link.download = 'Etiquetas_calibracao.pdf'
      link.rel = 'noopener'
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      return
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  },
  listEnsaiosRealizados: () =>
    request<{ ensaios: EnsaioSessaoRecord[] }>('/api/analisadores-tensao/ensaios'),
  decidirEnsaioAnalisador: (
    ensaioId: string,
    body: {
      analisadorId: string
      decision: 'Aprovado' | 'Reprovado'
      justification?: string
    },
  ) =>
    request<{
      ensaioId: string
      analisadorId: string
      approvalStatus: 'Aprovado' | 'Reprovado'
      approvalJustification: string
      decidedAt: string
      decidedByUserId: string | null
      decidedByName: string | null
    }>(`/api/analisadores-tensao/ensaios/${encodeURIComponent(ensaioId)}/decisao`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  downloadEnsaiosAnalisadoresExcel: async () => {
    const response = await fetch('/api/analisadores-tensao/ensaios/excel', {
      credentials: 'include',
    })
    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as { error?: string }
      throw new ApiError(
        response.status,
        payload.error ?? 'Não foi possível gerar o Excel dos ensaios.',
      )
    }
    const blob = await response.blob()
    const disposition = response.headers.get('Content-Disposition')
    const match = disposition?.match(/filename="([^"]+)"/)
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = match?.[1] ?? 'ensaios-analisadores-tensao.xlsx'
    link.rel = 'noopener'
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  },
  getEnsaioSessaoMedicoes: (ensaioId: string) =>
    request<{ ensaioId: string; medicoes: EnsaioSessaoMedicaoRecord[] }>(
      `/api/analisadores-tensao/ensaios/${ensaioId}`,
    ),
  updateEnsaioSessaoMedicoes: (
    ensaioId: string,
    medicoes: Array<{
      id: number
      padraoFaseA: string
      padraoFaseB: string
      padraoFaseC: string
      equipamentoFaseA: string
      equipamentoFaseB: string
      equipamentoFaseC: string
    }>,
  ) =>
    request<{ ensaioId: string; medicoes: EnsaioSessaoMedicaoRecord[] }>(
      `/api/analisadores-tensao/ensaios/${encodeURIComponent(ensaioId)}/medicoes`,
      { method: 'PUT', body: JSON.stringify({ medicoes }) },
    ),
  deleteEnsaioRealizado: (ensaioId: string, numeroSerie: string) => {
    const search = new URLSearchParams({ numeroSerie })
    return request<{ ok: true; ensaioId: string; numeroSerie: string }>(
      `/api/analisadores-tensao/ensaios/${encodeURIComponent(ensaioId)}?${search.toString()}`,
      { method: 'DELETE' },
    )
  },
  getAlinhamentoPadroes: () => request<AlinhamentoPadroesSnapshot>('/api/alinhamento-padroes'),
  saveAlinhamentoReferencia: (payload: Omit<AlinhamentoReferenciaRecord, 'id' | 'updatedAt'>) =>
    request<{ referencia: AlinhamentoReferenciaRecord }>('/api/alinhamento-padroes/referencia', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  createAlinhamentoEquipamento: (payload: { identificacao: string; codigo: string }) =>
    request<{ equipamento: AlinhamentoEquipamentoRecord }>('/api/alinhamento-padroes/equipamentos', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteAlinhamentoEquipamento: (id: string) =>
    request<{ ok: true; id: string }>(`/api/alinhamento-padroes/equipamentos/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  saveAlinhamentoMedicoes: (payload: {
    ano: number
    mes: number
    itens: Array<{
      equipamentoId: string
      emManutencao: boolean
      posicoes: Array<{ posicao: number; nominal: string; indutiva: string; pequena: string }>
    }>
  }) =>
    request<AlinhamentoPadroesSnapshot>('/api/alinhamento-padroes/medicoes', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  listGcEnsaios: () => request<{ ensaios: GcEnsaioRecord[] }>('/api/grandes-clientes/ensaios'),
  getGcEnsaio: (id: string) =>
    request<{
      ensaio: Omit<GcEnsaioRecord, 'meterCount'>
      medidores: GcEnsaioMeter[]
    }>(`/api/grandes-clientes/ensaios/${encodeURIComponent(id)}`),
  importGcEnsaio: (payload: {
    assayFileName: string
    assayBase64: string
    sealsFileName?: string
    sealsBase64?: string
  }) =>
    request<{ id: string; title: string; meterCount: number; sealCount: number }>(
      '/api/grandes-clientes/ensaios',
      { method: 'POST', body: JSON.stringify(payload), timeoutMs: 120_000 },
    ),
  importGcLacres: (payload: { fileName: string; fileBase64: string }) =>
    request<{ sealCount: number }>('/api/grandes-clientes/lacres', {
      method: 'POST',
      body: JSON.stringify(payload),
      timeoutMs: 120_000,
    }),
  saveGcFoto: (
    ensaioId: string,
    meterId: string,
    payload: { kind: 'medidor' | 'tampa' | 'extra'; fileName: string; dataUrl: string },
  ) =>
    request<{ ok: true; kind: string; label: string }>(
      `/api/grandes-clientes/ensaios/${encodeURIComponent(ensaioId)}/medidores/${encodeURIComponent(meterId)}/fotos`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  getGcLaudo: (ensaioId: string, meterId: string) =>
    request<{ laudo: GcLaudo }>(
      `/api/grandes-clientes/ensaios/${encodeURIComponent(ensaioId)}/medidores/${encodeURIComponent(meterId)}/laudo`,
    ),
  listGcDestinacoes: (q?: string) => {
    const search = q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''
    return request<{ destinacoes: GcDestinacaoRecord[] }>(`/api/grandes-clientes/destinacoes${search}`)
  },
  getGcDestinacao: (id: string) =>
    request<{ destinacao: GcDestinacaoRecord }>(
      `/api/grandes-clientes/destinacoes/${encodeURIComponent(id)}`,
    ),
  importGcDestinacoes: (payload: { fileName: string; fileBase64: string }) =>
    request<{ count: number }>('/api/grandes-clientes/destinacoes', {
      method: 'POST',
      body: JSON.stringify(payload),
      timeoutMs: 120_000,
    }),
  signGcTermo: (id: string, payload: { signatureData: string; signerName: string }) =>
    request<{ ok: true; withdrawalStatus: GcWithdrawalStatus }>(
      `/api/grandes-clientes/destinacoes/${encodeURIComponent(id)}/termo`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  releaseGcRetirada: (id: string) =>
    request<{ ok: true; withdrawalStatus: GcWithdrawalStatus }>(
      `/api/grandes-clientes/destinacoes/${encodeURIComponent(id)}/liberar`,
      { method: 'POST', body: JSON.stringify({}) },
    ),
  listarEscalaFaturamento: (ano: number) =>
    request<{ ano: number; meses: EscalaFaturamentoMes[]; email: EscalaEmailStatus }>(
      `/api/faturamento-cativos/escala?ano=${ano}`,
    ),
  importarEscalaFaturamento: (payload: { fileName: string; fileBase64: string }) =>
    request<{ meses: number; anos: number[] }>('/api/faturamento-cativos/escala/importar', {
      method: 'POST',
      body: JSON.stringify(payload),
      timeoutMs: 120_000,
    }),
  consultarEmailEscala: () =>
    request<{ importados: number; status: EscalaEmailStatus }>(
      '/api/faturamento-cativos/escala/consultar-email',
      { method: 'POST', body: JSON.stringify({}), timeoutMs: 120_000 },
    ),
}

export { ApiError }
