import type { Request, Response } from 'express'
import { query } from '../db.js'
import { writeAuditLog } from '../audit.js'
import { NORMALIZED_METER_SQL } from '../demm-meter-analysis.js'
import { ENTRADA_TRAIL_STEP } from '../lab-trail-status.js'
import {
  classifyInspectionDocument,
  countInspectionPdfPages,
  extractObservationsFromInspectionPdf,
  isLegalObservationNoise,
  extractInspectionPdfText,
  extractInspectionHighlightsFromPdf,
  looksLikeReciboClient,
  parseExtractedScheduleLabel,
  parseInspectionText,
  type InspectionDocumentType,
} from '../inspection-document-parser.js'
import { formatAvailableSlot } from '../schedule-slots.js'
import {
  formatDeliveryDeadlineLabel,
  lastFridayBeforeAssay,
} from '../delivery-deadline.js'
import {
  formatScheduleNumericField,
  normalizeScheduleMeter,
  validateScheduleNumericField,
} from '../numeric-field-validation.js'
import {
  isPontoFocalProfileUser,
  pontoFocalScopeUserId,
  resolvePontoFocalCsdNames,
} from '../ponto-focal-csds.js'
import { ensureFillingDeviationsFromSchedules } from '../filling-deviations.js'

const MAX_FILE_BYTES = 10 * 1024 * 1024

type InspectionDocumentRow = {
  id: string
  meter_schedule_id: string
  doc_type: InspectionDocumentType
  file_name: string
  file_data: Buffer
  extracted_meter: string | null
  extracted_meter_retirado: string | null
  extracted_lacre: string | null
  extracted_cover_seal: string | null
  extracted_cover_seal_2: string | null
  extracted_reading: string | null
  extracted_scheduled_at: string | null
  extracted_installation: string | null
  extracted_toi: string | null
  extracted_note: string | null
  extracted_client?: string | null
  extracted_observations?: string | null
  extracted_fields_manual?: boolean
  document_manual?: boolean
  blocked: boolean
  block_reason: string | null
  created_at: Date
  created_by_user_id: string | null
  created_by_registration: string | null
  created_by_name?: string | null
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

function decodeFileBase64(fileBase64: string): Buffer | null {
  const normalized = fileBase64.includes(',') ? fileBase64.split(',')[1] : fileBase64
  try {
    const buffer = Buffer.from(normalized, 'base64')
    if (!buffer.length || buffer.length > MAX_FILE_BYTES) return null
    return buffer
  } catch {
    return null
  }
}

function isAllRepeatedDigits(value: string): boolean {
  return /^(\d)\1+$/.test(value)
}

function isSequentialDigits(value: string): boolean {
  if (!/^\d+$/.test(value) || value.length < 4) return false
  let ascending = true
  let descending = true
  for (let i = 1; i < value.length; i += 1) {
    const diff = Number(value[i]) - Number(value[i - 1])
    if (diff !== 1) ascending = false
    if (diff !== -1) descending = false
  }
  return ascending || descending
}

type InspectionEvaluation = { blocked: boolean; reason: string | null }

function normalizeMeter(value: string | null | undefined): string | null {
  const normalized = normalizeScheduleMeter(value)
  return normalized || null
}

function significantNumericId(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/\D/g, '')
    .replace(/^0+/, '')
}

function sameNumericId(left: string | null | undefined, right: string | null | undefined) {
  const leftDigits = significantNumericId(left)
  const rightDigits = significantNumericId(right)
  return Boolean(leftDigits && rightDigits && leftDigits === rightDigits)
}

function normalizeNumericEntryField(
  value: string | null | undefined,
  field: 'instalacao' | 'toi' | 'nota',
): string | null {
  const digits = String(value ?? '').replace(/\D/g, '')
  if (!digits) return null
  if (field === 'nota') {
    return significantNumericId(digits) || null
  }
  const normalized = formatScheduleNumericField(digits, field)
  return normalized || null
}

function isPlausibleScheduleNote(digits: string) {
  return digits.startsWith('40') && digits.length >= 10 && digits.length <= 12
}

function looksLikeCpfDigits(digits: string) {
  if (digits.length !== 11 || /^(\d)\1+$/.test(digits)) return false
  const check = (slice: string, initialWeight: number) => {
    const sum = slice.split('').reduce((total, digit, index) => {
      return total + Number(digit) * (initialWeight - index)
    }, 0)
    const rest = (sum * 10) % 11
    return rest === 10 ? 0 : rest
  }
  return (
    check(digits.slice(0, 9), 10) === Number(digits[9]) &&
    check(digits.slice(0, 10), 11) === Number(digits[10])
  )
}

const SCHEDULE_NOTE_MIN_DIGITS = 10
const SCHEDULE_NOTE_CANONICAL_DIGITS = 11

function canonicalScheduleNote(value: string | null | undefined): string | null {
  const digits = significantNumericId(value)
  if (!digits) return null
  if (digits.length <= SCHEDULE_NOTE_CANONICAL_DIGITS) return digits
  const fromStart = digits.slice(0, SCHEDULE_NOTE_CANONICAL_DIGITS)
  const fromEnd = digits.slice(-SCHEDULE_NOTE_CANONICAL_DIGITS)
  if (fromStart.startsWith('4')) return fromStart
  if (fromEnd.startsWith('4')) return fromEnd
  return fromEnd
}

function compareScheduleNotes(
  extracted: string | null | undefined,
  registered: string | null | undefined,
): boolean | null {
  const documentValue = significantNumericId(extracted)
  const registeredValue = significantNumericId(registered)
  if (!documentValue || !registeredValue) return null
  if (documentValue === registeredValue) return true
  if (
    looksLikeCpfDigits(documentValue) &&
    isPlausibleScheduleNote(registeredValue) &&
    documentValue !== registeredValue
  ) {
    return null
  }

  const documentCanonical = canonicalScheduleNote(extracted)
  const registeredCanonical = canonicalScheduleNote(registered)
  if (documentCanonical && registeredCanonical && documentCanonical === registeredCanonical) {
    return true
  }

  const [longer, shorter] =
    documentValue.length >= registeredValue.length
      ? [documentValue, registeredValue]
      : [registeredValue, documentValue]
  if (
    shorter.length >= SCHEDULE_NOTE_MIN_DIGITS &&
    longer.length - shorter.length <= 2 &&
    (longer.startsWith(shorter) || longer.endsWith(shorter))
  ) {
    return true
  }

  if (isPlausibleScheduleNote(documentValue) !== isPlausibleScheduleNote(registeredValue)) {
    return null
  }
  return false
}

function pickExtractedNote(
  rows: Array<{ doc_type: InspectionDocumentType; extracted_note?: string | null }>,
  registeredNote: string | null | undefined,
): string | null {
  const withNote = rows.filter((row) => row.extracted_note?.trim())
  const matching = withNote.find(
    (row) => compareScheduleNotes(row.extracted_note, registeredNote) === true,
  )
  if (matching?.extracted_note?.trim()) return matching.extracted_note

  const sapNotes = withNote.filter((row) =>
    isPlausibleScheduleNote(significantNumericId(row.extracted_note)),
  )
  const pool = sapNotes.length ? sapNotes : []
  const byType = (docType: InspectionDocumentType) =>
    pool.find((row) => row.doc_type === docType)?.extracted_note?.trim() || null
  return byType('comunicado') || byType('ambos') || byType('toi') || pool[0]?.extracted_note || null
}

function compareNumericEntryField(
  extracted: string | null | undefined,
  registered: string | null | undefined,
  field: 'instalacao' | 'toi' | 'nota',
): boolean | null {
  if (field === 'nota') {
    return compareScheduleNotes(extracted, registered)
  }
  const documentValue = normalizeNumericEntryField(extracted, field)
  const registeredValue = normalizeNumericEntryField(registered, field)
  if (!documentValue || !registeredValue) return null
  return documentValue === registeredValue
}

function normalizeSeal(value: string | null | undefined): string | null {
  const trimmed = value?.trim()
  if (!trimmed) return null
  if (/^\d+$/.test(trimmed)) {
    return trimmed.replace(/^0+/, '') || '0'
  }
  return trimmed.toUpperCase()
}

function compareMeter(extracted: string | null, registered: string | null): boolean | null {
  const documentValue = normalizeMeter(extracted)
  const registeredValue = normalizeMeter(registered)
  if (!documentValue || !registeredValue) return null
  return documentValue === registeredValue
}

function compareSeal(extracted: string | null, registered: string | null): boolean | null {
  const documentValue = normalizeSeal(extracted)
  const registeredValue = normalizeSeal(registered)
  if (!documentValue || !registeredValue) return null
  return documentValue === registeredValue
}

function normalizeReading(value: string | null | undefined): string | null {
  const digits = String(value ?? '').replace(/\D/g, '')
  if (!digits) return null
  return digits.replace(/^0+/, '') || '0'
}

function compareReading(extracted: string | null, registered: string | null): boolean | null {
  const documentValue = normalizeReading(extracted)
  const registeredValue = normalizeReading(registered)
  if (!documentValue || !registeredValue) return null
  return documentValue === registeredValue
}

function normalizeEntryValue(value: string | null | undefined): string | null {
  const trimmed = value?.trim()
  if (!trimmed) return null
  const digits = trimmed.replace(/\D/g, '')
  if (digits.length >= 4) return digits
  return trimmed.toLowerCase()
}

function compareEntryField(
  extracted: string | null | undefined,
  registered: string | null | undefined,
): boolean | null {
  const documentValue = normalizeEntryValue(extracted)
  const registeredValue = normalizeEntryValue(registered)
  if (!documentValue || !registeredValue) return null
  return documentValue === registeredValue
}

function normalizeScheduleDateValue(value: string | null | undefined): string | null {
  const match = String(value ?? '').match(
    /(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\D+(\d{1,2}):(\d{2}))?/,
  )
  if (!match) return null
  const day = match[1].padStart(2, '0')
  const month = match[2].padStart(2, '0')
  const year = match[3]
  const hour = match[4]
  const minute = match[5]
  if (hour == null || minute == null) return `${year}-${month}-${day}`
  return `${year}-${month}-${day}T${hour.padStart(2, '0')}:${minute}`
}

function compareScheduleDates(
  extracted: string | null | undefined,
  registered: string | null | undefined,
): boolean | null {
  const documentValue = normalizeScheduleDateValue(extracted)
  const registeredValue = normalizeScheduleDateValue(registered)
  if (!documentValue || !registeredValue) return null
  if (documentValue.includes('T') && registeredValue.includes('T')) {
    return documentValue === registeredValue
  }
  return documentValue.slice(0, 10) === registeredValue.slice(0, 10)
}

function buildEntryFieldMatch(
  registered: string | null | undefined,
  document: string | null | undefined,
  numericField?: 'instalacao' | 'toi' | 'nota',
): EntryFieldMatch {
  const registeredValue = registered?.trim() || null
  const documentValue = document?.trim() || null
  return {
    registered: registeredValue,
    document: documentValue,
    matches: numericField
      ? compareNumericEntryField(documentValue, registeredValue, numericField)
      : compareEntryField(documentValue, registeredValue),
  }
}

function pickToiExtractionRow(
  rows: Array<
    Pick<
      InspectionDocumentRow,
      | 'doc_type'
      | 'extracted_cover_seal'
      | 'extracted_reading'
      | 'extracted_installation'
      | 'extracted_toi'
      | 'extracted_note'
    > &
      Partial<
        Pick<
          InspectionDocumentRow,
          'extracted_meter' | 'extracted_meter_retirado' | 'extracted_lacre'
        >
      >
  >,
) {
  return (
    rows.find((row) => effectiveInspectionDocType(row) === 'ambos') ??
    rows.find((row) => effectiveInspectionDocType(row) === 'toi') ??
    null
  )
}

function pickExtractedScheduledAt(
  rows: Array<{
    doc_type: InspectionDocumentType
    extracted_scheduled_at?: string | null
  }>,
): string | null {
  const preferred =
    rows.find((row) => row.doc_type === 'ambos') ??
    rows.find((row) => row.doc_type === 'comunicado') ??
    rows.find((row) => row.doc_type === 'toi')
  const fromPreferred = preferred?.extracted_scheduled_at?.trim()
  if (fromPreferred) return fromPreferred
  return (
    rows.find((row) => row.extracted_scheduled_at?.trim())?.extracted_scheduled_at?.trim() ?? null
  )
}

function pickExtractedClient(
  rows: Array<{ doc_type: InspectionDocumentType; extracted_client?: string | null }>,
): string | null {
  const preferredOrder: InspectionDocumentType[] = ['ambos', 'toi', 'comunicado']
  for (const docType of preferredOrder) {
    const value = rows.find((row) => row.doc_type === docType)?.extracted_client?.trim()
    if (value && !looksLikeReciboClient(value)) return value
  }
  return (
    rows.find((row) => {
      const value = row.extracted_client?.trim()
      return Boolean(value && !looksLikeReciboClient(value))
    })?.extracted_client?.trim() ?? null
  )
}

function pickExtractedLacre(
  rows: Array<{ doc_type: InspectionDocumentType; extracted_lacre?: string | null }>,
): string | null {
  const preferred =
    rows.find((row) => row.doc_type === 'ambos') ??
    rows.find((row) => row.doc_type === 'comunicado') ??
    rows.find((row) => row.doc_type === 'toi')
  const fromPreferred = preferred?.extracted_lacre?.trim()
  if (fromPreferred) return fromPreferred
  return rows.find((row) => row.extracted_lacre?.trim())?.extracted_lacre?.trim() ?? null
}

function isNumericMeterReading(value: string | null | undefined): boolean {
  const digits = String(value ?? '').replace(/\D/g, '')
  return digits.length >= 3 && digits.length <= 8
}

function pickExtractedReading(
  rows: Array<{ doc_type: InspectionDocumentType; extracted_reading?: string | null }>,
): string | null {
  const preferredOrder: InspectionDocumentType[] = ['ambos', 'toi', 'comunicado']
  for (const docType of preferredOrder) {
    const value = rows.find((row) => row.doc_type === docType)?.extracted_reading?.trim()
    if (value && isNumericMeterReading(value)) return value
  }
  return null
}

export const WRONG_INSPECTION_DOCUMENT_KIND = 'wrong_inspection_document'
export const WRONG_INSPECTION_DOCUMENT_DESCRIPTION = 'Documento inserido errado'
export const WRONG_INSPECTION_DOCUMENT_REASON =
  'Documento inserido errado. Nenhuma informação bate com o cadastro.'
const IMPORTED_WRONG_DOCUMENT_KIND = 'imported_wrong_document'
const IMPORTED_WRONG_DOCUMENT_DESCRIPTION = 'Importado documento errado'

export type InspectionSummary = {
  hasToi: boolean
  hasComunicado: boolean
  anyBlocked: boolean
  blockReasons: string | null
  wrongDocument: boolean
  analysisBlocked: boolean
}

type ScheduleForInspectionAggregate = {
  meter: string
  envelope_seal: string | null
  cover_seal: string | null
  meter_reading: string | null
  installation: string
  toi: string
  note: string
  source: string
  inspection_schedule_lacre?: string | null
  inspection_wpa_meter?: string | null
  inspection_wpa_lacre?: string | null
  inspection_wpa_cover_seal?: string | null
  inspection_wpa_cover_seal_2?: string | null
  inspection_wpa_reading?: string | null
  inspection_analysis_block_reason?: string | null
}

type DocumentForInspectionAggregate = Pick<
  InspectionDocumentRow,
  | 'doc_type'
  | 'extracted_meter'
  | 'extracted_meter_retirado'
  | 'extracted_lacre'
  | 'extracted_cover_seal'
  | 'extracted_reading'
  | 'extracted_installation'
  | 'extracted_toi'
  | 'extracted_note'
>

function effectiveInspectionDocType(
  doc: Pick<DocumentForInspectionAggregate, 'doc_type'> &
    Partial<
      Pick<
        DocumentForInspectionAggregate,
        | 'extracted_meter'
        | 'extracted_meter_retirado'
        | 'extracted_lacre'
        | 'extracted_cover_seal'
      >
    >,
): InspectionDocumentType {
  if (doc.doc_type !== 'ambos') return doc.doc_type
  const hasToiFields = Boolean(
    doc.extracted_lacre?.trim() ||
      doc.extracted_meter?.trim() ||
      doc.extracted_cover_seal?.trim(),
  )
  const hasCsmFields = Boolean(doc.extracted_meter_retirado?.trim())
  if (!hasToiFields && hasCsmFields) return 'comunicado'
  return 'ambos'
}

export function aggregateInspectionForSchedule(
  schedule: ScheduleForInspectionAggregate,
  documents: DocumentForInspectionAggregate[],
): InspectionSummary {
  const types = new Set(documents.map((doc) => effectiveInspectionDocType(doc)))
  const hasToi = types.has('toi') || types.has('ambos')
  const hasComunicado = types.has('comunicado') || types.has('ambos')
  const reasons: string[] = []
  const waivers = notApplicableWaivers(schedule)

  for (const doc of documents) {
    const docType = effectiveInspectionDocType(doc)
    if (docType !== 'toi' && docType !== 'ambos') continue
    const evaluation = evaluateInspectionDocument(
      doc.extracted_lacre,
      doc.extracted_meter,
      schedule.meter,
      waivers.skipLacre
        ? 'nao_aplicavel'
        : expectedEnvelopeSealForEvaluation(
            schedule.envelope_seal,
            schedule.inspection_schedule_lacre,
          ),
      doc.extracted_meter_retirado,
      { skipMeter: waivers.skipMeter },
    )
    if (evaluation.blocked && evaluation.reason) {
      if (!isIgnorableRegisteredDivergence(evaluation.reason, waivers)) {
        reasons.push(evaluation.reason)
      }
    }
  }

  for (const doc of documents) {
    if (effectiveInspectionDocType(doc) !== 'comunicado') continue
    if (waivers.skipMeter) continue
    const evaluation = evaluateComunicadoDocument(
      doc.extracted_meter_retirado,
      schedule.meter,
    )
    if (evaluation.blocked && evaluation.reason) {
      reasons.push(evaluation.reason)
    }
  }

  const extraction = pickToiExtractionRow(documents)
  const extractedNote = pickExtractedNote(documents, schedule.note)
  let toiMismatch = false
  let noteMismatch = false
  if (extraction || extractedNote) {
    const comparisons = buildScheduleEntryComparisons(
      {
        source: schedule.source,
        scheduled_at: new Date(),
        installation: schedule.installation,
        toi: schedule.toi,
        note: schedule.note,
        csd: '',
        partner_name: '',
        partner_registration: '',
        toi_collaborator1_name: '',
        toi_collaborator1_registration: '',
        toi_collaborator2_name: '',
        toi_collaborator2_registration: '',
        client_present: '',
        scheduling_notes: '',
      },
      extraction
        ? { ...extraction, extracted_note: extractedNote }
        : {
            extracted_installation: null,
            extracted_toi: null,
            extracted_note: extractedNote,
          },
      pickExtractedScheduledAt(documents),
    )
    toiMismatch = comparisons.toi.matches === false
    noteMismatch = comparisons.note.matches === false
    const fieldLabels: Array<[string, EntryFieldMatch]> = [
      ['Instalação', comparisons.installation],
      ['TOI', comparisons.toi],
      ['Nota', comparisons.note],
    ]
    for (const [label, field] of fieldLabels) {
      if (field.matches === false) {
        reasons.push(`${label} no documento diverge do cadastrado.`)
      }
    }

    if (
      extraction &&
      schedule.cover_seal?.trim() &&
      !waivers.skipCover &&
      compareSeal(extraction.extracted_cover_seal, schedule.cover_seal) === false
    ) {
      reasons.push('Lacre da tampa no documento diverge do cadastrado.')
    }
    if (
      extraction &&
      schedule.meter_reading?.trim() &&
      !waivers.skipReading &&
      compareReading(extraction.extracted_reading, schedule.meter_reading) === false
    ) {
      reasons.push('Leitura no documento diverge do cadastrada.')
    }
  }

  const activeReasons = reasons.filter(
    (reason) => !meterDivergenceWaivedByConference(reason, schedule.inspection_wpa_meter),
  )
  const meterMismatch = activeReasons.some((reason) =>
    /diverge do medidor (encontrado|retirado)/i.test(reason),
  )
  const wrongDocument = meterMismatch && toiMismatch && noteMismatch
  const uniqueReasons = wrongDocument
    ? [WRONG_INSPECTION_DOCUMENT_REASON]
    : [...new Set(activeReasons)]
  return {
    hasToi,
    hasComunicado,
    anyBlocked: uniqueReasons.length > 0,
    blockReasons: uniqueReasons.length ? uniqueReasons.join(' | ') : null,
    wrongDocument,
    analysisBlocked: false,
  }
}

