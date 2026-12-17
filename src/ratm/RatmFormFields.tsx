import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import {
  api,
  ApiError,
  type InspectionDocumentRecord,
  type MeterModelRecord,
  type StandardCertificateRecord,
} from '../api'
import { formatSchedulePartnerAndTeamLabel, scheduleInspectionCollaboratorFields } from '../schedulePartnerLabel'
import {
  excludesCollaboratorChecks,
  getVisibleSchedulingTeamFieldKeys,
} from './entryFieldIndicators'
import {
  isMeterReadyForEnsaio,
  METER_NOT_RECEIVED_MESSAGE,
} from './meterEnsaioEligibility'
import type { RatmFormData } from './types'
import {
  createEmptyEntryFieldChecks,
  entryFieldChecksFromComparisons,
  IRREGULARITY_CODES,
} from './types'
import {
  isEntryInfoSectionComplete,
  isInitialTestsSectionComplete,
  isEnclosureSealSectionComplete,
  isSeal1SectionComplete,
  isSeal2SectionComplete,
  isAssayDataSectionComplete,
  isMeasurementsSectionComplete,
  isTestResultsSectionComplete,
  isDocumentIssuesSectionComplete,
  isPhotosSectionComplete,
} from './ratmSectionCompletion'
import { RatmDocumentFab } from './RatmDocumentFab'

type RatmFormFieldsProps = {
  index: number
  total: number
  data: RatmFormData
  onChange: (patch: Partial<RatmFormData>) => void
  onScan: (field: string) => void
}

type RadioGroupProps = {
  legend: string
  name: string
  value: string
  options: string[]
  onChange: (value: string) => void
  vertical?: boolean
  selectedValues?: string[]
}

function codesForSelect(codes: Record<string, string>, current: string) {
  if (!current.trim() || current in codes) return codes
  return { ...codes, [current]: current }
}

function ScanButton({ field, onScan }: { field: string; onScan: (field: string) => void }) {
  return (
    <button
      className="scan-button"
      type="button"
      onClick={() => onScan(field)}
      aria-label="Digitalizar"
      title="Digitalizar"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M4 7V4h3M17 4h3v3M4 17v3h3M17 20h3v-3"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M7 12h10"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    </button>
  )
}

function meterModelOptionLabel(model: MeterModelRecord, duplicateName: boolean) {
  if (!duplicateName) return model.name
  return [model.name, model.manufacturer, model.meterType, model.voltage]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' · ')
}

function displayOrDash(value?: string | null) {
  const trimmed = value?.trim() ?? ''
  return trimmed || '—'
}

const UNREGISTERED_COLLABORATOR = 'Colaborador não cadastrado'

type PortalCollaborator = {
  id: string
  name: string
  registration: string
}

function collaboratorChoiceLabel(user: PortalCollaborator) {
  const registration = user.registration.trim()
  return registration ? `${user.name.trim()} (${registration})` : user.name.trim()
}

function collaboratorChoiceParts(value: string) {
  const trimmed = value.trim()
  if (trimmed.toLocaleLowerCase('pt-BR') === UNREGISTERED_COLLABORATOR.toLocaleLowerCase('pt-BR')) {
    return { name: UNREGISTERED_COLLABORATOR, registration: '' }
  }
  const match = trimmed.match(/^(.*)\s+\(([^)]+)\)\s*$/)
  if (match) return { name: match[1].trim(), registration: match[2].trim() }
  return { name: trimmed, registration: '' }
}

function EditPencilIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M4 16.5V20h3.5L18.8 8.7l-3.5-3.5L4 16.5zm15.7-9.2a1 1 0 0 0 0-1.4l-1.6-1.6a1 1 0 0 0-1.4 0l-1.2 1.2 3.5 3.5 1.7-1.7z"
        fill="currentColor"
      />
    </svg>
  )
}

function meterModelFormPatch(model: MeterModelRecord | null): Partial<RatmFormData> {
  if (!model) {
    return {
      meterModelId: '',
      meterModelName: '',
      meterModelManufacturer: '',
      meterModelMeterType: '',
      meterModelVoltage: '',
      meterModelCurrent: '',
      meterModelWiresElements: '',
      meterModelAccuracyClass: '',
      meterModelConstant: '',
    }
  }
  return {
    meterModelId: String(model.id),
    meterModelName: model.name,
    meterModelManufacturer: model.manufacturer,
    meterModelMeterType: model.meterType,
    meterModelVoltage: model.voltage,
    meterModelCurrent: model.current,
    meterModelWiresElements: model.wiresElements,
    meterModelAccuracyClass: model.accuracyClass,
    meterModelConstant: model.constant,
  }
}

function EditableTextLine({
  label,
  value,
  onCommit,
}: {
  label: string
  value: string
  onCommit: (value: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!editing) return
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [editing])

  return (
    <div className="ratm-readonly-field">
      <span className="ratm-readonly-label">{label}</span>
      {editing ? (
        <input
          ref={inputRef}
          type="text"
          aria-label={label}
          value={value}
          onChange={(event) => onCommit(event.target.value)}
          onBlur={() => setEditing(false)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur()
          }}
        />
      ) : (
        <div className="ratm-client-line">
          <p>{displayOrDash(value)}</p>
          <button
            className="ratm-client-edit"
            type="button"
            aria-label={`Editar ${label}`}
            onClick={() => setEditing(true)}
          >
            <EditPencilIcon />
          </button>
        </div>
      )}
    </div>
  )
}

