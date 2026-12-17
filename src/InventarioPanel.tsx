import { FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { api, ApiError } from './api'
import { LoginFeedback } from './LoginFeedback'
import { LabMeasurementTrail } from './LabMeasurementTrail'
import { SerialBarcodeScanner } from './SerialBarcodeScanner'
import type { LabTrailStep } from './labTrailSteps'

const INVENTARIO_TRAIL_STEPS: LabTrailStep[] = [
  { key: 'IQ09', label: 'IQ09' },
  { key: 'Serializar', label: 'Serializar' },
  { key: 'Resultado', label: 'Resultado' },
]

const IQ09_COLUMNS = [
  'Nº de série',
  'Material',
  'Texto breve material',
  'Status do sistema',
  'Status usuário',
  'Centro',
  'Depósito',
  'CenTrabalho princ.',
  'Tipo estoque (reg.principal)',
  'Modificado em',
  'Modificado por',
  'Número de série do fabricante',
  'Fabricante do imobilizado',
  'Ano de construção',
  'Local de instalação',
] as const

type InventoryMonth = {
  key: string
  year: number
  monthIndex: number
  monthLabel: string
}

type InventarioTrailStepKey = (typeof INVENTARIO_TRAIL_STEPS)[number]['key']
type Iq09Row = Record<string, string>

type SerializedItem = {
  id: string
  serial: string
  material: string
  description: string
  matched: boolean
  registeredAt: string
}

function buildYearMonths(year: number): InventoryMonth[] {
  const months: InventoryMonth[] = []

  for (let monthIndex = 0; monthIndex < 12; monthIndex += 1) {
    const date = new Date(year, monthIndex, 1)
    const rawMonth = date.toLocaleDateString('pt-BR', { month: 'long' })
    const monthLabel = rawMonth.charAt(0).toUpperCase() + rawMonth.slice(1)

    months.push({
      key: `${year}-${String(monthIndex + 1).padStart(2, '0')}`,
      year,
      monthIndex,
      monthLabel,
    })
  }

  return months
}

function officialInventory(year: number): InventoryMonth {
  return {
    key: `${year}-oficial`,
    year,
    monthIndex: -1,
    monthLabel: 'Inventário oficial',
  }
}

const MONTH_LABELS = buildYearMonths(2026).map((month) => month.monthLabel)

function inventoryFromKey(monthKey: string): InventoryMonth | null {
  const official = monthKey.match(/^(\d{4})-oficial$/)
  if (official) return officialInventory(Number(official[1]))
  const monthly = monthKey.match(/^(\d{4})-(0[1-9]|1[0-2])$/)
  if (!monthly) return null
  const year = Number(monthly[1])
  const monthIndex = Number(monthly[2]) - 1
  return {
    key: monthKey,
    year,
    monthIndex,
    monthLabel: MONTH_LABELS[monthIndex] ?? '',
  }
}

function inventoryFromTitle(title: string): InventoryMonth | null {
  const official = title.match(/^Inventário oficial de (\d{4})$/)
  if (official) return officialInventory(Number(official[1]))
  const monthly = title.match(/^(.+) de (\d{4})$/)
  if (!monthly) return null
  const monthIndex = MONTH_LABELS.findIndex(
    (label) => label.localeCompare(monthly[1], 'pt-BR', { sensitivity: 'accent' }) === 0,
  )
  if (monthIndex < 0) return null
  const year = Number(monthly[2])
  return {
    key: `${year}-${String(monthIndex + 1).padStart(2, '0')}`,
    year,
    monthIndex,
    monthLabel: MONTH_LABELS[monthIndex],
  }
}

function monthTitle(month: InventoryMonth) {
  if (month.key.endsWith('-oficial')) return `Inventário oficial de ${month.year}`
  return `${month.monthLabel} de ${month.year}`
}

type MedidorHit = {
  monthKey: string
  inIq09: boolean
  serialized: boolean
  material: string
  description: string
  registeredAt: string | null
}

type DashItem = {
  monthKey: string
  total: number
  found: number
  fora: number
  percent: number | null
}

function medidorStatus(item: MedidorHit) {
  if (item.inIq09 && item.serialized) return 'Na IQ09 e serializado'
  if (item.inIq09) return 'Na IQ09, sem serializar'
  return 'Serializado fora da IQ09'
}

function normalizeSerial(value: string) {
  return value.trim().replace(/\s+/g, '')
}

function formatRegisteredAt(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('pt-BR')
}

function mapStoredScan(item: {
  id: string
  serial: string
  material: string
  description: string
  matched: boolean
  registeredAt: string
}): SerializedItem {
  return {
    id: item.id,
    serial: item.serial,
    material: item.material,
    description: item.description,
    matched: item.matched,
    registeredAt: formatRegisteredAt(item.registeredAt),
  }
}

function InventarioTrailIcon({ step }: { step: string }) {
  const symbol =
    step === 'IQ09' ? '1' : step === 'Serializar' ? '2' : step === 'Resultado' ? '3' : '•'

  return (
    <span className="item-icon" aria-hidden="true">
      {symbol}
    </span>
  )
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M8 5.5v13l11-6.5L8 5.5z" fill="currentColor" />
    </svg>
  )
}

function UploadIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M12 16V6m0 0 4 4M12 6 8 10"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M5 18h14"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  )
}

type InventarioPanelProps = {
  openMonthTitle?: string | null
  onMonthOpenChange?: (monthTitle: string | null) => void
  readOnly?: boolean
}

export function InventarioPanel({
  openMonthTitle = null,
  onMonthOpenChange,
  readOnly = false,
}: InventarioPanelProps) {
  const [periodKeys, setPeriodKeys] = useState<string[] | null>(null)
  const [periodsError, setPeriodsError] = useState('')
  const [expandedYears, setExpandedYears] = useState<number[]>([])
  const [activeTrailStep, setActiveTrailStep] = useState<InventarioTrailStepKey>('IQ09')
  const [completedStepKeys, setCompletedStepKeys] = useState<InventarioTrailStepKey[]>([])
  const [runningIq09, setRunningIq09] = useState(false)
  const [uploadingIq09, setUploadingIq09] = useState(false)
  const [loadingExport, setLoadingExport] = useState(false)
  const [iq09Columns, setIq09Columns] = useState<string[]>([...IQ09_COLUMNS])
  const [iq09Rows, setIq09Rows] = useState<Iq09Row[]>([])
  const [iq09UpdatedAt, setIq09UpdatedAt] = useState<string | null>(null)
  const [iq09SourceFile, setIq09SourceFile] = useState('')
  const [scanValue, setScanValue] = useState('')
  const [serializedItems, setSerializedItems] = useState<SerializedItem[]>([])
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error'
    message: string
  } | null>(null)
  const [meterQuery, setMeterQuery] = useState('')
  const [searchingMeter, setSearchingMeter] = useState(false)
  const [meterHits, setMeterHits] = useState<MedidorHit[] | null>(null)
  const [searchedSerial, setSearchedSerial] = useState('')
  const [meterSearchError, setMeterSearchError] = useState('')
  const [showDash, setShowDash] = useState(false)
  const [dashLoading, setDashLoading] = useState(false)
  const [dashError, setDashError] = useState('')
  const [dashMonths, setDashMonths] = useState<DashItem[]>([])
  const [dashOfficial, setDashOfficial] = useState<DashItem[]>([])
  const scanInputRef = useRef<HTMLInputElement | null>(null)
  const iq09FileInputRef = useRef<HTMLInputElement | null>(null)
  const savingSerialsRef = useRef(new Set<string>())

  const openMonth = openMonthTitle ? inventoryFromTitle(openMonthTitle) : null
  const recentSavedIdsRef = useRef(new Set<string>())

  // Ao trocar de mês, reinicia a trilha e carrega export salvo.
  useEffect(() => {
    setActiveTrailStep('IQ09')
    setCompletedStepKeys([])
    setFeedback(null)
    setRunningIq09(false)
    setUploadingIq09(false)
    setIq09Columns([...IQ09_COLUMNS])
    setIq09Rows([])
    setIq09UpdatedAt(null)
    setIq09SourceFile('')
    setScanValue('')
    setSerializedItems([])
    recentSavedIdsRef.current.clear()

    if (!openMonthTitle) return
    const month = inventoryFromTitle(openMonthTitle)
    if (!month) return

    let cancelled = false
    setLoadingExport(true)

    void Promise.all([
      api.getIq09Export(month.key).catch(() => null),
      api.listInventarioScans(month.key).catch(() => ({ monthKey: month.key, items: [] })),
    ])
      .then(([result, scans]) => {
        if (cancelled) return
        const rows = result?.rows ?? []
        const columns =
          result?.columns && result.columns.length > 0 ? result.columns : [...IQ09_COLUMNS]
        const items = (scans.items ?? []).map(mapStoredScan)
        const incomingIds = new Set(items.map((item) => item.id))
        setIq09Columns(columns)
        setIq09Rows(rows)
        setIq09UpdatedAt(result?.updatedAt ?? null)
        setIq09SourceFile(result?.sourceFile ?? '')
        setSerializedItems((current) => {
          const pending = current.filter(
            (item) => recentSavedIdsRef.current.has(item.id) && !incomingIds.has(item.id),
          )
          return [...pending, ...items]
        })
        const completed: InventarioTrailStepKey[] = []
        if (rows.length > 0) completed.push('IQ09')
        if (items.length > 0) completed.push('Serializar')
        setCompletedStepKeys(completed)
      })
      .finally(() => {
        if (!cancelled) setLoadingExport(false)
      })

    return () => {
      cancelled = true
    }
  }, [openMonthTitle])

  useEffect(() => {
    if (openMonthTitle) return
    let cancelled = false
    setPeriodsError('')
    void api
      .listInventarioPeriods()
      .then((result) => {
        if (!cancelled) setPeriodKeys(result.monthKeys)
      })
      .catch((error) => {
        if (cancelled) return
        setPeriodKeys([])
        setPeriodsError(
          error instanceof ApiError
            ? error.message
            : 'Não foi possível carregar os inventários.',
        )
      })
    return () => {
      cancelled = true
    }
  }, [openMonthTitle])

  useEffect(() => {
    if (!showDash) return
    let cancelled = false
    setDashLoading(true)
    setDashError('')
    void api
      .getInventarioDashboard()
      .then((result) => {
        if (cancelled) return
        setDashMonths(result.months)
        setDashOfficial(result.official)
      })
      .catch((error) => {
        if (cancelled) return
        setDashError(
          error instanceof ApiError
            ? error.message
            : 'Não foi possível carregar o painel do inventário.',
        )
      })
      .finally(() => {
        if (!cancelled) setDashLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [showDash])

  const handleMeterSearch = (event: FormEvent) => {
    event.preventDefault()
    const serial = normalizeSerial(meterQuery)
    if (!serial) {
      setMeterSearchError('Informe o número de série do medidor.')
      setMeterHits(null)
      return
    }
    setSearchingMeter(true)
    setMeterSearchError('')
    void api
      .searchInventarioMedidor(serial)
      .then((result) => {
        setSearchedSerial(result.serial)
        setMeterHits(result.items)
      })
      .catch((error) => {
        setMeterHits(null)
        setMeterSearchError(
          error instanceof ApiError
            ? error.message
            : 'Não foi possível pesquisar o medidor.',
        )
      })
      .finally(() => setSearchingMeter(false))
  }

  const openMonthKey = openMonth?.key ?? null

  useEffect(() => {
    if (!openMonthKey) return
    let cancelled = false

    const refresh = () => {
      void api
        .listInventarioScans(openMonthKey)
        .then((result) => {
          if (cancelled) return
          const items = (result.items ?? []).map(mapStoredScan)
          const incomingIds = new Set(items.map((item) => item.id))
          for (const id of recentSavedIdsRef.current) {
            if (incomingIds.has(id)) recentSavedIdsRef.current.delete(id)
          }
          setSerializedItems((current) => {
            const pending = current.filter(
              (item) => recentSavedIdsRef.current.has(item.id) && !incomingIds.has(item.id),
            )
            return [...pending, ...items]
          })
          if (items.length > 0) {
            setCompletedStepKeys((keys) =>
              keys.includes('Serializar') ? keys : [...keys, 'Serializar'],
            )
          }
        })
        .catch(() => {
          // Mantém a lista atual se a atualização falhar.
        })
    }

    refresh()
    const timer = window.setInterval(refresh, 2000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [openMonthKey])

  useEffect(() => {
    if (activeTrailStep !== 'Serializar' || readOnly) return
    const timer = window.setTimeout(() => {
      scanInputRef.current?.focus()
    }, 50)
    return () => window.clearTimeout(timer)
  }, [activeTrailStep, readOnly, openMonthTitle])

  // Próxima etapa liberada = quantidade de etapas já concluídas (em ordem).
  const unlockedIndex = completedStepKeys.length
  const iq09Completed = completedStepKeys.includes('IQ09')

  const isStepEnabled = (_stepKey: string, index: number) => {
    if (readOnly) return false
    return index <= unlockedIndex
  }

  const completeStep = (stepKey: InventarioTrailStepKey) => {
    setCompletedStepKeys((current) =>
      current.includes(stepKey) ? current : [...current, stepKey],
    )
  }

  const handleTrailSelect = (stepKey: string) => {
    if (readOnly || !openMonth) return

    const stepIndex = INVENTARIO_TRAIL_STEPS.findIndex((step) => step.key === stepKey)
    if (stepIndex < 0 || stepIndex > unlockedIndex) {
      setFeedback({
        type: 'error',
        message: 'Conclua a etapa anterior antes de avançar.',
      })
      return
    }

    setActiveTrailStep(stepKey as InventarioTrailStepKey)

    // IQ09 só conclui ao executar o script ou importar a planilha; Serializar ao registrar séries.
    if (stepKey === 'IQ09' || stepKey === 'Serializar') {
      setFeedback(null)
      return
    }

    const isAdvancing = stepIndex === unlockedIndex
    if (isAdvancing) {
      completeStep(stepKey as InventarioTrailStepKey)
    }

    setFeedback({
      type: 'success',
      message: `Consulta de resultado aberta para ${monthTitle(openMonth)}.`,
    })
  }

  const applyIq09Result = (result: {
    columns?: string[]
    rows?: Array<Record<string, string>>
    message?: string
    updatedAt?: string | null
    sourceFile?: string
    mode?: string
  }) => {
    const columns = result.columns?.length ? result.columns : [...IQ09_COLUMNS]
    const rows = result.rows ?? []
    setIq09Columns(columns)
    setIq09Rows(rows)
    setIq09UpdatedAt(result.updatedAt ?? new Date().toISOString())
    setIq09SourceFile(
      result.sourceFile || (result.mode === 'executed' ? 'extracao' : 'planilha'),
    )
    completeStep('IQ09')
    setFeedback({
      type: 'success',
      message:
        result.message ||
        `IQ09 carregou ${rows.length} registro(s) para ${openMonth ? monthTitle(openMonth) : 'o mês'}.`,
    })
  }

  const handleRunIq09 = async () => {
    if (readOnly || !openMonth || runningIq09 || uploadingIq09) return

    setRunningIq09(true)
    setFeedback(null)

    try {
      const result = await api.runIq09Script({ monthKey: openMonth.key })
      applyIq09Result(result)
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível executar o script IQ09.',
      })
    } finally {
      setRunningIq09(false)
    }
  }

  const handleUploadIq09 = async (file: File) => {
    if (readOnly || !openMonth || runningIq09 || uploadingIq09) return

    const extension = file.name.includes('.')
      ? file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
      : ''
    if (!['.xlsx', '.xls', '.xlsm', '.csv'].includes(extension)) {
      setFeedback({
        type: 'error',
        message: 'Envie uma planilha IQ09 nos formatos .xlsx, .xls ou .csv.',
      })
      return
    }

    setUploadingIq09(true)
    setFeedback(null)

    try {
      const fileBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => {
          const result = String(reader.result ?? '')
          resolve(result.slice(result.indexOf(',') + 1))
        }
        reader.onerror = () => reject(new Error('Não foi possível ler a planilha.'))
        reader.readAsDataURL(file)
      })
      const result = await api.uploadIq09Spreadsheet({
        monthKey: openMonth.key,
        fileName: file.name,
        fileBase64,
      })
      applyIq09Result(result)
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível importar a planilha IQ09.',
      })
    } finally {
      setUploadingIq09(false)
    }
  }

  const registerSerial = async (rawValue: string) => {
    const serial = normalizeSerial(rawValue)
    if (!openMonth) return false
    if (!serial) {
      setFeedback({
        type: 'error',
        message: 'Informe ou escaneie um número de série.',
      })
      return false
    }

    const serialKey = serial.toLowerCase()
    const alreadyRegistered = serializedItems.some(
      (item) => item.serial.toLowerCase() === serialKey,
    )
    if (alreadyRegistered || savingSerialsRef.current.has(serialKey)) {
      setFeedback({
        type: 'error',
        message: `Série ${serial} já foi registrada.`,
      })
      return false
    }

    savingSerialsRef.current.add(serialKey)
    try {
      const result = await api.createInventarioScan({
        monthKey: openMonth.key,
        serial,
      })
      const item = mapStoredScan(result.item)
      recentSavedIdsRef.current.add(item.id)
      setSerializedItems((current) => [
        item,
        ...current.filter((entry) => entry.serial.toLowerCase() !== serialKey),
      ])
      completeStep('Serializar')
      setFeedback(null)
      return true
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível salvar a série.',
      })
      return false
    } finally {
      savingSerialsRef.current.delete(serialKey)
    }
  }

  const handleScanSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (readOnly) return
    void registerSerial(scanValue).then((registered) => {
      if (registered) {
        setScanValue('')
        scanInputRef.current?.focus()
      }
    })
  }

  const handleRemoveSerialized = (id: string) => {
    if (readOnly) return
    void api
      .deleteInventarioScan(id)
      .then(() => {
        setSerializedItems((current) => {
          const next = current.filter((item) => item.id !== id)
          if (next.length === 0) {
            setCompletedStepKeys((keys) => keys.filter((key) => key !== 'Serializar'))
          }
          return next
        })
      })
      .catch((error) => {
        setFeedback({
          type: 'error',
          message:
            error instanceof ApiError
              ? error.message
              : 'Não foi possível remover a série.',
        })
      })
  }

  const inventarioResultado = useMemo(() => {
    const scanned = new Set(
      serializedItems.map((item) => normalizeSerial(item.serial).toLowerCase()),
    )
    const seen = new Set<string>()
    const faltando: Array<{ serial: string; material: string; description: string }> = []
    const encontrados: Array<{ serial: string; material: string; description: string }> = []

    for (const row of iq09Rows) {
      const serial = normalizeSerial(row['Nº de série'] || '')
      if (!serial) continue
      const key = serial.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      const entry = {
        serial,
        material: row.Material || '',
        description: row['Texto breve material'] || '',
      }
      if (scanned.has(key)) encontrados.push(entry)
      else faltando.push(entry)
    }

    const foraSeen = new Set<string>()
    const fora: Array<{ serial: string; material: string; description: string }> = []
    for (const item of serializedItems) {
      const serial = normalizeSerial(item.serial)
      if (!serial) continue
      const key = serial.toLowerCase()
      if (seen.has(key) || foraSeen.has(key)) continue
      foraSeen.add(key)
      fora.push({
        serial,
        material: item.material || '',
        description: item.description || '',
      })
    }

    const total = seen.size
    const foundCount = encontrados.length
    const percent = total === 0 ? 0 : Math.round((foundCount / total) * 100)
    return { encontrados, faltando, fora, total, foundCount, percent }
  }, [iq09Rows, serializedItems])

  if (openMonth) {
    return (
      <div className="inventario-panel inventario-month-screen">
        <LabMeasurementTrail
          activeStep={activeTrailStep}
          onSelect={handleTrailSelect}
          renderIcon={(step) => <InventarioTrailIcon step={step} />}
          steps={INVENTARIO_TRAIL_STEPS}
          ariaLabel="Trilha do inventário mensal"
          completedStepKeys={completedStepKeys}
          isStepEnabled={isStepEnabled}
        />

        {feedback ? (
          <LoginFeedback
            type={feedback.type}
            message={feedback.message}
            onClose={() => setFeedback(null)}
          />
        ) : null}

        <div className="inventario-month-content">
          {activeTrailStep === 'IQ09' ? (
            <div className="inventario-iq09-panel">
              <div className="inventario-iq09-run">
                <p className="inventario-iq09-run-hint">
                  {iq09Completed
                    ? `IQ09 com ${iq09Rows.length} registro(s) para ${monthTitle(openMonth)}. Você pode avançar para Serializar.`
                    : `Execute o script IQ09 ou envie a planilha exportada para ${monthTitle(openMonth)}.`}
                </p>
                <input
                  ref={iq09FileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.xlsm,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                  hidden
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    event.target.value = ''
                    if (file) void handleUploadIq09(file)
                  }}
                />
                <div className="inventario-iq09-actions">
                  <button
                    type="button"
                    className="inventario-iq09-play"
                    onClick={() => void handleRunIq09()}
                    disabled={readOnly || runningIq09 || uploadingIq09}
                    aria-label={
                      runningIq09 ? 'Executando script IQ09' : 'Executar script IQ09'
                    }
                    title="Executar script IQ09"
                  >
                    <span className="inventario-iq09-play-icon" aria-hidden="true">
                      {runningIq09 ? (
                        <span className="inventario-iq09-spinner" />
                      ) : (
                        <PlayIcon />
                      )}
                    </span>
                    <span className="inventario-iq09-play-label">
                      {runningIq09
                        ? 'Executando…'
                        : iq09Completed
                          ? 'Executar novamente'
                          : 'Executar IQ09'}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="inventario-iq09-play inventario-iq09-upload"
                    onClick={() => iq09FileInputRef.current?.click()}
                    disabled={readOnly || runningIq09 || uploadingIq09}
                    aria-label={
                      uploadingIq09 ? 'Enviando planilha IQ09' : 'Enviar planilha IQ09'
                    }
                    title="Enviar planilha IQ09"
                  >
                    <span className="inventario-iq09-play-icon" aria-hidden="true">
                      {uploadingIq09 ? (
                        <span className="inventario-iq09-spinner" />
                      ) : (
                        <UploadIcon />
                      )}
                    </span>
                    <span className="inventario-iq09-play-label">
                      {uploadingIq09
                        ? 'Enviando…'
                        : iq09Completed
                          ? 'Enviar outra planilha'
                          : 'Enviar planilha'}
                    </span>
                  </button>
                </div>
              </div>

              {iq09UpdatedAt && iq09Rows.length > 0 ? (
                <div className="inventario-iq09-quando-row">
                  <p className="inventario-iq09-quando">
                    {/[\\/]|extracao/i.test(iq09SourceFile)
                      ? 'Extração feita em'
                      : 'Planilha inserida em'}{' '}
                    <strong>
                      {new Date(iq09UpdatedAt).toLocaleString('pt-BR', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </strong>
                  </p>
                  <button
                    type="button"
                    className="inventario-iq09-download"
                    aria-label="Baixar planilha IQ09"
                    title="Baixar planilha"
                    onClick={() => {
                      if (!openMonth) return
                      void api.downloadIq09Export(openMonth.key).catch((error) => {
                        setFeedback({
                          type: 'error',
                          message:
                            error instanceof ApiError
                              ? error.message
                              : 'Não foi possível baixar a planilha IQ09.',
                        })
                      })
                    }}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        d="M12 4v10m0 0 4-4m-4 4-4-4"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M5 18h14"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>
                </div>
              ) : null}

              <div className="entrada-table-wrap inventario-iq09-table-wrap">
                <table className="data-table inventario-iq09-table">
                  <thead>
                    <tr>
                      {iq09Columns.map((column) => (
                        <th key={column}>{column}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {loadingExport ? (
                      <tr>
                        <td colSpan={iq09Columns.length}>Carregando planilha IQ09…</td>
                      </tr>
                    ) : iq09Rows.length === 0 ? (
                      <tr>
                        <td colSpan={iq09Columns.length}>
                          Nenhum registro IQ09 carregado. Execute o script ou envie a planilha
                          exportada.
                        </td>
                      </tr>
                    ) : (
                      iq09Rows.map((row, index) => (
                        <tr key={`${row['Nº de série'] || 'row'}-${index}`}>
                          {iq09Columns.map((column) => (
                            <td key={column}>{row[column] || '—'}</td>
                          ))}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : activeTrailStep === 'Serializar' ? (
            <div className="inventario-serializar-panel">
              <form className="inventario-serializar-scan" onSubmit={handleScanSubmit}>
                <SerialBarcodeScanner
                  disabled={readOnly}
                  onScan={(value) => {
                    registerSerial(value)
                    setScanValue('')
                  }}
                />
                <label className="inventario-serial-desktop-only" htmlFor="inventario-serial-scan">
                  Número de série (scanner ou digitação)
                </label>
                <div className="inventario-serializar-scan-row">
                  <input
                    ref={scanInputRef}
                    id="inventario-serial-scan"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    spellCheck={false}
                    aria-label="Número de série"
                    placeholder="Escaneie ou digite o nº de série e pressione Enter"
                    value={scanValue}
                    disabled={readOnly}
                    onChange={(event) => setScanValue(event.target.value)}
                  />
                  <button
                    type="submit"
                    className="primary-button inventario-serializar-register"
                    disabled={readOnly || !scanValue.trim()}
                  >
                    Registrar
                  </button>
                </div>
              </form>

              {serializedItems[0]?.serial ? (
                <p className="inventario-serial-ultimo" aria-live="polite">
                  <span>Último número serializado</span>
                  <strong>{serializedItems[0].serial}</strong>
                </p>
              ) : null}

              <div className="inventario-serializar-summary">
                <span>
                  {serializedItems.length}{' '}
                  {serializedItems.length === 1 ? 'série registrada' : 'séries registradas'}
                </span>
                {iq09Rows.length > 0 ? (
                  <span>
                    {serializedItems.filter((item) => item.matched).length} de{' '}
                    {iq09Rows.length} encontrados no IQ09
                  </span>
                ) : null}
              </div>

              <div className="entrada-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Nº de série</th>
                      <th>Material</th>
                      <th>Descrição</th>
                      <th>Status</th>
                      <th>Registrado em</th>
                      {readOnly ? null : <th>Ações</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {serializedItems.length === 0 ? (
                      <tr>
                        <td colSpan={readOnly ? 5 : 6}>
                          Nenhuma série registrada ainda. Escaneie ou digite um número
                          acima.
                        </td>
                      </tr>
                    ) : (
                      serializedItems.map((item) => (
                        <tr key={item.id}>
                          <td>
                            <strong>{item.serial}</strong>
                          </td>
                          <td>{item.material || '—'}</td>
                          <td>{item.description || '—'}</td>
                          <td>
                            <span
                              className={`inventario-serial-status ${item.matched ? 'is-matched' : 'is-unmatched'}`}
                            >
                              {item.matched ? 'No IQ09' : 'Fora do IQ09'}
                            </span>
                          </td>
                          <td>{item.registeredAt}</td>
                          {readOnly ? null : (
                            <td>
                              <button
                                type="button"
                                className="secondary-button inventario-serial-remove"
                                onClick={() => handleRemoveSerialized(item.id)}
                              >
                                Remover
                              </button>
                            </td>
                          )}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="inventario-resultado">
              {inventarioResultado.total === 0 && inventarioResultado.fora.length === 0 ? (
                <p className="inventario-resultado-vazio">
                  Carregue o IQ09 para comparar os medidores encontrados e os que faltam.
                </p>
              ) : (
                <>
                  {inventarioResultado.total > 0 ? (
                    <div className="inventario-resultado-resumo">
                      <strong>{inventarioResultado.percent}%</strong>
                      <span>
                        {inventarioResultado.foundCount} de {inventarioResultado.total} medidores
                        encontrados
                      </span>
                    </div>
                  ) : null}

                  <section className="inventario-resultado-bloco">
                    <h3>Encontrados</h3>
                    <div className="entrada-table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Nº de série</th>
                            <th>Material</th>
                            <th>Descrição</th>
                          </tr>
                        </thead>
                        <tbody>
                          {inventarioResultado.encontrados.length === 0 ? (
                            <tr>
                              <td colSpan={3}>Nenhum medidor encontrado ainda.</td>
                            </tr>
                          ) : (
                            inventarioResultado.encontrados.map((item) => (
                              <tr key={item.serial}>
                                <td>
                                  <strong>{item.serial}</strong>
                                </td>
                                <td>{item.material || '—'}</td>
                                <td>{item.description || '—'}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  <section className="inventario-resultado-bloco">
                    <h3>Faltando</h3>
                    <div className="entrada-table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Nº de série</th>
                            <th>Material</th>
                            <th>Descrição</th>
                          </tr>
                        </thead>
                        <tbody>
                          {inventarioResultado.faltando.length === 0 ? (
                            <tr>
                              <td colSpan={3}>Nenhum medidor faltando.</td>
                            </tr>
                          ) : (
                            inventarioResultado.faltando.map((item) => (
                              <tr key={item.serial}>
                                <td>
                                  <strong>{item.serial}</strong>
                                </td>
                                <td>{item.material || '—'}</td>
                                <td>{item.description || '—'}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  <section className="inventario-resultado-bloco">
                    <h3>Fora do IQ09 ({inventarioResultado.fora.length})</h3>
                    <div className="entrada-table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Nº de série</th>
                            <th>Material</th>
                            <th>Descrição</th>
                          </tr>
                        </thead>
                        <tbody>
                          {inventarioResultado.fora.length === 0 ? (
                            <tr>
                              <td colSpan={3}>Nenhum medidor fora do IQ09.</td>
                            </tr>
                          ) : (
                            inventarioResultado.fora.map((item) => (
                              <tr key={item.serial}>
                                <td>
                                  <strong>{item.serial}</strong>
                                </td>
                                <td>{item.material || '—'}</td>
                                <td>{item.description || '—'}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    )
  }

  const inventoryYears = new Map<
    number,
    { months: InventoryMonth[]; official: boolean }
  >()
  for (const monthKey of periodKeys ?? []) {
    const month = inventoryFromKey(monthKey)
    if (!month) continue
    const entry = inventoryYears.get(month.year) ?? { months: [], official: false }
    if (monthKey.endsWith('-oficial')) entry.official = true
    else entry.months.push(month)
    inventoryYears.set(month.year, entry)
  }
  const visibleInventoryYears = [...inventoryYears.entries()]
    .sort((left, right) => right[0] - left[0])
    .map(([year, entry]) => ({
      year,
      official: entry.official,
      months: entry.months.sort((left, right) => left.monthIndex - right.monthIndex),
    }))

  const dashMonthsByYear = new Map<number, DashItem[]>()
  for (const item of dashMonths) {
    const year = Number(item.monthKey.slice(0, 4))
    const list = dashMonthsByYear.get(year) ?? []
    list.push(item)
    dashMonthsByYear.set(year, list)
  }

  return (
    <div className="inventario-panel">
      <div className="inventario-tools">
        <form className="inventario-meter-search" onSubmit={handleMeterSearch}>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            aria-label="Pesquisar medidor"
            placeholder="Pesquisar medidor pelo nº de série"
            value={meterQuery}
            onChange={(event) => setMeterQuery(event.target.value)}
          />
          <button type="submit" className="primary-button" disabled={searchingMeter}>
            {searchingMeter ? 'Pesquisando…' : 'Pesquisar'}
          </button>
        </form>
        <button
          type="button"
          className={`inventario-dash-toggle${showDash ? ' is-active' : ''}`}
          aria-pressed={showDash}
          onClick={() => setShowDash((current) => !current)}
        >
          Dash
        </button>
      </div>

      {meterSearchError ? (
        <p className="inventario-meter-error">{meterSearchError}</p>
      ) : null}

      {meterHits ? (
        <section className="inventario-meter-results" aria-label="Inventários do medidor">
          <h3>
            {searchedSerial} · {meterHits.length}{' '}
            {meterHits.length === 1 ? 'inventário' : 'inventários'}
          </h3>
          {meterHits.length === 0 ? (
            <p>Esse medidor não apareceu em nenhum inventário.</p>
          ) : (
            <ul>
              {meterHits.map((item) => {
                const month = inventoryFromKey(item.monthKey)
                const label = month ? monthTitle(month) : item.monthKey
                return (
                  <li key={item.monthKey}>
                    <button
                      type="button"
                      onClick={() => {
                        if (month) onMonthOpenChange?.(monthTitle(month))
                      }}
                    >
                      <strong>{label}</strong>
                      <span>{medidorStatus(item)}</span>
                      {item.material || item.description ? (
                        <small>
                          {[item.material, item.description].filter(Boolean).join(' · ')}
                        </small>
                      ) : null}
                      {item.registeredAt ? (
                        <small>Serializado em {formatRegisteredAt(item.registeredAt)}</small>
                      ) : null}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      ) : null}

      {showDash ? (
        <div className="inventario-dash">
          {dashLoading ? <p className="inventario-panel-hint">Carregando o painel…</p> : null}
          {dashError ? <p className="inventario-meter-error">{dashError}</p> : null}
          {!dashLoading && !dashError ? (
            <>
              <section className="inventario-dash-block" aria-label="Resultado mês a mês">
                <h3>Mês a mês</h3>
                {dashMonths.length === 0 ? (
                  <p>Nenhum inventário mensal com dados ainda.</p>
                ) : (
                  [...dashMonthsByYear.entries()].map(([year, items]) => (
                    <section key={year} className="inventario-year-block">
                      <header className="inventario-year-header">
                        <h3>{year}</h3>
                      </header>
                      {items.map((item) => {
                        const month = inventoryFromKey(item.monthKey)
                        return (
                          <div key={item.monthKey} className="inventario-dash-row">
                            <span>{month?.monthLabel ?? item.monthKey}</span>
                            <div className="inventario-dash-track" aria-hidden="true">
                              <div style={{ width: `${item.percent ?? 0}%` }} />
                            </div>
                            <strong>{item.percent === null ? '—' : `${item.percent}%`}</strong>
                            <small>
                              {item.total === 0
                                ? 'Sem IQ09'
                                : `${item.found} de ${item.total}`}
                              {item.fora > 0 ? ` · ${item.fora} fora` : ''}
                            </small>
                          </div>
                        )
                      })}
                    </section>
                  ))
                )}
              </section>

              <section className="inventario-dash-block" aria-label="Inventário oficial">
                <h3>Inventário oficial</h3>
                {dashOfficial.length === 0 ? (
                  <p>Nenhum inventário oficial com dados ainda.</p>
                ) : (
                  <div className="inventario-dash-official">
                    {dashOfficial.map((item) => {
                      const month = inventoryFromKey(item.monthKey)
                      return (
                        <button
                          key={item.monthKey}
                          type="button"
                          className="inventario-dash-official-card"
                          onClick={() => {
                            if (month) onMonthOpenChange?.(monthTitle(month))
                          }}
                        >
                          <span>{month ? month.year : item.monthKey}</span>
                          <strong>{item.percent === null ? '—' : `${item.percent}%`}</strong>
                          <small>
                            {item.total === 0
                              ? 'Sem IQ09'
                              : `${item.found} de ${item.total} medidores`}
                            {item.fora > 0 ? ` · ${item.fora} fora` : ''}
                          </small>
                        </button>
                      )
                    })}
                  </div>
                )}
              </section>
            </>
          ) : null}
        </div>
      ) : (
        <>
      <p className="inventario-panel-hint">
        Expanda um ano para ver os meses com inventário.
      </p>
      {periodsError ? <p className="inventario-meter-error">{periodsError}</p> : null}
      {periodKeys === null ? (
        <p className="inventario-panel-hint">Carregando inventários…</p>
      ) : visibleInventoryYears.length === 0 ? (
        <p className="inventario-panel-hint">Nenhum inventário cadastrado ainda.</p>
      ) : (
        visibleInventoryYears.map((group) => {
          const expanded = expandedYears.includes(group.year)
          const monthCountLabel =
            group.months.length === 0
              ? 'Inventário oficial'
              : `${group.months.length} ${group.months.length === 1 ? 'mês' : 'meses'}`
          return (
            <section
              key={group.year}
              className="inventario-year-block"
              aria-label={`Ano ${group.year}`}
            >
              <button
                type="button"
                className="inventario-year-header inventario-year-toggle"
                aria-expanded={expanded}
                onClick={() =>
                  setExpandedYears((current) =>
                    current.includes(group.year)
                      ? current.filter((year) => year !== group.year)
                      : [...current, group.year],
                  )
                }
              >
                <h3>
                  {expanded ? '▾' : '▸'} {group.year}
                </h3>
                <span>{monthCountLabel}</span>
              </button>
              {expanded ? (
                <>
                  {group.official ? (
                    <button
                      type="button"
                      className="inventario-month-btn inventario-oficial-btn"
                      onClick={() =>
                        onMonthOpenChange?.(monthTitle(officialInventory(group.year)))
                      }
                    >
                      Inventário oficial
                    </button>
                  ) : null}
                  {group.months.length > 0 ? (
                    <div className="inventario-months" role="list">
                      {group.months.map((month) => (
                        <button
                          key={month.key}
                          type="button"
                          role="listitem"
                          className="inventario-month-btn"
                          onClick={() => onMonthOpenChange?.(monthTitle(month))}
                        >
                          <span className="inventario-month-name">{month.monthLabel}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </>
              ) : null}
            </section>
          )
        })
      )}
        </>
      )}
    </div>
  )
}