export async function loadInspectionSummariesByNorm(
  normalizedMeters: string[],
): Promise<Map<string, InspectionSummary>> {
  const summariesByNorm = new Map<string, InspectionSummary>()
  if (!normalizedMeters.length) {
    return summariesByNorm
  }

  const rows = await query<{
    norm: string
    id: string
    meter: string
    envelope_seal: string | null
    cover_seal: string | null
    meter_reading: string | null
    installation: string
    toi: string
    note: string
    source: string
    inspection_schedule_lacre: string | null
    inspection_wpa_meter: string | null
    inspection_wpa_lacre: string | null
    inspection_wpa_cover_seal: string | null
    inspection_wpa_cover_seal_2: string | null
    inspection_wpa_reading: string | null
    inspection_analysis_block_reason: string | null
    created_at: Date
    doc_type: InspectionDocumentType | null
    extracted_meter: string | null
    extracted_meter_retirado: string | null
    extracted_lacre: string | null
    extracted_cover_seal: string | null
    extracted_reading: string | null
    extracted_installation: string | null
    extracted_toi: string | null
    extracted_note: string | null
  }>(
    `SELECT ms_norm.norm,
            ms.id,
            ms.meter,
            ms.envelope_seal,
            ms.cover_seal,
            ms.meter_reading,
            ms.installation,
            ms.toi,
            ms.note,
            ms.source,
            ms.inspection_schedule_lacre,
            ms.inspection_wpa_meter,
            ms.inspection_wpa_lacre,
            ms.inspection_wpa_cover_seal,
            ms.inspection_wpa_cover_seal_2,
            ms.inspection_wpa_reading,
            ms.inspection_analysis_block_reason,
            ms.created_at,
            d.doc_type,
            d.extracted_meter,
            d.extracted_meter_retirado,
            d.extracted_lacre,
            d.extracted_cover_seal,
            d.extracted_reading,
            d.extracted_installation,
            d.extracted_toi,
            d.extracted_note
     FROM meter_schedules ms
     JOIN (
       SELECT id, ${NORMALIZED_METER_SQL} AS norm
       FROM meter_schedules
     ) ms_norm ON ms_norm.id = ms.id
     LEFT JOIN meter_inspection_documents d ON d.meter_schedule_id = ms.id
     WHERE ms.trail_step = $2
       AND ms.delay_dismissed_at IS NULL
       AND ms_norm.norm = ANY($1::text[])`,
    [normalizedMeters, ENTRADA_TRAIL_STEP],
  )

  type NormGroup = {
    schedule: ScheduleForInspectionAggregate
    documents: DocumentForInspectionAggregate[]
  }
  const groups = new Map<string, NormGroup>()

  for (const row of rows.rows) {
    let group = groups.get(row.norm)
    if (!group) {
      group = {
        schedule: {
          meter: row.meter,
          envelope_seal: row.envelope_seal,
          cover_seal: row.cover_seal,
          meter_reading: row.meter_reading,
          installation: row.installation,
          toi: row.toi,
          note: row.note,
          source: row.source,
          inspection_schedule_lacre: row.inspection_schedule_lacre,
          inspection_wpa_meter: row.inspection_wpa_meter,
          inspection_wpa_lacre: row.inspection_wpa_lacre,
          inspection_wpa_cover_seal: row.inspection_wpa_cover_seal,
          inspection_wpa_cover_seal_2: row.inspection_wpa_cover_seal_2,
          inspection_wpa_reading: row.inspection_wpa_reading,
          inspection_analysis_block_reason: row.inspection_analysis_block_reason,
        },
        documents: [],
      }
      groups.set(row.norm, group)
    }

    if (row.doc_type) {
      group.documents.push({
        doc_type: row.doc_type,
        extracted_meter: row.extracted_meter,
        extracted_meter_retirado: row.extracted_meter_retirado,
        extracted_lacre: row.extracted_lacre,
        extracted_cover_seal: row.extracted_cover_seal,
        extracted_reading: row.extracted_reading,
        extracted_installation: row.extracted_installation,
        extracted_toi: row.extracted_toi,
        extracted_note: row.extracted_note,
      })
    }
  }

  for (const [norm, group] of groups) {
    summariesByNorm.set(
      norm,
      withAnalysisBlock(
        aggregateInspectionForSchedule(group.schedule, group.documents),
        group.schedule.inspection_analysis_block_reason,
      ),
    )
  }

  return summariesByNorm
}

function formatPersonLabel(name: string, registration: string) {
  const normalizedName = name?.trim()
  const normalizedRegistration = registration?.trim()
  if (!normalizedName && !normalizedRegistration) return null
  if (normalizedName && normalizedRegistration) {
    return `${normalizedName} (${normalizedRegistration})`
  }
  return normalizedName || normalizedRegistration || null
}

function buildScheduleEntryComparisons(
  schedule: {
    source: string
    scheduled_at: Date
    installation: string
    toi: string
    note: string
    csd: string
    partner_name: string
    partner_registration: string
    toi_collaborator1_name: string
    toi_collaborator1_registration: string
    toi_collaborator2_name: string
    toi_collaborator2_registration: string
    client_present: string
    scheduling_notes: string
  },
  extraction: Pick<
    InspectionDocumentRow,
    'extracted_installation' | 'extracted_toi' | 'extracted_note'
  > | null,
  extractedScheduledAt: string | null = null,
): ScheduleEntryComparisons {
  const partnerRegistered = formatPersonLabel(
    schedule.partner_name,
    schedule.partner_registration,
  )
  const collaborator1Registered = formatPersonLabel(
    schedule.toi_collaborator1_name,
    schedule.toi_collaborator1_registration,
  )
  const collaborator2Registered = formatPersonLabel(
    schedule.toi_collaborator2_name,
    schedule.toi_collaborator2_registration,
  )
  const excludeCollaboratorChecks = schedule.source === 'bulk_import'
  const clientPresent =
    schedule.client_present === 'sim'
      ? 'Sim'
      : schedule.client_present === 'nao'
        ? 'Não'
        : null
  const deliveryDeadlineLabel = formatDeliveryDeadlineLabel(
    lastFridayBeforeAssay(schedule.scheduled_at),
  )

  return {
    scheduleDate: {
      registered: formatAvailableSlot(schedule.scheduled_at),
      document: extractedScheduledAt?.trim() || null,
      matches: compareScheduleDates(extractedScheduledAt, formatAvailableSlot(schedule.scheduled_at)),
    },
    installation: buildEntryFieldMatch(schedule.installation, null),
    toi: buildEntryFieldMatch(schedule.toi, extraction?.extracted_toi ?? null, 'toi'),
    note: buildEntryFieldMatch(schedule.note, extraction?.extracted_note ?? null, 'nota'),
    csd: buildEntryFieldMatch(schedule.csd, null),
    partner: buildEntryFieldMatch(partnerRegistered, null),
    collaborator1: buildEntryFieldMatch(collaborator1Registered, null),
    collaborator2: buildEntryFieldMatch(collaborator2Registered, null),
    clientPresent: buildEntryFieldMatch(clientPresent, null),
    deliveryDeadline: buildEntryFieldMatch(deliveryDeadlineLabel, null),
    schedulingNotes: buildEntryFieldMatch(schedule.scheduling_notes, null),
    scheduleSource: schedule.source,
    excludeCollaboratorChecks,
  }
}

function evaluateComunicadoDocument(
  meterRetirado: string | null,
  expectedMeter: string,
): InspectionEvaluation {
  if (!meterRetirado) {
    return {
      blocked: true,
      reason: 'Número do medidor retirado não informado no comunicado.',
    }
  }
  if (!meterDocumentMatchesSchedule(meterRetirado, null, expectedMeter)) {
    return {
      blocked: true,
      reason: `Medidor retirado no documento (${meterRetirado}) diverge do medidor agendado (${expectedMeter}).`,
    }
  }
  return { blocked: false, reason: null }
}

function meterDocumentMatchesSchedule(
  extractedMeter: string | null,
  extractedMeterRetirado: string | null,
  expectedMeter: string,
) {
  const expected = normalizeMeter(expectedMeter)
  if (!expected) return false
  return [extractedMeter, extractedMeterRetirado]
    .map((value) => normalizeMeter(value))
    .filter(Boolean)
    .some((value) => value === expected)
}

const WPA_CONFERENCE_VALUES = new Set([
  'compativel',
  'nao_compativel',
  'nao_aplicavel',
  'nao_visivel',
  'sem_registro_fotografico',
  'nao_abriu_wpa',
])

function isWpaConferenceValue(value: string | null | undefined) {
  const trimmed = value?.trim()
  return Boolean(trimmed && WPA_CONFERENCE_VALUES.has(trimmed))
}

function isWpaNotApplicable(value: string | null | undefined) {
  return value?.trim() === 'nao_aplicavel'
}

function notApplicableWaivers(row: {
  inspection_wpa_meter?: string | null
  inspection_wpa_lacre?: string | null
  inspection_wpa_cover_seal?: string | null
  inspection_wpa_cover_seal_2?: string | null
  inspection_wpa_reading?: string | null
  inspection_schedule_lacre?: string | null
}) {
  return {
    skipLacre:
      isWpaNotApplicable(row.inspection_wpa_lacre) ||
      isWpaNotApplicable(row.inspection_schedule_lacre),
    skipCover:
      isWpaNotApplicable(row.inspection_wpa_cover_seal) ||
      isWpaNotApplicable(row.inspection_wpa_cover_seal_2),
    skipMeter: isWpaNotApplicable(row.inspection_wpa_meter),
    skipReading: isWpaNotApplicable(row.inspection_wpa_reading),
  }
}

function expectedEnvelopeSealForEvaluation(
  envelopeSeal: string | null | undefined,
  scheduleLacre: string | null | undefined,
) {
  const conference = scheduleLacre?.trim()
  if (conference) return conference
  return envelopeSeal?.trim() || null
}

function isWpaConferenceAccepted(value: string | null | undefined) {
  const trimmed = value?.trim()
  return (
    trimmed === 'compativel' ||
    trimmed === 'nao_aplicavel' ||
    trimmed === 'nao_visivel' ||
    trimmed === 'sem_registro_fotografico' ||
    trimmed === 'nao_abriu_wpa'
  )
}

function meterDivergenceWaivedByConference(
  reason: string,
  wpaMeter: string | null | undefined,
) {
  return (
    /diverge do medidor (encontrado|retirado|agendado)/i.test(reason) &&
    isWpaConferenceAccepted(wpaMeter)
  )
}

function isIgnorableRegisteredDivergence(
  reason: string,
  options: { skipLacre: boolean; skipCover: boolean; skipMeter: boolean; skipReading: boolean },
) {
  if (options.skipLacre && /lacre do invólucro/i.test(reason)) return true
  if (options.skipLacre && /lacre com (dígitos repetidos|numeração sequencial)/i.test(reason)) {
    return true
  }
  if (options.skipCover && /lacre da tampa/i.test(reason)) return true
  if (options.skipMeter && /medidor (encontrado|retirado)/i.test(reason)) return true
  if (options.skipReading && /leitura/i.test(reason)) return true
  return false
}

function sealDivergenceResolved(
  reason: string,
  documentLacre: string | null | undefined,
  scheduleLacre: string | null | undefined,
) {
  if (!/diverge do lacre cadastrado/i.test(reason)) return false
  if (isWpaNotApplicable(scheduleLacre)) return true
  const documentSeal = normalizeSeal(documentLacre)
  const scheduledSeal = normalizeSeal(scheduleLacre)
  return Boolean(documentSeal && scheduledSeal && documentSeal === scheduledSeal)
}

function withAnalysisBlock(
  summary: InspectionSummary,
  analysisBlockReason: string | null | undefined,
): InspectionSummary {
  const reason = analysisBlockReason?.trim()
  if (!reason) return { ...summary, analysisBlocked: false }
  const extra = `Análise bloqueada: ${reason}`
  return {
    ...summary,
    anyBlocked: true,
    analysisBlocked: true,
    blockReasons: summary.blockReasons ? `${summary.blockReasons} | ${extra}` : extra,
  }
}

function evaluateInspectionDocument(
  lacre: string | null,
  meterEncontrado: string | null,
  expectedMeter: string,
  expectedLacre: string | null = null,
  meterRetirado: string | null = null,
  options: { skipMeter?: boolean } = {},
): InspectionEvaluation {
  const waiveLacre = isWpaNotApplicable(expectedLacre)
  if (!waiveLacre) {
    if (!lacre) {
      return { blocked: true, reason: 'Lacre do invólucro não informado no documento.' }
    }
    if (isAllRepeatedDigits(lacre)) {
      return { blocked: true, reason: `Lacre com dígitos repetidos (${lacre}).` }
    }
    if (isSequentialDigits(lacre)) {
      return { blocked: true, reason: `Lacre com numeração sequencial (${lacre}).` }
    }
  }
  if (!options.skipMeter) {
    if (!meterEncontrado && !meterRetirado?.trim()) {
      return {
        blocked: true,
        reason: 'Número do medidor encontrado não informado no documento.',
      }
    }
    if (!meterDocumentMatchesSchedule(meterEncontrado, meterRetirado, expectedMeter)) {
      const documentMeter = meterRetirado?.trim() || meterEncontrado || '—'
      return {
        blocked: true,
        reason: `Medidor encontrado no documento (${documentMeter}) diverge do medidor agendado (${expectedMeter}).`,
      }
    }
  }
  if (!waiveLacre && !isWpaConferenceValue(expectedLacre)) {
    const registeredLacre = normalizeSeal(expectedLacre)
    const documentLacre = normalizeSeal(lacre)
    if (registeredLacre && documentLacre && registeredLacre !== documentLacre) {
      return {
        blocked: true,
        reason: `Lacre do invólucro no documento (${lacre}) diverge do lacre cadastrado (${expectedLacre}).`,
      }
    }
  }
  return { blocked: false, reason: null }
}

const WPA_FIELD_LABELS = {
  meter: 'Medidor retirado',
  lacre: 'Lacre do invólucro',
  coverSeal: 'Lacre da tampa',
  coverSeal2: 'Lacre da tampa (2)',
  reading: 'Leitura',
  scheduleLacre: 'Lacre do invólucro (agendamento)',
} as const

const LAB_IMPORTED_DOCUMENT_KIND = 'lab_imported_document'
const LAB_IMPORTED_DOCUMENT_DESCRIPTION = 'Documento de inspeção importado pelo laboratório'

function collaboratorsFromSchedule(row: {
  toi_collaborator1_name: string
  toi_collaborator1_registration: string
  toi_collaborator2_name: string
  toi_collaborator2_registration: string
  partner_name: string
  partner_registration: string
  created_by_name?: string | null
  created_by_registration?: string | null
}) {
  const collaborator1Name = row.toi_collaborator1_name.trim()
  const collaborator1Registration = row.toi_collaborator1_registration.trim()
  const collaborator2Name = row.toi_collaborator2_name.trim()
  const collaborator2Registration = row.toi_collaborator2_registration.trim()
  if (collaborator1Registration || collaborator2Registration) {
    return {
      collaborator1Name,
      collaborator1Registration,
      collaborator2Name,
      collaborator2Registration,
    }
  }

  return {
    collaborator1Name: (row.created_by_name ?? '').trim(),
    collaborator1Registration: (row.created_by_registration ?? '').trim(),
    collaborator2Name: row.partner_name.trim(),
    collaborator2Registration: row.partner_registration.trim(),
  }
}

function labImportedDocumentLabel(presence: { hasToi: boolean; hasComunicado: boolean }) {
  if (presence.hasToi && presence.hasComunicado) {
    return 'TOI e CSM importados pelo laboratório'
  }
  if (presence.hasComunicado) return 'CSM importado pelo laboratório'
  return 'TOI importado pelo laboratório'
}

async function insertLabImportedDocumentDeviation(params: {
  scheduleId: string
  meter: string
  collaborator1Name: string
  collaborator1Registration: string
  collaborator2Name: string
  collaborator2Registration: string
  createdByUserId: string | null
  documentLabel: string
}) {
  const hasCollaborators =
    params.collaborator1Registration.trim() || params.collaborator2Registration.trim()
  if (!hasCollaborators) return

  const existing = await query<{ id: string }>(
    `SELECT id FROM toi_schedule_deviations
     WHERE meter_schedule_id = $1 AND kind = $2
     LIMIT 1`,
    [params.scheduleId, LAB_IMPORTED_DOCUMENT_KIND],
  )
  if (existing.rows[0]) {
    await query(
      `UPDATE toi_schedule_deviations
       SET document_label = $1,
           collaborator1_name = $2,
           collaborator1_registration = $3,
           collaborator2_name = $4,
           collaborator2_registration = $5
       WHERE id = $6`,
      [
        params.documentLabel,
        params.collaborator1Name,
        params.collaborator1Registration,
        params.collaborator2Name,
        params.collaborator2Registration,
        existing.rows[0].id,
      ],
    )
    return
  }

  await query(
    `INSERT INTO toi_schedule_deviations (
       id, meter_schedule_id, meter, kind, description,
       scheduled_label, document_label, previous_scheduled_at, adjusted_scheduled_at,
       collaborator1_name, collaborator1_registration,
       collaborator2_name, collaborator2_registration, created_by_user_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,NOW(),NOW(),$8,$9,$10,$11,$12)`,
    [
      `lab-doc-${Date.now()}-${params.scheduleId}`,
      params.scheduleId,
      params.meter,
      LAB_IMPORTED_DOCUMENT_KIND,
      LAB_IMPORTED_DOCUMENT_DESCRIPTION,
      'Não enviado pela equipe de campo',
      params.documentLabel,
      params.collaborator1Name,
      params.collaborator1Registration,
      params.collaborator2Name,
      params.collaborator2Registration,
      params.createdByUserId,
    ],
  )
}

async function syncWrongInspectionDocumentDeviations(
  items: Array<{
    scheduleId: string
    meter: string
    wrongDocument: boolean
    hasDocuments: boolean
  }>,
) {
  if (!items.length) return

  const resolvedIds = items
    .filter((item) => item.hasDocuments && !item.wrongDocument)
    .map((item) => item.scheduleId)
  if (resolvedIds.length) {
    await query(
      `UPDATE toi_schedule_deviations
       SET physically_adjusted_at = COALESCE(physically_adjusted_at, NOW())
       WHERE kind = $1
         AND physically_adjusted_at IS NULL
         AND meter_schedule_id = ANY($2::text[])`,
      [WRONG_INSPECTION_DOCUMENT_KIND, resolvedIds],
    )
  }

  const wrongItems = items.filter((item) => item.wrongDocument)
  if (!wrongItems.length) return

  const wrongIds = wrongItems.map((item) => item.scheduleId)
  const existing = await query<{ meter_schedule_id: string; pending: boolean }>(
    `SELECT meter_schedule_id, physically_adjusted_at IS NULL AS pending
     FROM toi_schedule_deviations
     WHERE kind = $1
       AND meter_schedule_id = ANY($2::text[])`,
    [WRONG_INSPECTION_DOCUMENT_KIND, wrongIds],
  )
  const pendingIds = new Set(
    existing.rows.filter((row) => row.pending).map((row) => row.meter_schedule_id),
  )
  const knownIds = new Set(existing.rows.map((row) => row.meter_schedule_id))
  const reopenIds = wrongIds.filter((id) => knownIds.has(id) && !pendingIds.has(id))
  if (reopenIds.length) {
    await query(
      `UPDATE toi_schedule_deviations
       SET physically_adjusted_at = NULL,
           physically_adjusted_by_user_id = NULL
       WHERE kind = $1
         AND meter_schedule_id = ANY($2::text[])`,
      [WRONG_INSPECTION_DOCUMENT_KIND, reopenIds],
    )
  }
  const missing = wrongItems.filter((item) => !knownIds.has(item.scheduleId))
  if (!missing.length) return

  const uploaders = await query<{
    meter_schedule_id: string
    user_id: string | null
    name: string | null
    registration: string | null
  }>(
    `SELECT DISTINCT ON (d.meter_schedule_id)
            d.meter_schedule_id,
            d.created_by_user_id AS user_id,
            u.name,
            u.registration
     FROM meter_inspection_documents d
     LEFT JOIN users u ON u.id = d.created_by_user_id
     WHERE d.meter_schedule_id = ANY($1::text[])
     ORDER BY d.meter_schedule_id, d.created_at DESC`,
    [missing.map((item) => item.scheduleId)],
  )
  const uploaderBySchedule = new Map(uploaders.rows.map((row) => [row.meter_schedule_id, row]))

  for (const [index, item] of missing.entries()) {
    const uploader = uploaderBySchedule.get(item.scheduleId)
    await query(
      `INSERT INTO toi_schedule_deviations (
         id, meter_schedule_id, meter, kind, description,
         scheduled_label, document_label, previous_scheduled_at, adjusted_scheduled_at,
         collaborator1_name, collaborator1_registration,
         collaborator2_name, collaborator2_registration, created_by_user_id
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,NOW(),NOW(),$8,$9,'','',$10)`,
      [
        `wrong-doc-${item.scheduleId}-${index}`,
        item.scheduleId,
        item.meter,
        WRONG_INSPECTION_DOCUMENT_KIND,
        WRONG_INSPECTION_DOCUMENT_DESCRIPTION,
        `Medidor cadastrado ${item.meter}`,
        'Nenhuma informação bate com o cadastro',
        uploader?.name?.trim() ?? '',
        uploader?.registration?.trim() ?? '',
        uploader?.user_id ?? null,
      ],
    )
  }
}

async function insertImportedWrongDocumentDeviation(params: {
  scheduleId: string
  meter: string
  importerName: string
  importerRegistration: string
  importerUserId: string | null
  previousFileName: string
  nextFileName: string
}) {
  await query(
    `INSERT INTO toi_schedule_deviations (
       id, meter_schedule_id, meter, kind, description,
       scheduled_label, document_label, previous_scheduled_at, adjusted_scheduled_at,
       collaborator1_name, collaborator1_registration,
       collaborator2_name, collaborator2_registration, created_by_user_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,NOW(),NOW(),$8,$9,'','',$10)`,
    [
      `wrong-import-${Date.now()}-${params.scheduleId}`,
      params.scheduleId,
      params.meter,
      IMPORTED_WRONG_DOCUMENT_KIND,
      IMPORTED_WRONG_DOCUMENT_DESCRIPTION,
      params.previousFileName,
      params.nextFileName,
      params.importerName,
      params.importerRegistration,
      params.importerUserId,
    ],
  )
}

const WPA_PHOTO_DEVIATIONS = [
  {
    option: 'sem_registro_fotografico',
    kind: 'wpa_missing_photo',
    description: 'Ausência de registro fotográfico',
    documentLabel: 'Sem registro fotográfico',
    idPrefix: 'wpa-missing-photo',
  },
  {
    option: 'nao_visivel',
    kind: 'wpa_low_quality_photo',
    description: 'Registro fotográfico com baixa qualidade',
    documentLabel: 'Não visível',
    idPrefix: 'wpa-low-quality-photo',
  },
] as const

const SCHEDULE_METER_WRONG_KIND = 'schedule_meter_wrong'
const SCHEDULE_METER_WRONG_DESCRIPTION = 'Medidor agendado errado'

function pickSavedScheduleMeter(saved: string | null | undefined) {
  const trimmed = saved?.trim()
  if (!trimmed || WPA_CONFERENCE_VALUES.has(trimmed)) return null
  return trimmed
}

function readScheduleMeterText(value: unknown) {
  const trimmed = typeof value === 'string' ? value.trim().slice(0, 80) : ''
  if (!trimmed) return ''
  return normalizeScheduleMeter(trimmed) || trimmed.replace(/\D/g, '')
}

function pickSavedWpa(saved: string | null | undefined) {
  const trimmed = saved?.trim()
  return trimmed && WPA_CONFERENCE_VALUES.has(trimmed) ? trimmed : null
}

function readWpaText(value: unknown) {
  const trimmed = typeof value === 'string' ? value.trim() : ''
  return WPA_CONFERENCE_VALUES.has(trimmed) ? trimmed : ''
}

function readScheduleLacreText(value: unknown) {
  const trimmed = typeof value === 'string' ? value.trim().slice(0, 80) : ''
  return trimmed
}

function resolveDisplayedScheduleLacre(
  saved: string | null | undefined,
  registeredLacre: string | null | undefined,
) {
  const trimmed = saved?.trim()
  if (trimmed) return trimmed
  return registeredLacre?.trim() || null
}

function wpaFieldsMatchingOption(
  wpa: {
    meter: string
    lacre: string
    coverSeal: string
    coverSeal2: string
    reading: string
    scheduleLacre: string
  },
  option: string,
) {
  return (Object.keys(WPA_FIELD_LABELS) as Array<keyof typeof WPA_FIELD_LABELS>)
    .filter((field) => wpa[field] === option)
    .map((field) => WPA_FIELD_LABELS[field])
}

