import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  api,
  ApiError,
  type InspectionDocumentConference,
  type InspectionDocumentRecord,
  type InspectionDocumentType,
  type InspectionPhotoRecord,
} from './api'
import { LoginFeedback } from './LoginFeedback'
import { FormFieldError } from './FormFieldError'
import { FillingCorrectionNote, type FillingCorrectionMark } from './fillingCorrection'
import {
  NUMERIC_FIELD_LIMITS,
  sanitizeNumericInput,
  validateNumericField,
  type NumericFieldKey,
} from './numericFieldValidation'
import { readImageAsDataUrl } from './readImageAsDataUrl'
import { readFileAsBase64 } from './fileUtils'
import {
  joinInspectionReasons,
  missingInspectionDocumentReasons,
  uniqueInspectionReasons,
} from './inspectionStatusReason'

const WPA_CONFERENCE_OPTIONS = [
  { id: 'compativel', label: 'Compatível com documento', matches: true },
  { id: 'nao_compativel', label: 'Não compatível com documento', matches: false },
  { id: 'nao_aplicavel', label: 'Não aplicável', matches: true },
  { id: 'nao_visivel', label: 'Não visível', matches: true },
  { id: 'sem_registro_fotografico', label: 'Sem registro fotográfico', matches: true },
  { id: 'nao_abriu_wpa', label: 'Não foi possível abrir o WPA', matches: true },
] as const

type WpaConferenceOptionId = (typeof WPA_CONFERENCE_OPTIONS)[number]['id']

const WPA_CONFERENCE_OPTION_IDS = new Set<string>(
  WPA_CONFERENCE_OPTIONS.map((option) => option.id),
)

function parseWpaConferenceOption(
  value: string | null | undefined,
): WpaConferenceOptionId | null {
  const trimmed = value?.trim()
  if (!trimmed || !WPA_CONFERENCE_OPTION_IDS.has(trimmed)) return null
  return trimmed as WpaConferenceOptionId
}

function wpaConferenceLabel(value: string | null | undefined, emptyLabel = '—') {
  const optionId = parseWpaConferenceOption(value)
  if (!optionId) return emptyLabel
  return WPA_CONFERENCE_OPTIONS.find((option) => option.id === optionId)?.label ?? emptyLabel
}

function wpaConferenceMatches(value: string | null | undefined): boolean | null {
  const optionId = parseWpaConferenceOption(value)
  if (!optionId) return null
  return WPA_CONFERENCE_OPTIONS.find((option) => option.id === optionId)?.matches ?? null
}

function isNotApplicable(value: string | null | undefined) {
  return parseWpaConferenceOption(value) === 'nao_aplicavel'
}

function notApplicableWaivers(wpaDraft: {
  meter: string
  lacre: string
  coverSeal: string
  coverSeal2: string
  reading: string
  scheduleLacre: string
}) {
  return {
    skipLacre: isNotApplicable(wpaDraft.lacre) || isNotApplicable(wpaDraft.scheduleLacre),
    skipCover: isNotApplicable(wpaDraft.coverSeal) || isNotApplicable(wpaDraft.coverSeal2),
    skipMeter: isNotApplicable(wpaDraft.meter),
    skipReading: isNotApplicable(wpaDraft.reading),
  }
}

function isIgnorableNotApplicableReason(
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

function wpaIncompatibleReason(
  value: string | null | undefined,
  fieldLabel: string,
): string | null {
  return parseWpaConferenceOption(value) === 'nao_compativel'
    ? `WPA não compatível com o documento (${fieldLabel}).`
    : null
}

type InspectionDocumentAnalysisModalProps = {
  meter: string
  scheduleId: string
  onClose: () => void
  onDocumentsChanged?: () => void
  onAnalysisCompleted?: (meter: string) => void
  onAnalysisBlocked?: (meter: string) => void
  onAnalysisUnblocked?: (meter: string) => void
  onAnalysisReopened?: (meter: string) => void
  viewOnly?: boolean
}

type DocumentFieldsDraft = {
  meter: string
  lacre: string
  coverSeal: string
  coverSeal2: string
  reading: string
  scheduledAt: string
}

function draftFromDocument(document: InspectionDocumentRecord): DocumentFieldsDraft {
  return {
    meter: document.extractedMeterRetirado ?? document.extractedMeter ?? '',
    lacre: document.extractedLacre ?? '',
    coverSeal: document.extractedCoverSeal ?? '',
    coverSeal2: document.extractedCoverSeal2 ?? '',
    reading: document.extractedReading ?? '',
    scheduledAt: document.extractedScheduledAt ?? '',
  }
}

function displayedDocumentDraft(
  document: InspectionDocumentRecord,
  documentDrafts: Record<string, DocumentFieldsDraft>,
): DocumentFieldsDraft {
  const storedDraft = documentDrafts[document.docType] ?? draftFromDocument(document)
  const mergedDraft = draftFromDocument(document)
  return {
    meter: storedDraft.meter.trim() || mergedDraft.meter,
    lacre: storedDraft.lacre.trim() || mergedDraft.lacre,
    coverSeal: storedDraft.coverSeal.trim() || mergedDraft.coverSeal,
    coverSeal2: storedDraft.coverSeal2.trim() || mergedDraft.coverSeal2,
    reading: storedDraft.reading.trim() || mergedDraft.reading,
    scheduledAt: storedDraft.scheduledAt.trim() || mergedDraft.scheduledAt,
  }
}

function inspectionDocTypeLabel(docType: InspectionDocumentType) {
  switch (docType) {
    case 'toi':
      return 'TOI'
    case 'comunicado':
      return 'CSM'
    case 'ambos':
      return 'TOI + CSM'
    default:
      return docType
  }
}

function openInspectionDocumentLabel(docType: InspectionDocumentType) {
  switch (docType) {
    case 'toi':
      return 'Abrir TOI'
    case 'comunicado':
      return 'Abrir CSM'
    default:
      return 'Abrir PDF'
  }
}

function filledText(value: string | null | undefined) {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

function mergedAnalysisDocument(documents: InspectionDocumentRecord[]) {
  const ambos = documents.find((item) => item.docType === 'ambos')
  if (ambos) return ambos
  const toi = documents.find((item) => item.docType === 'toi')
  const csm = documents.find((item) => item.docType === 'comunicado')
  if (toi && csm) {
    const reasons = [toi.blockReason, csm.blockReason].map((reason) => reason?.trim()).filter(Boolean)
    return {
      ...toi,
      extractedMeter: filledText(toi.extractedMeter) ?? csm.extractedMeter,
      extractedMeterRetirado: filledText(toi.extractedMeterRetirado) ?? csm.extractedMeterRetirado,
      extractedLacre: filledText(toi.extractedLacre) ?? csm.extractedLacre,
      extractedCoverSeal: filledText(toi.extractedCoverSeal) ?? csm.extractedCoverSeal,
      extractedCoverSeal2: filledText(toi.extractedCoverSeal2) ?? csm.extractedCoverSeal2,
      extractedReading: filledText(toi.extractedReading) ?? csm.extractedReading,
      extractedScheduledAt: filledText(toi.extractedScheduledAt) ?? csm.extractedScheduledAt,
      blocked: toi.blocked || csm.blocked,
      blockReason: reasons.length ? reasons.join(' | ') : null,
    }
  }
  return toi ?? csm ?? documents[0] ?? null
}

function inspectionDocumentsForView(documents: InspectionDocumentRecord[]) {
  const order: Record<string, number> = { toi: 0, ambos: 1, comunicado: 2 }
  return [...documents].sort(
    (left, right) => (order[left.docType] ?? 9) - (order[right.docType] ?? 9),
  )
}

function formatDateTime(isoDate: string) {
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(isoDate))
}

function formatAttachedBy(
  name: string | null | undefined,
  registration: string | null | undefined,
) {
  const normalizedName = name?.trim()
  const normalizedRegistration = registration?.trim()
  if (normalizedName && normalizedRegistration) {
    return `${normalizedName} (${normalizedRegistration})`
  }
  return normalizedName || normalizedRegistration || '—'
}

function PencilIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M4 20l4.6-1.2L19 8.4a1.6 1.6 0 0 0 0-2.3L18 5a1.6 1.6 0 0 0-2.3 0L5.2 15.5 4 20z"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M13.6 6.4l4 4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  )
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M5 12.5l4.5 4.5L19 7.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M6 6l12 12M18 6L6 18"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  )
}

function ScheduleMetaEditableRow({
  label,
  value,
  field,
  canEdit,
  editing,
  draft,
  error,
  saving,
  mark,
  previous,
  onStartEdit,
  onDraftChange,
  onSave,
  onCancel,
}: {
  label: string
  value: string | null
  field: NumericFieldKey
  canEdit: boolean
  editing: boolean
  draft: string
  error: string | null
  saving: boolean
  mark?: FillingCorrectionMark | null
  previous?: string | null
  onStartEdit: () => void
  onDraftChange: (value: string) => void
  onSave: () => void
  onCancel: () => void
}) {
  return (
    <div className="inspection-document-card-meta-row">
      <p className="inspection-document-card-installation">
        <span>{label}</span>
        {editing ? (
          <span className="inspection-document-card-meta-edit">
            <input
              value={draft}
              inputMode="numeric"
              maxLength={NUMERIC_FIELD_LIMITS[field]}
              aria-label={`${label} no agendamento`}
              aria-invalid={Boolean(error)}
              disabled={saving}
              autoFocus
              onChange={(event) =>
                onDraftChange(sanitizeNumericInput(event.target.value, NUMERIC_FIELD_LIMITS[field]))
              }
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  onSave()
                }
                if (event.key === 'Escape') onCancel()
              }}
            />
            <button
              type="button"
              className="inspection-document-photo-eye"
              onClick={onSave}
              disabled={saving}
              aria-label={`Salvar ${label.toLowerCase()}`}
              title="Salvar"
            >
              <CheckIcon />
            </button>
            <button
              type="button"
              className="inspection-document-photo-eye"
              onClick={onCancel}
              disabled={saving}
              aria-label="Cancelar"
              title="Cancelar"
            >
              <CloseIcon />
            </button>
          </span>
        ) : (
          <span className="inspection-document-card-meta-value">
            <span>{value || '—'}</span>
            {canEdit ? (
              <button
                type="button"
                className="inspection-document-photo-eye"
                onClick={onStartEdit}
                aria-label={`Corrigir ${label.toLowerCase()}`}
                title={`Corrigir ${label.toLowerCase()}`}
              >
                <PencilIcon />
              </button>
            ) : null}
          </span>
        )}
      </p>
      {error ? <FormFieldError message={error} /> : null}
      <FillingCorrectionNote
        field={field === 'instalacao' ? 'installation' : field === 'toi' ? 'toi' : 'note'}
        mark={mark}
        previous={previous ?? undefined}
      />
    </div>
  )
}