function EntryCollaboratorField({
  label,
  value,
  users,
  onCommit,
}: {
  label: string
  value: string
  users: PortalCollaborator[]
  onCommit: (value: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const selectRef = useRef<HTMLSelectElement>(null)
  const current = value.trim()
  const listed = users.some((user) => collaboratorChoiceLabel(user) === current)

  useEffect(() => {
    if (!editing) return
    selectRef.current?.focus()
  }, [editing])

  return (
    <div className="ratm-readonly-field">
      <span className="ratm-readonly-label">{label}</span>
      {editing ? (
        <select
          ref={selectRef}
          className="ratm-collaborator-select"
          aria-label={label}
          value={current}
          onChange={(event) => {
            const next = event.target.value
            if (!next) return
            onCommit(next)
            setEditing(false)
          }}
          onBlur={() => {
            window.setTimeout(() => setEditing(false), 120)
          }}
        >
          {current && current !== UNREGISTERED_COLLABORATOR && !listed ? (
            <option value={current}>{current}</option>
          ) : (
            <option value="">Selecione</option>
          )}
          <option value={UNREGISTERED_COLLABORATOR}>{UNREGISTERED_COLLABORATOR}</option>
          {users.map((user) => {
            const optionLabel = collaboratorChoiceLabel(user)
            return (
              <option key={user.id} value={optionLabel}>
                {optionLabel}
              </option>
            )
          })}
        </select>
      ) : (
        <div className="ratm-client-line">
          <p>{displayOrDash(current)}</p>
          <button
            className="ratm-client-edit"
            type="button"
            aria-label={`Editar ${label}`}
            onClick={() => setEditing(true)}
          >
            <EditPencilIcon />
          </button>
        </div>
      )}
    </div>
  )
}

function RatmExpandableSection({
  title,
  children,
  complete = false,
  accordionName,
}: {
  title: string
  children: ReactNode
  complete?: boolean
  accordionName: string
}) {
  return (
    <details
      className={`ratm-expandable full-width${complete ? ' is-complete' : ''}`}
      name={accordionName}
      onToggle={(event) => {
        const current = event.currentTarget
        if (!current.open) return
        const group = current.getAttribute('name')
        if (!group) return
        for (const other of document.querySelectorAll<HTMLDetailsElement>(
          `details[name="${CSS.escape(group)}"]`,
        )) {
          if (other !== current && other.open) other.open = false
        }
      }}
    >
      <summary className="ratm-expandable-summary">
        <span className="ratm-expandable-title">{title}</span>
        {complete ? (
          <span className="ratm-expandable-complete-badge">Completa</span>
        ) : null}
        <span className="ratm-expandable-chevron" aria-hidden="true">
          ▾
        </span>
      </summary>
      <div className="ratm-expandable-body">{children}</div>
    </details>
  )
}

function pickPreferredInspectionDocument(
  documents: InspectionDocumentRecord[] | undefined,
  preferToi = false,
) {
  if (!documents?.length) return undefined
  if (preferToi) {
    return (
      documents.find((document) => document.docType === 'ambos') ??
      documents.find((document) => document.docType === 'toi') ??
      documents.find((document) => document.docType === 'comunicado')
    )
  }
  return (
    documents.find((document) => document.docType === 'ambos') ??
    documents.find((document) => document.docType === 'comunicado') ??
    documents.find((document) => document.docType === 'toi')
  )
}

function pickDocumentEnvelopeSeal(documents: InspectionDocumentRecord[] | undefined): string {
  const preferred = pickPreferredInspectionDocument(documents)
  return (
    preferred?.extractedLacre?.trim() ||
    documents?.find((document) => document.extractedLacre?.trim())?.extractedLacre?.trim() ||
    ''
  )
}

function looksLikeReciboClientName(value: string): boolean {
  const text = value.trim()
  if (!text) return false
  if (/[·•]\s*\d{2,3}[.\d/-]{8,}/.test(text)) return true
  if (/\s[-–—]\s*\d{2,3}(?:[.\s]?\d{3}){1,3}[./-]?\d{2}\b/.test(text)) return true
  const digits = text.replace(/\D/g, '')
  return (digits.length === 11 || digits.length === 14) && /[A-Za-zÀ-ÿ]{3,}/.test(text)
}

function observationSentence(value: string): string {
  const match = value.match(/((?:constat\w+|verific\w+)\s+.{8,160}?laborat[oó]rio)/i)
  const sentence = match?.[1]?.replace(/\s+/g, ' ').trim() ?? ''
  if (!sentence || sentence.length > 220) return ''
  if (/caso o consumidor|órg[aã]o metrol|dezembro de\s+20|modelo do toi/i.test(sentence)) return ''
  return sentence
}

function pickDocumentClient(documents: InspectionDocumentRecord[] | undefined): string {
  const ordered = [
    pickPreferredInspectionDocument(documents, true),
    ...(documents ?? []),
  ].filter((document): document is InspectionDocumentRecord => Boolean(document))

  for (const document of ordered) {
    const value = document.extractedClient?.trim()
    if (value && !looksLikeReciboClientName(value)) return value
  }
  return ''
}

let clientLookupGeneration = 0

async function fillClientFromInspectionDocument(
  scheduleId: string,
  lookupGeneration: number,
  onChange: (patch: Partial<RatmFormData>) => void,
) {
  for (let attempt = 0; attempt < 45; attempt += 1) {
    if (lookupGeneration !== clientLookupGeneration) return
    try {
      const response = await api.getScheduleExtractedClient(scheduleId)
      const name = response.extractedClient?.trim() || ''
      const reading = readingFieldsFromValue(response.extractedReading)
      const patch: Partial<RatmFormData> = {}
      if (name) patch.client = name
      if (reading.meterReading) Object.assign(patch, reading)
      if (Object.keys(patch).length) {
        if (lookupGeneration !== clientLookupGeneration) return
        onChange(patch)
      }
      const hasNumericReading = isNumericMeterReading(reading.meterReading)
      if (
        (name || !response.pending) &&
        (hasNumericReading || !response.pending) &&
        (!response.pending || attempt > 0)
      ) {
        return
      }
    } catch {
      // OCR ainda pode estar rodando; tenta de novo.
    }
    await new Promise((resolve) => window.setTimeout(resolve, 2000))
  }
}

const SEM_LACRE_NUMBER = 'Sem lacre'

function sealNumberForStatus(status: string, currentNumber: string) {
  if (status === 'Sem lacre') return SEM_LACRE_NUMBER
  if (currentNumber.trim().toLocaleLowerCase('pt-BR') === 'sem lacre') return ''
  return currentNumber
}

function coverSealStatusFromText(value: string, allowNotApplicable = false): string {
  const normalized = value.toLowerCase()
  if (/n[aã]o aplic/.test(normalized)) return allowNotApplicable ? 'Não aplicável' : ''
  if (/violado/.test(normalized)) return 'Violado'
  if (/sem lacre/.test(normalized)) return 'Sem lacre'
  if (/em ordem/.test(normalized)) return 'Em ordem'
  return ''
}

function splitCoverSeal(value: string, allowNotApplicable = false): { number: string; status: string } {
  const trimmed = value.trim()
  if (!trimmed) return { number: '', status: '' }
  const status = coverSealStatusFromText(trimmed, allowNotApplicable)
  const number = trimmed
    .replace(/[-–—:]?\s*(em ordem|violado|sem lacre|n[aã]o aplic[aá]vel)\s*$/i, '')
    .trim()
  if (number && !coverSealStatusFromText(number, allowNotApplicable)) {
    return { number, status }
  }
  return { number: status ? '' : trimmed, status }
}

function pickDocumentCoverSeals(documents: InspectionDocumentRecord[] | undefined): {
  seal1: string
  seal1Status: string
  seal2: string
  seal2Status: string
} {
  const preferred = pickPreferredInspectionDocument(documents, true)
  const raw1 =
    preferred?.extractedCoverSeal?.trim() ||
    documents?.find((document) => document.extractedCoverSeal?.trim())?.extractedCoverSeal?.trim() ||
    ''
  const raw2 =
    preferred?.extractedCoverSeal2?.trim() ||
    documents?.find((document) => document.extractedCoverSeal2?.trim())?.extractedCoverSeal2?.trim() ||
    ''
  const first = splitCoverSeal(raw1, false)
  const second = splitCoverSeal(raw2, true)
  return {
    seal1: first.number,
    seal1Status: first.status,
    seal2: second.number,
    seal2Status: second.status,
  }
}

const METER_READING_PRESETS = ['Não aplicável', 'Apagado', 'Sem leitura', 'Ilegível'] as const
const INTERRUPTED_PHASES = ['A', 'B', 'C'] as const
const PHASE_NOT_APPLICABLE = 'Não aplicável'

function parseInterruptedPhases(value: string): string[] {
  const tokens = value
    .split(/[,;/|+\s]+/)
    .map((token) => token.trim().toUpperCase())
    .filter(Boolean)
  return INTERRUPTED_PHASES.filter((phase) => tokens.includes(phase))
}

function formatInterruptedPhases(phases: readonly string[]): string {
  const ordered = INTERRUPTED_PHASES.filter((phase) => phases.includes(phase))
  if (ordered.length <= 1) return ordered[0] ?? ''
  if (ordered.length === 2) return `${ordered[0]} e ${ordered[1]}`
  return `${ordered.slice(0, -1).join(', ')} e ${ordered[ordered.length - 1]}`
}

function interruptedPhaseChoiceValues(value: string): string[] {
  if (!value.trim()) return []
  if (value.trim() === PHASE_NOT_APPLICABLE || /n[aã]o aplic/i.test(value)) {
    return [PHASE_NOT_APPLICABLE]
  }
  return parseInterruptedPhases(value)
}

function applyInterruptedPhaseChoice(current: string, clicked: string): string {
  if (clicked === PHASE_NOT_APPLICABLE) {
    return interruptedPhaseChoiceValues(current).includes(PHASE_NOT_APPLICABLE)
      ? ''
      : PHASE_NOT_APPLICABLE
  }
  const phases = new Set(parseInterruptedPhases(current))
  if (phases.has(clicked)) phases.delete(clicked)
  else phases.add(clicked)
  return formatInterruptedPhases([...phases])
}

function isNotApplicableReading(value: string | null | undefined): boolean {
  const text = value?.trim() ?? ''
  if (!text) return false
  return text === 'nao_aplicavel' || /n[aã]o aplic/.test(text.toLowerCase())
}

function readingPresetFromText(value: string | null | undefined): string {
  const trimmed = value?.trim() ?? ''
  if (!trimmed) return ''
  if (isNotApplicableReading(trimmed)) return 'Não aplicável'
  return METER_READING_PRESETS.includes(trimmed as (typeof METER_READING_PRESETS)[number])
    ? trimmed
    : ''
}

function readingStatusFromPreset(preset: string): string {
  if (preset === 'Apagado' || preset === 'Sem leitura' || preset === 'Ilegível') return preset
  return ''
}

function isNumericMeterReading(value: string | null | undefined): boolean {
  const digits = String(value ?? '').replace(/\D/g, '')
  return digits.length >= 3 && digits.length <= 8
}

function pickDocumentReading(
  documents: InspectionDocumentRecord[] | undefined,
  campoReading?: string | null,
  registeredReading?: string | null,
): { meterReading: string; meterReadingPreset: string; meterReadingStatus: string } {
  const ordered = [
    pickPreferredInspectionDocument(documents, true),
    ...(documents ?? []),
  ].filter((document): document is InspectionDocumentRecord => Boolean(document))

  const readings = [
    ...ordered.map((document) => document.extractedReading?.trim() || ''),
    registeredReading?.trim() || '',
  ].filter((value) => isNumericMeterReading(value))

  const raw = readings[0] || ''
  if (raw) {
    return {
      meterReading: raw,
      meterReadingPreset: '',
      meterReadingStatus: '',
    }
  }

  if (isNotApplicableReading(campoReading)) {
    return {
      meterReading: 'Não aplicável',
      meterReadingPreset: 'Não aplicável',
      meterReadingStatus: '',
    }
  }

  return { meterReading: '', meterReadingPreset: '', meterReadingStatus: '' }
}

function readingFieldsFromValue(value: string | null | undefined) {
  const raw = value?.trim() || ''
  if (isNumericMeterReading(raw)) {
    return { meterReading: raw, meterReadingPreset: '', meterReadingStatus: '' }
  }
  if (isNotApplicableReading(raw)) {
    return {
      meterReading: 'Não aplicável',
      meterReadingPreset: 'Não aplicável',
      meterReadingStatus: '',
    }
  }
  return { meterReading: '', meterReadingPreset: '', meterReadingStatus: '' }
}

function collaboratorLine(name: string, registration: string) {
  return [name.trim(), registration.trim()].filter(Boolean).join(' ')
}

function collaboratorPatch(
  data: RatmFormData,
  patch: Partial<
    Pick<
      RatmFormData,
      | 'fieldCollaborator1Name'
      | 'fieldCollaborator1Registration'
      | 'fieldCollaborator2Name'
      | 'fieldCollaborator2Registration'
    >
  >,
): Partial<RatmFormData> {
  const next = { ...data, ...patch }
  const fieldCollaborator1 = collaboratorLine(
    next.fieldCollaborator1Name,
    next.fieldCollaborator1Registration,
  )
  const fieldCollaborator2 = collaboratorLine(
    next.fieldCollaborator2Name,
    next.fieldCollaborator2Registration,
  )
  return {
    ...patch,
    fieldCollaborator1,
    fieldCollaborator2,
    fieldInspectionBy: [fieldCollaborator1, fieldCollaborator2].filter(Boolean).join(' / '),
  }
}

function emptyScheduleFields(): Partial<RatmFormData> {
  return {
    meter: '',
    meterStatus: '',
    receivedAt: null,
    demmDocumentId: null,
    registryStatus: '',
    scheduleId: '',
    scheduleSource: '',
    entryComparisons: null,
    entryFieldChecks: createEmptyEntryFieldChecks(),
    scheduleDate: '',
    scheduleHour: '08',
    scheduleMinute: '30',
    scheduleLabel: '',
    installation: '',
    toi: '',
    note: '',
    csd: '',
    partnerLabel: '',
    fieldInspectionBy: '',
    fieldDocumentDescription: '',
    fieldCollaborator1: '',
    fieldCollaborator1Name: '',
    fieldCollaborator1Registration: '',
    fieldCollaborator2: '',
    fieldCollaborator2Name: '',
    fieldCollaborator2Registration: '',
    clientPresent: '',
    schedulingNotes: '',
    deliveryDeadlineLabel: '',
    client: '',
    enclosureSeal: '',
    seal1: '',
    seal1Status: '',
    seal2: '',
    seal2Status: '',
    meterReading: '',
    meterReadingPreset: '',
    meterReadingStatus: '',
  }
}

function schedulePartsFromIso(iso: string) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return { scheduleDate: '', scheduleHour: '08', scheduleMinute: '30' }
  }
  const pad = (value: number) => String(value).padStart(2, '0')
  return {
    scheduleDate: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    scheduleHour: pad(date.getHours()),
    scheduleMinute: pad(date.getMinutes()),
  }
}