async function syncWpaPhotoDeviations(params: {
  scheduleId: string
  meter: string
  collaborator1Name: string
  collaborator1Registration: string
  collaborator2Name: string
  collaborator2Registration: string
  createdByUserId: string | null
  wpa: {
    meter: string
    lacre: string
    coverSeal: string
    coverSeal2: string
    reading: string
    scheduleLacre: string
  }
}) {
  for (const spec of WPA_PHOTO_DEVIATIONS) {
    const fields = wpaFieldsMatchingOption(params.wpa, spec.option)
    if (!fields.length) continue

    const existing = await query<{ id: string }>(
      `SELECT id FROM toi_schedule_deviations
       WHERE meter_schedule_id = $1 AND kind = $2 AND physically_adjusted_at IS NULL
       LIMIT 1`,
      [params.scheduleId, spec.kind],
    )
    const fieldLabel = fields.join(', ')
    if (existing.rows[0]) {
      await query(
        `UPDATE toi_schedule_deviations
         SET scheduled_label = $1,
             document_label = $2,
             description = $3,
             collaborator1_name = $5,
             collaborator1_registration = $6,
             collaborator2_name = $7,
             collaborator2_registration = $8
         WHERE id = $4`,
        [
          fieldLabel,
          spec.documentLabel,
          spec.description,
          existing.rows[0].id,
          params.collaborator1Name,
          params.collaborator1Registration,
          params.collaborator2Name,
          params.collaborator2Registration,
        ],
      )
      continue
    }

    await query(
      `INSERT INTO toi_schedule_deviations (
         id, meter_schedule_id, meter, kind, description,
         scheduled_label, document_label, previous_scheduled_at, adjusted_scheduled_at,
         collaborator1_name, collaborator1_registration,
         collaborator2_name, collaborator2_registration, created_by_user_id
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,NOW(),NOW(),$8,$9,$10,$11,$12)`,
      [
        `${spec.idPrefix}-${Date.now()}-${params.scheduleId}`,
        params.scheduleId,
        params.meter,
        spec.kind,
        spec.description,
        fieldLabel,
        spec.documentLabel,
        params.collaborator1Name,
        params.collaborator1Registration,
        params.collaborator2Name,
        params.collaborator2Registration,
        params.createdByUserId,
      ],
    )
  }
}

async function syncScheduleMeterDeviation(params: {
  scheduleId: string
  meter: string
  originalMeter: string
  correctedMeter: string
  collaborator1Name: string
  collaborator1Registration: string
  collaborator2Name: string
  collaborator2Registration: string
  createdByUserId: string | null
}) {
  const original = normalizeMeter(params.originalMeter)
  const corrected = normalizeMeter(params.correctedMeter)
  if (!original || !corrected || original === corrected) {
    await query(
      `DELETE FROM toi_schedule_deviations
       WHERE meter_schedule_id = $1 AND kind = $2 AND physically_adjusted_at IS NULL`,
      [params.scheduleId, SCHEDULE_METER_WRONG_KIND],
    )
    return
  }

  const hasCollaborators =
    params.collaborator1Registration.trim() || params.collaborator2Registration.trim()
  if (!hasCollaborators) return

  const existing = await query<{ id: string }>(
    `SELECT id FROM toi_schedule_deviations
     WHERE meter_schedule_id = $1 AND kind = $2 AND physically_adjusted_at IS NULL
     LIMIT 1`,
    [params.scheduleId, SCHEDULE_METER_WRONG_KIND],
  )

  const scheduledLabel = params.originalMeter.trim()
  const documentLabel = params.correctedMeter.trim()

  if (existing.rows[0]) {
    await query(
      `UPDATE toi_schedule_deviations
       SET meter = $1,
           scheduled_label = $2,
           document_label = $3,
           description = $4
       WHERE id = $5`,
      [
        params.meter,
        scheduledLabel,
        documentLabel,
        SCHEDULE_METER_WRONG_DESCRIPTION,
        existing.rows[0].id,
      ],
    )
    return
  }

  await query(
    `INSERT INTO toi_schedule_deviations (
       id, meter_schedule_id, meter, kind, description,
       scheduled_label, document_label, previous_scheduled_at, adjusted_scheduled_at,
       collaborator1_name, collaborator1_registration,
       collaborator2_name, collaborator2_registration, created_by_user_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,NOW(),NOW(),$8,$9,$10,$11,$12)`,
    [
      `sched-meter-${Date.now()}-${params.scheduleId}`,
      params.scheduleId,
      params.meter,
      SCHEDULE_METER_WRONG_KIND,
      SCHEDULE_METER_WRONG_DESCRIPTION,
      scheduledLabel,
      documentLabel,
      params.collaborator1Name,
      params.collaborator1Registration,
      params.collaborator2Name,
      params.collaborator2Registration,
      params.createdByUserId,
    ],
  )
}

async function loadScheduleMeterConferenceFields(
  meterScheduleId: string,
  currentMeter: string,
  inspectionScheduleMeter: string | null,
) {
  const deviation = await query<{ scheduled_label: string; document_label: string }>(
    `SELECT scheduled_label, document_label
     FROM toi_schedule_deviations
     WHERE meter_schedule_id = $1 AND kind = $2
     ORDER BY created_at ASC
     LIMIT 1`,
    [meterScheduleId, SCHEDULE_METER_WRONG_KIND],
  )
  const savedScheduleMeter = pickSavedScheduleMeter(inspectionScheduleMeter)
  const originalFromDeviation = deviation.rows[0]?.scheduled_label?.trim() || ''
  const scheduleMeterOriginal = originalFromDeviation || currentMeter
  const scheduleMeterAdjusted = Boolean(
    savedScheduleMeter &&
      normalizeMeter(savedScheduleMeter) !== normalizeMeter(scheduleMeterOriginal),
  )

  return {
    scheduleMeter: savedScheduleMeter ?? currentMeter,
    scheduleMeterOriginal,
    scheduleMeterAdjusted,
  }
}

async function refreshInspectionDocumentBlocksForSchedule(
  meterScheduleId: string,
  expectedMeter: string,
  expectedLacre: string | null,
  options: { skipMeter?: boolean } = {},
) {
  const scheduleIds = await listEntradaScheduleIdsForSchedule(meterScheduleId)
  const documentScheduleIds = scheduleIds.length ? scheduleIds : [meterScheduleId]
  const docs = await query<{
    id: string
    doc_type: InspectionDocumentType
    extracted_lacre: string | null
    extracted_meter: string | null
    extracted_meter_retirado: string | null
    blocked: boolean
    block_reason: string | null
  }>(
    `SELECT id, doc_type, extracted_lacre, extracted_meter, extracted_meter_retirado, blocked, block_reason
     FROM meter_inspection_documents
     WHERE meter_schedule_id = ANY($1::text[])`,
    [documentScheduleIds],
  )

  for (const row of docs.rows) {
    const evaluation =
      row.doc_type === 'comunicado'
        ? options.skipMeter
          ? { blocked: false, reason: null }
          : evaluateComunicadoDocument(row.extracted_meter_retirado, expectedMeter)
        : row.doc_type === 'toi' || row.doc_type === 'ambos'
          ? evaluateInspectionDocument(
              row.extracted_lacre,
              row.extracted_meter,
              expectedMeter,
              expectedLacre,
              row.extracted_meter_retirado,
              { skipMeter: options.skipMeter },
            )
          : { blocked: row.blocked, reason: row.block_reason }

    if (evaluation.blocked === row.blocked && evaluation.reason === row.block_reason) continue

    await query(
      `UPDATE meter_inspection_documents
       SET blocked = $2, block_reason = $3
       WHERE id = $1`,
      [row.id, evaluation.blocked, evaluation.reason],
    )
  }
}

const VALID_INSPECTION_DOC_TYPES = new Set<InspectionDocumentType>(['toi', 'comunicado', 'ambos'])

async function canManageInspectionDocuments(req: Request): Promise<boolean> {
  if (req.user?.role === 'admin') return true

  const userId = req.user?.id
  if (!userId) return false

  const result = await query<{ work_area: string; work_subtype: string }>(
    `SELECT work_area, work_subtype FROM users WHERE id = $1`,
    [userId],
  )
  const row = result.rows[0]
  if (!row) return false

  const area = row.work_area?.trim() ?? ''
  const subtype = row.work_subtype?.trim().replace(/–/g, '-') ?? ''
  return area === 'Medição' && subtype === 'Laboratório de Medição'
}

async function assertInspectionDocumentDeletable(
  meterScheduleId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const schedule = await query<{ meter: string; received_at: Date | null }>(
    `SELECT meter, received_at FROM meter_schedules WHERE id = $1`,
    [meterScheduleId],
  )
  if (!schedule.rows[0]) {
    return { ok: false, error: 'Agendamento não encontrado.' }
  }

  const { meter, received_at } = schedule.rows[0]
  if (received_at) {
    return {
      ok: false,
      error: 'Não é possível excluir: o medidor já teve entrada no laboratório.',
    }
  }

  const registry = await query<{ received_at: Date | null }>(
    `SELECT received_at FROM meter_registry WHERE meter = $1`,
    [meter],
  )
  if (registry.rows[0]?.received_at) {
    return {
      ok: false,
      error: 'Não é possível excluir: o medidor já teve entrada no laboratório.',
    }
  }

  return { ok: true }
}

async function findInspectionDocumentForDeletion(meterScheduleId: string, docType: string) {
  const scheduleIds = await listEntradaScheduleIdsForSchedule(meterScheduleId)
  const ids = scheduleIds.length ? scheduleIds : [meterScheduleId]
  const result = await query<{ id: string; file_name: string; meter_schedule_id: string }>(
    `SELECT id, file_name, meter_schedule_id
     FROM meter_inspection_documents
     WHERE meter_schedule_id = ANY($1::text[]) AND doc_type = $2`,
    [ids, docType],
  )
  return result.rows[0] ?? null
}

async function resolveCanonicalEntradaScheduleId(meterScheduleId: string): Promise<string | null> {
  const result = await query<{ id: string }>(
    `SELECT DISTINCT ON (${NORMALIZED_METER_SQL}) id
     FROM meter_schedules
     WHERE trail_step = $2
       AND delay_dismissed_at IS NULL
       AND ${NORMALIZED_METER_SQL} = (
         SELECT ${NORMALIZED_METER_SQL} FROM meter_schedules WHERE id = $1
       )
     ORDER BY ${NORMALIZED_METER_SQL}, created_at DESC`,
    [meterScheduleId, ENTRADA_TRAIL_STEP],
  )
  return result.rows[0]?.id ?? null
}

async function loadEnvelopeEvidenceForSchedule(meterScheduleId: string) {
  const result = await query<{ envelope_photo: string; envelope_seal: string }>(
    `SELECT envelope_photo, envelope_seal
     FROM meter_schedules
     WHERE ${NORMALIZED_METER_SQL} = (
         SELECT ${NORMALIZED_METER_SQL} FROM meter_schedules WHERE id = $1
       )
       AND COALESCE(btrim(envelope_photo), '') <> ''
     ORDER BY CASE WHEN id = $1 THEN 0 ELSE 1 END, created_at DESC
     LIMIT 1`,
    [meterScheduleId],
  )
  const row = result.rows[0]
  if (!row) return { photo: null, seal: null }
  return {
    photo: row.envelope_photo.trim() || null,
    seal: row.envelope_seal?.trim() || null,
  }
}

async function listEntradaScheduleIdsForSchedule(meterScheduleId: string): Promise<string[]> {
  const result = await query<{ id: string }>(
    `SELECT id
     FROM meter_schedules
     WHERE trail_step = $2
       AND ${NORMALIZED_METER_SQL} = (
         SELECT ${NORMALIZED_METER_SQL} FROM meter_schedules WHERE id = $1
       )`,
    [meterScheduleId, ENTRADA_TRAIL_STEP],
  )
  return result.rows.map((row) => row.id)
}

async function loadDocTypePresence(meterScheduleId: string) {
  const scheduleIds = await listEntradaScheduleIdsForSchedule(meterScheduleId)
  const ids = scheduleIds.length ? scheduleIds : [meterScheduleId]
  const result = await query<
    Pick<
      DocumentForInspectionAggregate,
      | 'doc_type'
      | 'extracted_meter'
      | 'extracted_meter_retirado'
      | 'extracted_lacre'
      | 'extracted_cover_seal'
    >
  >(
    `SELECT doc_type, extracted_meter, extracted_meter_retirado, extracted_lacre, extracted_cover_seal
     FROM meter_inspection_documents WHERE meter_schedule_id = ANY($1::text[])`,
    [ids],
  )
  const types = new Set(result.rows.map((row) => effectiveInspectionDocType(row)))
  const hasToi = types.has('toi') || types.has('ambos')
  const hasComunicado = types.has('comunicado') || types.has('ambos')
  return { hasToi, hasComunicado, complete: hasToi && hasComunicado }
}

export async function uploadInspectionDocument(req: Request, res: Response) {
  const requestedScheduleId = typeof req.params.id === 'string' ? req.params.id : ''
  const { fileName, fileBase64, reprocessWrongImport } = req.body as {
    fileName?: string
    fileBase64?: string
    reprocessWrongImport?: boolean
  }
  const replacingWrongImport = reprocessWrongImport === true

  if (!fileName?.trim() || !fileBase64?.trim()) {
    res.status(400).json({ error: 'Envie o documento de inspeção.' })
    return
  }

  const canonicalScheduleId = await resolveCanonicalEntradaScheduleId(requestedScheduleId)
  const meterScheduleId = canonicalScheduleId ?? requestedScheduleId

  const schedule = await query<{
    id: string
    meter: string
    csd: string
    envelope_seal: string
    cover_seal: string
    meter_reading: string
    installation: string
    toi: string
    note: string
    source: string
    delay_dismissed_at: Date | null
    toi_collaborator1_name: string
    toi_collaborator1_registration: string
    toi_collaborator2_name: string
    toi_collaborator2_registration: string
    partner_name: string
    partner_registration: string
    created_by_name: string
    created_by_registration: string
  }>(
    `SELECT ms.id, ms.meter, ms.csd, ms.envelope_seal, ms.cover_seal, ms.meter_reading,
            ms.installation, ms.toi, ms.note, ms.source, ms.delay_dismissed_at,
            COALESCE(ms.toi_collaborator1_name, '') AS toi_collaborator1_name,
            COALESCE(ms.toi_collaborator1_registration, '') AS toi_collaborator1_registration,
            COALESCE(ms.toi_collaborator2_name, '') AS toi_collaborator2_name,
            COALESCE(ms.toi_collaborator2_registration, '') AS toi_collaborator2_registration,
            COALESCE(ms.partner_name, '') AS partner_name,
            COALESCE(ms.partner_registration, '') AS partner_registration,
            COALESCE(u.name, '') AS created_by_name,
            COALESCE(u.registration, '') AS created_by_registration
     FROM meter_schedules ms
     LEFT JOIN users u ON u.id = ms.created_by_user_id
     WHERE ms.id = $1`,
    [meterScheduleId],
  )
  if (!schedule.rows[0]) {
    res.status(404).json({ error: 'Agendamento não encontrado.' })
    return
  }

  if (schedule.rows[0].delay_dismissed_at) {
    res.status(400).json({
      error: 'Este medidor foi excluído da lista e não recebe mais documentos.',
    })
    return
  }

  if (replacingWrongImport && !(await canManageInspectionDocuments(req))) {
    res.status(403).json({
      error:
        'Somente administradores e usuários do Laboratório de Medição podem reprocessar o documento.',
    })
    return
  }

  if (req.user?.id && req.user.role !== 'admin') {
    const allowedCsdNames = await resolvePontoFocalCsdNames(req.user.id)
    if (allowedCsdNames !== null) {
      const scheduleCsd = schedule.rows[0].csd.trim().toUpperCase()
      if (!allowedCsdNames.some((name) => name.toUpperCase() === scheduleCsd)) {
        res.status(403).json({
          error: 'Você só pode anexar documentos dos CSDs em que é responsável.',
        })
        return
      }
    }
  }

  const fileBuffer = decodeFileBase64(fileBase64.trim())
  if (!fileBuffer) {
    res.status(400).json({ error: 'Arquivo inválido ou maior que 10 MB.' })
    return
  }

  if (fileBuffer.subarray(0, 4).toString() !== '%PDF') {
    res.status(400).json({ error: 'Envie um arquivo PDF.' })
    return
  }

  let text: string
  try {
    text = await extractInspectionPdfText(fileBuffer)
  } catch (error) {
    console.error('Erro ao ler PDF do documento de inspeção:', error)
    res.status(400).json({ error: 'Não foi possível ler o conteúdo do PDF.' })
    return
  }

  const docType = classifyInspectionDocument(text)
  if (docType === 'desconhecido') {
    if (!text.trim()) {
      res.status(400).json({
        error:
          'Não foi possível ler o PDF (texto ilegível ou documento exportado como imagem). Aguarde alguns segundos e tente novamente; se persistir, exporte o TOI/CSM novamente pelo sistema da EDP com texto selecionável.',
      })
      return
    }

    res.status(400).json({
      error:
        'O conteúdo do PDF não foi reconhecido como TOI ou CSM. A validação usa apenas o texto interno do documento, não o nome do arquivo.',
    })
    return
  }

  let evaluation: InspectionEvaluation = { blocked: false, reason: null }
  let extractedMeter: string | null = null
  let extractedMeterRetirado: string | null = null
  let extractedLacre: string | null = null
  let extractedCoverSeal: string | null = null
  let extractedCoverSeal2: string | null = null
  let extractedReading: string | null = null
  let extractedScheduledAt: string | null = null
  let extractedInstallation: string | null = null
  let extractedToi: string | null = null
  let extractedNote: string | null = null
  let extractedClient: string | null = null
  let extractedObservations: string | null = null

  const parsed = parseInspectionText(text)
  const highlights =
    parsed.client && parsed.reading
      ? { client: parsed.client, reading: parsed.reading }
      : await extractInspectionHighlightsFromPdf(fileBuffer, text)
  extractedScheduledAt = parsed.scheduledAt
  extractedMeterRetirado = parsed.meterRetirado
  extractedClient = parsed.client ?? highlights.client
  extractedObservations = parsed.observations
  if (docType === 'toi' || docType === 'ambos') {
    extractedMeter = parsed.meterEncontrado
    extractedLacre = parsed.lacre
    extractedCoverSeal = parsed.coverSeal
    extractedCoverSeal2 = parsed.coverSeal2
    extractedReading = parsed.reading ?? highlights.reading
    extractedInstallation = parsed.installation
    extractedToi = parsed.toi
    extractedNote = parsed.note
    evaluation = evaluateInspectionDocument(
      parsed.lacre,
      parsed.meterEncontrado,
      schedule.rows[0].meter,
      schedule.rows[0].envelope_seal || null,
    )
  } else if (docType === 'comunicado') {
    extractedLacre = parsed.lacre
    extractedReading = parsed.reading ?? highlights.reading
    evaluation = evaluateComunicadoDocument(
      parsed.meterRetirado,
      schedule.rows[0].meter,
    )
  }

  let previousImporters: Array<{
    doc_type: string
    file_name: string
    user_id: string | null
    name: string | null
    registration: string | null
  }> = []
  if (replacingWrongImport) {
    const scheduleIds = await listEntradaScheduleIdsForSchedule(meterScheduleId)
    const ids = scheduleIds.length ? scheduleIds : [meterScheduleId]
    const previous = await query<{
      doc_type: string
      file_name: string
      user_id: string | null
      name: string | null
      registration: string | null
    }>(
      `SELECT d.doc_type, d.file_name,
              d.created_by_user_id AS user_id,
              u.name,
              u.registration
       FROM meter_inspection_documents d
       LEFT JOIN users u ON u.id = d.created_by_user_id
       WHERE d.meter_schedule_id = ANY($1::text[])
       ORDER BY d.created_at DESC`,
      [ids],
    )
    if (!previous.rows.length) {
      res.status(400).json({ error: 'Não há documento importado para reprocessar.' })
      return
    }
    previousImporters = previous.rows
  }

  const pgText = (value: string | null) => {
    if (!value) return null
    const cleaned = value.replace(/\u0000/g, '').trim()
    return cleaned || null
  }

  const id = `inspdoc-${Date.now()}-${meterScheduleId}-${docType}`

  const insert = await query<Omit<InspectionDocumentRow, 'created_by_registration'>>(
    `INSERT INTO meter_inspection_documents (
      id, meter_schedule_id, doc_type, file_name, file_data,
      extracted_meter, extracted_meter_retirado, extracted_lacre, extracted_cover_seal, extracted_cover_seal_2, extracted_reading,
      extracted_scheduled_at, extracted_installation, extracted_toi, extracted_note, extracted_client,
      extracted_observations,
      blocked, block_reason, created_by_user_id
    )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
     ON CONFLICT (meter_schedule_id, doc_type) DO UPDATE SET
       file_name = EXCLUDED.file_name,
       file_data = EXCLUDED.file_data,
       extracted_meter = EXCLUDED.extracted_meter,
       extracted_meter_retirado = EXCLUDED.extracted_meter_retirado,
       extracted_lacre = EXCLUDED.extracted_lacre,
       extracted_cover_seal = EXCLUDED.extracted_cover_seal,
       extracted_cover_seal_2 = EXCLUDED.extracted_cover_seal_2,
       extracted_reading = EXCLUDED.extracted_reading,
       extracted_scheduled_at = EXCLUDED.extracted_scheduled_at,
       extracted_installation = EXCLUDED.extracted_installation,
       extracted_toi = EXCLUDED.extracted_toi,
       extracted_note = EXCLUDED.extracted_note,
       extracted_client = EXCLUDED.extracted_client,
       extracted_observations = EXCLUDED.extracted_observations,
       blocked = EXCLUDED.blocked,
       block_reason = EXCLUDED.block_reason,
       created_at = NOW(),
       created_by_user_id = EXCLUDED.created_by_user_id,
       extracted_fields_manual = CASE
         WHEN $21::boolean THEN FALSE
         ELSE meter_inspection_documents.extracted_fields_manual
       END
     RETURNING id, meter_schedule_id, doc_type, file_name, extracted_meter, extracted_meter_retirado,
               extracted_lacre, extracted_cover_seal, extracted_cover_seal_2, extracted_reading, extracted_scheduled_at,
               extracted_installation, extracted_toi, extracted_note, extracted_client,
               blocked, block_reason, created_at, created_by_user_id`,
    [
      id,
      meterScheduleId,
      docType,
      fileName.trim().replace(/\u0000/g, ''),
      fileBuffer,
      pgText(extractedMeter),
      pgText(extractedMeterRetirado),
      pgText(extractedLacre),
      pgText(extractedCoverSeal),
      pgText(extractedCoverSeal2),
      pgText(extractedReading),
      pgText(extractedScheduledAt),
      pgText(extractedInstallation),
      pgText(extractedToi),
      pgText(extractedNote),
      pgText(extractedClient),
      pgText(extractedObservations),
      evaluation.blocked,
      evaluation.reason,
      req.user?.id ?? null,
      replacingWrongImport,
    ],
  )

  const scheduleIds = await listEntradaScheduleIdsForSchedule(meterScheduleId)
  const documentScheduleIds = scheduleIds.length ? scheduleIds : [meterScheduleId]
  const storedDocuments = await query<Omit<InspectionDocumentRow, 'file_data'>>(
    `SELECT id, meter_schedule_id, doc_type, file_name, extracted_meter, extracted_meter_retirado,
            extracted_lacre, extracted_cover_seal, extracted_cover_seal_2, extracted_reading, extracted_scheduled_at,
            extracted_installation, extracted_toi, extracted_note,
            extracted_fields_manual, blocked, block_reason, created_at, created_by_user_id
     FROM meter_inspection_documents
     WHERE meter_schedule_id = ANY($1::text[])`,
    [documentScheduleIds],
  )
  await repairMisclassifiedInspectionDocuments(
    storedDocuments.rows,
    schedule.rows[0].meter,
    schedule.rows[0].envelope_seal || null,
  )
  const presence = await loadDocTypePresence(meterScheduleId)
  const aggregate = aggregateInspectionForSchedule(schedule.rows[0], storedDocuments.rows)
  try {
    await syncWrongInspectionDocumentDeviations([
      {
        scheduleId: meterScheduleId,
        meter: schedule.rows[0].meter,
        wrongDocument: aggregate.wrongDocument,
        hasDocuments: storedDocuments.rows.length > 0,
      },
    ])
  } catch (error) {
    console.error('Não foi possível registrar o desvio de documento inserido errado.', error)
  }

  const registeredMeter = schedule.rows[0].meter
  const registeredLacre = schedule.rows[0].envelope_seal || null
  const registeredCoverSeal = schedule.rows[0].cover_seal || null
  const registeredReading = schedule.rows[0].meter_reading || null

  const document = {
    id: insert.rows[0].id,
    meterScheduleId: insert.rows[0].meter_schedule_id,
    docType: insert.rows[0].doc_type,
    fileName: insert.rows[0].file_name,
    extractedMeter: insert.rows[0].extracted_meter,
    extractedMeterRetirado: insert.rows[0].extracted_meter_retirado,
    extractedLacre: insert.rows[0].extracted_lacre,
    extractedCoverSeal: insert.rows[0].extracted_cover_seal,
    extractedCoverSeal2: insert.rows[0].extracted_cover_seal_2,
    extractedReading: insert.rows[0].extracted_reading,
    extractedScheduledAt: insert.rows[0].extracted_scheduled_at,
    registeredMeter,
    registeredLacre,
    registeredCoverSeal,
    registeredReading,
    meterMatches: compareMeter(insert.rows[0].extracted_meter, registeredMeter),
    meterRetiradoMatches: compareMeter(insert.rows[0].extracted_meter_retirado, registeredMeter),
    lacreMatches: compareSeal(insert.rows[0].extracted_lacre, registeredLacre),
    coverSealMatches: compareSeal(insert.rows[0].extracted_cover_seal, registeredCoverSeal),
    readingMatches: compareReading(insert.rows[0].extracted_reading, registeredReading),
    blocked: aggregate.anyBlocked,
    blockReason: aggregate.blockReasons,
    createdAt: insert.rows[0].created_at.toISOString(),
    createdByUserId: insert.rows[0].created_by_user_id,
    createdByRegistration: req.user?.registration ?? null,
    complete: presence.complete,
    hasToi: presence.hasToi,
    hasComunicado: presence.hasComunicado,
  }

  if (replacingWrongImport) {
    const previous =
      previousImporters.find((row) => row.doc_type === docType) ?? previousImporters[0]
    try {
      await insertImportedWrongDocumentDeviation({
        scheduleId: meterScheduleId,
        meter: schedule.rows[0].meter,
        importerName: previous?.name?.trim() ?? '',
        importerRegistration: previous?.registration?.trim() ?? '',
        importerUserId: previous?.user_id ?? null,
        previousFileName: previous?.file_name?.trim() || 'Documento anterior',
        nextFileName: fileName.trim(),
      })
    } catch (error) {
      console.error('Não foi possível registrar o desvio de documento importado errado.', error)
    }
  } else if (await canManageInspectionDocuments(req)) {
    const people = collaboratorsFromSchedule(schedule.rows[0])
    await insertLabImportedDocumentDeviation({
      scheduleId: meterScheduleId,
      meter: schedule.rows[0].meter,
      ...people,
      createdByUserId: req.user?.id ?? null,
      documentLabel: labImportedDocumentLabel(presence),
    })
  }

  await writeAuditLog(req, {
    action: 'create',
    entityType: 'meter_inspection_document',
    entityId: document.id,
    summary: replacingWrongImport
      ? `Documento de inspeção (${docType}) reprocessado no agendamento ${meterScheduleId}. Importado documento errado.`
      : `Documento de inspeção (${docType}) anexado ao agendamento ${meterScheduleId}${document.blocked ? ' (bloqueado)' : ''}`,
    newData: document,
    metadata: { meterScheduleId },
  })

  res.status(201).json({ document })
}