function MatchIndicator({ matches }: { matches: boolean | null | undefined }) {
  if (matches === true) {
    return (
      <span className="inspection-document-match is-match" aria-label="Confere">
        ✓
      </span>
    )
  }
  if (matches === false) {
    return (
      <span className="inspection-document-match is-mismatch" aria-label="Não confere">
        ✗
      </span>
    )
  }
  return (
    <span className="inspection-document-match is-unknown" aria-label="Comparação indisponível">
      —
    </span>
  )
}

function displayConferenceValue(value: string | null | undefined, emptyLabel = '—') {
  const trimmed = value?.trim()
  return trimmed ? trimmed : emptyLabel
}

function hasConferenceValue(value: string | null | undefined) {
  return Boolean(value?.trim())
}

function inspectionAnalysisComplete(fields: Array<string | null | undefined>) {
  return fields.every((value) => hasConferenceValue(value))
}

function missingFieldReason(
  value: string | null | undefined,
  message: string,
): string | null {
  return hasConferenceValue(value) ? null : message
}

function shouldSuppressMeterBlockReason(
  blockReason: string | null | undefined,
  documentoMeter: string | null | undefined,
  scheduleMeter: string | null | undefined,
  campoMeter: string | null | undefined,
) {
  if (!blockReason?.trim()) return false
  if (!/diverge do medidor agendado/i.test(blockReason)) return false
  const conference = parseWpaConferenceOption(campoMeter)
  if (conference && conference !== 'nao_compativel') return true
  const documentMeter = normalizeConferenceDigits(documentoMeter)
  const scheduledMeter = normalizeConferenceDigits(scheduleMeter)
  return Boolean(documentMeter && scheduledMeter && documentMeter === scheduledMeter)
}

function shouldSuppressSealBlockReason(
  blockReason: string | null | undefined,
  documentoLacre: string | null | undefined,
  scheduleLacre: string | null | undefined,
) {
  if (!blockReason?.trim()) return false
  if (!/diverge do lacre cadastrado/i.test(blockReason)) return false
  if (isNotApplicable(scheduleLacre)) return true
  const documentSeal = normalizeConferenceDigits(documentoLacre)
  const scheduledSeal = normalizeConferenceDigits(scheduleLacre)
  return Boolean(documentSeal && scheduledSeal && documentSeal === scheduledSeal)
}

function shouldSuppressNotApplicableBlockReason(
  blockReason: string | null | undefined,
  wpaDraft: {
    meter: string
    lacre: string
    coverSeal: string
    coverSeal2: string
    reading: string
    scheduleLacre: string
  },
) {
  if (!blockReason?.trim()) return false
  return isIgnorableNotApplicableReason(blockReason, notApplicableWaivers(wpaDraft))
}

function buildInspectionAnalysisReasons({
  hasToi,
  hasComunicado,
  blockReason,
  documentManual,
  requireToiFields,
  campoMeter,
  documentoMeter,
  scheduleMeter,
  campoLacre,
  documentoLacre,
  scheduleLacre,
  campoCoverSeal,
  documentoCoverSeal,
  campoCoverSeal2,
  documentoCoverSeal2,
  campoReading,
  documentoReading,
  documentoScheduledAt,
  scheduleScheduleDate,
}: {
  hasToi: boolean
  hasComunicado: boolean
  blockReason: string | null
  documentManual: boolean
  requireToiFields: boolean
  campoMeter: string | null | undefined
  documentoMeter: string | null | undefined
  scheduleMeter: string | null | undefined
  campoLacre: string | null | undefined
  documentoLacre: string | null | undefined
  scheduleLacre: string | null | undefined
  campoCoverSeal: string | null | undefined
  documentoCoverSeal: string | null | undefined
  campoCoverSeal2: string | null | undefined
  documentoCoverSeal2: string | null | undefined
  campoReading: string | null | undefined
  documentoReading: string | null | undefined
  documentoScheduledAt: string | null | undefined
  scheduleScheduleDate: string | null | undefined
}): string[] {
  const skipLacre = isNotApplicable(campoLacre) || isNotApplicable(scheduleLacre)
  const skipCover = isNotApplicable(campoCoverSeal) || isNotApplicable(campoCoverSeal2)
  const skipMeter = isNotApplicable(campoMeter)
  const skipReading = isNotApplicable(campoReading)
  const missingWpa: string[] = []
  if (!parseWpaConferenceOption(campoMeter)) missingWpa.push('medidor')
  if (!parseWpaConferenceOption(campoLacre)) missingWpa.push('lacre do invólucro')
  if (!parseWpaConferenceOption(campoCoverSeal)) missingWpa.push('lacre da tampa')
  if (documentoCoverSeal2 && !parseWpaConferenceOption(campoCoverSeal2)) {
    missingWpa.push('lacre da tampa (2)')
  }
  if (!parseWpaConferenceOption(campoReading)) missingWpa.push('leitura')

  return uniqueInspectionReasons([
    ...missingInspectionDocumentReasons(hasToi, hasComunicado),
    blockReason &&
    !isIgnorableNotApplicableReason(blockReason, { skipLacre, skipCover, skipMeter, skipReading })
      ? blockReason
      : null,
    skipMeter || documentManual
      ? null
      : missingFieldReason(documentoMeter, 'Medidor retirado não informado no documento.'),
    requireToiFields && !skipLacre && !documentManual
      ? missingFieldReason(documentoLacre, 'Lacre do invólucro não informado no documento.')
      : null,
    requireToiFields && !skipCover && !documentManual
      ? missingFieldReason(documentoCoverSeal, 'Lacre da tampa não informado no documento.')
      : null,
    skipReading || documentManual
      ? null
      : missingFieldReason(documentoReading, 'Leitura não informada no documento.'),
    documentManual
      ? null
      : missingFieldReason(documentoScheduledAt, 'Data de agendamento não informada no documento.'),
    skipMeter
      ? null
      : missingFieldReason(scheduleMeter, 'Medidor não informado no agendamento.'),
    skipLacre
      ? null
      : missingFieldReason(scheduleLacre, 'Lacre do invólucro não informado no agendamento.'),
    missingFieldReason(
      scheduleScheduleDate,
      'Data de agendamento não informada no cadastro.',
    ),
    missingWpa.length ? `Análise WPA incompleta: falta ${missingWpa.join(', ')}.` : null,
    wpaIncompatibleReason(campoMeter, 'medidor'),
    wpaIncompatibleReason(campoLacre, 'lacre do invólucro'),
    wpaIncompatibleReason(campoCoverSeal, 'lacre da tampa'),
    documentoCoverSeal2
      ? wpaIncompatibleReason(campoCoverSeal2, 'lacre da tampa (2)')
      : null,
    wpaIncompatibleReason(campoReading, 'leitura'),
  ])
}

type InspectionDocumentAnalysisContext = {
  hasToi: boolean
  hasComunicado: boolean
  registeredMeter: string
  conference: InspectionDocumentConference | null
  wpaDraft: {
    meter: string
    lacre: string
    coverSeal: string
    coverSeal2: string
    reading: string
    scheduleLacre: string
    scheduleMeter: string
  }
  documentDrafts: Record<string, DocumentFieldsDraft>
  canEditWpa: boolean
  documentManual: boolean
}