function ClearableRadioGroup({
  legend,
  name,
  value,
  options,
  onChange,
  vertical = false,
  selectedValues,
}: RadioGroupProps) {
  const multi = Boolean(selectedValues)
  return (
    <fieldset className="radio-fieldset ratm-choice-fieldset full-width">
      {legend ? <legend>{legend}</legend> : null}
      <div
        className={`ratm-choice-group${vertical ? ' is-vertical' : ''}`}
        role={multi ? 'group' : 'radiogroup'}
        aria-label={legend || name}
      >
        {options.map((option) => {
          const selected = selectedValues?.includes(option) ?? value === option
          return (
            <button
              key={option}
              type="button"
              role={multi ? 'checkbox' : 'radio'}
              aria-checked={selected}
              className={`ratm-choice-btn${selected ? ' is-selected' : ''}`}
              onClick={() => onChange(option)}
            >
              <span className="ratm-choice-dot" aria-hidden="true" />
              <span>{option}</span>
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

type PhotoUploadProps = {
  label: string
  value: string
  onChange: (value: string) => void
}

function PhotoUpload({ label, value, onChange }: PhotoUploadProps) {
  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) {
      return
    }

    const reader = new FileReader()
    reader.onload = () => {
      onChange(typeof reader.result === 'string' ? reader.result : '')
    }
    reader.readAsDataURL(file)
  }

  return (
    <label className="full-width photo-upload-field">
      {label}
      <div className="photo-upload-area">
        {value ? (
          <img className="photo-preview" src={value} alt={label} />
        ) : null}
        <input
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          aria-label={label}
        />
        <span className="photo-upload-hint">Toque ou clique para adicionar uma imagem</span>
      </div>
    </label>
  )
}

function certificateBenchLabel(certificate: StandardCertificateRecord) {
  return (certificate.assetNumber || certificate.serial).trim()
}

function formatCertificateDate(value: string) {
  const [year, month, day] = value.slice(0, 10).split('-')
  if (!year || !month || !day) return '—'
  return `${day}/${month}/${year}`
}

function certificateYears(start: string, end: string) {
  const startDay = start.slice(0, 10)
  const endDay = end.slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDay) || !/^\d{4}-\d{2}-\d{2}$/.test(endDay)) return '—'
  const [startYear, startMonth, startDate] = startDay.split('-').map(Number)
  const [endYear, endMonth, endDate] = endDay.split('-').map(Number)
  let years = endYear - startYear
  let months = endMonth - startMonth
  if (endDate < startDate) months -= 1
  if (months < 0) {
    years -= 1
    months += 12
  }
  if (years < 0 || months < 0) return '—'
  const yearLabel = years === 1 ? '1 ano' : `${years} anos`
  if (months === 0) return yearLabel
  const monthLabel = months === 1 ? '1 mês' : `${months} meses`
  if (years === 0) return monthLabel
  return `${yearLabel} e ${monthLabel}`
}

function preventiveBlockDate(validUntil: string, months: number | null) {
  if (!months || months < 1 || !/^\d{4}-\d{2}-\d{2}$/.test(validUntil.slice(0, 10))) return ''
  const [year, month, day] = validUntil.slice(0, 10).split('-').map(Number)
  const shifted = new Date(Date.UTC(year, month - 1 - months, 1))
  const lastDay = new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, 0)).getUTCDate()
  const result = new Date(
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), Math.min(day, lastDay)),
  )
  return result.toISOString().slice(0, 10)
}