function mapInspectionDocumentRow(
  row: Omit<InspectionDocumentRow, 'file_data'>,
  registration: string | null = null,
  registeredMeter: string | null = null,
  registeredLacre: string | null = null,
  registeredCoverSeal: string | null = null,
  registeredReading: string | null = null,
  evaluationLacre: string | null = registeredLacre,
) {
  const evaluation =
    (row.doc_type === 'toi' || row.doc_type === 'ambos') && registeredMeter
      ? evaluateInspectionDocument(
          row.extracted_lacre,
          row.extracted_meter,
          registeredMeter,
          evaluationLacre,
          row.extracted_meter_retirado,
        )
      : row.doc_type === 'comunicado' && registeredMeter
        ? evaluateComunicadoDocument(row.extracted_meter_retirado, registeredMeter)
        : { blocked: row.blocked, reason: row.block_reason }

  return {
    id: row.id,
    meterScheduleId: row.meter_schedule_id,
    docType: row.doc_type,
    fileName: row.file_name,
    extractedMeter: row.extracted_meter,
    extractedMeterRetirado: row.extracted_meter_retirado,
    extractedLacre: row.extracted_lacre,
    extractedCoverSeal: row.extracted_cover_seal,
    extractedCoverSeal2: row.extracted_cover_seal_2,
    extractedReading: row.extracted_reading,
    extractedScheduledAt: row.extracted_scheduled_at,
    extractedClient: looksLikeReciboClient(row.extracted_client) ? null : row.extracted_client,
    registeredMeter,
    registeredLacre,
    registeredCoverSeal,
    registeredReading,
    meterMatches: compareMeter(row.extracted_meter, registeredMeter),
    meterRetiradoMatches: compareMeter(row.extracted_meter_retirado, registeredMeter),
    lacreMatches: compareSeal(row.extracted_lacre, registeredLacre),
    coverSealMatches: compareSeal(row.extracted_cover_seal, registeredCoverSeal),
    readingMatches: compareReading(row.extracted_reading, registeredReading),
    blocked: row.document_manual ? false : evaluation.blocked,
    blockReason: row.document_manual ? null : evaluation.reason,
    documentManual: row.document_manual === true,
    createdAt: row.created_at.toISOString(),
    createdByUserId: row.created_by_user_id,
    createdByName: row.created_by_name ?? null,
    createdByRegistration: registration ?? row.created_by_registration ?? null,
  }
}

async function repairEncontradoReading(
  rows: Array<Omit<InspectionDocumentRow, 'file_data'>>,
) {
  for (const row of rows) {
    if (row.extracted_fields_manual || row.document_manual) continue

    const file = await query<{ file_data: Buffer }>(
      `SELECT file_data FROM meter_inspection_documents WHERE id = $1`,
      [row.id],
    )
    if (!file.rows[0]?.file_data) continue
    try {
      const parsed = parseInspectionText(await extractInspectionPdfText(file.rows[0].file_data))
      const nextReading = parsed.reading?.trim() ? parsed.reading : null
      const nextCoverSeal = parsed.coverSeal?.trim() ? parsed.coverSeal : null
      const nextCoverSeal2 = parsed.coverSeal2?.trim() ? parsed.coverSeal2 : null
      const readingChanged =
        normalizeReading(nextReading) !== normalizeReading(row.extracted_reading)
      const coverChanged =
        normalizeSeal(nextCoverSeal) !== normalizeSeal(row.extracted_cover_seal)
      const cover2Changed =
        normalizeSeal(nextCoverSeal2) !== normalizeSeal(row.extracted_cover_seal_2)
      if (!readingChanged && !coverChanged && !cover2Changed) continue
      if (
        !nextReading &&
        !nextCoverSeal &&
        !nextCoverSeal2 &&
        !parsed.meterEncontrado &&
        !parsed.meterRetirado
      ) {
        continue
      }

      const assignments: string[] = []
      const values: Array<string | null> = []
      if (readingChanged && nextReading) {
        assignments.push(`extracted_reading = $${assignments.length + 1}`)
        values.push(nextReading)
        row.extracted_reading = nextReading
      }
      if (coverChanged && (nextCoverSeal || parsed.meterEncontrado)) {
        assignments.push(`extracted_cover_seal = $${assignments.length + 1}`)
        values.push(nextCoverSeal)
        row.extracted_cover_seal = nextCoverSeal
      }
      if (cover2Changed && (nextCoverSeal2 || parsed.meterEncontrado)) {
        assignments.push(`extracted_cover_seal_2 = $${assignments.length + 1}`)
        values.push(nextCoverSeal2)
        row.extracted_cover_seal_2 = nextCoverSeal2
      }
      if (!assignments.length) continue

      await query(
        `UPDATE meter_inspection_documents SET ${assignments.join(', ')} WHERE id = $${assignments.length + 1}`,
        [...values, row.id],
      )
    } catch (error) {
      console.error('Falha ao corrigir leitura do medidor encontrado:', error)
    }
  }
}

function findRegisteredNoteInText(text: string, expectedNote: string): string | null {
  const significant = significantNumericId(expectedNote)
  if (significant.length < 8) return null
  const labeled =
    text.match(new RegExp(`(0*${significant})\\s+nota\\s+te`, 'i'))?.[1] ??
    text.match(new RegExp(`nota\\s+de\\s+servi[cç]o\\s*:?\\s*(0*${significant})`, 'i'))?.[1] ??
    text.match(new RegExp(`ordem\\s+de\\s+inspe[^\\d]{0,40}?(0*${significant})`, 'i'))?.[1]
  if (labeled) return labeled
  const compact = String(text ?? '').replace(/\D/g, '')
  const index = compact.indexOf(significant)
  if (index < 0) return null
  let start = index
  while (start > 0 && compact[start - 1] === '0') start -= 1
  return compact.slice(start, index + significant.length)
}

async function repairExtractedNote(
  rows: Array<{
    id?: string
    extracted_note: string | null
    extracted_fields_manual?: boolean | null
    document_manual?: boolean | null
  }>,
  expectedNote: string,
) {
  const significant = significantNumericId(expectedNote)
  if (!significant) return

  for (const row of rows) {
    if (row.extracted_fields_manual || row.document_manual) continue
    if (significantNumericId(row.extracted_note) === significant) continue
    if (!row.id) continue

    const file = await query<{ file_data: Buffer }>(
      `SELECT file_data FROM meter_inspection_documents WHERE id = $1`,
      [row.id],
    )
    if (!file.rows[0]?.file_data) continue

    try {
      const text = await extractInspectionPdfText(file.rows[0].file_data)
      const parsed = parseInspectionText(text)
      const next =
        significantNumericId(parsed.note) === significant
          ? parsed.note
          : findRegisteredNoteInText(text, expectedNote)
      if (!next || significantNumericId(next) !== significant) continue
      await query(`UPDATE meter_inspection_documents SET extracted_note = $2 WHERE id = $1`, [
        row.id,
        next,
      ])
      row.extracted_note = next
    } catch (error) {
      console.error('Falha ao corrigir nota extraída do documento de inspeção:', error)
    }
  }
}

async function repairExtractedLacre(
  rows: Array<{
    id?: string
    extracted_lacre?: string | null
    extracted_fields_manual?: boolean | null
    document_manual?: boolean | null
  }>,
) {
  for (const row of rows) {
    if (row.extracted_fields_manual || row.document_manual) continue
    if (row.extracted_lacre?.trim()) continue
    if (!row.id) continue

    const file = await query<{ file_data: Buffer }>(
      `SELECT file_data FROM meter_inspection_documents WHERE id = $1`,
      [row.id],
    )
    if (!file.rows[0]?.file_data) continue

    try {
      const parsed = parseInspectionText(await extractInspectionPdfText(file.rows[0].file_data))
      const next = parsed.lacre?.trim()
      if (!next) continue
      await query(`UPDATE meter_inspection_documents SET extracted_lacre = $2 WHERE id = $1`, [
        row.id,
        next,
      ])
      row.extracted_lacre = next
    } catch (error) {
      console.error('Falha ao extrair o lacre do invólucro do documento de inspeção:', error)
    }
  }
}

const clientRepairJobs = new Map<string, Promise<void>>()

function isPlaceholderReading(value: string | null | undefined): boolean {
  const text = String(value ?? '').trim()
  if (!text) return true
  return /^(sem leitura|apagado|ileg[ií]vel|n[aã]o aplic[aá]vel|nao_aplicavel)$/i.test(text)
}

function needsReadingRepair(row: { extracted_reading?: string | null }): boolean {
  return isPlaceholderReading(row.extracted_reading)
}

function needsClientRepair(row: { extracted_client?: string | null }): boolean {
  const current = row.extracted_client?.trim()
  return !current || looksLikeReciboClient(current)
}

async function repairOneExtractedClient(row: {
  id: string
  extracted_client?: string | null
  extracted_reading?: string | null
}) {
  const file = await query<{ file_data: Buffer }>(
    `SELECT file_data FROM meter_inspection_documents WHERE id = $1`,
    [row.id],
  )
  if (!file.rows[0]?.file_data) return

  const highlights = await extractInspectionHighlightsFromPdf(file.rows[0].file_data)
  const assignments: string[] = []
  const values: string[] = []

  if (highlights.client && needsClientRepair(row)) {
    assignments.push(`extracted_client = $${assignments.length + 1}`)
    values.push(highlights.client)
    row.extracted_client = highlights.client
  }
  if (highlights.reading && isNumericMeterReading(highlights.reading) && needsReadingRepair(row)) {
    assignments.push(`extracted_reading = $${assignments.length + 1}`)
    values.push(highlights.reading)
    row.extracted_reading = highlights.reading
  }
  if (!assignments.length) return

  await query(
    `UPDATE meter_inspection_documents SET ${assignments.join(', ')} WHERE id = $${assignments.length + 1}`,
    [...values, row.id],
  )
}

function enqueueRepairExtractedClient(
  rows: Array<{
    id?: string
    extracted_client?: string | null
    extracted_reading?: string | null
    extracted_fields_manual?: boolean | null
    document_manual?: boolean | null
  }>,
) {
  for (const row of rows) {
    if (!row.id) continue
    if (row.extracted_fields_manual || row.document_manual) continue
    if (!needsClientRepair(row) && !needsReadingRepair(row)) continue
    if (clientRepairJobs.has(row.id)) continue
    const documentId = row.id
    clientRepairJobs.set(
      documentId,
      repairOneExtractedClient(
        row as { id: string; extracted_client?: string | null; extracted_reading?: string | null },
      )
        .catch((error) => {
          console.error('Falha ao extrair cliente/leitura do documento de inspeção:', error)
        })
        .finally(() => {
          clientRepairJobs.delete(documentId)
        }),
    )
  }
}

async function repairExtractedClient(
  rows: Array<{
    id?: string
    extracted_client?: string | null
    extracted_fields_manual?: boolean | null
    document_manual?: boolean | null
  }>,
) {
  enqueueRepairExtractedClient(rows)
  const pending = rows
    .map((row) => (row.id ? clientRepairJobs.get(row.id) : undefined))
    .filter((job): job is Promise<void> => Boolean(job))
  await Promise.all(pending)
}

function hasPendingClientRepair(
  rows: Array<{ id?: string }>,
): boolean {
  return rows.some((row) => Boolean(row.id && clientRepairJobs.has(row.id)))
}

async function backfillMissingExtractions(
  rows: Array<Omit<InspectionDocumentRow, 'file_data'>>,
) {
  for (const row of rows) {
    if (row.document_manual) continue
    const needsSchedule = !row.extracted_scheduled_at?.trim()
    const needsRetirado = !row.extracted_meter_retirado?.trim()
    const needsCoverSeal = !row.extracted_cover_seal?.trim()
    const needsCoverSeal2 = !row.extracted_cover_seal_2?.trim()
    const needsReading = !row.extracted_reading?.trim()
    const needsClient = !row.extracted_client?.trim()
    const needsLacre = !row.extracted_lacre?.trim()
    if (
      !needsSchedule &&
      !needsRetirado &&
      !needsCoverSeal &&
      !needsCoverSeal2 &&
      !needsReading &&
      !needsClient &&
      !needsLacre
    ) {
      continue
    }

    const file = await query<{ file_data: Buffer }>(
      `SELECT file_data FROM meter_inspection_documents WHERE id = $1`,
      [row.id],
    )
    if (!file.rows[0]?.file_data) continue
    try {
      const parsed = parseInspectionText(await extractInspectionPdfText(file.rows[0].file_data))
      const assignments: string[] = []
      const values: string[] = []

      if (needsSchedule && parsed.scheduledAt) {
        assignments.push(`extracted_scheduled_at = $${assignments.length + 1}`)
        values.push(parsed.scheduledAt)
        row.extracted_scheduled_at = parsed.scheduledAt
      }
      if (needsRetirado && parsed.meterRetirado) {
        assignments.push(`extracted_meter_retirado = $${assignments.length + 1}`)
        values.push(parsed.meterRetirado)
        row.extracted_meter_retirado = parsed.meterRetirado
      }
      if (needsCoverSeal && parsed.coverSeal) {
        assignments.push(`extracted_cover_seal = $${assignments.length + 1}`)
        values.push(parsed.coverSeal)
        row.extracted_cover_seal = parsed.coverSeal
      }
      if (needsCoverSeal2 && parsed.coverSeal2) {
        assignments.push(`extracted_cover_seal_2 = $${assignments.length + 1}`)
        values.push(parsed.coverSeal2)
        row.extracted_cover_seal_2 = parsed.coverSeal2
      }
      if (needsReading && parsed.reading) {
        assignments.push(`extracted_reading = $${assignments.length + 1}`)
        values.push(parsed.reading)
        row.extracted_reading = parsed.reading
      }
      if (needsClient && parsed.client) {
        assignments.push(`extracted_client = $${assignments.length + 1}`)
        values.push(parsed.client)
        row.extracted_client = parsed.client
      }
      if (needsLacre && parsed.lacre) {
        assignments.push(`extracted_lacre = $${assignments.length + 1}`)
        values.push(parsed.lacre)
        row.extracted_lacre = parsed.lacre
      }
      if (!assignments.length) continue

      await query(
        `UPDATE meter_inspection_documents SET ${assignments.join(', ')} WHERE id = $${assignments.length + 1}`,
        [...values, row.id],
      )
    } catch (error) {
      console.error('Falha ao extrair campos do documento de inspeção:', error)
    }
  }
}

async function repairMeterToiCollisions(
  rows: Array<Omit<InspectionDocumentRow, 'file_data'>>,
  expectedMeter: string,
  expectedLacre: string | null,
) {
  for (const row of rows) {
    if (row.extracted_fields_manual || row.document_manual) continue
    if (row.doc_type === 'comunicado') continue
    const meterLooksLikeToi = sameNumericId(row.extracted_meter, row.extracted_toi)
    const retiradoLooksLikeToi = sameNumericId(row.extracted_meter_retirado, row.extracted_toi)
    const blockedByMeter = Boolean(
      row.blocked && /medidor encontrado no documento/i.test(row.block_reason ?? ''),
    )
    if (!meterLooksLikeToi && !retiradoLooksLikeToi && !blockedByMeter) continue

    const file = await query<{ file_data: Buffer }>(
      `SELECT file_data FROM meter_inspection_documents WHERE id = $1`,
      [row.id],
    )
    if (!file.rows[0]?.file_data) continue
    try {
      const parsed = parseInspectionText(await extractInspectionPdfText(file.rows[0].file_data))
      const evaluation = evaluateInspectionDocument(
        parsed.lacre ?? row.extracted_lacre,
        parsed.meterEncontrado,
        expectedMeter,
        expectedLacre,
      )
      await query(
        `UPDATE meter_inspection_documents
         SET extracted_meter = $1,
             extracted_meter_retirado = $2,
             extracted_toi = COALESCE($3, extracted_toi),
             blocked = $4,
             block_reason = $5
         WHERE id = $6`,
        [
          parsed.meterEncontrado,
          parsed.meterRetirado,
          parsed.toi,
          evaluation.blocked,
          evaluation.reason,
          row.id,
        ],
      )
      row.extracted_meter = parsed.meterEncontrado
      row.extracted_meter_retirado = parsed.meterRetirado
      if (parsed.toi) row.extracted_toi = parsed.toi
      row.blocked = evaluation.blocked
      row.block_reason = evaluation.reason
    } catch (error) {
      console.error('Falha ao corrigir medidor extraído do documento de inspeção:', error)
    }
  }
}