function resolveDocumentAnalysisStatus(
  document: InspectionDocumentRecord,
  context: InspectionDocumentAnalysisContext,
) {
  const {
    hasToi,
    hasComunicado,
    registeredMeter,
    conference,
    wpaDraft,
    documentDrafts,
    canEditWpa,
    documentManual,
  } = context
  const campoMeter = canEditWpa ? wpaDraft.meter : conference?.campoMeter
  const campoLacre = canEditWpa ? wpaDraft.lacre : conference?.campoLacre
  const campoCoverSeal = canEditWpa ? wpaDraft.coverSeal : conference?.campoCoverSeal
  const campoCoverSeal2 = canEditWpa ? wpaDraft.coverSeal2 : conference?.campoCoverSeal2
  const campoReading = canEditWpa ? wpaDraft.reading : conference?.campoReading
  const documentoDraft = displayedDocumentDraft(document, documentDrafts)
  const documentoMeter = canEditWpa
    ? documentoDraft.meter
    : (document.extractedMeterRetirado ?? document.extractedMeter)
  const documentoLacre = canEditWpa ? documentoDraft.lacre : document.extractedLacre
  const documentoCoverSeal = canEditWpa ? documentoDraft.coverSeal : document.extractedCoverSeal
  const documentoCoverSeal2 = canEditWpa ? documentoDraft.coverSeal2 : document.extractedCoverSeal2
  const documentoReading = canEditWpa ? documentoDraft.reading : document.extractedReading
  const documentoScheduledAt = canEditWpa ? documentoDraft.scheduledAt : document.extractedScheduledAt
  const scheduleLacreValue = canEditWpa
    ? wpaDraft.scheduleLacre
    : (conference?.scheduleLacre ?? document.registeredLacre)
  const scheduleMeterValue = canEditWpa
    ? wpaDraft.scheduleMeter
    : (conference?.scheduleMeter ?? document.registeredMeter ?? registeredMeter)
  const requireToiFields = hasToi || document.docType === 'toi' || document.docType === 'ambos'
  const effectiveBlockReason = documentManual
    ? null
    : shouldSuppressMeterBlockReason(
          document.blockReason,
          documentoMeter,
          scheduleMeterValue,
          campoMeter,
        ) ||
        shouldSuppressSealBlockReason(document.blockReason, documentoLacre, scheduleLacreValue) ||
        shouldSuppressNotApplicableBlockReason(document.blockReason, wpaDraft)
      ? null
      : document.blockReason
  const waivers = notApplicableWaivers(wpaDraft)
  const completenessFields: Array<string | null | undefined> = [
    parseWpaConferenceOption(campoMeter),
    parseWpaConferenceOption(campoLacre),
    parseWpaConferenceOption(campoCoverSeal),
    parseWpaConferenceOption(campoReading),
    documentManual ? 'manual' : documentoScheduledAt,
    conference?.scheduleScheduleDate,
  ]
  if (!waivers.skipMeter) {
    if (!documentManual) completenessFields.push(documentoMeter)
    completenessFields.push(scheduleMeterValue)
  }
  if (!waivers.skipLacre) {
    completenessFields.push(scheduleLacreValue)
  }
  if (!waivers.skipReading && !documentManual) {
    completenessFields.push(documentoReading)
  }
  if (requireToiFields && !waivers.skipLacre && !documentManual) {
    completenessFields.push(documentoLacre)
  }
  if (requireToiFields && !waivers.skipCover && !documentManual) {
    completenessFields.push(documentoCoverSeal)
  }
  if (documentoCoverSeal2 && !waivers.skipCover) {
    completenessFields.push(parseWpaConferenceOption(campoCoverSeal2))
    if (!documentManual) completenessFields.push(documentoCoverSeal2)
  }
  const analysisComplete = inspectionAnalysisComplete(completenessFields)
  const reasons = buildInspectionAnalysisReasons({
    hasToi,
    hasComunicado,
    blockReason: effectiveBlockReason,
    documentManual,
    requireToiFields,
    campoMeter,
    documentoMeter,
    scheduleMeter: scheduleMeterValue,
    campoLacre,
    documentoLacre,
    scheduleLacre: scheduleLacreValue,
    campoCoverSeal,
    documentoCoverSeal,
    campoCoverSeal2,
    documentoCoverSeal2,
    campoReading,
    documentoReading,
    documentoScheduledAt,
    scheduleScheduleDate: conference?.scheduleScheduleDate,
  })
  const effectivelyBlocked = document.blocked && Boolean(effectiveBlockReason)
  const status = effectivelyBlocked
    ? 'blocked'
    : reasons.length || !analysisComplete
      ? 'pending'
      : 'ok'

  return { status, displayReason: joinInspectionReasons(reasons), reasons }
}

function normalizeConferenceDigits(value: string | null | undefined) {
  const digits = String(value ?? '').replace(/\D/g, '')
  if (!digits) return null
  return digits.replace(/^0+/, '') || '0'
}