export function RatmFormFields({ index, total, data, onChange, onScan }: RatmFormFieldsProps) {
  const [searchingMeter, setSearchingMeter] = useState(false)
  const [meterLookupError, setMeterLookupError] = useState('')
  const [irregularityCodes, setIrregularityCodes] =
    useState<Record<string, string>>(IRREGULARITY_CODES)
  const [irregularityDescriptions, setIrregularityDescriptions] = useState<Record<string, string>>(
    {},
  )
  const [meterModels, setMeterModels] = useState<MeterModelRecord[]>([])
  const [meterModelsError, setMeterModelsError] = useState('')
  const [standardCertificates, setStandardCertificates] = useState<StandardCertificateRecord[]>([])
  const [standardBenchesLoaded, setStandardBenchesLoaded] = useState(false)
  const [portalUsers, setPortalUsers] = useState<PortalCollaborator[]>([])
  const accordionName = `ratm-sections-${index}`
  const registrationLookupRef = useRef({ 1: 0, 2: 0 })

  const handleCollaboratorRegistration = (
    slot: 1 | 2,
    registration: string,
  ) => {
    const registrationPatch =
      slot === 1
        ? { fieldCollaborator1Registration: registration }
        : { fieldCollaborator2Registration: registration }
    onChange(collaboratorPatch(data, registrationPatch))
    const trimmed = registration.trim()
    if (trimmed.length < 3) return
    const lookupId = ++registrationLookupRef.current[slot]
    window.setTimeout(() => {
      void api
        .lookupUserByRegistration(trimmed)
        .then((user) => {
          if (registrationLookupRef.current[slot] !== lookupId || !user.name.trim()) return
          const name = user.name.trim()
          onChange(
            collaboratorPatch(
              data,
              slot === 1
                ? { fieldCollaborator1Registration: registration, fieldCollaborator1Name: name }
                : { fieldCollaborator2Registration: registration, fieldCollaborator2Name: name },
            ),
          )
        })
        .catch(() => undefined)
    }, 350)
  }

  useEffect(() => {
    let cancelled = false
    void api
      .listIrregularityCodes()
      .then((response) => {
        if (cancelled || !response.codes.length) return
        const nextNames: Record<string, string> = {}
        const nextDescriptions: Record<string, string> = {}
        for (const row of response.codes) {
          nextNames[row.code] = row.name || row.description
          nextDescriptions[row.code] = row.description || row.name
        }
        setIrregularityCodes(nextNames)
        setIrregularityDescriptions(nextDescriptions)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void api
      .listMeterModels()
      .then((response) => {
        if (cancelled) return
        const next = [...response.models].sort((left, right) =>
          left.name.localeCompare(right.name, 'pt-BR', { sensitivity: 'base' }),
        )
        setMeterModels(next)
        setMeterModelsError('')
      })
      .catch(() => {
        if (cancelled) return
        setMeterModelsError('Não foi possível carregar os modelos de medidores.')
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void api
      .listStandardCertificates()
      .then(({ certificates }) => {
        if (cancelled) return
        const byLabel = new Map<string, StandardCertificateRecord>()
        for (const certificate of certificates) {
          if (certificate.certificateType !== 'Padrão') continue
          const label = certificateBenchLabel(certificate)
          if (!label || byLabel.has(label)) continue
          byLabel.set(label, certificate)
        }
        const next = [...byLabel.values()].sort((left, right) =>
          certificateBenchLabel(left).localeCompare(certificateBenchLabel(right), 'pt-BR', {
            numeric: true,
          }),
        )
        setStandardCertificates(next)
      })
      .catch(() => {
        if (!cancelled) setStandardCertificates([])
      })
      .finally(() => {
        if (!cancelled) setStandardBenchesLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void api
      .listUsers()
      .then((response) => {
        if (cancelled) return
        const next = response.users
          .filter((user) => user.approvalStatus === 'approved' && user.name.trim())
          .map((user) => ({
            id: user.id,
            name: user.name.trim(),
            registration: user.registration.trim(),
          }))
          .sort((left, right) => left.name.localeCompare(right.name, 'pt-BR', { sensitivity: 'base' }))
        setPortalUsers(next)
      })
      .catch(() => {
        if (!cancelled) setPortalUsers([])
      })
    return () => {
      cancelled = true
    }
  }, [])

  const descriptionForCode = (code: string) => {
    if (!code.trim()) return ''
    return irregularityDescriptions[code] || irregularityCodes[code] || ''
  }

  const irregularityDescription =
    irregularityCodes[data.irregularityCode] ?? 'Selecione um código válido.'

  const clearedCatalogNotes = useRef(false)
  useEffect(() => {
    if (clearedCatalogNotes.current) return
    if (Object.keys(irregularityDescriptions).length === 0) return
    clearedCatalogNotes.current = true
    const catalog = descriptionForCode(data.irregularityCode).trim()
    const codeName = (irregularityCodes[data.irregularityCode] || '').trim()
    const current = data.irregularityNotes.trim()
    if (current && (current === catalog || current === codeName)) {
      onChange({ irregularityNotes: '' })
    }
  }, [irregularityCodes, irregularityDescriptions])

  const entryInfoComplete = isEntryInfoSectionComplete(data)
  const selectedMeterModel =
    meterModels.find((model) => String(model.id) === data.meterModelId) ?? null
  const meterModelSnapshotEmpty =
    !data.meterModelName &&
    !data.meterModelManufacturer &&
    !data.meterModelMeterType &&
    !data.meterModelVoltage &&
    !data.meterModelCurrent &&
    !data.meterModelWiresElements &&
    !data.meterModelAccuracyClass &&
    !data.meterModelConstant

  useEffect(() => {
    if (!selectedMeterModel || !meterModelSnapshotEmpty) return
    onChange(meterModelFormPatch(selectedMeterModel))
  }, [selectedMeterModel, meterModelSnapshotEmpty])

  useEffect(() => {
    const canonical = (status: string, number: string) =>
      status === 'Sem lacre' &&
      number.trim().toLocaleLowerCase('pt-BR') === 'sem lacre' &&
      number !== SEM_LACRE_NUMBER
        ? SEM_LACRE_NUMBER
        : null
    const enclosureSeal = canonical(data.enclosureStatus, data.enclosureSeal)
    const seal1 = canonical(data.seal1Status, data.seal1)
    const seal2 = canonical(data.seal2Status, data.seal2)
    if (!enclosureSeal && !seal1 && !seal2) return
    onChange({
      ...(enclosureSeal ? { enclosureSeal } : {}),
      ...(seal1 ? { seal1 } : {}),
      ...(seal2 ? { seal2 } : {}),
    })
  }, [
    data.enclosureStatus,
    data.enclosureSeal,
    data.seal1Status,
    data.seal1,
    data.seal2Status,
    data.seal2,
  ])
  const initialTestsComplete = isInitialTestsSectionComplete(data)
  const enclosureSealComplete = isEnclosureSealSectionComplete(data)
  const seal1Complete = isSeal1SectionComplete(data)
  const seal2Complete = isSeal2SectionComplete(data)
  const assayDataComplete = isAssayDataSectionComplete(data)
  const measurementsComplete = isMeasurementsSectionComplete(data)
  const testResultsComplete = isTestResultsSectionComplete(data)
  const documentIssuesComplete = isDocumentIssuesSectionComplete(data)
  const photosComplete = isPhotosSectionComplete(data)
  const skipCollaboratorChecks = excludesCollaboratorChecks(data)
  const visibleSchedulingTeamFields = getVisibleSchedulingTeamFieldKeys(data)

  const schedulingTeamFieldLabels: Record<
    (typeof visibleSchedulingTeamFields)[number],
    string
  > = {
    partner: 'Parceiro',
    collaborator1: 'Colaborador 1',
    collaborator2: 'Colaborador 2',
  }

  const commitRegistered = (
    key: 'scheduleDate' | 'installation' | 'note' | 'toi' | 'csd' | 'partner',
    value: string,
    extra: Partial<RatmFormData> = {},
  ) => {
    const comparisons = data.entryComparisons
    const side = key === 'scheduleDate' ? 'document' : 'registered'
    onChange({
      ...extra,
      ...(comparisons
        ? {
            entryComparisons: {
              ...comparisons,
              [key]: {
                ...comparisons[key],
                [side]: value,
              },
            },
          }
        : {}),
    })
  }

  const shownRegistered = (
    key: 'installation' | 'note' | 'toi' | 'csd' | 'partner',
    fallback: string,
  ) => data.entryComparisons?.[key]?.registered?.trim() || fallback

  const shownCollaborator = (slot: 1 | 2) => {
    const key = slot === 1 ? 'collaborator1' : 'collaborator2'
    const registered = data.entryComparisons?.[key]?.registered?.trim() || ''
    if (registered) return registered
    const name = slot === 1 ? data.fieldCollaborator1Name : data.fieldCollaborator2Name
    const registration =
      slot === 1 ? data.fieldCollaborator1Registration : data.fieldCollaborator2Registration
    return collaboratorChoiceLabel({ id: '', name, registration })
  }

  const shownPartner = () => {
    const people = [shownCollaborator(1), shownCollaborator(2)]
      .map((item) => item.trim())
      .filter(
        (item) =>
          item &&
          item.toLocaleLowerCase('pt-BR') !==
            UNREGISTERED_COLLABORATOR.toLocaleLowerCase('pt-BR'),
      )
    const unique = [...new Set(people)]
    if (unique.length) return unique.join(' / ')
    return shownRegistered('partner', data.partnerLabel)
  }

  const commitCollaborator = (slot: 1 | 2, value: string) => {
    const parts = collaboratorChoiceParts(value)
    const key = slot === 1 ? 'collaborator1' : 'collaborator2'
    const comparisons = data.entryComparisons
    onChange({
      ...collaboratorPatch(
        data,
        slot === 1
          ? {
              fieldCollaborator1Name: parts.name,
              fieldCollaborator1Registration: parts.registration,
            }
          : {
              fieldCollaborator2Name: parts.name,
              fieldCollaborator2Registration: parts.registration,
            },
      ),
      ...(comparisons
        ? {
            entryComparisons: {
              ...comparisons,
              [key]: {
                ...comparisons[key],
                registered: value.trim(),
              },
            },
          }
        : {}),
    })
  }

  const updatePhoto = (photoIndex: number, value: string) => {
    const photos = [...data.photos]
    photos[photoIndex] = value
    onChange({ photos })
  }

  const handleMeterSearch = async () => {
    const meter = data.meterSearch.trim()
    if (!meter) {
      setMeterLookupError('Informe o número do medidor.')
      return
    }

    setSearchingMeter(true)
    setMeterLookupError('')

    try {
      const { schedules } = await api.listMeterSchedules(undefined, { meter })
      const schedule = schedules.find((item) => isMeterReadyForEnsaio(item))
      if (!schedule) {
        onChange(emptyScheduleFields())
        setMeterLookupError(
          schedules.length
            ? METER_NOT_RECEIVED_MESSAGE
            : `Nenhum agendamento encontrado para o medidor ${meter}.`,
        )
        return
      }

      const partnerLabel = formatSchedulePartnerAndTeamLabel(schedule)
      const [collaborator1, collaborator2] = scheduleInspectionCollaboratorFields(schedule)
      const fieldCollaborator1 = [collaborator1.name, collaborator1.registration].filter(Boolean).join(' ')
      const fieldCollaborator2 = [collaborator2.name, collaborator2.registration].filter(Boolean).join(' ')
      const fieldInspectionBy = [fieldCollaborator1, fieldCollaborator2].filter(Boolean).join(' / ')
      const lookupGeneration = ++clientLookupGeneration
      const comparisonPromise = api.getScheduleEntryComparisons(schedule.id).catch(() => null)
      void fillClientFromInspectionDocument(schedule.id, lookupGeneration, onChange)

      let extractedLacre = ''
      let extractedClient = ''
      let documentObservations = ''
      let coverSeals = {
        seal1: '',
        seal1Status: '',
        seal2: '',
        seal2Status: '',
      }
      let meterReadingFields = {
        meterReading: '',
        meterReadingPreset: '',
        meterReadingStatus: '',
      }
      try {
        const documentsResponse = await api.listInspectionDocuments(schedule.id)
        extractedLacre = pickDocumentEnvelopeSeal(documentsResponse.documents)
        extractedClient = pickDocumentClient(documentsResponse.documents)
        documentObservations = observationSentence(
          documentsResponse.documentObservations?.trim() || '',
        )
        coverSeals = pickDocumentCoverSeals(documentsResponse.documents)
        meterReadingFields = pickDocumentReading(
          documentsResponse.documents,
          documentsResponse.conference?.campoReading,
          documentsResponse.registeredReading,
        )
        if (!coverSeals.seal1 && !coverSeals.seal1Status) {
          const campo = documentsResponse.conference?.campoCoverSeal?.trim() || ''
          const fromCampo = splitCoverSeal(campo, false)
          coverSeals.seal1 = fromCampo.number
          coverSeals.seal1Status = fromCampo.status
        }
        if (!coverSeals.seal2 && !coverSeals.seal2Status) {
          const campo2 = documentsResponse.conference?.campoCoverSeal2?.trim() || ''
          const fromCampo2 = splitCoverSeal(campo2, true)
          coverSeals.seal2 = fromCampo2.number
          coverSeals.seal2Status = fromCampo2.status
        }
      } catch {
        extractedLacre = ''
      }

      onChange({
        meter: schedule.meter,
        meterStatus: schedule.trailStep || 'Agendado',
        receivedAt: schedule.receivedAt ?? null,
        demmDocumentId: schedule.demmDocumentId,
        registryStatus: schedule.registryStatus || '',
        scheduleId: schedule.id,
        scheduleSource: schedule.source || '',
        entryComparisons: null,
        entryFieldChecks: createEmptyEntryFieldChecks(),
        scheduleLabel: schedule.scheduledAtLabel || '',
        installation: schedule.installation || '',
        toi: schedule.toi || '',
        note: schedule.note || '',
        csd: schedule.csd || '',
        partnerLabel,
        fieldInspectionBy,
        fieldCollaborator1,
        fieldCollaborator1Name: collaborator1.name,
        fieldCollaborator1Registration: collaborator1.registration,
        fieldCollaborator2,
        fieldCollaborator2Name: collaborator2.name,
        fieldCollaborator2Registration: collaborator2.registration,
        client: extractedClient.trim().toLocaleUpperCase('pt-BR'),
        fieldDocumentDescription: documentObservations,
        enclosureSeal: extractedLacre || schedule.envelopeSeal || '',
        seal1: coverSeals.seal1,
        seal1Status: coverSeals.seal1Status,
        seal2: coverSeals.seal2,
        seal2Status: coverSeals.seal2Status,
        meterReading: meterReadingFields.meterReading,
        meterReadingPreset: meterReadingFields.meterReadingPreset,
        meterReadingStatus: meterReadingFields.meterReadingStatus,
        clientPresent:
          schedule.clientPresent === 'sim'
            ? 'Sim'
            : schedule.clientPresent === 'nao'
              ? 'Não'
              : '',
        schedulingNotes: schedule.schedulingNotes || '',
        deliveryDeadlineLabel: schedule.deliveryDeadlineLabel || '',
        ...schedulePartsFromIso(schedule.scheduledAt),
      })

      const comparisonResponse = await comparisonPromise
      if (comparisonResponse) {
        const comparisonLacre = comparisonResponse.extractedLacre?.trim() || ''
        const comparisonReading = readingFieldsFromValue(comparisonResponse.extractedReading)
        onChange({
          entryComparisons: comparisonResponse.comparisons,
          entryFieldChecks: entryFieldChecksFromComparisons(comparisonResponse.comparisons),
          ...(comparisonResponse.extractedClient?.trim()
            ? { client: comparisonResponse.extractedClient.trim().toLocaleUpperCase('pt-BR') }
            : extractedClient
              ? { client: extractedClient.trim().toLocaleUpperCase('pt-BR') }
              : {}),
          enclosureSeal: extractedLacre || comparisonLacre || schedule.envelopeSeal || '',
          ...(comparisonReading.meterReading ? comparisonReading : {}),
        })
      }
    } catch (error) {
      setMeterLookupError(
        error instanceof ApiError
          ? error.message
          : 'Não foi possível buscar o agendamento do medidor.',
      )
    } finally {
      setSearchingMeter(false)
    }
  }

  useEffect(() => {
    if (!data.meterSearch.trim() || data.scheduleId) return
    void handleMeterSearch()
    // Busca automática só na abertura com medidor já preenchido.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const selectedStandardCertificate =
    standardCertificates.find(
      (certificate) => certificateBenchLabel(certificate) === data.testBench.trim(),
    ) ?? null
  const selectedBenchBlockOn = selectedStandardCertificate
    ? preventiveBlockDate(
        selectedStandardCertificate.validUntil,
        selectedStandardCertificate.preventiveBlockMonths,
      )
    : ''
  const selectedBenchDetails: Array<[string, string]> = selectedStandardCertificate
    ? [
        ['Patrimônio • Serial', certificateBenchLabel(selectedStandardCertificate)],
        ['Modelo', selectedStandardCertificate.model],
        ['Fabricante', selectedStandardCertificate.manufacturer],
        ['Classe de exatidão', selectedStandardCertificate.accuracyClass],
        ['Número do certificado', selectedStandardCertificate.certificateNumber],
        ['Data de calibração', formatCertificateDate(selectedStandardCertificate.calibratedOn)],
        ['Válido até', formatCertificateDate(selectedStandardCertificate.validUntil)],
        [
          'Prazo de validade',
          selectedStandardCertificate.calibratedOn
            ? certificateYears(
                selectedStandardCertificate.calibratedOn,
                selectedStandardCertificate.validUntil,
              )
            : '—',
        ],
        ['Data de bloqueio preventivo', selectedBenchBlockOn ? formatCertificateDate(selectedBenchBlockOn) : '—'],
      ]
    : []

  return (
    <>
    <div className="ratm-form-panel">
      <div className="ratm-form-header">
        <span className="ratm-form-counter">
          RATM {index + 1} de {total}
        </span>
      </div>

      <div className="form-grid ratm-form-grid">
        <label className="full-width">
          Digite o Nº do medidor
          <div className="search-input-row">
            <input
              type="text"
              value={data.meterSearch}
              onChange={(event) => {
                onChange({ meterSearch: event.target.value })
                setMeterLookupError('')
              }}
              placeholder="Digite o Nº do medidor"
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  void handleMeterSearch()
                }
              }}
            />
            <button
              className="secondary-button search-button"
              type="button"
              onClick={() => void handleMeterSearch()}
              disabled={searchingMeter}
            >
              {searchingMeter ? 'Buscando…' : 'Buscar'}
            </button>
            <ScanButton field="medidor" onScan={onScan} />
          </div>
        </label>

        {meterLookupError ? (
          <p className="field-error full-width" role="alert">
            {meterLookupError}
          </p>
        ) : null}

        <RatmExpandableSection
          title="Informações de entrada"
          accordionName={accordionName}
          complete={entryInfoComplete}
        >
          <div className="ratm-entry-info">

          <EditableTextLine
            label="Data de ensaio"
            value={
              data.scheduleLabel.trim() ||
              data.entryComparisons?.scheduleDate?.document?.trim() ||
              ''
            }
            onCommit={(value) =>
              commitRegistered('scheduleDate', value, { scheduleLabel: value })
            }
          />

          <div className="ratm-schedule-details" aria-label="Informações do agendamento">
            <EditableTextLine
              label="Medidor"
              value={data.meter}
              onCommit={(value) => onChange({ meter: value, meterSearch: value })}
            />
            <EditableTextLine
              label="Cliente"
              value={data.client.toLocaleUpperCase('pt-BR')}
              onCommit={(value) => onChange({ client: value.toLocaleUpperCase('pt-BR') })}
            />
            <EditableTextLine
              label="Instalação"
              value={shownRegistered('installation', data.installation)}
              onCommit={(value) => commitRegistered('installation', value, { installation: value })}
            />
            <EditableTextLine
              label="Nota"
              value={shownRegistered('note', data.note)}
              onCommit={(value) => commitRegistered('note', value, { note: value })}
            />
            <EditableTextLine
              label="TOI"
              value={shownRegistered('toi', data.toi)}
              onCommit={(value) => commitRegistered('toi', value, { toi: value })}
            />
            <EditableTextLine
              label="CSD"
              value={shownRegistered('csd', data.csd)}
              onCommit={(value) => commitRegistered('csd', value, { csd: value })}
            />
            {skipCollaboratorChecks ? (
              <div className="ratm-readonly-field full-width">
                <span className="ratm-readonly-label">Parceiro / Colaboradores</span>
                <p className="ratm-readonly-value ratm-entry-exempt-note">
                  Importação em massa — verificação de colaboradores não se aplica e não
                  entra nos indicadores de erro.
                </p>
              </div>
            ) : (
              visibleSchedulingTeamFields.map((fieldKey) =>
                fieldKey === 'collaborator1' || fieldKey === 'collaborator2' ? (
                  <EntryCollaboratorField
                    key={fieldKey}
                    label={schedulingTeamFieldLabels[fieldKey]}
                    value={shownCollaborator(fieldKey === 'collaborator1' ? 1 : 2)}
                    users={portalUsers}
                    onCommit={(value) =>
                      commitCollaborator(fieldKey === 'collaborator1' ? 1 : 2, value)
                    }
                  />
                ) : (
                  <EditableTextLine
                    key={fieldKey}
                    label={schedulingTeamFieldLabels[fieldKey]}
                    value={shownPartner()}
                    onCommit={(value) =>
                      commitRegistered('partner', value, { partnerLabel: value })
                    }
                  />
                ),
              )
            )}
          </div>
          </div>
        </RatmExpandableSection>

        <RatmExpandableSection
          title="Modelo do Medidor"
          accordionName={accordionName}
          complete={Boolean(data.meterModelId.trim())}
        >
          <div className="ratm-model-panel">
            <label className="full-width">
              Modelo do Medidor
              <select
                value={data.meterModelId}
                onChange={(event) => {
                  const model =
                    meterModels.find((entry) => String(entry.id) === event.target.value) ?? null
                  onChange(meterModelFormPatch(model))
                }}
              >
                <option value="">Selecione o modelo</option>
                {meterModels.map((model) => {
                  const key = model.name.trim().toLocaleLowerCase('pt-BR')
                  const duplicateName =
                    meterModels.filter(
                      (entry) => entry.name.trim().toLocaleLowerCase('pt-BR') === key,
                    ).length > 1
                  return (
                    <option key={model.id} value={String(model.id)}>
                      {meterModelOptionLabel(model, duplicateName)}
                    </option>
                  )
                })}
              </select>
            </label>
            {meterModelsError ? (
              <p className="field-error" role="alert">
                {meterModelsError}
              </p>
            ) : null}
            {data.meterModelId ? (
              <div className="ratm-model-details">
                {(
                  [
                    ['Fabricante', 'meterModelManufacturer', data.meterModelManufacturer],
                    ['Tipo', 'meterModelMeterType', data.meterModelMeterType],
                    ['Tensão', 'meterModelVoltage', data.meterModelVoltage],
                    ['Corrente', 'meterModelCurrent', data.meterModelCurrent],
                    ['Fios • Elementos', 'meterModelWiresElements', data.meterModelWiresElements],
                    ['Classe', 'meterModelAccuracyClass', data.meterModelAccuracyClass],
                    ['Constante', 'meterModelConstant', data.meterModelConstant],
                  ] as const
                ).map(([label, field, value]) => (
                  <EditableTextLine
                    key={field}
                    label={label}
                    value={value}
                    onCommit={(next) => onChange({ [field]: next })}
                  />
                ))}
              </div>
            ) : null}
          </div>
        </RatmExpandableSection>

        <RatmExpandableSection
          title="Testes iniciais"
          accordionName={accordionName}
          complete={initialTestsComplete}
        >
          <div className="ratm-section-box-grid">
            <ClearableRadioGroup
              legend="Análise a pedido"
              name={`analysis-${index}`}
              value={data.analysisRequest}
              options={['EDP', 'Cliente']}
              onChange={(value) => onChange({ analysisRequest: value })}
            />

            <ClearableRadioGroup
              legend="Cliente acompanhou"
              name={`accompanied-${index}`}
              value={data.clientAccompanied}
              options={['Sim', 'Não']}
              onChange={(value) => onChange({ clientAccompanied: value })}
            />

            <ClearableRadioGroup
              legend="Ensaio Visual"
              name={`visual-${index}`}
              value={data.visualTest}
              options={['Aprovado', 'Reprovado']}
              onChange={(value) => onChange({ visualTest: value })}
            />

            <ClearableRadioGroup
              legend="Dielétrico"
              name={`dielectric-${index}`}
              value={data.dielectric}
              options={['Aprovado', 'Reprovado']}
              onChange={(value) => onChange({ dielectric: value })}
            />
          </div>
        </RatmExpandableSection>

        <RatmExpandableSection
          title="Lacre do Invólucro"
          accordionName={accordionName}
          complete={enclosureSealComplete}
        >
          <div className="ratm-section-box-grid">
            <label className="full-width">
              Número do lacre
              <div className="search-input-row">
                <input
                  type="text"
                  value={data.enclosureSeal}
                  onChange={(event) => onChange({ enclosureSeal: event.target.value })}
                />
                <ScanButton field="involucro" onScan={onScan} />
              </div>
            </label>

            <ClearableRadioGroup
              legend="Status invólucro"
              name={`enclosure-status-${index}`}
              value={data.enclosureStatus}
              options={['Em ordem', 'Violado', 'Sem lacre']}
              onChange={(value) =>
                onChange({
                  enclosureStatus: value,
                  enclosureSeal: sealNumberForStatus(value, data.enclosureSeal),
                })
              }
            />
          </div>
        </RatmExpandableSection>

        <RatmExpandableSection
          title="Lacre da tampa do medidor 1"
          accordionName={accordionName}
          complete={seal1Complete}
        >
          <div className="ratm-section-box-grid">
            <label className="full-width">
              Número do lacre
              <div className="search-input-row">
                <input
                  type="text"
                  value={data.seal1}
                  onChange={(event) => onChange({ seal1: event.target.value })}
                />
                <ScanButton field="lacre1" onScan={onScan} />
              </div>
            </label>

            <ClearableRadioGroup
              legend="Status lacre da tampa do medidor 1"
              name={`seal1-status-${index}`}
              value={data.seal1Status}
              options={['Violado', 'Sem lacre', 'Em ordem']}
              onChange={(value) =>
                onChange({
                  seal1Status: value,
                  seal1: sealNumberForStatus(value, data.seal1),
                })
              }
            />
          </div>
        </RatmExpandableSection>

        <RatmExpandableSection
          title="Lacre da tampa do medidor 2"
          accordionName={accordionName}
          complete={seal2Complete}
        >
          <div className="ratm-section-box-grid">
            <label className="full-width">
              Número do lacre
              <div className="search-input-row">
                <input
                  type="text"
                  value={data.seal2}
                  onChange={(event) => onChange({ seal2: event.target.value })}
                />
                <ScanButton field="lacre2" onScan={onScan} />
              </div>
            </label>

            <ClearableRadioGroup
              legend="Status lacre da tampa do medidor 2"
              name={`seal2-status-${index}`}
              value={data.seal2Status}
              options={['Violado', 'Sem lacre', 'Em ordem', 'Não aplicável']}
              onChange={(value) =>
                onChange({
                  seal2Status: value,
                  seal2: sealNumberForStatus(value, data.seal2),
                })
              }
            />
          </div>
        </RatmExpandableSection>

        <RatmExpandableSection
          title="Mesa de ensaio"
          accordionName={accordionName}
          complete={Boolean(data.testBench.trim())}
        >
          <div className="ratm-model-panel">
          {standardBenchesLoaded && standardCertificates.length === 0 && !data.testBench.trim() ? (
            <p className="field-hint">Nenhum certificado do tipo Padrão cadastrado.</p>
          ) : (
            <ClearableRadioGroup
              legend=""
              name={`bench-${index}`}
              value={data.testBench}
              options={
                data.testBench.trim() &&
                !standardCertificates.some(
                  (certificate) => certificateBenchLabel(certificate) === data.testBench.trim(),
                )
                  ? [
                      data.testBench.trim(),
                      ...standardCertificates.map((certificate) => certificateBenchLabel(certificate)),
                    ]
                  : standardCertificates.map((certificate) => certificateBenchLabel(certificate))
              }
              onChange={(value) => onChange({ testBench: value })}
            />
          )}
          {selectedBenchDetails.length > 0 ? (
            <div className="ratm-model-details">
              {selectedBenchDetails.map(([label, value]) => (
                <div key={label} className="ratm-readonly-field">
                  <span className="ratm-readonly-label">{label}</span>
                  <p>{value.trim() || '—'}</p>
                </div>
              ))}
            </div>
          ) : null}
          </div>
        </RatmExpandableSection>

        <RatmExpandableSection
          title="Dados do ensaio"
          accordionName={accordionName}
          complete={assayDataComplete}
        >
        <div className="numeric-field-block full-width">
          <label>
            Leitura medidor
            <input
              type="text"
              value={data.meterReading}
              onChange={(event) => {
                const next = event.target.value
                const preset = readingPresetFromText(next)
                onChange({
                  meterReading: next,
                  meterReadingPreset: preset,
                  meterReadingStatus: readingStatusFromPreset(preset),
                })
              }}
            />
          </label>
          <ClearableRadioGroup
            legend=""
            name={`reading-preset-${index}`}
            value={data.meterReadingPreset}
            options={[...METER_READING_PRESETS]}
            onChange={(value) => {
              const selected = data.meterReadingPreset === value ? '' : value
              onChange({
                meterReadingPreset: selected,
                meterReading: selected,
                meterReadingStatus: readingStatusFromPreset(selected),
              })
            }}
          />
        </div>

        <ClearableRadioGroup
          legend="Marcha"
          name={`march-${index}`}
          value={data.march}
          options={['Aprovado', 'Reprovado', 'Não aplicável']}
          onChange={(value) => onChange({ march: value })}
        />

        <ClearableRadioGroup
          legend="Registrador"
          name={`recorder-${index}`}
          value={data.recorder}
          options={['Aprovado', 'Reprovado', 'Não aplicável']}
          onChange={(value) => onChange({ recorder: value })}
        />

        <div className="numeric-field-block full-width">
          <label>
            Fase Interrompida
            <input
              type="text"
              value={data.interruptedPhase}
              onChange={(event) => {
                const next = event.target.value
                onChange({
                  interruptedPhase: next,
                  interruptedPhaseOption: next,
                })
              }}
            />
          </label>
          <ClearableRadioGroup
            legend=""
            name={`phase-option-${index}`}
            value={data.interruptedPhase}
            selectedValues={interruptedPhaseChoiceValues(data.interruptedPhase)}
            options={[PHASE_NOT_APPLICABLE, ...INTERRUPTED_PHASES]}
            onChange={(value) => {
              const next = applyInterruptedPhaseChoice(data.interruptedPhase, value)
              onChange({
                interruptedPhase: next,
                interruptedPhaseOption: next,
              })
            }}
          />
        </div>

        <label className="full-width">
          Cód. Irregularidade
          <select
            value={data.irregularityCode}
            onChange={(event) => onChange({ irregularityCode: event.target.value })}
          >
            {Object.keys(codesForSelect(irregularityCodes, data.irregularityCode)).map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </label>

        <label className="full-width">
          Descrição Irregularidade
          <input type="text" value={irregularityDescription} readOnly />
        </label>

        <label className="full-width">
          Observações da Irregularidade
          <textarea
            rows={4}
            required
            value={data.irregularityNotes}
            onChange={(event) => onChange({ irregularityNotes: event.target.value })}
          />
        </label>

        <ClearableRadioGroup
          legend="Laudo de campo está correto?"
          name={`report-${index}`}
          value={data.fieldReportCorrect}
          options={['Sim', 'Não', 'Parcial']}
          onChange={(value) => onChange({ fieldReportCorrect: value })}
        />

        <label className="full-width">
          Descrição de Campo
          <textarea
            rows={4}
            value={data.fieldDocumentDescription}
            onChange={(event) => onChange({ fieldDocumentDescription: event.target.value })}
          />
        </label>

        <label className="full-width">
          Observações para Laboratório
          <textarea
            rows={4}
            value={data.laboratoryNotes}
            onChange={(event) => onChange({ laboratoryNotes: event.target.value })}
          />
        </label>

        <div className="ratm-collaborator-fields">
          <label>
            Matrícula
            <input
              type="text"
              value={data.fieldCollaborator1Registration}
              onChange={(event) => handleCollaboratorRegistration(1, event.target.value)}
            />
          </label>
          <label>
            Nome do colaborador 1
            <input
              type="text"
              value={data.fieldCollaborator1Name}
              onChange={(event) =>
                onChange(
                  collaboratorPatch(data, {
                    fieldCollaborator1Name: event.target.value,
                  }),
                )
              }
            />
          </label>
        </div>

        <div className="ratm-collaborator-fields">
          <label>
            Matrícula
            <input
              type="text"
              value={data.fieldCollaborator2Registration}
              onChange={(event) => handleCollaboratorRegistration(2, event.target.value)}
            />
          </label>
          <label>
            Nome do colaborador 2
            <input
              type="text"
              value={data.fieldCollaborator2Name}
              onChange={(event) =>
                onChange(
                  collaboratorPatch(data, {
                    fieldCollaborator2Name: event.target.value,
                  }),
                )
              }
            />
          </label>
        </div>

        <ClearableRadioGroup
          legend="Tipo NS"
          name={`ns-type-${index}`}
          value={data.nsType}
          options={['Consumo irregular (CI)', 'Falha na medição (FM)']}
          onChange={(value) => onChange({ nsType: value })}
        />
        </RatmExpandableSection>

        <RatmExpandableSection
          title="Medições (CN, CI, CP)"
          accordionName={accordionName}
          complete={measurementsComplete}
        >
          <div className="ratm-section-box-grid">
            {(['cn', 'ci', 'cp', 'cnRi', 'cnRc'] as const).map((fieldKey) => {
              const labels: Record<typeof fieldKey, string> = {
                cn: 'CN',
                ci: 'CI',
                cp: 'CP',
                cnRi: 'CN_R_I',
                cnRc: 'CN_R_C',
              }
              const presetKey = `${fieldKey}Preset` as keyof RatmFormData

              return (
                <div key={fieldKey} className="full-width numeric-field-block">
                  <label>
                    {labels[fieldKey]}
                    <input
                      type="text"
                      value={data[fieldKey]}
                      onChange={(event) =>
                        onChange({
                          [fieldKey]: event.target.value,
                          [presetKey]: '',
                        })
                      }
                    />
                  </label>
                  <ClearableRadioGroup
                    legend=""
                    name={`${fieldKey}-preset-${index}`}
                    value={String(data[presetKey])}
                    options={['-100', 'Não aplicável']}
                    onChange={(value) =>
                      onChange({
                        [presetKey]: value,
                        [fieldKey]: value,
                      })
                    }
                  />
                </div>
              )
            })}
          </div>
        </RatmExpandableSection>

        <RatmExpandableSection
          title="Resultados de ensaio"
          accordionName={accordionName}
          complete={testResultsComplete}
        >
          <div className="ratm-section-box-grid">
            <ClearableRadioGroup
              legend="Medidor quebrado • furado"
              name={`broken-meter-${index}`}
              value={data.brokenMeter}
              options={['Sim', 'Não']}
              onChange={(value) => onChange({ brokenMeter: value })}
            />

            <ClearableRadioGroup
              legend="Display apagado • não liga"
              name={`display-off-${index}`}
              value={data.displayOff}
              options={['Sim', 'Não']}
              onChange={(value) => onChange({ displayOff: value })}
            />

            <ClearableRadioGroup
              legend="Facilidade de acesso ao interior do medidor"
              name={`meter-interior-${index}`}
              value={data.meterInteriorAccess}
              options={['Sim', 'Não']}
              onChange={(value) => onChange({ meterInteriorAccess: value })}
            />

            <ClearableRadioGroup
              legend="Bobina danificada"
              name={`damaged-coil-${index}`}
              value={data.damagedCoil}
              options={['Sim', 'Não']}
              onChange={(value) => onChange({ damagedCoil: value })}
            />

            <ClearableRadioGroup
              legend="Visualmente em ordem"
              name={`apparently-order-${index}`}
              value={data.apparentlyInOrder}
              options={['Sim', 'Não']}
              onChange={(value) => onChange({ apparentlyInOrder: value })}
            />

            <ClearableRadioGroup
              legend="Reprovado dielétrico"
              name={`dielectric-failed-${index}`}
              value={data.dielectricFailed}
              options={['Sim', 'Não']}
              onChange={(value) => onChange({ dielectricFailed: value })}
            />

            <ClearableRadioGroup
              legend="Corpo estranho no interior do medidor"
              name={`foreign-body-${index}`}
              value={data.foreignBodyInMeter}
              options={['Sim', 'Não']}
              onChange={(value) => onChange({ foreignBodyInMeter: value })}
            />
          </div>
        </RatmExpandableSection>

        <RatmExpandableSection
          title="Pendências do documento"
          accordionName={accordionName}
          complete={documentIssuesComplete}
        >
          <div className="ratm-section-box-grid">
            {(
              [
                ['sealViolatedOnToiOkPhysically', 'O lacre está como violado no TOI porém em ordem fisicamente?'],
                ['toiNotSentPhysically', 'O TOI foi enviado fisicamente?'],
                ['csmNotSentPhysically', 'O CSM foi enviado fisicamente?'],
                ['csmCutWithoutTeam', 'O CSM foi cortado ocultando o nome de equipe?'],
                ['deviceMissingOnToi', 'Está sem dispositivo no TOI, porém com dispositivo e sem lacre fisicamente?'],
              ] as const
            ).map(([fieldKey, label]) => (
              <ClearableRadioGroup
                key={fieldKey}
                legend={label}
                name={`${fieldKey}-${index}`}
                value={data[fieldKey]}
                options={['Sim', 'Não']}
                onChange={(value) => onChange({ [fieldKey]: value })}
              />
            ))}
          </div>
        </RatmExpandableSection>

        <RatmExpandableSection
          title="Fotos"
          accordionName={accordionName}
          complete={photosComplete}
        >
          <div className="ratm-section-box-grid">
            {data.photos.map((photo, photoIndex) => (
              <PhotoUpload
                key={photoIndex}
                label={`Foto ${photoIndex + 1}`}
                value={photo}
                onChange={(value) => updatePhoto(photoIndex, value)}
              />
            ))}
          </div>
        </RatmExpandableSection>
      </div>
    </div>
    {data.scheduleId ? <RatmDocumentFab scheduleId={data.scheduleId} meter={data.meter} /> : null}
    </>
  )
}