async function repairMisclassifiedInspectionDocuments(
  rows: Array<Omit<InspectionDocumentRow, 'file_data'>>,
  expectedMeter: string,
  expectedLacre: string | null,
) {
  const lackToi = !rows.some((row) => {
    const docType = effectiveInspectionDocType(row)
    return docType === 'toi' || docType === 'ambos'
  })

  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index]
    const inspectAmbos = row.doc_type === 'ambos'
    const inspectCombinedComunicado = lackToi && row.doc_type === 'comunicado'
    if (!inspectAmbos && !inspectCombinedComunicado) continue

    const file = await query<{ file_data: Buffer }>(
      `SELECT file_data FROM meter_inspection_documents WHERE id = $1`,
      [row.id],
    )
    if (!file.rows[0]?.file_data) continue

    try {
      if (inspectCombinedComunicado) {
        const pageCount = await countInspectionPdfPages(file.rows[0].file_data)
        // CSM sozinho costuma ter 1 página; TOI+CSM no mesmo PDF tem 2+.
        if (pageCount < 2) continue
      }

      const text = await extractInspectionPdfText(file.rows[0].file_data)
      const actualType = classifyInspectionDocument(text)
      if (actualType === 'desconhecido' || actualType === row.doc_type) continue

      const parsed = parseInspectionText(text)
      const evaluation =
        actualType === 'comunicado'
          ? evaluateComunicadoDocument(
              parsed.meterRetirado ?? row.extracted_meter_retirado,
              expectedMeter,
            )
          : evaluateInspectionDocument(
              parsed.lacre ?? row.extracted_lacre,
              parsed.meterEncontrado ?? row.extracted_meter,
              expectedMeter,
              expectedLacre,
            )

      const conflict = await query<{ id: string }>(
        `SELECT id FROM meter_inspection_documents
         WHERE meter_schedule_id = $1 AND doc_type = $2 AND id <> $3
         LIMIT 1`,
        [row.meter_schedule_id, actualType, row.id],
      )
      if (conflict.rows[0]) {
        await query(`DELETE FROM meter_inspection_documents WHERE id = $1`, [row.id])
        rows.splice(index, 1)
        continue
      }

      await query(
        `UPDATE meter_inspection_documents
         SET doc_type = $1,
             extracted_meter = COALESCE($2, extracted_meter),
             extracted_meter_retirado = COALESCE($3, extracted_meter_retirado),
             extracted_lacre = COALESCE($4, extracted_lacre),
             extracted_toi = COALESCE($5, extracted_toi),
             blocked = $6,
             block_reason = $7
         WHERE id = $8`,
        [
          actualType,
          actualType === 'comunicado' ? null : parsed.meterEncontrado,
          parsed.meterRetirado,
          actualType === 'comunicado' ? row.extracted_lacre : parsed.lacre,
          actualType === 'comunicado' ? null : parsed.toi,
          evaluation.blocked,
          evaluation.reason,
          row.id,
        ],
      )
      row.doc_type = actualType
      row.blocked = evaluation.blocked
      row.block_reason = evaluation.reason
      if (parsed.meterRetirado) row.extracted_meter_retirado = parsed.meterRetirado
      if (actualType !== 'comunicado' && parsed.meterEncontrado) {
        row.extracted_meter = parsed.meterEncontrado
      }
      if (actualType !== 'comunicado' && parsed.lacre) {
        row.extracted_lacre = parsed.lacre
      }
      if (actualType !== 'comunicado' && parsed.toi) {
        row.extracted_toi = parsed.toi
      }
    } catch (error) {
      console.error('Falha ao reclassificar documento de inspeção:', error)
    }
  }
}

async function loadDocumentObservations(
  rows: Array<{ id: string; doc_type: string }>,
): Promise<string> {
  const preferred =
    rows.find((row) => row.doc_type === 'ambos') ??
    rows.find((row) => row.doc_type === 'toi') ??
    rows.find((row) => row.doc_type === 'comunicado')
  if (!preferred) return ''

  try {
    const stored = await query<{ extracted_observations: string | null }>(
      `SELECT extracted_observations FROM meter_inspection_documents WHERE id = $1`,
      [preferred.id],
    )
    const current = stored.rows[0]?.extracted_observations
    if (current != null && !isLegalObservationNoise(current)) return current.trim()
  } catch (error) {
    console.error('Falha ao ler observações gravadas do documento:', error)
  }

  const file = await query<{ file_data: Buffer }>(
    `SELECT file_data FROM meter_inspection_documents WHERE id = $1`,
    [preferred.id],
  )
  if (!file.rows[0]?.file_data) return ''

  try {
    const observations = (await extractObservationsFromInspectionPdf(file.rows[0].file_data))?.trim() ?? ''
    await query(
      `UPDATE meter_inspection_documents SET extracted_observations = $2 WHERE id = $1`,
      [preferred.id, observations],
    )
    return observations
  } catch (error) {
    console.error('Falha ao ler observações do documento de inspeção:', error)
    return ''
  }
}

export async function listInspectionDocuments(req: Request, res: Response) {
  const meterScheduleId = typeof req.params.id === 'string' ? req.params.id : ''

  const schedule = await query<{
    id: string
    meter: string
    installation: string
    toi: string
    note: string
    csd: string
    envelope_seal: string
    cover_seal: string
    meter_reading: string
    installation_wrong: boolean | null
    previous_installation: string | null
    toi_wrong: boolean | null
    previous_toi: string | null
    note_wrong: boolean | null
    previous_note: string | null
    source: string
    scheduled_at: Date
    inspection_wpa_meter: string | null
    inspection_wpa_lacre: string | null
    inspection_wpa_cover_seal: string | null
    inspection_wpa_cover_seal_2: string | null
    inspection_wpa_reading: string | null
    inspection_observations: string | null
    envelope_photo: string | null
    inspection_schedule_lacre: string | null
    inspection_schedule_meter: string | null
    inspection_analysis_completed_at: Date | null
    inspection_analysis_block_reason: string | null
    inspection_analysis_blocked_at: Date | null
    inspection_csm_physical_only: boolean
  }>(
    `SELECT id, meter, installation, toi, note, csd, envelope_seal, cover_seal, meter_reading, source, scheduled_at,
            installation_wrong, previous_installation, toi_wrong, previous_toi, note_wrong, previous_note,
            envelope_photo, inspection_wpa_meter, inspection_wpa_lacre, inspection_wpa_cover_seal,
            inspection_wpa_cover_seal_2, inspection_wpa_reading, inspection_observations,
            inspection_schedule_lacre, inspection_schedule_meter, inspection_analysis_completed_at,
            inspection_analysis_block_reason, inspection_analysis_blocked_at,
            inspection_csm_physical_only
     FROM meter_schedules WHERE id = $1`,
    [meterScheduleId],
  )
  if (!schedule.rows[0]) {
    res.status(404).json({ error: 'Agendamento não encontrado.' })
    return
  }

  const envelopeEvidence = await loadEnvelopeEvidenceForSchedule(meterScheduleId)
  const registeredMeter = schedule.rows[0].meter
  const registeredLacre =
    schedule.rows[0].envelope_seal?.trim() || envelopeEvidence.seal || null
  const envelopePhoto =
    schedule.rows[0].envelope_photo?.trim() || envelopeEvidence.photo || null
  const registeredCoverSeal = schedule.rows[0].cover_seal || null
  const registeredReading = schedule.rows[0].meter_reading || null
  const registry = await query<{ meter: string; status: string; received_at: Date | null }>(
    `SELECT meter, status, received_at
     FROM meter_registry
     WHERE ${NORMALIZED_METER_SQL} = $1
     LIMIT 1`,
    [normalizeScheduleMeter(registeredMeter)],
  )
  const labRow = registry.rows[0]
  const labEntradaGiven = Boolean(labRow?.received_at)
  const scheduleIds = await listEntradaScheduleIdsForSchedule(meterScheduleId)
  const documentScheduleIds = scheduleIds.length ? scheduleIds : [meterScheduleId]

  const result = await query<Omit<InspectionDocumentRow, 'file_data'>>(
    `SELECT DISTINCT ON (d.doc_type)
            d.id, d.meter_schedule_id, d.doc_type, d.file_name, d.extracted_meter, d.extracted_meter_retirado,
            d.extracted_lacre,
            d.extracted_cover_seal, d.extracted_cover_seal_2, d.extracted_reading, d.extracted_scheduled_at,
            d.extracted_installation, d.extracted_toi, d.extracted_note, d.extracted_client,
            d.extracted_fields_manual, d.document_manual, d.blocked, d.block_reason, d.created_at, d.created_by_user_id,
            u.registration AS created_by_registration, u.name AS created_by_name
     FROM meter_inspection_documents d
     LEFT JOIN users u ON u.id = d.created_by_user_id
     WHERE d.meter_schedule_id = ANY($1::text[])
     ORDER BY d.doc_type, d.created_at DESC`,
    [documentScheduleIds],
  )

  const userCanManage = await canManageInspectionDocuments(req)
  const deletable = await assertInspectionDocumentDeletable(meterScheduleId)
  const canDelete = userCanManage && deletable.ok
  const deleteBlockedReason =
    userCanManage && !deletable.ok ? deletable.error : null
  const scheduleDateLabel = formatAvailableSlot(schedule.rows[0].scheduled_at)
  const scheduleDateAdjustment = await query<{ adjusted: boolean }>(
    `SELECT EXISTS(
       SELECT 1 FROM toi_schedule_deviations
       WHERE meter_schedule_id = ANY($1::text[])
     ) AS adjusted`,
    [documentScheduleIds],
  )
  const scheduleDateAdjusted = Boolean(scheduleDateAdjustment.rows[0]?.adjusted)

  enqueueRepairExtractedClient(result.rows)
  await backfillMissingExtractions(result.rows)
  await repairEncontradoReading(result.rows)
  await repairMeterToiCollisions(
    result.rows,
    registeredMeter,
    registeredLacre,
  )
  await repairMisclassifiedInspectionDocuments(
    result.rows,
    registeredMeter,
    registeredLacre,
  )
  await repairExtractedNote(result.rows, schedule.rows[0].note)
  const presence = await loadDocTypePresence(meterScheduleId)
  const scheduleMeterFields = await loadScheduleMeterConferenceFields(
    meterScheduleId,
    registeredMeter,
    schedule.rows[0].inspection_schedule_meter,
  )
  const effectiveScheduleMeter = scheduleMeterFields.scheduleMeter || registeredMeter
  const skipScheduleLacre =
    isWpaNotApplicable(schedule.rows[0].inspection_wpa_lacre) ||
    isWpaNotApplicable(schedule.rows[0].inspection_schedule_lacre)
  const evaluationLacre = skipScheduleLacre
    ? 'nao_aplicavel'
    : expectedEnvelopeSealForEvaluation(
        registeredLacre,
        schedule.rows[0].inspection_schedule_lacre,
      )

  res.json({
    meter: registeredMeter,
    registeredInstallation: schedule.rows[0].installation?.trim() || null,
    registeredNote: schedule.rows[0].note?.trim() || null,
    registeredToi: schedule.rows[0].toi?.trim() || null,
    registeredCsd: schedule.rows[0].csd?.trim() || null,
    installationMark: schedule.rows[0].installation_wrong ? 'adjusted' : null,
    previousInstallation: schedule.rows[0].previous_installation?.trim() || null,
    toiMark: schedule.rows[0].toi_wrong ? 'adjusted' : null,
    previousToi: schedule.rows[0].previous_toi?.trim() || null,
    noteMark: schedule.rows[0].note_wrong ? 'adjusted' : null,
    previousNote: schedule.rows[0].previous_note?.trim() || null,
    registeredLacre,
    registeredCoverSeal,
    registeredReading,
    envelopePhoto,
    conference: {
      campoMeter: pickSavedWpa(schedule.rows[0].inspection_wpa_meter),
      campoLacre: pickSavedWpa(schedule.rows[0].inspection_wpa_lacre),
      campoCoverSeal: pickSavedWpa(schedule.rows[0].inspection_wpa_cover_seal),
      campoCoverSeal2: pickSavedWpa(schedule.rows[0].inspection_wpa_cover_seal_2),
      campoReading: pickSavedWpa(schedule.rows[0].inspection_wpa_reading),
      campoScheduleDate: null,
      scheduleMeter: scheduleMeterFields.scheduleMeter,
      scheduleMeterOriginal: scheduleMeterFields.scheduleMeterOriginal,
      scheduleMeterAdjusted: scheduleMeterFields.scheduleMeterAdjusted,
      scheduleLacre: resolveDisplayedScheduleLacre(
        schedule.rows[0].inspection_schedule_lacre,
        registeredLacre,
      ),
      scheduleCoverSeal: registeredCoverSeal,
      scheduleReading: registeredReading,
      scheduleScheduleDate: scheduleDateLabel,
      labMeter: labEntradaGiven ? labRow?.meter ?? null : null,
      labLacre: null,
      labCoverSeal: null,
      labReading: null,
      labScheduleDate: null,
      scheduleDateAdjusted,
    },
    meterScheduleId,
    documents: result.rows.map((row) =>
      mapInspectionDocumentRow(
        row,
        row.created_by_registration,
        effectiveScheduleMeter,
        registeredLacre,
        registeredCoverSeal,
        registeredReading,
        evaluationLacre,
      ),
    ),
    complete: presence.complete,
    hasToi: presence.hasToi,
    hasComunicado: presence.hasComunicado,
    canDelete,
    deleteBlockedReason,
    photos: await loadInspectionPhotos(meterScheduleId),
    canManagePhotos: userCanManage,
    canEditWpa: userCanManage,
    documentObservations: await loadDocumentObservations(result.rows),
    observations: schedule.rows[0].inspection_observations ?? '',
    analysisCompleted: Boolean(schedule.rows[0].inspection_analysis_completed_at),
    analysisCompletedAt: schedule.rows[0].inspection_analysis_completed_at?.toISOString() ?? null,
    analysisBlocked: Boolean(schedule.rows[0].inspection_analysis_block_reason?.trim()),
    analysisBlockReason: schedule.rows[0].inspection_analysis_block_reason?.trim() || null,
    analysisBlockedAt: schedule.rows[0].inspection_analysis_blocked_at?.toISOString() ?? null,
    csmPhysicalOnly: schedule.rows[0].inspection_csm_physical_only === true,
  })
}

export async function getScheduleEntryComparisons(req: Request, res: Response) {
  const meterScheduleId = typeof req.params.id === 'string' ? req.params.id : ''

  const schedule = await query<{
    id: string
    source: string
    scheduled_at: Date
    installation: string
    toi: string
    note: string
    csd: string
    partner_name: string
    partner_registration: string
    toi_collaborator1_name: string
    toi_collaborator1_registration: string
    toi_collaborator2_name: string
    toi_collaborator2_registration: string
    client_present: string
    scheduling_notes: string
  }>(
    `SELECT id, source, scheduled_at, installation, toi, note, csd,
            partner_name, partner_registration,
            toi_collaborator1_name, toi_collaborator1_registration,
            toi_collaborator2_name, toi_collaborator2_registration,
            client_present, scheduling_notes
     FROM meter_schedules WHERE id = $1`,
    [meterScheduleId],
  )
  if (!schedule.rows[0]) {
    res.status(404).json({ error: 'Agendamento não encontrado.' })
    return
  }

  const documents = await query<
    Pick<
      InspectionDocumentRow,
      | 'id'
      | 'doc_type'
      | 'extracted_cover_seal'
      | 'extracted_reading'
      | 'extracted_scheduled_at'
      | 'extracted_installation'
      | 'extracted_toi'
      | 'extracted_note'
      | 'extracted_client'
      | 'extracted_lacre'
      | 'extracted_fields_manual'
      | 'document_manual'
    >
  >(
    `SELECT id, doc_type, extracted_cover_seal, extracted_reading, extracted_scheduled_at,
            extracted_installation, extracted_toi, extracted_note, extracted_client, extracted_lacre, extracted_fields_manual, document_manual
     FROM meter_inspection_documents
     WHERE meter_schedule_id = $1`,
    [meterScheduleId],
  )

  await repairExtractedClient(documents.rows)
  await repairExtractedNote(documents.rows, schedule.rows[0].note)
  await repairExtractedLacre(documents.rows)

  const toiExtraction = pickToiExtractionRow(documents.rows)
  const extractedNote = pickExtractedNote(documents.rows, schedule.rows[0].note)
  const extractedClient = pickExtractedClient(documents.rows)
  const extractedLacre = pickExtractedLacre(documents.rows)
  const extractedReading = pickExtractedReading(documents.rows)
  const comparisons = buildScheduleEntryComparisons(
    schedule.rows[0],
    toiExtraction
      ? { ...toiExtraction, extracted_note: extractedNote }
      : {
          extracted_installation: null,
          extracted_toi: null,
          extracted_note: extractedNote,
        },
    pickExtractedScheduledAt(documents.rows),
  )

  res.json({ meterScheduleId, comparisons, extractedClient, extractedLacre, extractedReading })
}

export async function getScheduleExtractedClient(req: Request, res: Response) {
  const meterScheduleId = typeof req.params.id === 'string' ? req.params.id : ''

  const documents = await query<{
    id: string
    doc_type: InspectionDocumentType
    extracted_client: string | null
    extracted_reading: string | null
    extracted_fields_manual: boolean | null
    document_manual: boolean | null
  }>(
    `SELECT id, doc_type, extracted_client, extracted_reading, extracted_fields_manual, document_manual
     FROM meter_inspection_documents
     WHERE meter_schedule_id = $1`,
    [meterScheduleId],
  )

  enqueueRepairExtractedClient(documents.rows)

  res.json({
    extractedClient: pickExtractedClient(documents.rows),
    extractedReading: pickExtractedReading(documents.rows),
    pending: hasPendingClientRepair(documents.rows),
  })
}

export async function downloadInspectionDocument(req: Request, res: Response) {
  const meterScheduleId = typeof req.params.id === 'string' ? req.params.id : ''
  const docType = typeof req.params.docType === 'string' ? req.params.docType : ''

  const result = await query<{ file_name: string; file_data: Buffer }>(
    `SELECT file_name, file_data FROM meter_inspection_documents
     WHERE meter_schedule_id = $1 AND doc_type = $2`,
    [meterScheduleId, docType],
  )

  if (!result.rows[0]) {
    res.status(404).json({ error: 'Documento de inspeção não encontrado.' })
    return
  }

  const { file_name, file_data } = result.rows[0]
  const safeName = file_name.replace(/[^\w.\-() ]+/g, '_')
  const asDownload = req.query.download === '1' || req.query.download === 'true'

  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader(
    'Content-Disposition',
    `${asDownload ? 'attachment' : 'inline'}; filename="${safeName}"`,
  )
  res.send(file_data)
}

export async function deleteInspectionDocument(req: Request, res: Response) {
  const meterScheduleId = typeof req.params.id === 'string' ? req.params.id : ''
  const docType = typeof req.params.docType === 'string' ? req.params.docType : ''

  if (!VALID_INSPECTION_DOC_TYPES.has(docType as InspectionDocumentType)) {
    res.status(400).json({ error: 'Tipo de documento inválido.' })
    return
  }

  if (!(await canManageInspectionDocuments(req))) {
    res.status(403).json({
      error: 'Somente administradores e usuários do Laboratório de Medição podem excluir documentos.',
    })
    return
  }

  const deletable = await assertInspectionDocumentDeletable(meterScheduleId)
  if (!deletable.ok) {
    res.status(409).json({ error: deletable.error })
    return
  }

  const existing = await findInspectionDocumentForDeletion(meterScheduleId, docType)

  if (!existing) {
    res.status(404).json({ error: 'Documento de inspeção não encontrado.' })
    return
  }

  await query(`DELETE FROM meter_inspection_documents WHERE id = $1`, [existing.id])

  await writeAuditLog(req, {
    action: 'delete',
    entityType: 'meter_inspection_document',
    entityId: existing.id,
    summary: `Documento de inspeção (${docType}) removido do agendamento ${existing.meter_schedule_id}`,
    metadata: { meterScheduleId: existing.meter_schedule_id, docType },
  })

  res.json({ ok: true, meterScheduleId: existing.meter_schedule_id })
}

export async function deleteAllInspectionDocuments(req: Request, res: Response) {
  const meterScheduleId = typeof req.params.id === 'string' ? req.params.id : ''
  if (!meterScheduleId) {
    res.status(400).json({ error: 'Agendamento inválido.' })
    return
  }

  if (!(await canManageInspectionDocuments(req))) {
    res.status(403).json({
      error: 'Somente administradores e usuários do Laboratório de Medição podem excluir documentos.',
    })
    return
  }

  const deletable = await assertInspectionDocumentDeletable(meterScheduleId)
  if (!deletable.ok) {
    res.status(409).json({ error: deletable.error })
    return
  }

  const scheduleIds = await listEntradaScheduleIdsForSchedule(meterScheduleId)
  const ids = scheduleIds.length ? scheduleIds : [meterScheduleId]
  const existing = await query<{ id: string; doc_type: string; meter_schedule_id: string }>(
    `SELECT id, doc_type, meter_schedule_id
     FROM meter_inspection_documents
     WHERE meter_schedule_id = ANY($1::text[])`,
    [ids],
  )
  if (!existing.rows.length) {
    res.status(404).json({ error: 'Documento de inspeção não encontrado.' })
    return
  }

  await query(
    `DELETE FROM meter_inspection_documents WHERE id = ANY($1::text[])`,
    [existing.rows.map((row) => row.id)],
  )

  await writeAuditLog(req, {
    action: 'delete',
    entityType: 'meter_inspection_document',
    entityId: existing.rows[0].id,
    summary: `Documento(s) de inspeção removido(s) do agendamento ${meterScheduleId}`,
    metadata: {
      meterScheduleId,
      deleted: existing.rows.map((row) => ({ id: row.id, docType: row.doc_type })),
    },
  })

  res.json({ ok: true, meterScheduleId, deleted: existing.rows.length })
}