function normalizeConferenceDate(value: string | null | undefined) {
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

function conferenceMatches(
  values: Array<string | null | undefined>,
  kind: 'digits' | 'date' | 'text' = 'digits',
): boolean | null {
  if (kind === 'text') {
    const normalized = values
      .map((value) => value?.replace(/\s+/g, ' ').trim().toLowerCase())
      .filter((value): value is string => Boolean(value))
    if (normalized.length < 2) return null
    return normalized.every((value) => value === normalized[0])
  }
  if (kind === 'date') {
    const normalized = values
      .map((value) => normalizeConferenceDate(value))
      .filter((value): value is string => Boolean(value))
    if (normalized.length < 2) return null
    const timed = normalized.filter((value) => value.includes('T'))
    const dates = normalized.map((value) => value.slice(0, 10))
    const sameDate = dates.every((value) => value === dates[0])
    if (!sameDate) return false
    if (timed.length >= 2) {
      return timed.every((value) => value === timed[0])
    }
    return true
  }

  const normalized = values
    .map((value) => normalizeConferenceDigits(value))
    .filter((value): value is string => Boolean(value))
  if (normalized.length < 2) return null
  return normalized.every((value) => value === normalized[0])
}

function normalizeMeterDigits(value: string | null | undefined) {
  return (value ?? '').replace(/\D/g, '')
}

function scheduleMeterWasAdjusted(current: string | null | undefined, original: string | null | undefined) {
  const currentDigits = normalizeMeterDigits(current)
  const originalDigits = normalizeMeterDigits(original)
  return Boolean(currentDigits && originalDigits && currentDigits !== originalDigits)
}

function ComparisonField({
  label,
  campo,
  documento,
  agendamento,
  kind = 'digits',
  campoEmpty = '',
  documentoEmpty = '—',
  agendamentoEmpty = '—',
  campoEditable = false,
  documentoEditable = false,
  onCampoChange,
  onDocumentoChange,
  showManual = false,
  manualChecked = false,
  manualEditable = false,
  documentManual = false,
  onManualChange,
  showAdjust = false,
  adjusted = false,
  adjusting = false,
  onAdjust,
  agendamentoPhoto,
  onPreviewAgendamentoPhoto,
  agendamentoEditable = false,
  agendamentoInputKind = 'select',
  agendamentoExtraOption = null,
  agendamentoAdjusted = false,
  agendamentoOriginal = null,
  onAgendamentoChange,
}: {
  label: string
  campo?: string | null
  documento?: string | null
  agendamento?: string | null
  kind?: 'digits' | 'date' | 'text'
  campoEmpty?: string
  documentoEmpty?: string
  agendamentoEmpty?: string
  campoEditable?: boolean
  documentoEditable?: boolean
  onCampoChange?: (value: string) => void
  onDocumentoChange?: (value: string) => void
  showManual?: boolean
  manualChecked?: boolean
  manualEditable?: boolean
  documentManual?: boolean
  onManualChange?: (checked: boolean) => void
  showAdjust?: boolean
  adjusted?: boolean
  adjusting?: boolean
  onAdjust?: () => void
  agendamentoPhoto?: string | null
  onPreviewAgendamentoPhoto?: () => void
  agendamentoEditable?: boolean
  agendamentoInputKind?: 'select' | 'text'
  agendamentoExtraOption?: string | null
  agendamentoAdjusted?: boolean
  agendamentoOriginal?: string | null
  onAgendamentoChange?: (value: string) => void
}) {
  const wpaRequired = campoEmpty !== 'Não aplicável'
  const agendamentoRequired = agendamentoEmpty !== 'Não aplicável'
  const agendamentoFilled = Boolean(agendamento?.trim())
  const wpaMatches = wpaConferenceMatches(campo)
  const documentUnread = !documentManual && !hasConferenceValue(documento)
  const matches = wpaRequired
    ? agendamentoRequired &&
      !agendamentoFilled &&
      parseWpaConferenceOption(campo) !== 'nao_aplicavel'
      ? wpaMatches === false
        ? false
        : null
      : documentUnread && wpaMatches === true
        ? null
        : wpaMatches
    : documentManual
      ? true
      : conferenceMatches([campo, documento, agendamento], kind)
  return (
    <div className="inspection-document-comparison">
      <dt>{label}</dt>
      <dd>
        <div className="inspection-document-comparison-grid is-four">
          <div className="inspection-document-comparison-item">
            <span className="inspection-document-comparison-label">WPA</span>
            {campoEditable && wpaRequired ? (
              <select
                className="inspection-document-wpa-input inspection-document-wpa-select"
                value={parseWpaConferenceOption(campo) ?? ''}
                aria-label={`${label} no WPA`}
                onChange={(event) => onCampoChange?.(event.target.value)}
              >
                <option value="">Selecione</option>
                {WPA_CONFERENCE_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : (
              <strong>
                {wpaRequired
                  ? wpaConferenceLabel(campo, campoEmpty || 'Selecione')
                  : displayConferenceValue(campo, campoEmpty)}
              </strong>
            )}
          </div>
          <div className="inspection-document-comparison-item">
            <span className="inspection-document-comparison-label">
              Documento
              {showManual ? (
                <label className="inspection-document-manual-flag">
                  <input
                    type="checkbox"
                    checked={manualChecked}
                    disabled={!manualEditable}
                    onChange={(event) => onManualChange?.(event.target.checked)}
                  />
                  Manual
                </label>
              ) : null}
            </span>
            {documentoEditable ? (
              <input
                type="text"
                className="inspection-document-wpa-input"
                value={documento ?? ''}
                placeholder={documentoEmpty}
                inputMode={kind === 'digits' ? 'numeric' : 'text'}
                aria-label={`${label} no documento`}
                onChange={(event) => onDocumentoChange?.(event.target.value)}
              />
            ) : (
              <strong>{displayConferenceValue(documento, documentoEmpty)}</strong>
            )}
          </div>
          <div className="inspection-document-comparison-item">
            <span className="inspection-document-comparison-label">Agendamento</span>
            <div className="inspection-document-comparison-value-row">
              {agendamentoEditable ? (
                agendamentoInputKind === 'text' ? (
                  <input
                    type="text"
                    className={`inspection-document-wpa-input${agendamentoAdjusted ? ' is-adjusted' : ''}`}
                    value={parseWpaConferenceOption(agendamento) ? '' : (agendamento ?? '')}
                    placeholder={
                      parseWpaConferenceOption(agendamento)
                        ? wpaConferenceLabel(agendamento)
                        : agendamentoEmpty
                    }
                    inputMode={kind === 'digits' ? 'numeric' : 'text'}
                    aria-label={`${label} no agendamento`}
                    onChange={(event) => onAgendamentoChange?.(event.target.value)}
                  />
                ) : (
                <select
                  className="inspection-document-wpa-input inspection-document-wpa-select"
                  value={
                    parseWpaConferenceOption(agendamento) ??
                    (agendamentoExtraOption && agendamento === agendamentoExtraOption
                      ? agendamentoExtraOption
                      : '')
                  }
                  aria-label={`${label} no agendamento`}
                  onChange={(event) => onAgendamentoChange?.(event.target.value)}
                >
                  <option value="">Selecione</option>
                  {agendamentoExtraOption &&
                  !parseWpaConferenceOption(agendamentoExtraOption) ? (
                    <option value={agendamentoExtraOption}>{agendamentoExtraOption}</option>
                  ) : null}
                  {WPA_CONFERENCE_OPTIONS.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
                )
              ) : (
                <strong>
                  {parseWpaConferenceOption(agendamento)
                    ? wpaConferenceLabel(agendamento)
                    : displayConferenceValue(agendamento, agendamentoEmpty)}
                </strong>
              )}
              {agendamentoPhoto ? (
                <button
                  type="button"
                  className="inspection-document-photo-eye"
                  onClick={onPreviewAgendamentoPhoto}
                  aria-label={`Visualizar foto do ${label.toLowerCase()} no agendamento`}
                  title="Visualizar foto do agendamento"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    />
                    <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" strokeWidth="2" />
                  </svg>
                </button>
              ) : null}
            </div>
            {agendamentoAdjusted && agendamentoOriginal ? (
              <p className="schedule-wrong-install-note inspection-document-agendamento-note">
                <span className="schedule-wrong-install-badge">Medidor agendado errado</span>
                <span>Anterior: {agendamentoOriginal}</span>
              </p>
            ) : null}
          </div>
          <div className="inspection-document-comparison-status">
            {adjusted ? (
              <span className="schedule-ok-badge inspection-document-adjusted-badge">Ajustado</span>
            ) : null}
            {showAdjust && matches === false ? (
              <button
                type="button"
                className="secondary-button inspection-document-adjust-btn"
                disabled={adjusting}
                onClick={onAdjust}
              >
                {adjusting ? 'Ajustando...' : 'Ajustar'}
              </button>
            ) : null}
            <MatchIndicator matches={matches} />
          </div>
        </div>
      </dd>
    </div>
  )
}

export function InspectionDocumentAnalysisModal({
  meter,
  scheduleId,
  onClose,
  onDocumentsChanged,
  onAnalysisCompleted,
  onAnalysisBlocked,
  onAnalysisUnblocked,
  onAnalysisReopened,
  viewOnly = false,
}: InspectionDocumentAnalysisModalProps) {
  const [loading, setLoading] = useState(true)
  const [documents, setDocuments] = useState<InspectionDocumentRecord[]>([])
  const [canDelete, setCanDelete] = useState(false)
  const [deleteBlockedReason, setDeleteBlockedReason] = useState<string | null>(null)
  const [hasToi, setHasToi] = useState(false)
  const [hasComunicado, setHasComunicado] = useState(false)
  const [registeredMeter, setRegisteredMeter] = useState(meter)
  const [originalScheduleMeter, setOriginalScheduleMeter] = useState(meter)
  const [registeredInstallation, setRegisteredInstallation] = useState<string | null>(null)
  const [registeredNote, setRegisteredNote] = useState<string | null>(null)
  const [registeredToi, setRegisteredToi] = useState<string | null>(null)
  const [registeredCsd, setRegisteredCsd] = useState<string | null>(null)
  const [installationMark, setInstallationMark] = useState<FillingCorrectionMark | null>(null)
  const [previousInstallation, setPreviousInstallation] = useState<string | null>(null)
  const [toiMark, setToiMark] = useState<FillingCorrectionMark | null>(null)
  const [previousToi, setPreviousToi] = useState<string | null>(null)
  const [noteMark, setNoteMark] = useState<FillingCorrectionMark | null>(null)
  const [previousNote, setPreviousNote] = useState<string | null>(null)
  const [editingMetaField, setEditingMetaField] = useState<'instalacao' | 'toi' | 'nota' | null>(
    null,
  )
  const [metaDraft, setMetaDraft] = useState('')
  const [metaError, setMetaError] = useState<string | null>(null)
  const [savingMeta, setSavingMeta] = useState(false)
  const [conference, setConference] = useState<InspectionDocumentConference | null>(null)
  const [canEditWpa, setCanEditWpa] = useState(false)
  const [wpaDraft, setWpaDraft] = useState({
    meter: '',
    lacre: '',
    coverSeal: '',
    coverSeal2: '',
    reading: '',
    scheduleLacre: '',
    scheduleMeter: '',
  })
  const [documentDrafts, setDocumentDrafts] = useState<Record<string, DocumentFieldsDraft>>({})
  const [documentManual, setDocumentManual] = useState(false)
  const [savingDocumentManual, setSavingDocumentManual] = useState(false)
  const wpaSaveTimerRef = useRef<number | null>(null)
  const documentSaveTimerRef = useRef<number | null>(null)
  const observationsTimerRef = useRef<number | null>(null)
  const [observations, setObservations] = useState('')
  const [photos, setPhotos] = useState<InspectionPhotoRecord[]>([])
  const [envelopePhoto, setEnvelopePhoto] = useState<string | null>(null)
  const [canManagePhotos, setCanManagePhotos] = useState(false)
  const [uploadingPhotos, setUploadingPhotos] = useState(false)
  const [deletingPhotoId, setDeletingPhotoId] = useState<string | null>(null)
  const [previewPhoto, setPreviewPhoto] = useState<{ src: string; caption: string } | null>(null)
  const photoInputId = useId()
  const photoInputRef = useRef<HTMLInputElement | null>(null)
  const reprocessInputRef = useRef<HTMLInputElement | null>(null)
  const csmInputRef = useRef<HTMLInputElement | null>(null)
  const [reprocessingDocument, setReprocessingDocument] = useState(false)
  const [uploadingCsm, setUploadingCsm] = useState(false)
  const [deletingDocType, setDeletingDocType] = useState<InspectionDocumentType | null>(null)
  const [adjustingDocType, setAdjustingDocType] = useState<InspectionDocumentType | null>(null)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  )
  const [analysisCompleted, setAnalysisCompleted] = useState(false)
  const [analysisBlocked, setAnalysisBlocked] = useState(false)
  const [blockJustification, setBlockJustification] = useState('')
  const [blockFormOpen, setBlockFormOpen] = useState(false)
  const [savingAnalysis, setSavingAnalysis] = useState(false)
  const [blockingAnalysis, setBlockingAnalysis] = useState(false)
  const [unblockingAnalysis, setUnblockingAnalysis] = useState(false)
  const [reopeningAnalysis, setReopeningAnalysis] = useState(false)
  const [csmPhysicalOnly, setCsmPhysicalOnly] = useState(false)

  const loadDocuments = useCallback(async (options?: { silent?: boolean }) => {
    const silent = options?.silent === true
    if (!silent) {
      setLoading(true)
      setFeedback(null)
    }
    try {
      const response = await api.listInspectionDocuments(scheduleId)
      setDocuments(response.documents)
      setDocumentManual(
        response.documents.length > 0 &&
          response.documents.every((document) => document.documentManual === true),
      )
      setCanDelete(!viewOnly && response.canDelete)
      setDeleteBlockedReason(viewOnly ? null : response.deleteBlockedReason)
      setHasToi(response.hasToi)
      setHasComunicado(response.hasComunicado)
      setRegisteredMeter(response.meter)
      setRegisteredInstallation(response.registeredInstallation?.trim() || null)
      setRegisteredNote(response.registeredNote?.trim() || null)
      setRegisteredToi(response.registeredToi?.trim() || null)
      setRegisteredCsd(response.registeredCsd?.trim() || null)
      setInstallationMark(response.installationMark ?? null)
      setPreviousInstallation(response.previousInstallation?.trim() || null)
      setToiMark(response.toiMark ?? null)
      setPreviousToi(response.previousToi?.trim() || null)
      setNoteMark(response.noteMark ?? null)
      setPreviousNote(response.previousNote?.trim() || null)
      const nextConference = response.conference ?? {
        campoMeter: null,
        campoLacre: null,
        campoCoverSeal: null,
        campoCoverSeal2: null,
        campoReading: null,
        campoScheduleDate: null,
        scheduleMeter: response.meter,
        scheduleMeterOriginal: response.meter,
        scheduleMeterAdjusted: false,
        scheduleLacre: response.registeredLacre,
        scheduleCoverSeal: response.registeredCoverSeal ?? null,
        scheduleReading: response.registeredReading ?? null,
        scheduleScheduleDate: null,
        labMeter: null,
        labLacre: null,
        labCoverSeal: null,
        labReading: null,
        labScheduleDate: null,
        scheduleDateAdjusted: false,
      }
      setOriginalScheduleMeter(
        nextConference.scheduleMeterOriginal?.trim() || response.meter,
      )
      setConference(nextConference)
      if (!silent) {
        setWpaDraft({
          meter: nextConference.campoMeter ?? '',
          lacre: nextConference.campoLacre ?? '',
          coverSeal: nextConference.campoCoverSeal ?? '',
          coverSeal2: nextConference.campoCoverSeal2 ?? '',
          reading: nextConference.campoReading ?? '',
          scheduleLacre: nextConference.scheduleLacre ?? '',
          scheduleMeter: nextConference.scheduleMeter ?? response.meter,
        })
        setDocumentDrafts(
          Object.fromEntries(
            response.documents.map((document) => [document.docType, draftFromDocument(document)]),
          ),
        )
      }
      setPhotos(response.photos ?? [])
      setEnvelopePhoto(response.envelopePhoto?.trim() || null)
      setCanManagePhotos(!viewOnly && response.canManagePhotos !== false)
      setCanEditWpa(
        !viewOnly && (response.canEditWpa === true || response.canManagePhotos === true),
      )
      setObservations(response.observations ?? '')
      setAnalysisCompleted(response.analysisCompleted === true)
      setAnalysisBlocked(response.analysisBlocked === true)
      setBlockFormOpen(response.analysisBlocked === true)
      if (!silent || response.csmPhysicalOnly === true) {
        setCsmPhysicalOnly(response.csmPhysicalOnly === true)
      }
      if (!silent) {
        setBlockJustification(response.analysisBlockReason ?? '')
      }
    } catch (error) {
      if (silent) return
      setDocuments([])
      setCanDelete(false)
      setDeleteBlockedReason(null)
      setHasToi(false)
      setHasComunicado(false)
      setCsmPhysicalOnly(false)
      setRegisteredMeter(meter)
      setOriginalScheduleMeter(meter)
      setRegisteredInstallation(null)
      setRegisteredNote(null)
      setRegisteredToi(null)
      setRegisteredCsd(null)
      setInstallationMark(null)
      setPreviousInstallation(null)
      setNoteMark(null)
      setPreviousNote(null)
      setEditingMetaField(null)
      setMetaDraft('')
      setMetaError(null)
      setConference(null)
      setWpaDraft({
        meter: '',
        lacre: '',
        coverSeal: '',
        coverSeal2: '',
        reading: '',
        scheduleLacre: '',
        scheduleMeter: '',
      })
      setDocumentDrafts({})
      setPhotos([])
      setEnvelopePhoto(null)
      setCanManagePhotos(false)
      setCanEditWpa(false)
      setObservations('')
      setAnalysisCompleted(false)
      setAnalysisBlocked(false)
      setBlockJustification('')
      setBlockFormOpen(false)
    } finally {
      setLoading(false)
    }
  }, [meter, scheduleId, viewOnly])

  const persistWpaDraft = useCallback(
    async (next: {
      meter: string
      lacre: string
      coverSeal: string
      coverSeal2: string
      reading: string
      scheduleLacre: string
      scheduleMeter: string
    }) => {
      try {
        const response = await api.updateInspectionWpa(scheduleId, next)
        if (response.conference.scheduleMeter) {
          setRegisteredMeter(response.conference.scheduleMeter)
          setConference((current) =>
            current
              ? {
                  ...current,
                  scheduleMeter: response.conference.scheduleMeter ?? current.scheduleMeter,
                  scheduleMeterOriginal:
                    response.conference.scheduleMeterOriginal ?? current.scheduleMeterOriginal,
                  scheduleMeterAdjusted:
                    response.conference.scheduleMeterAdjusted ?? current.scheduleMeterAdjusted,
                }
              : current,
          )
        }
        if (response.conference.scheduleMeterOriginal?.trim()) {
          setOriginalScheduleMeter(response.conference.scheduleMeterOriginal.trim())
        }
        await loadDocuments({ silent: true })
      } catch (error) {
        setFeedback({
          type: 'error',
          message:
            error instanceof ApiError
              ? error.message
              : 'Não foi possível salvar o WPA informado.',
        })
      }
    },
    [loadDocuments, scheduleId],
  )

  const handleWpaChange = useCallback(
    (field: 'meter' | 'lacre' | 'coverSeal' | 'coverSeal2' | 'reading' | 'scheduleLacre' | 'scheduleMeter', value: string) => {
      setWpaDraft((current) => {
        const next = { ...current, [field]: value }
        if (wpaSaveTimerRef.current != null) {
          window.clearTimeout(wpaSaveTimerRef.current)
          wpaSaveTimerRef.current = null
        }
        void persistWpaDraft(next)
        return next
      })
    },
    [persistWpaDraft],
  )

  const csmWaived = csmPhysicalOnly && hasToi && !hasComunicado
  const effectiveHasComunicado = hasComunicado || csmWaived

  const analysisContext = useMemo(
    (): InspectionDocumentAnalysisContext => ({
      hasToi,
      hasComunicado: effectiveHasComunicado,
      registeredMeter,
      conference,
      wpaDraft,
      documentDrafts,
      canEditWpa,
      documentManual,
    }),
    [
      hasToi,
      effectiveHasComunicado,
      registeredMeter,
      conference,
      wpaDraft,
      documentDrafts,
      canEditWpa,
      documentManual,
    ],
  )

  const canSaveAnalysis = useMemo(() => {
    if (
      !canEditWpa ||
      analysisCompleted ||
      loading ||
      documents.length === 0 ||
      !hasToi ||
      !effectiveHasComunicado
    ) {
      return false
    }
    const document = mergedAnalysisDocument(documents)
    if (!document) return false
    return resolveDocumentAnalysisStatus(document, analysisContext).status === 'ok'
  }, [
    analysisCompleted,
    analysisContext,
    canEditWpa,
    documents,
    effectiveHasComunicado,
    hasToi,
    loading,
  ])

  const handleSaveAnalysis = async () => {
    setSavingAnalysis(true)
    setFeedback(null)
    try {
      await api.updateInspectionWpa(scheduleId, wpaDraft)
      await api.completeInspectionAnalysis(scheduleId, {
        csmPhysicalOnly: csmWaived,
      })
      setAnalysisCompleted(true)
      setAnalysisBlocked(false)
      onDocumentsChanged?.()
      onAnalysisCompleted?.(registeredMeter || meter)
      onClose()
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível concluir a análise.',
      })
    } finally {
      setSavingAnalysis(false)
    }
  }

  const canBlockAnalysis = Boolean(
    canEditWpa &&
      !analysisCompleted &&
      !loading &&
      blockJustification.trim().length >= 3,
  )

  const handleBlockAnalysis = async () => {
    if (!blockFormOpen) {
      setBlockFormOpen(true)
      return
    }
    const reason = blockJustification.trim()
    if (reason.length < 3) {
      setFeedback({ type: 'error', message: 'Informe a justificativa do bloqueio.' })
      return
    }
    setBlockingAnalysis(true)
    setFeedback(null)
    try {
      await api.updateInspectionWpa(scheduleId, wpaDraft)
      await api.blockInspectionAnalysis(scheduleId, reason)
      setAnalysisBlocked(true)
      onDocumentsChanged?.()
      onAnalysisBlocked?.(registeredMeter || meter)
      onClose()
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível bloquear a análise.',
      })
    } finally {
      setBlockingAnalysis(false)
    }
  }

  const handleReopenAnalysis = async () => {
    setReopeningAnalysis(true)
    setFeedback(null)
    try {
      await api.reopenInspectionAnalysis(scheduleId)
      onDocumentsChanged?.()
      onAnalysisReopened?.(registeredMeter || meter)
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível reabrir a análise.',
      })
    } finally {
      setReopeningAnalysis(false)
    }
  }

  const handleUnblockAnalysis = async () => {
    setUnblockingAnalysis(true)
    setFeedback(null)
    try {
      await api.unblockInspectionAnalysis(scheduleId)
      setAnalysisBlocked(false)
      setBlockFormOpen(false)
      setBlockJustification('')
      onDocumentsChanged?.()
      onAnalysisUnblocked?.(registeredMeter || meter)
      onClose()
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível desbloquear a análise.',
      })
    } finally {
      setUnblockingAnalysis(false)
    }
  }

  const cancelScheduleMetaEdit = () => {
    setEditingMetaField(null)
    setMetaDraft('')
    setMetaError(null)
  }

  const startScheduleMetaEdit = (field: 'instalacao' | 'toi' | 'nota') => {
    setEditingMetaField(field)
    setMetaDraft(
      field === 'instalacao'
        ? registeredInstallation ?? ''
        : field === 'toi'
          ? registeredToi ?? ''
          : registeredNote ?? '',
    )
    setMetaError(null)
  }

  const saveScheduleMetaField = async () => {
    if (!editingMetaField) return
    const error = validateNumericField(metaDraft, editingMetaField, true)
    if (error) {
      setMetaError(error)
      return
    }
    if ((editingMetaField !== 'toi' && !registeredToi?.trim()) || !registeredCsd?.trim()) {
      setMetaError('Não foi possível carregar TOI e CSD para salvar a correção.')
      return
    }
    setSavingMeta(true)
    setMetaError(null)
    try {
      const { schedule: updated } = await api.updateMeterSchedule(scheduleId, {
        installation: editingMetaField === 'instalacao' ? metaDraft : registeredInstallation ?? '',
        toi: editingMetaField === 'toi' ? metaDraft : registeredToi ?? '',
        note: editingMetaField === 'nota' ? metaDraft : registeredNote ?? '',
        csd: registeredCsd,
      })
      setRegisteredInstallation(updated.installation)
      setRegisteredNote(updated.note)
      setRegisteredToi(updated.toi)
      setRegisteredCsd(updated.csd)
      setInstallationMark(updated.installationMark ?? null)
      setPreviousInstallation(updated.previousInstallation?.trim() || null)
      setToiMark(updated.toiMark ?? null)
      setPreviousToi(updated.previousToi?.trim() || null)
      setNoteMark(updated.noteMark ?? null)
      setPreviousNote(updated.previousNote?.trim() || null)
      cancelScheduleMetaEdit()
      setFeedback({
        type: 'success',
        message:
          editingMetaField === 'instalacao'
            ? 'Instalação corrigida no agendamento.'
            : editingMetaField === 'toi'
              ? 'TOI corrigido no agendamento.'
              : 'Nota corrigida no agendamento.',
      })
      onDocumentsChanged?.()
      await loadDocuments({ silent: true })
    } catch (error) {
      setMetaError(
        error instanceof ApiError ? error.message : 'Não foi possível salvar a correção.',
      )
    } finally {
      setSavingMeta(false)
    }
  }

  const persistDocumentDraft = useCallback(
    async (docType: InspectionDocumentType, next: DocumentFieldsDraft) => {
      try {
        const response = await api.updateInspectionExtracted(scheduleId, {
          docType,
          ...next,
        })
        setDocuments((current) =>
          current.map((document) =>
            document.docType === docType
              ? {
                  ...document,
                  extractedMeter: response.document.extractedMeter,
                  extractedMeterRetirado: response.document.extractedMeterRetirado,
                  extractedLacre: response.document.extractedLacre,
                  extractedCoverSeal: response.document.extractedCoverSeal,
                  extractedCoverSeal2: response.document.extractedCoverSeal2,
                  extractedReading: response.document.extractedReading,
                  extractedScheduledAt: response.document.extractedScheduledAt,
                  blocked: response.document.blocked,
                  blockReason: response.document.blockReason,
                }
              : document,
          ),
        )
      } catch (error) {
        setFeedback({
          type: 'error',
          message:
            error instanceof ApiError
              ? error.message
              : 'Não foi possível salvar os campos do documento.',
        })
      }
    },
    [scheduleId],
  )

  const handleDocumentManualChange = async (checked: boolean) => {
    setSavingDocumentManual(true)
    setFeedback(null)
    try {
      await api.updateInspectionDocumentManual(scheduleId, checked)
      setDocumentManual(checked)
      setDocuments((current) =>
        current.map((document) => ({ ...document, documentManual: checked })),
      )
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível marcar o documento como manual.',
      })
    } finally {
      setSavingDocumentManual(false)
    }
  }

  const handleDocumentoChange = useCallback(
    (
      docType: InspectionDocumentType,
      field: keyof DocumentFieldsDraft,
      value: string,
    ) => {
      setDocumentDrafts((current) => {
        const previous = current[docType] ?? {
          meter: '',
          lacre: '',
          coverSeal: '',
          coverSeal2: '',
          reading: '',
          scheduledAt: '',
        }
        const next = { ...previous, [field]: value }
        if (documentSaveTimerRef.current != null) {
          window.clearTimeout(documentSaveTimerRef.current)
        }
        documentSaveTimerRef.current = window.setTimeout(() => {
          void persistDocumentDraft(docType, next)
        }, 400)
        return { ...current, [docType]: next }
      })
    },
    [persistDocumentDraft],
  )

  const persistObservations = useCallback(
    async (next: string) => {
      try {
        await api.updateInspectionObservations(scheduleId, next)
      } catch (error) {
        setFeedback({
          type: 'error',
          message:
            error instanceof ApiError
              ? error.message
              : 'Não foi possível salvar as observações.',
        })
      }
    },
    [scheduleId],
  )

  const handleObservationsChange = (value: string) => {
    setObservations(value)
    if (observationsTimerRef.current != null) {
      window.clearTimeout(observationsTimerRef.current)
    }
    observationsTimerRef.current = window.setTimeout(() => {
      void persistObservations(value)
    }, 400)
  }

  useEffect(() => {
    void loadDocuments()
  }, [loadDocuments])

  useEffect(() => {
    return () => {
      if (wpaSaveTimerRef.current != null) {
        window.clearTimeout(wpaSaveTimerRef.current)
      }
      if (documentSaveTimerRef.current != null) {
        window.clearTimeout(documentSaveTimerRef.current)
      }
      if (observationsTimerRef.current != null) {
        window.clearTimeout(observationsTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (previewPhoto) {
        setPreviewPhoto(null)
        return
      }
      onClose()
    }
    window.addEventListener('keydown', handleKeyDown)

    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose, previewPhoto])

  const handleDeleteDocument = async (document: InspectionDocumentRecord) => {
    const label = inspectionDocTypeLabel(document.docType)
    const confirmed = window.confirm(
      `Excluir o documento ${label} (${document.fileName}) do medidor ${meter}?`,
    )
    if (!confirmed) return

    setDeletingDocType(document.docType)
    setFeedback(null)

    try {
      await api.deleteInspectionDocument(document.meterScheduleId, document.docType)
      setFeedback({ type: 'success', message: `Documento ${label} excluído.` })
      onDocumentsChanged?.()
      await loadDocuments()
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível excluir o documento de inspeção.',
      })
    } finally {
      setDeletingDocType(null)
    }
  }

  const handleAdjustScheduleDate = async (document: InspectionDocumentRecord) => {
    setAdjustingDocType(document.docType)
    setFeedback(null)
    try {
      const response = await api.adjustScheduleDateFromDocument(
        document.meterScheduleId,
        document.docType,
      )
      setFeedback({
        type: 'success',
        message: `Data de agendamento ajustada para ${response.scheduleDateLabel}.`,
      })
      onDocumentsChanged?.()
      await loadDocuments()
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível ajustar a data de agendamento.',
      })
    } finally {
      setAdjustingDocType(null)
    }
  }

  const openPhotoPicker = () => {
    photoInputRef.current?.click()
  }

  const handlePhotoFiles = async (fileList: FileList | null) => {
    if (!fileList?.length) return
    setUploadingPhotos(true)
    setFeedback(null)
    try {
      const photosToUpload = []
      for (const file of Array.from(fileList)) {
        const photoData = await readImageAsDataUrl(file)
        photosToUpload.push({ fileName: file.name, photoData })
      }
      const response = await api.uploadInspectionPhotos(scheduleId, photosToUpload)
      setPhotos(response.photos)
      setFeedback({
        type: 'success',
        message:
          photosToUpload.length === 1
            ? 'Foto enviada.'
            : `${photosToUpload.length} fotos enviadas.`,
      })
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof ApiError ? error.message : 'Não foi possível enviar as fotos.',
      })
    } finally {
      setUploadingPhotos(false)
      if (photoInputRef.current) photoInputRef.current.value = ''
    }
  }

  const handleDeletePhoto = async (photo: InspectionPhotoRecord) => {
    const confirmed = window.confirm('Excluir esta foto da análise?')
    if (!confirmed) return
    setDeletingPhotoId(photo.id)
    setFeedback(null)
    try {
      const response = await api.deleteInspectionPhoto(scheduleId, photo.id)
      setPhotos(response.photos)
      if (previewPhoto?.src === photo.photoData) setPreviewPhoto(null)
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof ApiError ? error.message : 'Não foi possível excluir a foto.',
      })
    } finally {
      setDeletingPhotoId(null)
    }
  }

  const handleImportCsm = async (file: File | undefined) => {
    if (!file || uploadingCsm) return
    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
    if (!isPdf) {
      setFeedback({ type: 'error', message: 'Envie um arquivo PDF.' })
      if (csmInputRef.current) csmInputRef.current.value = ''
      return
    }

    setUploadingCsm(true)
    setFeedback(null)
    try {
      const fileBase64 = await readFileAsBase64(file)
      await api.uploadInspectionDocument(scheduleId, {
        fileName: file.name,
        fileBase64,
      })
      await loadDocuments({ silent: true })
      onDocumentsChanged?.()
      setFeedback({ type: 'success', message: 'CSM importado.' })
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof ApiError ? error.message : 'Não foi possível importar o CSM.',
      })
    } finally {
      setUploadingCsm(false)
      if (csmInputRef.current) csmInputRef.current.value = ''
    }
  }

  const handleReprocessDocument = async (file: File | undefined) => {
    if (!file || reprocessingDocument) return
    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
    if (!isPdf) {
      setFeedback({ type: 'error', message: 'Envie um arquivo PDF.' })
      if (reprocessInputRef.current) reprocessInputRef.current.value = ''
      return
    }

    const confirmed = window.confirm(
      'Substituir o PDF e atualizar os dados extraídos? O usuário que importou o documento receberá o desvio "Importado documento errado".',
    )
    if (!confirmed) {
      if (reprocessInputRef.current) reprocessInputRef.current.value = ''
      return
    }

    setReprocessingDocument(true)
    setFeedback(null)
    try {
      const fileBase64 = await readFileAsBase64(file)
      await api.reprocessInspectionDocument(scheduleId, {
        fileName: file.name,
        fileBase64,
      })
      await loadDocuments()
      onDocumentsChanged?.()
      setFeedback({
        type: 'success',
        message:
          'Documento reprocessado. Os dados do PDF foram atualizados e o desvio foi registrado para quem importou.',
      })
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível reprocessar o documento.',
      })
    } finally {
      setReprocessingDocument(false)
      if (reprocessInputRef.current) reprocessInputRef.current.value = ''
    }
  }

  return createPortal(
    <div
      className="inspection-analysis-screen"
      role="dialog"
      aria-modal="true"
      aria-labelledby="inspection-document-title"
    >
      <header className="inspection-analysis-screen-bar">
        <button
          type="button"
          className="icon-button"
          onClick={onClose}
          aria-label="Voltar"
          title="Voltar"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M15 5l-7 7 7 7"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <div className="inspection-analysis-screen-heading">
          <h3 id="inspection-document-title">
            {viewOnly
              ? `Consulta do documento — medidor ${meter}`
              : `Documento de inspeção — medidor ${meter}`}
          </h3>
        </div>
        <button
          type="button"
          className="secondary-button"
          onClick={onClose}
        >
          Voltar
        </button>
      </header>

      <div className="inspection-analysis-screen-body">

        {feedback ? (
          <LoginFeedback
            fixed
            type={feedback.type}
            message={feedback.message}
            onClose={() => setFeedback(null)}
          />
        ) : null}

        {deleteBlockedReason ? (
          <p className="field-hint" role="status">
            {deleteBlockedReason}
          </p>
        ) : null}

        {!loading && documents.length > 0 && (!hasToi || (!hasComunicado && !csmWaived)) ? (
          <div className="inspection-missing-docs" role="status">
            <p>
              {!hasToi && !hasComunicado
                ? 'Faltam o TOI e o CSM.'
                : !hasToi
                  ? 'Falta o TOI. O arquivo anexado é o Comunicado de Substituição (CSM).'
                  : 'Falta o Comunicado de Substituição (CSM).'}
            </p>
            {!hasComunicado && !csmWaived && !viewOnly ? (
              <>
                <input
                  ref={csmInputRef}
                  className="file-picker-input"
                  type="file"
                  accept="application/pdf,.pdf"
                  hidden
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    event.target.value = ''
                    void handleImportCsm(file)
                  }}
                />
                <button
                  type="button"
                  className="file-picker-button inspection-missing-docs-import"
                  disabled={uploadingCsm}
                  onClick={() => csmInputRef.current?.click()}
                >
                  {uploadingCsm ? 'Importando...' : 'Importar CSM'}
                </button>
              </>
            ) : null}
          </div>
        ) : null}

        {!loading && hasToi && !hasComunicado && documents.length > 0 && (csmPhysicalOnly || (canEditWpa && !analysisCompleted)) ? (
          <label className="inspection-csm-physical-flag">
            <input
              type="checkbox"
              checked={csmPhysicalOnly}
              disabled={!canEditWpa || analysisCompleted || viewOnly}
              onChange={(event) => setCsmPhysicalOnly(event.target.checked)}
            />
            <span>
              <strong>CSM apenas físico</strong>
              O comunicado existe só em papel. Com esta opção, a análise pode ser concluída sem o arquivo digital.
            </span>
          </label>
        ) : null}

        {loading ? (
          <p className="entrada-panel-empty">Carregando documentos...</p>
        ) : documents.length === 0 ? (
          <p className="entrada-panel-empty">Nenhum documento de inspeção anexado.</p>
        ) : (
          <div className="inspection-document-list">
            {(() => {
              const document = mergedAnalysisDocument(documents)
              if (!document) return null
              const viewDocuments = inspectionDocumentsForView(documents)
              const separateToiAndCsm =
                documents.some((item) => item.docType === 'toi') &&
                documents.some((item) => item.docType === 'comunicado')
              const { status, displayReason, reasons } = resolveDocumentAnalysisStatus(
                document,
                analysisContext,
              )
              const documentoDraft = displayedDocumentDraft(document, documentDrafts)
              const documentoMeter = canEditWpa
                ? documentoDraft.meter
                : (document.extractedMeterRetirado ?? document.extractedMeter)
              const documentoLacre = canEditWpa ? documentoDraft.lacre : document.extractedLacre
              const documentoCoverSeal = canEditWpa
                ? documentoDraft.coverSeal
                : document.extractedCoverSeal
              const documentoCoverSeal2 = canEditWpa
                ? documentoDraft.coverSeal2
                : document.extractedCoverSeal2
              const documentoReading = canEditWpa ? documentoDraft.reading : document.extractedReading
              const documentoScheduledAt = canEditWpa
                ? documentoDraft.scheduledAt
                : document.extractedScheduledAt
              const scheduleMeterValue = canEditWpa
                ? wpaDraft.scheduleMeter
                : (conference?.scheduleMeter ?? document.registeredMeter ?? registeredMeter)
              const scheduleMeterOriginalValue =
                conference?.scheduleMeterOriginal?.trim() || originalScheduleMeter
              const scheduleMeterAdjustedValue =
                conference?.scheduleMeterAdjusted === true ||
                scheduleMeterWasAdjusted(scheduleMeterValue, scheduleMeterOriginalValue)

              return (
              <article key={document.id} className="inspection-document-card">
                <div className="inspection-document-card-header">
                  <strong>{separateToiAndCsm ? 'TOI + CSM' : inspectionDocTypeLabel(document.docType)}</strong>
                  <div className="inspection-document-status-wrap">
                    <span className={`inspection-document-status is-${status}`}>
                      {status === 'blocked' ? 'Bloqueado' : status === 'ok' ? 'OK' : 'Pendente'}
                    </span>
                    {status === 'blocked' && canEditWpa ? (
                      <>
                        <button
                          type="button"
                          className="icon-button inspection-document-reprocess"
                          aria-label="Reprocessar documento"
                          title="Reprocessar documento"
                          disabled={reprocessingDocument}
                          onClick={() => reprocessInputRef.current?.click()}
                        >
                          <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path
                              d="M21 12a9 9 0 0 0-9-9 9 9 0 0 0-8.5 6M3 12a9 9 0 0 0 9 9 9 9 0 0 0 8.5-6"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                            />
                            <path
                              d="M3 4v5h5M21 20v-5h-5"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        </button>
                        <input
                          ref={reprocessInputRef}
                          type="file"
                          accept="application/pdf,.pdf"
                          hidden
                          onChange={(event) => {
                            const selected = event.target.files?.[0]
                            void handleReprocessDocument(selected)
                          }}
                        />
                      </>
                    ) : null}
                  </div>
                </div>

                <div className="inspection-document-card-meta">
                  <ScheduleMetaEditableRow
                    label="Instalação"
                    value={registeredInstallation}
                    field="instalacao"
                    canEdit={canEditWpa}
                    editing={editingMetaField === 'instalacao'}
                    draft={metaDraft}
                    error={editingMetaField === 'instalacao' ? metaError : null}
                    saving={savingMeta}
                    mark={installationMark}
                    previous={previousInstallation}
                    onStartEdit={() => startScheduleMetaEdit('instalacao')}
                    onDraftChange={setMetaDraft}
                    onSave={() => void saveScheduleMetaField()}
                    onCancel={cancelScheduleMetaEdit}
                  />
                  <ScheduleMetaEditableRow
                    label="TOI"
                    value={registeredToi}
                    field="toi"
                    canEdit={canEditWpa}
                    editing={editingMetaField === 'toi'}
                    draft={metaDraft}
                    error={editingMetaField === 'toi' ? metaError : null}
                    saving={savingMeta}
                    mark={toiMark}
                    previous={previousToi}
                    onStartEdit={() => startScheduleMetaEdit('toi')}
                    onDraftChange={setMetaDraft}
                    onSave={() => void saveScheduleMetaField()}
                    onCancel={cancelScheduleMetaEdit}
                  />
                  <ScheduleMetaEditableRow
                    label="Nota"
                    value={registeredNote}
                    field="nota"
                    canEdit={canEditWpa}
                    editing={editingMetaField === 'nota'}
                    draft={metaDraft}
                    error={editingMetaField === 'nota' ? metaError : null}
                    saving={savingMeta}
                    mark={noteMark}
                    previous={previousNote}
                    onStartEdit={() => startScheduleMetaEdit('nota')}
                    onDraftChange={setMetaDraft}
                    onSave={() => void saveScheduleMetaField()}
                    onCancel={cancelScheduleMetaEdit}
                  />
                </div>

                <dl className="user-detail-grid schedule-detail-grid">
                  <div>
                    <dt>Anexado por</dt>
                    <dd>
                      {separateToiAndCsm
                        ? viewDocuments
                            .map(
                              (item) =>
                                `${inspectionDocTypeLabel(item.docType)}: ${formatAttachedBy(item.createdByName, item.createdByRegistration)}`,
                            )
                            .join(' · ')
                        : formatAttachedBy(document.createdByName, document.createdByRegistration)}
                    </dd>
                  </div>
                  <div>
                    <dt>Anexado em</dt>
                    <dd>{formatDateTime(document.createdAt)}</dd>
                  </div>
                  <ComparisonField
                    label="Medidor retirado"
                    campo={canEditWpa ? wpaDraft.meter : conference?.campoMeter}
                    documento={documentoMeter}
                    agendamento={scheduleMeterValue}
                    campoEditable={canEditWpa}
                    documentoEditable={canEditWpa}
                    agendamentoEditable={canEditWpa}
                    agendamentoInputKind="text"
                    agendamentoAdjusted={scheduleMeterAdjustedValue}
                    agendamentoOriginal={scheduleMeterOriginalValue}
                    onCampoChange={(value) => handleWpaChange('meter', value)}
                    onDocumentoChange={(value) => handleDocumentoChange(document.docType, 'meter', value)}
                    onAgendamentoChange={(value) => handleWpaChange('scheduleMeter', value)}
                    showManual
                    manualChecked={documentManual}
                    manualEditable={canEditWpa && !analysisCompleted && !viewOnly && !savingDocumentManual}
                    documentManual={documentManual}
                    onManualChange={(checked) => void handleDocumentManualChange(checked)}
                  />
                  <ComparisonField
                    label="Leitura"
                    campo={canEditWpa ? wpaDraft.reading : conference?.campoReading}
                    documento={documentoReading}
                    agendamentoEmpty="Não aplicável"
                    campoEditable={canEditWpa}
                    documentoEditable={canEditWpa}
                    onCampoChange={(value) => handleWpaChange('reading', value)}
                    onDocumentoChange={(value) =>
                      handleDocumentoChange(document.docType, 'reading', value)
                    }
                    documentManual={documentManual}
                  />
                  <ComparisonField
                    label="Lacre da tampa"
                    kind="text"
                    campo={canEditWpa ? wpaDraft.coverSeal : conference?.campoCoverSeal}
                    documento={documentoCoverSeal}
                    agendamentoEmpty="Não aplicável"
                    campoEditable={canEditWpa}
                    documentoEditable={canEditWpa}
                    onCampoChange={(value) => handleWpaChange('coverSeal', value)}
                    onDocumentoChange={(value) =>
                      handleDocumentoChange(document.docType, 'coverSeal', value)
                    }
                    documentManual={documentManual}
                  />
                  <ComparisonField
                    label="Lacre da tampa (2)"
                    kind="text"
                    campo={canEditWpa ? wpaDraft.coverSeal2 : conference?.campoCoverSeal2}
                    documento={documentoCoverSeal2}
                    agendamentoEmpty="Não aplicável"
                    campoEditable={canEditWpa}
                    documentoEditable={canEditWpa}
                    onCampoChange={(value) => handleWpaChange('coverSeal2', value)}
                    onDocumentoChange={(value) =>
                      handleDocumentoChange(document.docType, 'coverSeal2', value)
                    }
                    documentManual={documentManual}
                  />
                  <ComparisonField
                    label="Lacre do invólucro"
                    campo={canEditWpa ? wpaDraft.lacre : conference?.campoLacre}
                    documento={documentoLacre}
                    agendamento={
                      canEditWpa
                        ? wpaDraft.scheduleLacre
                        : (conference?.scheduleLacre ?? document.registeredLacre)
                    }
                    campoEditable={canEditWpa}
                    documentoEditable={canEditWpa}
                    agendamentoEditable={canEditWpa}
                    agendamentoInputKind="text"
                    onCampoChange={(value) => handleWpaChange('lacre', value)}
                    onDocumentoChange={(value) => handleDocumentoChange(document.docType, 'lacre', value)}
                    documentManual={documentManual}
                    onAgendamentoChange={(value) => handleWpaChange('scheduleLacre', value)}
                    agendamentoPhoto={envelopePhoto}
                    onPreviewAgendamentoPhoto={() =>
                      envelopePhoto
                        ? setPreviewPhoto({
                            src: envelopePhoto,
                            caption: `Foto do lacre do invólucro no agendamento do medidor ${meter}`,
                          })
                        : undefined
                    }
                  />
                  <ComparisonField
                    label="Data de agendamento"
                    kind="date"
                    documento={documentoScheduledAt}
                    agendamento={conference?.scheduleScheduleDate}
                    campoEmpty="Não aplicável"
                    documentoEditable={canEditWpa}
                    onDocumentoChange={(value) =>
                      handleDocumentoChange(document.docType, 'scheduledAt', value)
                    }
                    documentManual={documentManual}
                    showAdjust={canEditWpa}
                    adjusted={conference?.scheduleDateAdjusted === true}
                    adjusting={adjustingDocType === document.docType}
                    onAdjust={() => void handleAdjustScheduleDate(document)}
                  />
                  {status !== 'ok' ? (
                    <div className="user-detail-full">
                      <dt>
                        {status === 'blocked' ? 'Motivo do bloqueio' : 'Motivo da pendência'}
                      </dt>
                      <dd>
                        {reasons.length > 1 ? (
                          <ul className="inspection-status-reason-list">
                            {reasons.map((reason) => (
                              <li key={reason}>{reason}</li>
                            ))}
                          </ul>
                        ) : (
                          displayReason ?? 'A análise ainda não está completa.'
                        )}
                      </dd>
                    </div>
                  ) : null}
                </dl>

                <section className="inspection-photo-section" aria-label="Observações da análise">
                  <div className="inspection-photo-section-header">
                    <h4>Observações</h4>
                  </div>
                  {canEditWpa ? (
                    <label className="inspection-observations-label">
                      <textarea
                        className="inspection-observations-input"
                        rows={4}
                        maxLength={4000}
                        value={observations}
                        placeholder="Registre observações da análise de TOI e CSM"
                        onChange={(event) => handleObservationsChange(event.target.value)}
                      />
                    </label>
                  ) : (
                    <p className="inspection-observations-readonly">
                      {observations.trim() || 'Nenhuma observação registrada.'}
                    </p>
                  )}
                </section>

                <div className="inspection-document-card-actions">
                  {viewDocuments.map((item) => (
                    <a
                      key={item.id}
                      className="inspection-document-card-action"
                      href={api.getInspectionDocumentFileUrl(
                        item.meterScheduleId,
                        item.docType,
                      )}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {openInspectionDocumentLabel(item.docType)}
                    </a>
                  ))}
                  {!viewOnly ? (
                    <button
                      type="button"
                      className="inspection-document-card-action"
                      disabled={uploadingPhotos}
                      onClick={openPhotoPicker}
                    >
                      {uploadingPhotos ? 'Enviando...' : 'Enviar fotos'}
                    </button>
                  ) : null}
                  {canDelete
                    ? viewDocuments.map((item) => (
                        <button
                          key={`delete-${item.id}`}
                          type="button"
                          className="inspection-document-card-action is-danger"
                          disabled={deletingDocType === item.docType}
                          onClick={() => void handleDeleteDocument(item)}
                        >
                          {deletingDocType === item.docType
                            ? 'Excluindo...'
                            : viewDocuments.length > 1
                              ? `Excluir ${inspectionDocTypeLabel(item.docType)}`
                              : 'Excluir'}
                        </button>
                      ))
                    : null}
                </div>
              </article>
            )
            })()}
          </div>
        )}

        {photos.length > 0 ? (
        <section className="inspection-photo-section" aria-label="Fotos da análise">
            <div className="inspection-photo-section-header">
              <h4>Fotos</h4>
            </div>
              <div className="inspection-photo-grid">
                {photos.map((photo) => (
                  <figure key={photo.id} className="inspection-photo-item">
                    <button
                      type="button"
                      className="inspection-photo-thumb-button"
                      onClick={() =>
                        setPreviewPhoto({
                          src: photo.photoData,
                          caption: photo.fileName || `Foto do medidor ${meter}`,
                        })
                      }
                      aria-label={`Ampliar foto ${photo.fileName || photo.id}`}
                    >
                      <img src={photo.photoData} alt={photo.fileName || 'Foto da análise'} />
                    </button>
                    {canManagePhotos ? (
                      <button
                        type="button"
                        className="inspection-photo-delete"
                        disabled={deletingPhotoId === photo.id}
                        onClick={() => void handleDeletePhoto(photo)}
                      >
                        {deletingPhotoId === photo.id ? 'Excluindo...' : 'Excluir'}
                      </button>
                    ) : null}
                  </figure>
                ))}
              </div>
        </section>
        ) : null}

        <input
          id={photoInputId}
          ref={photoInputRef}
          className="file-picker-input"
          type="file"
          accept="image/*"
          capture="environment"
          multiple
          hidden
          onChange={(event) => void handlePhotoFiles(event.target.files)}
        />

        <div className="inspection-analysis-screen-actions">
          {viewOnly ? (
            <>
              {analysisBlocked ? (
                <>
                  <p className="inspection-analysis-blocked-hint">
                    Justificativa do bloqueio: {blockJustification.trim() || '—'}
                  </p>
                  <div className="inspection-analysis-screen-action-row">
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={unblockingAnalysis}
                      onClick={() => void handleUnblockAnalysis()}
                      title="Remover o bloqueio e voltar a analisar o medidor"
                    >
                      {unblockingAnalysis ? 'Desbloqueando...' : 'Desbloquear'}
                    </button>
                    <button type="button" className="secondary-button" onClick={onClose}>
                      Voltar
                    </button>
                  </div>
                </>
              ) : (
                <div className="inspection-analysis-screen-action-row">
                  {analysisCompleted ? (
                    <button
                      type="button"
                      className="primary-button"
                      disabled={reopeningAnalysis}
                      onClick={() => void handleReopenAnalysis()}
                      title="Voltar o medidor para a fila de análise"
                    >
                      {reopeningAnalysis ? 'Reabrindo...' : 'Reanalisar'}
                    </button>
                  ) : null}
                  <button type="button" className="secondary-button" onClick={onClose}>
                    Voltar
                  </button>
                </div>
              )}
            </>
          ) : canEditWpa && !analysisCompleted ? (
            <>
              {blockFormOpen || analysisBlocked ? (
                <>
                  <label className="inspection-analysis-block-label">
                    Justificativa do bloqueio
                    <textarea
                      className="inspection-analysis-block-input"
                      rows={2}
                      maxLength={1000}
                      value={blockJustification}
                      placeholder="Descreva o motivo do bloqueio"
                      readOnly={analysisBlocked}
                      onChange={(event) => setBlockJustification(event.target.value)}
                    />
                  </label>
                  {analysisBlocked ? (
                    <p className="inspection-analysis-blocked-hint">
                      Esta análise está bloqueada. O medidor fica na aba Bloqueados até ser
                      desbloqueado.
                    </p>
                  ) : null}
                </>
              ) : null}
              <div className="inspection-analysis-screen-action-row">
                {analysisBlocked ? (
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={unblockingAnalysis || savingAnalysis || blockingAnalysis}
                    onClick={() => void handleUnblockAnalysis()}
                    title="Remover o bloqueio e voltar a analisar o medidor"
                  >
                    {unblockingAnalysis ? 'Desbloqueando...' : 'Desbloquear'}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="danger-button"
                    disabled={
                      blockingAnalysis ||
                      savingAnalysis ||
                      unblockingAnalysis ||
                      (blockFormOpen && !canBlockAnalysis)
                    }
                    onClick={() => void handleBlockAnalysis()}
                    title={
                      !blockFormOpen
                        ? 'Informar justificativa para bloquear'
                        : canBlockAnalysis
                          ? 'Bloquear o medidor e enviar para Bloqueados'
                          : 'Informe a justificativa para bloquear'
                    }
                  >
                    {blockingAnalysis ? 'Bloqueando...' : 'Bloquear'}
                  </button>
                )}
                <button
                  type="button"
                  className="primary-button"
                  disabled={
                    !canSaveAnalysis ||
                    savingAnalysis ||
                    blockingAnalysis ||
                    unblockingAnalysis ||
                    analysisBlocked
                  }
                  onClick={() => void handleSaveAnalysis()}
                  title={
                    analysisBlocked
                      ? 'Desbloqueie o medidor para concluir a análise'
                      : canSaveAnalysis
                        ? 'Marcar análise como completa e enviar para Analisados'
                        : 'Complete todos os campos com status OK para concluir'
                  }
                >
                  {savingAnalysis ? 'Concluindo...' : 'Análise completa'}
                </button>
                <button type="button" className="secondary-button" onClick={onClose}>
                  Voltar
                </button>
              </div>
            </>
          ) : analysisCompleted ? (
            <>
              <span className="inspection-analysis-saved-badge">Análise completa</span>
              <div className="inspection-analysis-screen-action-row">
                <button
                  type="button"
                  className="primary-button"
                  disabled={reopeningAnalysis}
                  onClick={() => void handleReopenAnalysis()}
                  title="Voltar o medidor para a fila de análise"
                >
                  {reopeningAnalysis ? 'Reabrindo...' : 'Reanalisar'}
                </button>
                <button type="button" className="secondary-button" onClick={onClose}>
                  Voltar
                </button>
              </div>
            </>
          ) : (
            <button type="button" className="secondary-button" onClick={onClose}>
              Voltar
            </button>
          )}
        </div>
      </div>
      {previewPhoto ? (
        <div
          className="envelope-photo-lightbox"
          role="presentation"
          onClick={() => setPreviewPhoto(null)}
        >
          <div
            className="envelope-photo-lightbox-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Foto ampliada"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="icon-button schedule-slot-modal-close"
              onClick={() => setPreviewPhoto(null)}
              aria-label="Fechar"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path
                  d="M6 6l12 12M18 6L6 18"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
            <p className="envelope-photo-lightbox-caption">{previewPhoto.caption}</p>
            <img
              className="envelope-photo-lightbox-image"
              src={previewPhoto.src}
              alt={previewPhoto.caption}
            />
          </div>
        </div>
      ) : null}
    </div>,
    document.body,
  )
}