export async function listInspectionPendencias(req: Request, res: Response) {
  const forUserId =
    typeof req.query.forUserId === 'string' && req.query.forUserId.trim()
      ? req.query.forUserId.trim()
      : ''
  const scopeUserId = pontoFocalScopeUserId(req.user?.role, req.user?.id, forUserId)

  let csdNames: string[] | null = null
  if (scopeUserId && !(await isPontoFocalProfileUser(scopeUserId))) {
    csdNames = await resolvePontoFocalCsdNames(scopeUserId)
  }

  if (csdNames !== null && csdNames.length === 0) {
    res.json({ pendencias: [], pendingCount: 0, documentados: [], byScheduleId: {} })
    return
  }

  const params: unknown[] = [ENTRADA_TRAIL_STEP]
  let csdFilter = ''
  if (csdNames !== null) {
    params.push(csdNames.map((name) => name.toUpperCase()))
    csdFilter = `AND UPPER(TRIM(ms.csd)) = ANY($${params.length}::text[])`
  }

  const schedules = await query<{
    id: string
    meter: string
    installation: string
    csd: string
    scheduled_at: Date
    trail_step: string
    envelope_seal: string | null
    cover_seal: string | null
    meter_reading: string | null
    toi: string
    note: string
    source: string
    inspection_schedule_lacre: string | null
    inspection_wpa_meter: string | null
    inspection_wpa_lacre: string | null
    inspection_wpa_cover_seal: string | null
    inspection_wpa_cover_seal_2: string | null
    inspection_wpa_reading: string | null
    inspection_analysis_block_reason: string | null
    responsible_user_id: string | null
    responsible_name: string | null
    responsible_registration: string | null
    responsible_work_subtype: string | null
  }>(
    `SELECT ms.id,
            ms.meter,
            ms.installation,
            ms.csd,
            ms.scheduled_at,
            ms.trail_step,
            ms.envelope_seal,
            ms.cover_seal,
            ms.meter_reading,
            ms.toi,
            ms.note,
            ms.source,
            ms.inspection_schedule_lacre,
            ms.inspection_wpa_meter,
            ms.inspection_wpa_lacre,
            ms.inspection_wpa_cover_seal,
            ms.inspection_wpa_cover_seal_2,
            ms.inspection_wpa_reading,
            ms.inspection_analysis_block_reason,
            c.responsible_user_id,
            u.name AS responsible_name,
            u.registration AS responsible_registration,
            u.work_subtype AS responsible_work_subtype
     FROM meter_schedules ms
     LEFT JOIN csds c ON c.name = ms.csd
     LEFT JOIN users u ON u.id = c.responsible_user_id
     WHERE (ms.trail_step = $1
        OR EXISTS (
          SELECT 1 FROM meter_inspection_documents d
          WHERE d.meter_schedule_id = ms.id
        ))
     AND ms.delay_dismissed_at IS NULL
     ${csdFilter}
     ORDER BY ms.scheduled_at ASC`,
    params,
  )

  const scheduleIds = schedules.rows.map((row) => row.id)
  const documents = scheduleIds.length
    ? await query<
        DocumentForInspectionAggregate & {
          meter_schedule_id: string
        }
      >(
        `SELECT meter_schedule_id, doc_type, extracted_meter, extracted_meter_retirado, extracted_lacre,
                extracted_cover_seal, extracted_reading,
                extracted_installation, extracted_toi, extracted_note
         FROM meter_inspection_documents
         WHERE meter_schedule_id = ANY($1::text[])`,
        [scheduleIds],
      )
    : { rows: [] as Array<DocumentForInspectionAggregate & { meter_schedule_id: string }> }

  const docsByScheduleId = new Map<string, DocumentForInspectionAggregate[]>()
  for (const doc of documents.rows) {
    const list = docsByScheduleId.get(doc.meter_schedule_id) ?? []
    list.push(doc)
    docsByScheduleId.set(doc.meter_schedule_id, list)
  }

  const byScheduleId: Record<string, InspectionSummary> = {}
  const pendencias = []
  const documentados = []
  const wrongDocumentSync: Array<{
    scheduleId: string
    meter: string
    wrongDocument: boolean
    hasDocuments: boolean
  }> = []

  for (const row of schedules.rows) {
    const documentsForSchedule = docsByScheduleId.get(row.id) ?? []
    const summary = withAnalysisBlock(
      aggregateInspectionForSchedule(row, documentsForSchedule),
      row.inspection_analysis_block_reason,
    )
    byScheduleId[row.id] = summary
    wrongDocumentSync.push({
      scheduleId: row.id,
      meter: row.meter,
      wrongDocument: summary.wrongDocument,
      hasDocuments: documentsForSchedule.length > 0,
    })

    const base = {
      id: row.id,
      meter: row.meter,
      installation: row.installation,
      toi: row.toi,
      note: row.note,
      csd: row.csd,
      scheduledAt: row.scheduled_at.toISOString(),
      trailStep: row.trail_step,
      responsibleUserId: row.responsible_user_id,
      responsibleName: row.responsible_name,
      responsibleRegistration: row.responsible_registration,
      responsibleWorkSubtype: row.responsible_work_subtype,
      missingToi: !summary.hasToi,
      missingComunicado: !summary.hasComunicado,
      hasToi: summary.hasToi,
      hasComunicado: summary.hasComunicado,
      anyBlocked: summary.anyBlocked,
      blockReasons: summary.blockReasons,
    }

    if (!(summary.hasToi && summary.hasComunicado) || summary.wrongDocument) {
      pendencias.push(base)
    }
    if (summary.hasToi || summary.hasComunicado) {
      documentados.push(base)
    }
  }

  try {
    await syncWrongInspectionDocumentDeviations(wrongDocumentSync)
  } catch (error) {
    console.error('Não foi possível sincronizar desvios de documento inserido errado.', error)
  }

  res.json({
    pendencias,
    pendingCount: pendencias.length,
    documentados,
    byScheduleId,
  })
}

export async function listWpaAnalysisMeters(req: Request, res: Response) {
  const forUserId =
    typeof req.query.forUserId === 'string' && req.query.forUserId.trim()
      ? req.query.forUserId.trim()
      : ''
  const scopeUserId = pontoFocalScopeUserId(req.user?.role, req.user?.id, forUserId)

  let csdNames: string[] | null = null
  if (scopeUserId) {
    csdNames = await resolvePontoFocalCsdNames(scopeUserId)
  }

  if (csdNames !== null && csdNames.length === 0) {
    res.json({ meters: [] })
    return
  }

  const analyzed =
    req.query.status === 'analyzed' ||
    req.query.analyzed === '1' ||
    req.query.analyzed === 'true'
  const blocked =
    req.query.status === 'blocked' ||
    req.query.blocked === '1' ||
    req.query.blocked === 'true'

  const params: unknown[] = []
  let csdFilter = ''
  if (csdNames !== null) {
    params.push(csdNames.map((name) => name.toUpperCase()))
    csdFilter = `AND UPPER(TRIM(ms.csd)) = ANY($${params.length}::text[])`
  }

  const analyzedFilter = analyzed
    ? `AND ms.inspection_analysis_completed_at IS NOT NULL`
    : blocked
      ? `AND ms.inspection_analysis_completed_at IS NULL
         AND NULLIF(TRIM(ms.inspection_analysis_block_reason), '') IS NOT NULL`
      : `AND ms.inspection_analysis_completed_at IS NULL
         AND NULLIF(TRIM(ms.inspection_analysis_block_reason), '') IS NULL`
  const orderBy = analyzed
    ? 'ms.inspection_analysis_completed_at DESC, ms.scheduled_at ASC'
    : blocked
      ? 'ms.inspection_analysis_blocked_at DESC NULLS LAST, ms.scheduled_at ASC'
      : 'ms.scheduled_at ASC'

  const schedules = await query<{
    id: string
    meter: string
    installation: string
    csd: string
    scheduled_at: Date
    trail_step: string
    envelope_seal: string | null
    cover_seal: string | null
    meter_reading: string | null
    toi: string
    note: string
    source: string
    responsible_user_id: string | null
    responsible_name: string | null
    responsible_registration: string | null
    responsible_work_subtype: string | null
    inspection_analysis_completed_at: Date | null
    analysis_completed_by_name: string | null
    inspection_schedule_lacre: string | null
    inspection_wpa_meter: string | null
    inspection_wpa_lacre: string | null
    inspection_wpa_cover_seal: string | null
    inspection_wpa_cover_seal_2: string | null
    inspection_wpa_reading: string | null
    inspection_analysis_block_reason: string | null
    inspection_analysis_blocked_at: Date | null
    inspection_csm_physical_only: boolean
  }>(
    `SELECT ms.id,
            ms.meter,
            ms.installation,
            ms.csd,
            ms.scheduled_at,
            ms.trail_step,
            ms.envelope_seal,
            ms.cover_seal,
            ms.meter_reading,
            ms.toi,
            ms.note,
            ms.source,
            ms.inspection_schedule_lacre,
            ms.inspection_wpa_meter,
            ms.inspection_wpa_lacre,
            ms.inspection_wpa_cover_seal,
            ms.inspection_wpa_cover_seal_2,
            ms.inspection_wpa_reading,
            ms.inspection_analysis_block_reason,
            ms.inspection_analysis_blocked_at,
            ms.inspection_csm_physical_only,
            c.responsible_user_id,
            u.name AS responsible_name,
            u.registration AS responsible_registration,
            u.work_subtype AS responsible_work_subtype,
            ms.inspection_analysis_completed_at,
            completer.name AS analysis_completed_by_name
     FROM meter_schedules ms
     LEFT JOIN csds c ON c.name = ms.csd
     LEFT JOIN users u ON u.id = c.responsible_user_id
     LEFT JOIN users completer ON completer.id = ms.inspection_analysis_completed_by_user_id
     WHERE EXISTS (
       SELECT 1 FROM meter_inspection_documents d
       WHERE d.meter_schedule_id = ms.id
     )
     AND ms.delay_dismissed_at IS NULL
     ${analyzedFilter}
     ${csdFilter}
     ORDER BY ${orderBy}`,
    params,
  )

  const scheduleIds = schedules.rows.map((row) => row.id)
  const documents = scheduleIds.length
    ? await query<
        DocumentForInspectionAggregate & {
          id: string
          meter_schedule_id: string
          extracted_fields_manual: boolean | null
        }
      >(
        `SELECT id, meter_schedule_id, doc_type, extracted_meter, extracted_meter_retirado, extracted_lacre,
                extracted_cover_seal, extracted_reading,
                extracted_installation, extracted_toi, extracted_note, extracted_fields_manual
         FROM meter_inspection_documents
         WHERE meter_schedule_id = ANY($1::text[])`,
        [scheduleIds],
      )
    : { rows: [] as Array<DocumentForInspectionAggregate & { id: string; meter_schedule_id: string; extracted_fields_manual: boolean | null }> }

  const docsByScheduleId = new Map<string, DocumentForInspectionAggregate[]>()
  for (const doc of documents.rows) {
    const list = docsByScheduleId.get(doc.meter_schedule_id) ?? []
    list.push(doc)
    docsByScheduleId.set(doc.meter_schedule_id, list)
  }

  const meters = []
  const wrongDocumentSync: Array<{
    scheduleId: string
    meter: string
    wrongDocument: boolean
    hasDocuments: boolean
  }> = []
  for (const row of schedules.rows) {
    const documentsForSchedule = docsByScheduleId.get(row.id) ?? []
    const summary = withAnalysisBlock(
      aggregateInspectionForSchedule(row, documentsForSchedule),
      row.inspection_analysis_block_reason,
    )
    wrongDocumentSync.push({
      scheduleId: row.id,
      meter: row.meter,
      wrongDocument: summary.wrongDocument,
      hasDocuments: documentsForSchedule.length > 0,
    })

    meters.push({
      id: row.id,
      meter: row.meter,
      installation: row.installation,
      toi: row.toi,
      note: row.note,
      csd: row.csd,
      scheduledAt: row.scheduled_at.toISOString(),
      trailStep: row.trail_step,
      responsibleUserId: row.responsible_user_id,
      responsibleName: row.responsible_name,
      responsibleRegistration: row.responsible_registration,
      responsibleWorkSubtype: row.responsible_work_subtype,
      missingToi: !summary.hasToi,
      missingComunicado: !summary.hasComunicado,
      hasToi: summary.hasToi,
      hasComunicado: summary.hasComunicado,
      hasDocument: documentsForSchedule.length > 0,
      anyBlocked: summary.anyBlocked,
      blockReasons: summary.blockReasons,
      analysisCompletedAt: row.inspection_analysis_completed_at?.toISOString() ?? null,
      analysisCompletedByName: row.analysis_completed_by_name,
      analysisBlocked: Boolean(row.inspection_analysis_block_reason?.trim()),
      analysisBlockReason: row.inspection_analysis_block_reason?.trim() || null,
      analysisBlockedAt: row.inspection_analysis_blocked_at?.toISOString() ?? null,
      csmPhysicalOnly: row.inspection_csm_physical_only === true,
    })
  }

  try {
    await syncWrongInspectionDocumentDeviations(wrongDocumentSync)
  } catch (error) {
    console.error('Não foi possível sincronizar desvios de documento inserido errado.', error)
  }

  res.json({ meters })
}

function isWpaIncompatible(value: string | null | undefined) {
  return value?.trim() === 'nao_compativel'
}

function hasInspectionText(value: string | null | undefined) {
  return Boolean(value?.trim())
}

function firstFilledDocumentField<T extends { doc_type: string }>(
  rows: T[],
  read: (row: T) => string | null | undefined,
) {
  const preferredOrder = ['ambos', 'toi', 'comunicado']
  for (const docType of preferredOrder) {
    const row = rows.find((item) => item.doc_type === docType)
    const value = row ? read(row)?.trim() : ''
    if (value) return value
  }
  for (const row of rows) {
    const value = read(row)?.trim()
    if (value) return value
  }
  return null
}

export async function loadInspectionAnalysisStatusByMeter(meters: string[]) {
  const normalizedMeters = [
    ...new Set(meters.map((meter) => normalizeScheduleMeter(meter)).filter(Boolean)),
  ]
  const result = new Map<
    string,
    { analyzed: boolean; blocked: boolean; analysisBlocked: boolean }
  >()
  if (!normalizedMeters.length) return result

  const schedules = await query<{
    norm: string
    inspection_analysis_completed_at: Date | null
    inspection_analysis_block_reason: string | null
  }>(
    `SELECT DISTINCT ON (${NORMALIZED_METER_SQL})
            ${NORMALIZED_METER_SQL} AS norm,
            inspection_analysis_completed_at,
            inspection_analysis_block_reason
     FROM meter_schedules
     WHERE delay_dismissed_at IS NULL
       AND ${NORMALIZED_METER_SQL} = ANY($1::text[])
     ORDER BY ${NORMALIZED_METER_SQL}, created_at DESC`,
    [normalizedMeters],
  )
  const summaries = await loadInspectionSummariesByNorm(normalizedMeters)

  for (const row of schedules.rows) {
    const summary = summaries.get(row.norm)
    const analysisBlocked = Boolean(row.inspection_analysis_block_reason?.trim())
    result.set(row.norm, {
      analyzed: Boolean(row.inspection_analysis_completed_at),
      blocked: Boolean(summary?.anyBlocked) || analysisBlocked,
      analysisBlocked,
    })
  }

  for (const norm of normalizedMeters) {
    if (!result.has(norm)) {
      result.set(norm, { analyzed: false, blocked: true, analysisBlocked: false })
    }
  }

  return result
}

async function evaluateInspectionAnalysisCompletion(
  meterScheduleId: string,
  options?: { csmPhysicalOnly?: boolean },
) {
  const schedule = await query<{
    id: string
    meter: string
    installation: string
    envelope_seal: string
    cover_seal: string
    meter_reading: string
    toi: string
    note: string
    source: string
    scheduled_at: Date
    inspection_wpa_meter: string | null
    inspection_wpa_lacre: string | null
    inspection_wpa_cover_seal: string | null
    inspection_wpa_cover_seal_2: string | null
    inspection_wpa_reading: string | null
    inspection_schedule_lacre: string | null
    inspection_schedule_meter: string | null
    inspection_analysis_completed_at: Date | null
    inspection_csm_physical_only: boolean
  }>(
    `SELECT id, meter, installation, envelope_seal, cover_seal, meter_reading, toi, note, source, scheduled_at,
            inspection_wpa_meter, inspection_wpa_lacre, inspection_wpa_cover_seal,
            inspection_wpa_cover_seal_2, inspection_wpa_reading, inspection_schedule_lacre,
            inspection_schedule_meter, inspection_analysis_completed_at, inspection_csm_physical_only
     FROM meter_schedules WHERE id = $1`,
    [meterScheduleId],
  )
  const row = schedule.rows[0]
  if (!row) {
    return { ready: false, reasons: ['Agendamento não encontrado.'], csmPhysicalOnly: false }
  }
  if (row.inspection_analysis_completed_at) {
    return {
      ready: true,
      reasons: [] as string[],
      csmPhysicalOnly: row.inspection_csm_physical_only === true,
    }
  }

  const scheduleIds = await listEntradaScheduleIdsForSchedule(meterScheduleId)
  const documentScheduleIds = scheduleIds.length ? scheduleIds : [meterScheduleId]
  const documents = await query<
    DocumentForInspectionAggregate & {
      extracted_cover_seal_2: string | null
      extracted_scheduled_at: string | null
      document_manual: boolean | null
      blocked: boolean
      block_reason: string | null
    }
  >(
    `SELECT DISTINCT ON (doc_type)
            doc_type, extracted_meter, extracted_meter_retirado, extracted_lacre,
            extracted_cover_seal, extracted_cover_seal_2, extracted_reading, extracted_scheduled_at,
            extracted_installation, extracted_toi, extracted_note, document_manual, blocked, block_reason
     FROM meter_inspection_documents
     WHERE meter_schedule_id = ANY($1::text[])
     ORDER BY doc_type, created_at DESC`,
    [documentScheduleIds],
  )

  const presence = await loadDocTypePresence(meterScheduleId)
  const csmPhysicalOnly = options?.csmPhysicalOnly === true && presence.hasToi && !presence.hasComunicado
  const reasons: string[] = []
  if (!presence.hasToi) reasons.push('Anexe o TOI.')
  if (!presence.hasComunicado && !csmPhysicalOnly) reasons.push('Anexe o CSM.')

  const scheduleMeterFields = await loadScheduleMeterConferenceFields(
    meterScheduleId,
    row.meter,
    row.inspection_schedule_meter,
  )
  const envelopeEvidence = await loadEnvelopeEvidenceForSchedule(meterScheduleId)
  const scheduleLacre = resolveDisplayedScheduleLacre(
    row.inspection_schedule_lacre,
    row.envelope_seal?.trim() || envelopeEvidence.seal,
  )
  const scheduleDateLabel = formatAvailableSlot(row.scheduled_at)

  const summary = aggregateInspectionForSchedule(row, documents.rows)
  const documentManual =
    documents.rows.length > 0 && documents.rows.every((doc) => doc.document_manual === true)
  const ignorable = notApplicableWaivers(row)
  if (!documentManual && summary.anyBlocked && summary.blockReasons) {
    for (const reason of summary.blockReasons.split('|')) {
      const trimmed = reason.trim()
      if (!trimmed || isIgnorableRegisteredDivergence(trimmed, ignorable)) continue
      if (meterDivergenceWaivedByConference(trimmed, row.inspection_wpa_meter)) continue
      const documentLacre = documents.rows.find((doc) => doc.extracted_lacre?.trim())?.extracted_lacre
      if (sealDivergenceResolved(trimmed, documentLacre, scheduleLacre)) continue
      reasons.push(trimmed)
    }
  }

  const wpaFields: Array<[string, string | null]> = [
    ['medidor', pickSavedWpa(row.inspection_wpa_meter)],
    ['lacre do invólucro', pickSavedWpa(row.inspection_wpa_lacre)],
    ['lacre da tampa', pickSavedWpa(row.inspection_wpa_cover_seal)],
    ['leitura', pickSavedWpa(row.inspection_wpa_reading)],
  ]
  const coverSeal2Document = documents.rows.find((doc) => doc.extracted_cover_seal_2?.trim())
  if (coverSeal2Document) {
    wpaFields.push(['lacre da tampa (2)', pickSavedWpa(row.inspection_wpa_cover_seal_2)])
  }
  for (const [label, value] of wpaFields) {
    if (!value) reasons.push(`Análise WPA incompleta: falta ${label}.`)
    else if (isWpaIncompatible(value)) reasons.push(`WPA incompatível: ${label}.`)
  }

  const hasToiDocument = documents.rows.some((doc) => {
    const docType = effectiveInspectionDocType(doc)
    return docType === 'toi' || docType === 'ambos'
  })
  const documentoMeter = firstFilledDocumentField(
    documents.rows,
    (doc) => doc.extracted_meter_retirado?.trim() || doc.extracted_meter?.trim() || null,
  )
  if (!documentManual && !hasInspectionText(documentoMeter)) {
    reasons.push('Medidor retirado não informado no documento.')
  }
  if (!documentManual && hasToiDocument) {
    if (!hasInspectionText(firstFilledDocumentField(documents.rows, (doc) => doc.extracted_lacre))) {
      reasons.push('Lacre do invólucro não informado no documento.')
    }
    if (
      !hasInspectionText(firstFilledDocumentField(documents.rows, (doc) => doc.extracted_cover_seal))
    ) {
      reasons.push('Lacre da tampa não informado no documento.')
    }
  }
  if (
    !documentManual &&
    !hasInspectionText(firstFilledDocumentField(documents.rows, (doc) => doc.extracted_reading))
  ) {
    reasons.push('Leitura não informada no documento.')
  }

  for (const doc of documents.rows) {
    if (documentManual) continue
    if (doc.blocked && doc.block_reason) {
      if (isIgnorableRegisteredDivergence(doc.block_reason, ignorable)) continue
      if (meterDivergenceWaivedByConference(doc.block_reason, row.inspection_wpa_meter)) continue
      if (
        sealDivergenceResolved(
          doc.block_reason,
          doc.extracted_lacre,
          scheduleLacre,
        )
      ) {
        continue
      }
      reasons.push(doc.block_reason)
    }
  }

  if (!documentManual && !hasInspectionText(pickExtractedScheduledAt(documents.rows))) {
    reasons.push('Data de agendamento não informada no documento.')
  }
  if (!hasInspectionText(scheduleMeterFields.scheduleMeter)) {
    reasons.push('Medidor não informado no agendamento.')
  }
  if (!hasInspectionText(scheduleLacre)) {
    reasons.push('Lacre do invólucro não informado no agendamento.')
  }
  if (!hasInspectionText(scheduleDateLabel)) {
    reasons.push('Data de agendamento não informada no cadastro.')
  }

  const uniqueReasons = [...new Set(reasons.map((item) => item.trim()).filter(Boolean))].filter(
    (reason) => !isIgnorableRegisteredDivergence(reason, ignorable),
  )
  return { ready: uniqueReasons.length === 0, reasons: uniqueReasons, csmPhysicalOnly }
}

export async function completeInspectionAnalysis(req: Request, res: Response) {
  const meterScheduleId = typeof req.params.id === 'string' ? req.params.id : ''

  if (!(await canManageInspectionDocuments(req))) {
    res.status(403).json({
      error: 'Somente administradores e usuários do Laboratório de Medição podem salvar a análise.',
    })
    return
  }

  const blocked = await query<{ inspection_analysis_block_reason: string | null }>(
    `SELECT inspection_analysis_block_reason FROM meter_schedules WHERE id = $1`,
    [meterScheduleId],
  )
  if (blocked.rows[0]?.inspection_analysis_block_reason?.trim()) {
    res.status(409).json({
      error: 'Desbloqueie o medidor na aba Bloqueados antes de concluir a análise.',
    })
    return
  }

  const csmPhysicalOnly = req.body?.csmPhysicalOnly === true
  const evaluation = await evaluateInspectionAnalysisCompletion(meterScheduleId, {
    csmPhysicalOnly,
  })
  if (!evaluation.ready) {
    res.status(409).json({
      error: evaluation.reasons[0] ?? 'A análise ainda não está completa.',
      reasons: evaluation.reasons,
    })
    return
  }

  const completedAt = new Date()
  await query(
    `UPDATE meter_schedules
     SET inspection_analysis_completed_at = $2,
         inspection_analysis_completed_by_user_id = $3,
         inspection_analysis_block_reason = NULL,
         inspection_analysis_blocked_at = NULL,
         inspection_analysis_blocked_by_user_id = NULL,
         inspection_csm_physical_only = $4
     WHERE id = $1`,
    [
      meterScheduleId,
      completedAt.toISOString(),
      req.user?.id ?? null,
      evaluation.csmPhysicalOnly,
    ],
  )

  await writeAuditLog(req, {
    action: 'update',
    entityType: 'meter_schedule',
    entityId: meterScheduleId,
    summary: evaluation.csmPhysicalOnly
      ? `Análise de documentos concluída sem CSM digital para o agendamento ${meterScheduleId}`
      : `Análise de documentos concluída para o agendamento ${meterScheduleId}`,
    newData: {
      completedAt: completedAt.toISOString(),
      csmPhysicalOnly: evaluation.csmPhysicalOnly,
    },
  })

  res.json({ ok: true, completedAt: completedAt.toISOString() })
}

export async function blockInspectionAnalysis(req: Request, res: Response) {
  const meterScheduleId = typeof req.params.id === 'string' ? req.params.id : ''
  const reason =
    typeof req.body?.reason === 'string' ? req.body.reason.replace(/\s+/g, ' ').trim() : ''

  if (!(await canManageInspectionDocuments(req))) {
    res.status(403).json({
      error: 'Somente administradores e usuários do Laboratório de Medição podem bloquear a análise.',
    })
    return
  }

  if (reason.length < 3) {
    res.status(400).json({ error: 'Informe a justificativa do bloqueio.' })
    return
  }

  const existing = await query<{
    id: string
    inspection_analysis_completed_at: Date | null
  }>(
    `SELECT id, inspection_analysis_completed_at FROM meter_schedules WHERE id = $1`,
    [meterScheduleId],
  )
  if (!existing.rows[0]) {
    res.status(404).json({ error: 'Agendamento não encontrado.' })
    return
  }
  if (existing.rows[0].inspection_analysis_completed_at) {
    res.status(409).json({
      error: 'A análise já foi concluída. Não é possível bloquear um medidor em Analisados.',
    })
    return
  }

  const blockedAt = new Date()
  await query(
    `UPDATE meter_schedules
     SET inspection_analysis_block_reason = $2,
         inspection_analysis_blocked_at = $3,
         inspection_analysis_blocked_by_user_id = $4
     WHERE id = $1`,
    [meterScheduleId, reason.slice(0, 1000), blockedAt.toISOString(), req.user?.id ?? null],
  )

  await writeAuditLog(req, {
    action: 'update',
    entityType: 'meter_schedule',
    entityId: meterScheduleId,
    summary: `Análise de documentos bloqueada para o agendamento ${meterScheduleId}`,
    newData: { blockedAt: blockedAt.toISOString(), reason },
  })

  res.json({
    ok: true,
    blockedAt: blockedAt.toISOString(),
    reason,
  })
}

export async function reopenInspectionAnalysis(req: Request, res: Response) {
  const meterScheduleId = typeof req.params.id === 'string' ? req.params.id : ''

  if (!(await canManageInspectionDocuments(req))) {
    res.status(403).json({
      error: 'Somente administradores e usuários do Laboratório de Medição podem reanalisar.',
    })
    return
  }

  const existing = await query<{
    id: string
    meter: string
    inspection_analysis_completed_at: Date | null
  }>(
    `SELECT id, meter, inspection_analysis_completed_at FROM meter_schedules WHERE id = $1`,
    [meterScheduleId],
  )
  if (!existing.rows[0]) {
    res.status(404).json({ error: 'Agendamento não encontrado.' })
    return
  }
  if (!existing.rows[0].inspection_analysis_completed_at) {
    res.status(409).json({ error: 'Este medidor ainda não teve a análise concluída.' })
    return
  }

  await query(
    `UPDATE meter_schedules
     SET inspection_analysis_completed_at = NULL,
         inspection_analysis_completed_by_user_id = NULL
     WHERE id = $1`,
    [meterScheduleId],
  )

  await writeAuditLog(req, {
    action: 'update',
    entityType: 'meter_schedule',
    entityId: meterScheduleId,
    summary: `Análise reaberta para o medidor ${existing.rows[0].meter}`,
    newData: { reopened: true },
  })

  res.json({ ok: true })
}

export async function unblockInspectionAnalysis(req: Request, res: Response) {
  const meterScheduleId = typeof req.params.id === 'string' ? req.params.id : ''

  if (!(await canManageInspectionDocuments(req))) {
    res.status(403).json({
      error:
        'Somente administradores e usuários do Laboratório de Medição podem desbloquear a análise.',
    })
    return
  }

  const existing = await query<{
    id: string
    inspection_analysis_completed_at: Date | null
    inspection_analysis_block_reason: string | null
  }>(
    `SELECT id, inspection_analysis_completed_at, inspection_analysis_block_reason
     FROM meter_schedules WHERE id = $1`,
    [meterScheduleId],
  )
  if (!existing.rows[0]) {
    res.status(404).json({ error: 'Agendamento não encontrado.' })
    return
  }
  if (existing.rows[0].inspection_analysis_completed_at) {
    res.status(409).json({
      error: 'A análise já foi concluída. Não é possível desbloquear um medidor em Analisados.',
    })
    return
  }
  if (!existing.rows[0].inspection_analysis_block_reason?.trim()) {
    res.status(409).json({ error: 'Este medidor não está bloqueado.' })
    return
  }

  await query(
    `UPDATE meter_schedules
     SET inspection_analysis_block_reason = NULL,
         inspection_analysis_blocked_at = NULL,
         inspection_analysis_blocked_by_user_id = NULL
     WHERE id = $1`,
    [meterScheduleId],
  )

  await writeAuditLog(req, {
    action: 'update',
    entityType: 'meter_schedule',
    entityId: meterScheduleId,
    summary: `Análise de documentos desbloqueada para o agendamento ${meterScheduleId}`,
  })

  res.json({ ok: true })
}

const MAX_INSPECTION_PHOTOS = 20
const MAX_INSPECTION_PHOTO_CHARS = 3_500_000

type InspectionPhotoRow = {
  id: string
  file_name: string
  photo_data: string
  created_at: Date
}

function mapInspectionPhoto(row: InspectionPhotoRow) {
  return {
    id: row.id,
    fileName: row.file_name,
    photoData: row.photo_data,
    createdAt: row.created_at.toISOString(),
  }
}

async function loadInspectionPhotos(meterScheduleId: string) {
  const result = await query<InspectionPhotoRow>(
    `SELECT id, file_name, photo_data, created_at
     FROM meter_inspection_photos
     WHERE meter_schedule_id = $1
     ORDER BY created_at DESC`,
    [meterScheduleId],
  )
  return result.rows.map(mapInspectionPhoto)
}

export async function listInspectionPhotos(req: Request, res: Response) {
  const meterScheduleId = typeof req.params.id === 'string' ? req.params.id : ''
  const schedule = await query<{ id: string }>(
    `SELECT id FROM meter_schedules WHERE id = $1`,
    [meterScheduleId],
  )
  if (!schedule.rows[0]) {
    res.status(404).json({ error: 'Agendamento não encontrado.' })
    return
  }

  const meterNorm = `LPAD(RIGHT(REGEXP_REPLACE(meter, '[^0-9]', '', 'g'), 8), 8, '0')`
  const [inspection, envelopes] = await Promise.all([
    query<InspectionPhotoRow>(
      `SELECT p.id, p.file_name, p.photo_data, p.created_at
       FROM meter_inspection_photos p
       JOIN meter_schedules ms ON ms.id = p.meter_schedule_id
       WHERE LPAD(RIGHT(REGEXP_REPLACE(ms.meter, '[^0-9]', '', 'g'), 8), 8, '0') = (
         SELECT ${meterNorm} FROM meter_schedules WHERE id = $1
       )
       ORDER BY p.created_at DESC`,
      [meterScheduleId],
    ),
    query<{ id: string; envelope_photo: string }>(
      `SELECT id, envelope_photo
       FROM meter_schedules
       WHERE ${meterNorm} = (
         SELECT ${meterNorm} FROM meter_schedules WHERE id = $1
       )
         AND COALESCE(BTRIM(envelope_photo), '') <> ''
       ORDER BY created_at DESC`,
      [meterScheduleId],
    ),
  ])

  res.json({
    photos: [
      ...envelopes.rows.map((row) => ({
        id: `envelope-${row.id}`,
        fileName: 'Invólucro',
        photoData: row.envelope_photo,
        createdAt: null,
      })),
      ...inspection.rows.map(mapInspectionPhoto),
    ],
  })
}

export async function uploadInspectionPhotos(req: Request, res: Response) {
  const meterScheduleId = typeof req.params.id === 'string' ? req.params.id : ''
  if (!(await canManageInspectionDocuments(req))) {
    res.status(403).json({
      error: 'Somente administradores e usuários do Laboratório de Medição podem enviar fotos.',
    })
    return
  }

  const schedule = await query<{ id: string }>(
    `SELECT id FROM meter_schedules WHERE id = $1`,
    [meterScheduleId],
  )
  if (!schedule.rows[0]) {
    res.status(404).json({ error: 'Agendamento não encontrado.' })
    return
  }

  const body = req.body as {
    photos?: Array<{ fileName?: string; photoData?: string }>
  }
  const incoming = Array.isArray(body.photos) ? body.photos : []
  if (!incoming.length) {
    res.status(400).json({ error: 'Selecione ao menos uma foto.' })
    return
  }

  const existing = await query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM meter_inspection_photos WHERE meter_schedule_id = $1`,
    [meterScheduleId],
  )
  const currentCount = Number(existing.rows[0]?.count ?? 0)
  if (currentCount + incoming.length > MAX_INSPECTION_PHOTOS) {
    res.status(400).json({
      error: `É possível anexar no máximo ${MAX_INSPECTION_PHOTOS} fotos por medidor.`,
    })
    return
  }

  const created = []
  for (const item of incoming) {
    const photoData = item.photoData?.trim() ?? ''
    if (!photoData.startsWith('data:image/') || photoData.length > MAX_INSPECTION_PHOTO_CHARS) {
      res.status(400).json({
        error: 'Envie imagens nítidas (JPG ou PNG) de até cerca de 2 MB.',
      })
      return
    }
    const id = `insp-photo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const insert = await query<InspectionPhotoRow>(
      `INSERT INTO meter_inspection_photos (
         id, meter_schedule_id, file_name, photo_data, created_by_user_id
       ) VALUES ($1, $2, $3, $4, $5)
       RETURNING id, file_name, photo_data, created_at`,
      [
        id,
        meterScheduleId,
        (item.fileName ?? '').trim().slice(0, 180),
        photoData,
        req.user?.id ?? null,
      ],
    )
    created.push(mapInspectionPhoto(insert.rows[0]))
  }

  await writeAuditLog(req, {
    action: 'create',
    entityType: 'meter_inspection_photo',
    entityId: meterScheduleId,
    summary: `${created.length} foto(s) anexada(s) à análise do agendamento ${meterScheduleId}`,
    metadata: { meterScheduleId, count: created.length },
  })

  res.status(201).json({ photos: await loadInspectionPhotos(meterScheduleId) })
}

export async function deleteInspectionPhoto(req: Request, res: Response) {
  const meterScheduleId = typeof req.params.id === 'string' ? req.params.id : ''
  const photoId = typeof req.params.photoId === 'string' ? req.params.photoId : ''

  if (!(await canManageInspectionDocuments(req))) {
    res.status(403).json({
      error: 'Somente administradores e usuários do Laboratório de Medição podem excluir fotos.',
    })
    return
  }

  const existing = await query<{ id: string }>(
    `SELECT id FROM meter_inspection_photos
     WHERE id = $1 AND meter_schedule_id = $2`,
    [photoId, meterScheduleId],
  )
  if (!existing.rows[0]) {
    res.status(404).json({ error: 'Foto não encontrada.' })
    return
  }

  await query(`DELETE FROM meter_inspection_photos WHERE id = $1`, [photoId])
  await writeAuditLog(req, {
    action: 'delete',
    entityType: 'meter_inspection_photo',
    entityId: photoId,
    summary: `Foto removida da análise do agendamento ${meterScheduleId}`,
    metadata: { meterScheduleId },
  })

  res.json({ ok: true, photos: await loadInspectionPhotos(meterScheduleId) })
}

export async function updateInspectionWpa(req: Request, res: Response) {
  const meterScheduleId = typeof req.params.id === 'string' ? req.params.id : ''

  if (!(await canManageInspectionDocuments(req))) {
    res.status(403).json({
      error: 'Somente administradores e usuários do Laboratório de Medição podem informar o WPA.',
    })
    return
  }

  const existing = await query<{
    id: string
    meter: string
    toi_collaborator1_name: string
    toi_collaborator1_registration: string
    toi_collaborator2_name: string
    toi_collaborator2_registration: string
    partner_name: string
    partner_registration: string
    created_by_name: string | null
    created_by_registration: string | null
  }>(
    `SELECT ms.id, ms.meter,
            ms.toi_collaborator1_name, ms.toi_collaborator1_registration,
            ms.toi_collaborator2_name, ms.toi_collaborator2_registration,
            ms.partner_name, ms.partner_registration,
            u.name AS created_by_name,
            u.registration AS created_by_registration
     FROM meter_schedules ms
     LEFT JOIN users u ON u.id = ms.created_by_user_id
     WHERE ms.id = $1`,
    [meterScheduleId],
  )
  if (!existing.rows[0]) {
    res.status(404).json({ error: 'Agendamento não encontrado.' })
    return
  }

  const originalMeter = existing.rows[0].meter.trim()
  const meter = readWpaText(req.body?.meter)
  const lacre = readWpaText(req.body?.lacre)
  const coverSeal = readWpaText(req.body?.coverSeal)
  const coverSeal2 = readWpaText(req.body?.coverSeal2)
  const reading = readWpaText(req.body?.reading)
  const scheduleLacre = readScheduleLacreText(req.body?.scheduleLacre)
  const scheduleMeterInput = readScheduleMeterText(req.body?.scheduleMeter)

  if (scheduleMeterInput) {
    const meterError = validateScheduleNumericField(scheduleMeterInput, 'medidor')
    if (meterError) {
      res.status(400).json({ error: meterError })
      return
    }
  }

  const preservedOriginal = await query<{ scheduled_label: string }>(
    `SELECT scheduled_label
     FROM toi_schedule_deviations
     WHERE meter_schedule_id = $1 AND kind = $2
     ORDER BY created_at ASC
     LIMIT 1`,
    [meterScheduleId, SCHEDULE_METER_WRONG_KIND],
  )
  const baselineMeter =
    preservedOriginal.rows[0]?.scheduled_label?.trim() || originalMeter
  const nextScheduleMeter = scheduleMeterInput
    ? formatScheduleNumericField(scheduleMeterInput, 'medidor') || scheduleMeterInput
    : originalMeter
  const inspectionScheduleMeter =
    scheduleMeterInput && normalizeMeter(scheduleMeterInput) !== normalizeMeter(baselineMeter)
      ? nextScheduleMeter
      : null

  await query(
    `UPDATE meter_schedules
     SET inspection_wpa_meter = $2,
         inspection_wpa_lacre = $3,
         inspection_wpa_cover_seal = $4,
         inspection_wpa_cover_seal_2 = $5,
         inspection_wpa_reading = $6,
         inspection_schedule_lacre = $7,
         inspection_schedule_meter = $8,
         meter = $9
     WHERE id = $1`,
    [
      meterScheduleId,
      meter,
      lacre,
      coverSeal,
      coverSeal2,
      reading,
      scheduleLacre,
      inspectionScheduleMeter,
      nextScheduleMeter,
    ],
  )

  const schedulePeople = collaboratorsFromSchedule(existing.rows[0])
  await syncWpaPhotoDeviations({
    scheduleId: meterScheduleId,
    meter: nextScheduleMeter,
    ...schedulePeople,
    createdByUserId: req.user?.id ?? null,
    wpa: { meter, lacre, coverSeal, coverSeal2, reading, scheduleLacre },
  })

  await syncScheduleMeterDeviation({
    scheduleId: meterScheduleId,
    meter: nextScheduleMeter,
    originalMeter: baselineMeter,
    correctedMeter: inspectionScheduleMeter ?? baselineMeter,
    collaborator1Name: existing.rows[0].toi_collaborator1_name ?? '',
    collaborator1Registration: existing.rows[0].toi_collaborator1_registration ?? '',
    collaborator2Name: existing.rows[0].toi_collaborator2_name ?? '',
    collaborator2Registration: existing.rows[0].toi_collaborator2_registration ?? '',
    createdByUserId: req.user?.id ?? null,
  })

  const envelopeSeal =
    (
      await query<{ envelope_seal: string }>(
        `SELECT envelope_seal FROM meter_schedules WHERE id = $1`,
        [meterScheduleId],
      )
    ).rows[0]?.envelope_seal?.trim() || null
  const skipLacre =
    isWpaNotApplicable(lacre) || isWpaNotApplicable(scheduleLacre)
  const scheduleLacreForEvaluation = skipLacre
    ? 'nao_aplicavel'
    : expectedEnvelopeSealForEvaluation(envelopeSeal, scheduleLacre)
  await refreshInspectionDocumentBlocksForSchedule(
    meterScheduleId,
    nextScheduleMeter,
    scheduleLacreForEvaluation,
    { skipMeter: isWpaNotApplicable(meter) },
  )

  await writeAuditLog(req, {
    action: 'update',
    entityType: 'meter_schedule',
    entityId: meterScheduleId,
    summary: `WPA informado na análise do agendamento ${meterScheduleId}`,
    metadata: { meter, lacre, coverSeal, coverSeal2, reading, scheduleLacre, scheduleMeter: nextScheduleMeter },
  })

  const scheduleMeterFields = await loadScheduleMeterConferenceFields(
    meterScheduleId,
    nextScheduleMeter,
    inspectionScheduleMeter,
  )

  res.json({
    ok: true,
    conference: {
      campoMeter: meter || null,
      campoLacre: lacre || null,
      campoCoverSeal: coverSeal || null,
      campoCoverSeal2: coverSeal2 || null,
      campoReading: reading || null,
      scheduleLacre: scheduleLacre || null,
      scheduleMeter: scheduleMeterFields.scheduleMeter || null,
      scheduleMeterOriginal: scheduleMeterFields.scheduleMeterOriginal,
      scheduleMeterAdjusted: scheduleMeterFields.scheduleMeterAdjusted,
    },
  })
}

const MAX_EXTRACTED_FIELD = 80

export async function updateInspectionDocumentManual(req: Request, res: Response) {
  const meterScheduleId = typeof req.params.id === 'string' ? req.params.id : ''
  if (!(await canManageInspectionDocuments(req))) {
    res.status(403).json({
      error: 'Somente administradores e usuários do Laboratório de Medição podem marcar o TOI manual.',
    })
    return
  }
  const manual = req.body?.manual === true
  const scheduleIds = await listEntradaScheduleIdsForSchedule(meterScheduleId)
  const documentScheduleIds = scheduleIds.length ? scheduleIds : [meterScheduleId]
  await query(
    `UPDATE meter_inspection_documents
     SET document_manual = $2
     WHERE meter_schedule_id = ANY($1::text[])`,
    [documentScheduleIds, manual],
  )
  await writeAuditLog(req, {
    action: 'update',
    entityType: 'meter_schedule',
    entityId: meterScheduleId,
    summary: manual
      ? `TOI marcado como manual no agendamento ${meterScheduleId}`
      : `TOI desmarcado como manual no agendamento ${meterScheduleId}`,
    newData: { manual },
  })
  res.json({ ok: true, manual })
}

export async function updateInspectionExtracted(req: Request, res: Response) {
  const meterScheduleId = typeof req.params.id === 'string' ? req.params.id : ''

  if (!(await canManageInspectionDocuments(req))) {
    res.status(403).json({
      error:
        'Somente administradores e usuários do Laboratório de Medição podem editar os campos do documento.',
    })
    return
  }

  const docType = typeof req.body?.docType === 'string' ? req.body.docType.trim() : ''
  if (!VALID_INSPECTION_DOC_TYPES.has(docType as InspectionDocumentType)) {
    res.status(400).json({ error: 'Tipo de documento inválido.' })
    return
  }

  const document = await findInspectionDocumentForDeletion(meterScheduleId, docType)
  if (!document) {
    res.status(404).json({ error: 'Documento de inspeção não encontrado.' })
    return
  }

  const schedule = await query<{
    meter: string
    envelope_seal: string
    inspection_schedule_lacre: string | null
    inspection_wpa_lacre: string | null
  }>(
    `SELECT meter, envelope_seal, inspection_schedule_lacre, inspection_wpa_lacre
     FROM meter_schedules WHERE id = $1`,
    [document.meter_schedule_id],
  )
  const currentSchedule = schedule.rows[0]
  if (!currentSchedule) {
    res.status(404).json({ error: 'Agendamento não encontrado.' })
    return
  }

  const readField = (value: unknown) =>
    typeof value === 'string' ? value.trim().slice(0, MAX_EXTRACTED_FIELD) : ''

  const meter = readField(req.body?.meter) || null
  const lacre = readField(req.body?.lacre) || null
  const coverSeal = readField(req.body?.coverSeal) || null
  const coverSeal2 = readField(req.body?.coverSeal2) || null
  const reading = readField(req.body?.reading) || null
  const scheduledAt = readField(req.body?.scheduledAt) || null

  const skipScheduleLacre =
    isWpaNotApplicable(currentSchedule.inspection_wpa_lacre) ||
    isWpaNotApplicable(currentSchedule.inspection_schedule_lacre)
  const evaluationLacre = skipScheduleLacre
    ? 'nao_aplicavel'
    : expectedEnvelopeSealForEvaluation(
        currentSchedule.envelope_seal || null,
        currentSchedule.inspection_schedule_lacre,
      )
  const evaluation =
    docType === 'comunicado'
      ? evaluateComunicadoDocument(meter, currentSchedule.meter)
      : evaluateInspectionDocument(
          lacre,
          meter,
          currentSchedule.meter,
          evaluationLacre,
          meter,
        )

  const updated = await query<{
    extracted_meter: string | null
    extracted_meter_retirado: string | null
    extracted_lacre: string | null
    extracted_cover_seal: string | null
    extracted_cover_seal_2: string | null
    extracted_reading: string | null
    extracted_scheduled_at: string | null
    blocked: boolean
    block_reason: string | null
  }>(
    `UPDATE meter_inspection_documents
     SET extracted_meter = $2,
         extracted_meter_retirado = $3,
         extracted_lacre = $4,
         extracted_cover_seal = $5,
         extracted_cover_seal_2 = $6,
         extracted_reading = $7,
         extracted_scheduled_at = $8,
         extracted_fields_manual = TRUE,
         blocked = $9,
         block_reason = $10
     WHERE id = $1
     RETURNING extracted_meter, extracted_meter_retirado, extracted_lacre, extracted_cover_seal,
               extracted_cover_seal_2, extracted_reading, extracted_scheduled_at, blocked, block_reason`,
    [
      document.id,
      meter,
      meter,
      lacre,
      coverSeal,
      coverSeal2,
      reading,
      scheduledAt,
      evaluation.blocked,
      evaluation.reason,
    ],
  )
  const row = updated.rows[0]

  await writeAuditLog(req, {
    action: 'update',
    entityType: 'meter_inspection_document',
    entityId: document.id,
    summary: `Campos do documento de inspeção (${docType}) ajustados no agendamento ${meterScheduleId}`,
    metadata: { meter, lacre, coverSeal, coverSeal2, reading, scheduledAt },
  })

  res.json({
    ok: true,
    document: {
      extractedMeter: row?.extracted_meter ?? meter,
      extractedMeterRetirado: row?.extracted_meter_retirado ?? meter,
      extractedLacre: row?.extracted_lacre ?? lacre,
      extractedCoverSeal: row?.extracted_cover_seal ?? coverSeal,
      extractedCoverSeal2: row?.extracted_cover_seal_2 ?? coverSeal2,
      extractedReading: row?.extracted_reading ?? reading,
      extractedScheduledAt: row?.extracted_scheduled_at ?? scheduledAt,
      blocked: row?.blocked ?? evaluation.blocked,
      blockReason: row?.block_reason ?? evaluation.reason,
    },
  })
}

const MAX_INSPECTION_OBSERVATIONS = 4000

export async function updateInspectionObservations(req: Request, res: Response) {
  const meterScheduleId = typeof req.params.id === 'string' ? req.params.id : ''

  if (!(await canManageInspectionDocuments(req))) {
    res.status(403).json({
      error: 'Somente administradores e usuários do Laboratório de Medição podem informar observações.',
    })
    return
  }

  const existing = await query<{ id: string }>(
    `SELECT id FROM meter_schedules WHERE id = $1`,
    [meterScheduleId],
  )
  if (!existing.rows[0]) {
    res.status(404).json({ error: 'Agendamento não encontrado.' })
    return
  }

  const observations = typeof req.body?.observations === 'string'
    ? req.body.observations.trim().slice(0, MAX_INSPECTION_OBSERVATIONS)
    : ''

  await query(
    `UPDATE meter_schedules SET inspection_observations = $2 WHERE id = $1`,
    [meterScheduleId, observations],
  )

  await writeAuditLog(req, {
    action: 'update',
    entityType: 'meter_schedule',
    entityId: meterScheduleId,
    summary: `Observações da análise atualizadas no agendamento ${meterScheduleId}`,
    metadata: { observationsLength: observations.length },
  })

  res.json({ ok: true, observations })
}

const SCHEDULE_DATE_DEVIATION_DESCRIPTION =
  'Data/horário de agendamento cadastrado no sistema diferente do inserido no documento'

type ToiScheduleDeviationRow = {
  id: string
  meter_schedule_id: string
  meter: string
  kind: string
  description: string
  scheduled_label: string
  document_label: string
  previous_scheduled_at: Date
  adjusted_scheduled_at: Date
  collaborator1_name: string
  collaborator1_registration: string
  collaborator2_name: string
  collaborator2_registration: string
  created_at: Date
  created_by_user_id: string | null
  created_by_name: string | null
  created_by_registration: string | null
  physically_adjusted_at: Date | null
  physically_adjusted_by_user_id: string | null
  physically_adjusted_by_name: string | null
  physically_adjusted_by_registration: string | null
}

const SCHEDULE_DATE_DEVIATION_SELECT = `
  SELECT d.*,
         u.name AS created_by_name,
         u.registration AS created_by_registration,
         p.name AS physically_adjusted_by_name,
         p.registration AS physically_adjusted_by_registration
  FROM toi_schedule_deviations d
  LEFT JOIN meter_schedules ms ON ms.id = d.meter_schedule_id
  LEFT JOIN users u ON u.id = d.created_by_user_id
  LEFT JOIN users p ON p.id = d.physically_adjusted_by_user_id
`

function toIsoOrNull(value: Date | string | null | undefined) {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function mapScheduleDateAdjustment(row: ToiScheduleDeviationRow) {
  return {
    id: row.id,
    meterScheduleId: row.meter_schedule_id,
    meter: row.meter,
    kind: row.kind,
    description: row.description,
    scheduledLabel: row.scheduled_label,
    documentLabel: row.document_label,
    previousScheduledAt: toIsoOrNull(row.previous_scheduled_at) ?? '',
    adjustedScheduledAt: toIsoOrNull(row.adjusted_scheduled_at) ?? '',
    collaborator1Name: row.collaborator1_name,
    collaborator1Registration: row.collaborator1_registration,
    collaborator2Name: row.collaborator2_name,
    collaborator2Registration: row.collaborator2_registration,
    createdAt: row.created_at.toISOString(),
    createdByUserId: row.created_by_user_id,
    createdByName: row.created_by_name,
    createdByRegistration: row.created_by_registration,
    physicallyAdjustedAt: toIsoOrNull(row.physically_adjusted_at),
    physicallyAdjustedByUserId: row.physically_adjusted_by_user_id,
    physicallyAdjustedByName: row.physically_adjusted_by_name,
    physicallyAdjustedByRegistration: row.physically_adjusted_by_registration,
  }
}

async function loadScheduleDateAdjustment(id: string) {
  const result = await query<ToiScheduleDeviationRow>(
    `${SCHEDULE_DATE_DEVIATION_SELECT} WHERE d.id = $1`,
    [id],
  )
  const row = result.rows[0]
  return row ? mapScheduleDateAdjustment(row) : null
}

export async function adjustScheduleDateFromDocument(req: Request, res: Response) {
  const meterScheduleId = typeof req.params.id === 'string' ? req.params.id : ''

  if (!(await canManageInspectionDocuments(req))) {
    res.status(403).json({
      error: 'Somente administradores e usuários do Laboratório de Medição podem ajustar a data.',
    })
    return
  }

  const requestedDocType =
    typeof req.body?.docType === 'string' ? req.body.docType.trim() : ''

  const schedule = await query<{
    id: string
    meter: string
    scheduled_at: Date
    toi_collaborator1_name: string
    toi_collaborator1_registration: string
    toi_collaborator2_name: string
    toi_collaborator2_registration: string
  }>(
    `SELECT id, meter, scheduled_at,
            toi_collaborator1_name, toi_collaborator1_registration,
            toi_collaborator2_name, toi_collaborator2_registration
     FROM meter_schedules WHERE id = $1`,
    [meterScheduleId],
  )
  const current = schedule.rows[0]
  if (!current) {
    res.status(404).json({ error: 'Agendamento não encontrado.' })
    return
  }

  const documents = await query<{
    doc_type: string
    extracted_scheduled_at: string | null
  }>(
    `SELECT doc_type, extracted_scheduled_at
     FROM meter_inspection_documents
     WHERE meter_schedule_id = $1
     ORDER BY created_at DESC`,
    [meterScheduleId],
  )
  const preferred =
    documents.rows.find((row) => row.doc_type === requestedDocType && row.extracted_scheduled_at) ??
    documents.rows.find((row) => row.extracted_scheduled_at?.trim())
  const documentLabel = preferred?.extracted_scheduled_at?.trim() ?? ''
  const nextDate = parseExtractedScheduleLabel(documentLabel)
  if (!nextDate) {
    res.status(400).json({
      error: 'Não foi possível ler data e horário completos no documento.',
    })
    return
  }

  const previousLabel = formatAvailableSlot(current.scheduled_at)
  const nextLabel = formatAvailableSlot(nextDate)
  if (compareScheduleDates(documentLabel, previousLabel) === true) {
    res.status(400).json({ error: 'A data do agendamento já confere com o documento.' })
    return
  }

  const update = await query<{ scheduled_at: Date }>(
    `UPDATE meter_schedules
     SET scheduled_at = $1
     WHERE id = $2
     RETURNING scheduled_at`,
    [nextDate.toISOString(), meterScheduleId],
  )
  const updatedAt = update.rows[0]?.scheduled_at ?? nextDate

  await query(`UPDATE meter_registry SET scheduled_at = $1 WHERE meter = $2`, [
    updatedAt.toISOString(),
    current.meter,
  ])

  const deviationId = `sched-date-${Date.now()}-${current.meter}`
  const inserted = await query<ToiScheduleDeviationRow>(
    `INSERT INTO toi_schedule_deviations (
       id, meter_schedule_id, meter, kind, description,
       scheduled_label, document_label, previous_scheduled_at, adjusted_scheduled_at,
       collaborator1_name, collaborator1_registration,
       collaborator2_name, collaborator2_registration, created_by_user_id
     ) VALUES ($1,$2,$3,'schedule_date_mismatch',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     RETURNING *`,
    [
      deviationId,
      meterScheduleId,
      current.meter,
      SCHEDULE_DATE_DEVIATION_DESCRIPTION,
      previousLabel,
      documentLabel,
      current.scheduled_at.toISOString(),
      updatedAt.toISOString(),
      current.toi_collaborator1_name ?? '',
      current.toi_collaborator1_registration ?? '',
      current.toi_collaborator2_name ?? '',
      current.toi_collaborator2_registration ?? '',
      req.user?.id ?? null,
    ],
  )

  await writeAuditLog(req, {
    action: 'update',
    entityType: 'meter_schedule',
    entityId: meterScheduleId,
    summary: `Medidor ${current.meter} teve a data de agendamento ajustada de ${previousLabel} para ${nextLabel}. ${SCHEDULE_DATE_DEVIATION_DESCRIPTION}. Agendado: ${previousLabel}. Documento: ${documentLabel}.`,
    oldData: {
      meter: current.meter,
      scheduledAt: current.scheduled_at.toISOString(),
      scheduledAtLabel: previousLabel,
    },
    newData: {
      meter: current.meter,
      scheduledAt: updatedAt.toISOString(),
      scheduledAtLabel: nextLabel,
    },
    metadata: {
      meter: current.meter,
      kind: 'schedule_date_adjustment',
      justification: `${SCHEDULE_DATE_DEVIATION_DESCRIPTION}. Agendado: ${previousLabel}. Documento: ${documentLabel}.`,
      previousScheduledAt: current.scheduled_at.toISOString(),
      previousScheduledAtLabel: previousLabel,
      newScheduledAt: updatedAt.toISOString(),
      newScheduledAtLabel: nextLabel,
      documentLabel,
    },
  })

  res.json({
    ok: true,
    scheduleDateLabel: nextLabel,
    adjustment: inserted.rows[0]
      ? mapScheduleDateAdjustment({
          ...inserted.rows[0],
          created_by_name: null,
          created_by_registration: req.user?.registration ?? null,
          physically_adjusted_at: inserted.rows[0].physically_adjusted_at ?? null,
          physically_adjusted_by_user_id:
            inserted.rows[0].physically_adjusted_by_user_id ?? null,
          physically_adjusted_by_name: null,
          physically_adjusted_by_registration: null,
        })
      : null,
  })
}

export async function getDeviationAnalysis(_req: Request, res: Response) {
  try {
    await ensureFillingDeviationsFromSchedules()
  } catch (error) {
    console.error('Não foi possível sincronizar desvios de preenchimento.', error)
  }

  const [totals, byType, byPerson, exclusionTotals, byJustification] = await Promise.all([
    query<{ pending: number; adjusted: number }>(
      `SELECT
         (COUNT(*) FILTER (WHERE physically_adjusted_at IS NULL))::int AS pending,
         (COUNT(*) FILTER (WHERE physically_adjusted_at IS NOT NULL))::int AS adjusted
       FROM toi_schedule_deviations`,
    ),
    query<{ label: string; pending: number; adjusted: number }>(
      `SELECT
         COALESCE(NULLIF(BTRIM(description), ''), kind) AS label,
         (COUNT(*) FILTER (WHERE physically_adjusted_at IS NULL))::int AS pending,
         (COUNT(*) FILTER (WHERE physically_adjusted_at IS NOT NULL))::int AS adjusted
       FROM toi_schedule_deviations
       GROUP BY 1
       ORDER BY (COUNT(*)) DESC, 1`,
    ),
    query<{ label: string; pending: number; adjusted: number }>(
      `SELECT label,
              (COUNT(*) FILTER (WHERE physically_adjusted_at IS NULL))::int AS pending,
              (COUNT(*) FILTER (WHERE physically_adjusted_at IS NOT NULL))::int AS adjusted
       FROM (
         SELECT
           TRIM(BOTH FROM CONCAT_WS(
             ' ',
             NULLIF(BTRIM(collaborator1_name), ''),
             CASE
               WHEN BTRIM(COALESCE(collaborator1_registration, '')) = '' THEN NULL
               ELSE '(' || BTRIM(collaborator1_registration) || ')'
             END
           )) AS label,
           physically_adjusted_at
         FROM toi_schedule_deviations
         WHERE BTRIM(COALESCE(collaborator1_name, '')) <> ''
            OR BTRIM(COALESCE(collaborator1_registration, '')) <> ''
         UNION ALL
         SELECT
           TRIM(BOTH FROM CONCAT_WS(
             ' ',
             NULLIF(BTRIM(collaborator2_name), ''),
             CASE
               WHEN BTRIM(COALESCE(collaborator2_registration, '')) = '' THEN NULL
               ELSE '(' || BTRIM(collaborator2_registration) || ')'
             END
           )) AS label,
           physically_adjusted_at
         FROM toi_schedule_deviations
         WHERE (
             BTRIM(COALESCE(collaborator2_name, '')) <> ''
             OR BTRIM(COALESCE(collaborator2_registration, '')) <> ''
           )
           AND (
             UPPER(TRIM(COALESCE(collaborator2_registration, '')))
               <> UPPER(TRIM(COALESCE(collaborator1_registration, '')))
             OR (
               BTRIM(COALESCE(collaborator2_registration, '')) = ''
               AND BTRIM(COALESCE(collaborator1_registration, '')) = ''
               AND UPPER(TRIM(COALESCE(collaborator2_name, '')))
                 <> UPPER(TRIM(COALESCE(collaborator1_name, '')))
             )
           )
       ) people
       WHERE BTRIM(COALESCE(label, '')) <> ''
       GROUP BY label
       ORDER BY pending DESC, adjusted DESC, label
       LIMIT 12`,
    ),
    query<{ total: number }>(
      `SELECT COUNT(*)::int AS total
       FROM meter_schedules
       WHERE delay_dismissed_at IS NOT NULL`,
    ),
    query<{ label: string; total: number }>(
      `SELECT
         COALESCE(NULLIF(BTRIM(delay_justification), ''), 'Sem justificativa') AS label,
         COUNT(*)::int AS total
       FROM meter_schedules
       WHERE delay_dismissed_at IS NOT NULL
       GROUP BY 1
       ORDER BY total DESC, label
       LIMIT 12`,
    ),
  ])

  const summary = totals.rows[0]
  res.json({
    pending: Number(summary?.pending ?? 0),
    adjusted: Number(summary?.adjusted ?? 0),
    exclusions: Number(exclusionTotals.rows[0]?.total ?? 0),
    byType: byType.rows.map((row) => ({
      label: row.label,
      pending: Number(row.pending ?? 0),
      adjusted: Number(row.adjusted ?? 0),
    })),
    byPerson: byPerson.rows.map((row) => ({
      label: row.label,
      pending: Number(row.pending ?? 0),
      adjusted: Number(row.adjusted ?? 0),
    })),
    byExclusionJustification: byJustification.rows.map((row) => ({
      label: row.label,
      total: Number(row.total ?? 0),
    })),
  })
}

export async function listScheduleDateAdjustments(req: Request, res: Response) {
  try {
    await ensureFillingDeviationsFromSchedules()
  } catch (error) {
    console.error('Não foi possível sincronizar desvios de preenchimento.', error)
  }

  const scope = typeof req.query.scope === 'string' ? req.query.scope.trim() : 'all'
  const mine = scope === 'mine'
  const kind =
    typeof req.query.kind === 'string' && req.query.kind.trim()
      ? req.query.kind.trim()
      : ''
  const forUserId =
    typeof req.query.forUserId === 'string' && req.query.forUserId.trim()
      ? req.query.forUserId.trim()
      : ''

  let userId = req.user?.id ?? ''
  let registration = (req.user?.registration ?? '').trim().toUpperCase()

  if (mine && forUserId && req.user?.role === 'admin') {
    const scoped = await query<{ id: string; registration: string }>(
      `SELECT id, registration FROM users WHERE id = $1`,
      [forUserId],
    )
    const row = scoped.rows[0]
    if (row) {
      userId = row.id
      registration = (row.registration ?? '').trim().toUpperCase()
    }
  }

  if (mine && !registration && !userId) {
    res.json({ adjustments: [], history: [], total: 0, historyTotal: 0 })
    return
  }

  const scopeFilter = `
     WHERE (
       $1 = false
       OR ms.created_by_user_id = $4
       OR (
         d.kind IN ('wrong_inspection_document', 'imported_wrong_document')
         AND d.created_by_user_id = $4
       )
       OR (
         $2 <> ''
         AND (
           UPPER(TRIM(COALESCE(d.collaborator1_registration, ''))) = $2
           OR UPPER(TRIM(COALESCE(d.collaborator2_registration, ''))) = $2
           OR UPPER(TRIM(COALESCE(ms.toi_collaborator1_registration, ''))) = $2
           OR UPPER(TRIM(COALESCE(ms.toi_collaborator2_registration, ''))) = $2
           OR UPPER(TRIM(COALESCE(ms.partner_registration, ''))) = $2
           OR (
             regexp_replace($2, '[^0-9]', '', 'g') <> ''
             AND (
               regexp_replace(COALESCE(d.collaborator1_registration, ''), '[^0-9]', '', 'g')
                 = regexp_replace($2, '[^0-9]', '', 'g')
               OR regexp_replace(COALESCE(d.collaborator2_registration, ''), '[^0-9]', '', 'g')
                 = regexp_replace($2, '[^0-9]', '', 'g')
               OR regexp_replace(COALESCE(ms.toi_collaborator1_registration, ''), '[^0-9]', '', 'g')
                 = regexp_replace($2, '[^0-9]', '', 'g')
               OR regexp_replace(COALESCE(ms.toi_collaborator2_registration, ''), '[^0-9]', '', 'g')
                 = regexp_replace($2, '[^0-9]', '', 'g')
               OR regexp_replace(COALESCE(ms.partner_registration, ''), '[^0-9]', '', 'g')
                 = regexp_replace($2, '[^0-9]', '', 'g')
             )
           )
         )
       )
     )
       AND ($3 = '' OR d.kind = $3)`

  const [pendingResult, historyResult] = await Promise.all([
    query<ToiScheduleDeviationRow>(
      `${SCHEDULE_DATE_DEVIATION_SELECT}
       ${scopeFilter}
         AND d.physically_adjusted_at IS NULL
       ORDER BY d.created_at DESC
       LIMIT 500`,
      [mine, registration, kind, userId || null],
    ),
    query<ToiScheduleDeviationRow>(
      `${SCHEDULE_DATE_DEVIATION_SELECT}
       ${scopeFilter}
         AND d.physically_adjusted_at IS NOT NULL
       ORDER BY d.physically_adjusted_at DESC
       LIMIT 500`,
      [mine, registration, kind, userId || null],
    ),
  ])

  const adjustments = pendingResult.rows.map(mapScheduleDateAdjustment)
  const history = historyResult.rows.map(mapScheduleDateAdjustment)
  res.json({
    adjustments,
    history,
    total: adjustments.length,
    historyTotal: history.length,
  })
}

export async function markScheduleDatePhysicallyAdjusted(req: Request, res: Response) {
  const id = typeof req.params.id === 'string' ? req.params.id.trim() : ''
  if (!id) {
    res.status(400).json({ error: 'Informe o apontamento de alteração de data.' })
    return
  }

  if (!(await canManageInspectionDocuments(req))) {
    res.status(403).json({
      error: 'Somente administradores e usuários do Laboratório de Medição podem marcar o ajuste físico.',
    })
    return
  }

  const existing = await query<{
    id: string
    meter: string
    meter_schedule_id: string
    physically_adjusted_at: Date | null
  }>(
    `SELECT id, meter, meter_schedule_id, physically_adjusted_at
     FROM toi_schedule_deviations
     WHERE id = $1`,
    [id],
  )
  const current = existing.rows[0]
  if (!current) {
    res.status(404).json({ error: 'Apontamento de alteração de data não encontrado.' })
    return
  }
  if (current.physically_adjusted_at) {
    res.status(400).json({ error: 'Este apontamento já foi marcado como ajustado fisicamente.' })
    return
  }

  const updated = await query<{ id: string }>(
    `UPDATE toi_schedule_deviations
     SET physically_adjusted_at = NOW(),
         physically_adjusted_by_user_id = $2
     WHERE id = $1 AND physically_adjusted_at IS NULL
     RETURNING id`,
    [id, req.user?.id ?? null],
  )
  if (!updated.rows[0]) {
    res.status(400).json({ error: 'Este apontamento já foi marcado como ajustado fisicamente.' })
    return
  }

  const adjustment = await loadScheduleDateAdjustment(id)
  if (!adjustment) {
    res.status(500).json({ error: 'Não foi possível carregar o apontamento atualizado.' })
    return
  }

  await writeAuditLog(req, {
    action: 'update',
    entityType: 'meter_schedule',
    entityId: current.meter_schedule_id,
    summary: `Medidor ${current.meter} marcado como ajustado fisicamente na alteração de data.`,
    oldData: {
      meter: current.meter,
      physicallyAdjustedAt: null,
    },
    newData: {
      meter: current.meter,
      physicallyAdjustedAt: adjustment.physicallyAdjustedAt,
      physicallyAdjustedByUserId: adjustment.physicallyAdjustedByUserId,
      physicallyAdjustedByName: adjustment.physicallyAdjustedByName,
      physicallyAdjustedByRegistration: adjustment.physicallyAdjustedByRegistration,
    },
    metadata: {
      meter: current.meter,
      kind: 'schedule_date_physical_adjustment',
      deviationId: id,
    },
  })

  res.json({ ok: true, adjustment })
}

export async function listCompletedInspectionAnalyses(_req: Request, res: Response) {
  const result = await query<{
    id: string
    meter: string
    completed_at: Date
    completed_by_user_id: string | null
    completed_by_name: string | null
  }>(
    `SELECT ms.id,
            ms.meter,
            ms.inspection_analysis_completed_at AS completed_at,
            ms.inspection_analysis_completed_by_user_id AS completed_by_user_id,
            u.name AS completed_by_name
     FROM meter_schedules ms
     LEFT JOIN users u ON u.id = ms.inspection_analysis_completed_by_user_id
     WHERE ms.delay_dismissed_at IS NULL
       AND ms.inspection_analysis_completed_at IS NOT NULL
     ORDER BY ms.inspection_analysis_completed_at DESC`,
  )

  res.json({
    analyses: result.rows.map((row) => ({
      id: row.id,
      meter: row.meter,
      completedAt: row.completed_at.toISOString(),
      completedByUserId: row.completed_by_user_id,
      completedByName: row.completed_by_name,
    })),
  })
}
