import {
  ClipboardEvent,
  FormEvent,
  KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import {
  api,
  ApiError,
  type AnalisadorModeloCatalogEntry,
  type AnalisadorTensaoRecord,
  type EnsaioSessaoRecord,
} from './api'
import { formatAuditDate } from './auditLabels'
import { LoginFeedback } from './LoginFeedback'
import { AnalisadorLaudoModal } from './AnalisadorLaudoModal'
import { EnsaioSessaoModal } from './EnsaioSessaoModal'
import { AnalisadorAnaliseModal } from './AnalisadorAnaliseModal'

function formatCalibrationDate(value: string) {
  const [year, month, day] = value.split('-')
  return `${day}/${month}/${year}`
}

function isCalibrationExpired(dataUltimaCalibracao: string) {
  const [year, month, day] = dataUltimaCalibracao.split('-').map(Number)
  const dueDate = new Date(year, month - 1 + 24, day)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return today >= dueDate
}

const SITUACAO_OPTIONS = ['Todos', 'Válida', 'Aferição vencida', 'Sem calibração'] as const
type SituacaoFilter = (typeof SITUACAO_OPTIONS)[number]

function getSituacao(item: AnalisadorTensaoRecord): Exclude<SituacaoFilter, 'Todos'> {
  if (!item.dataUltimaCalibracao) return 'Sem calibração'
  return isCalibrationExpired(item.dataUltimaCalibracao) ? 'Aferição vencida' : 'Válida'
}

type Voltage = '127V' | '220V'

const TESTE_STEPS: { voltage: Voltage; testeNumero: number }[] = [
  ...Array.from({ length: 5 }, (_, i) => ({ voltage: '127V' as const, testeNumero: i + 1 })),
  ...Array.from({ length: 5 }, (_, i) => ({ voltage: '220V' as const, testeNumero: i + 1 })),
]

type FaseInput = { a: string; b: string; c: string }
type StepMedicao = { padrao: FaseInput; leituras: Record<string, FaseInput> }

function emptyFase(): FaseInput {
  return { a: '', b: '', c: '' }
}

function buildInitialMedicoes(queue: AnalisadorTensaoRecord[]): StepMedicao[] {
  return TESTE_STEPS.map(() => ({
    padrao: emptyFase(),
    leituras: Object.fromEntries(queue.map((item) => [item.id, emptyFase()])),
  }))
}

function sanitizeFaseDigits(value: string): string {
  return value.replace(/\D/g, '').slice(-5)
}

const FASE_NAVIGATION_KEYS = new Set([
  'Tab',
  'Shift',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'Escape',
  'Enter',
])

function handleFaseKeyDown(
  event: KeyboardEvent<HTMLInputElement>,
  currentDigits: string,
  onChange: (digits: string) => void,
) {
  if (event.ctrlKey || event.metaKey || event.altKey) return
  if (FASE_NAVIGATION_KEYS.has(event.key)) return

  if (/^[0-9]$/.test(event.key)) {
    event.preventDefault()
    onChange(sanitizeFaseDigits(currentDigits + event.key))
    return
  }

  if (event.key === 'Backspace' || event.key === 'Delete') {
    event.preventDefault()
    onChange(currentDigits.slice(0, -1))
    return
  }

  event.preventDefault()
}

function handleFasePaste(
  event: ClipboardEvent<HTMLInputElement>,
  currentDigits: string,
  onChange: (digits: string) => void,
) {
  event.preventDefault()
  const pasted = event.clipboardData.getData('text')
  onChange(sanitizeFaseDigits(currentDigits + pasted))
}

function faseDigitsToDisplay(digits: string): string {
  if (!digits) return ''
  const normalized = digits.padStart(3, '0')
  const integerPart = normalized.slice(0, -2).padStart(3, '0')
  const decimalPart = normalized.slice(-2)
  return `${integerPart},${decimalPart}`
}

function certificadoId(identificacao: string) {
  const trimmed = identificacao.trim()
  const slash = trimmed.lastIndexOf('/')
  if (slash < 0) return trimmed
  return trimmed.slice(slash + 1)
}

function faseDigitsToNumber(digits: string): number {
  const normalized = digits.padStart(3, '0')
  const integerPart = normalized.slice(0, -2) || '0'
  const decimalPart = normalized.slice(-2)
  return Number(`${integerPart}.${decimalPart}`)
}

function ConfirmDeleteEnsaioModal({
  numeroSerie,
  submitting,
  onClose,
  onConfirm,
}: {
  numeroSerie: string
  submitting: boolean
  onClose: () => void
  onConfirm: () => void
}) {
  return createPortal(
    <div
      className="ensaios-block-modal-overlay confirm-delete-overlay"
      role="presentation"
      onClick={() => {
        if (!submitting) onClose()
      }}
    >
      <div
        className="ensaios-block-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-ensaio-confirm-title"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          className="icon-button schedule-slot-modal-close"
          onClick={onClose}
          disabled={submitting}
          aria-label="Fechar"
          title="Fechar"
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
        <h3 id="delete-ensaio-confirm-title">Excluir ensaio</h3>
        <p className="demm-modal-intro">
          Excluir o ensaio do analisador <strong>{numeroSerie}</strong>? As medições e análises
          desse ensaio serão removidas.
        </p>
        <div className="ensaios-block-modal-actions">
          <button type="button" className="secondary-button" disabled={submitting} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="danger-button"
            disabled={submitting}
            onClick={onConfirm}
          >
            {submitting ? 'Excluindo...' : 'Excluir ensaio'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

function etiquetaKey(sessao: Pick<EnsaioSessaoRecord, 'analisadorId' | 'ensaioId'>) {
  return `${sessao.analisadorId}:${sessao.ensaioId}`
}

function GerarEtiquetaModal({
  ensaios,
  submitting,
  onClose,
  onConfirm,
}: {
  ensaios: EnsaioSessaoRecord[]
  submitting: boolean
  onClose: () => void
  onConfirm: (ensaios: EnsaioSessaoRecord[]) => void
}) {
  const [selected, setSelected] = useState<string[]>([])

  const toggle = (key: string) => {
    setSelected((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key],
    )
  }

  return createPortal(
    <div className="etiqueta-screen" role="dialog" aria-modal="true" aria-labelledby="gerar-etiqueta-title">
      <header className="etiqueta-screen-header">
        <div>
          <h2 id="gerar-etiqueta-title">Gerar etiqueta</h2>
          <p>Somente laudos aprovados. As etiquetas saem juntas em um PDF e o QR Code abre o certificado.</p>
        </div>
        <button
          type="button"
          className="icon-button"
          onClick={onClose}
          disabled={submitting}
          aria-label="Fechar"
          title="Fechar"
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
      </header>

      <div className="entrada-table-wrap etiqueta-screen-table">
        <table className="data-table">
          <thead>
            <tr>
              <th>Número de série</th>
              <th>Registrado por</th>
              <th>Em</th>
              <th>Selecionar</th>
            </tr>
          </thead>
          <tbody>
            {ensaios.length === 0 ? (
              <tr>
                <td colSpan={4}>Nenhum laudo aprovado para gerar etiqueta.</td>
              </tr>
            ) : null}
            {ensaios.map((sessao) => {
              const key = etiquetaKey(sessao)
              const isSelected = selected.includes(key)
              return (
                <tr key={key} className={isSelected ? 'is-selected' : undefined}>
                  <td>{sessao.numeroSerie}</td>
                  <td>{sessao.createdByName || sessao.createdByRegistration || '—'}</td>
                  <td>{formatAuditDate(sessao.createdAt)}</td>
                  <td className="received-select-cell">
                    <button
                      type="button"
                      className={`received-select-dot${isSelected ? ' is-selected' : ''}`}
                      aria-pressed={isSelected}
                      aria-label={`Selecionar ensaio ${sessao.numeroSerie}`}
                      disabled={submitting}
                      onClick={() => toggle(key)}
                    >
                      <span className="ratm-choice-dot" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <footer className="etiqueta-screen-actions">
        <p>{selected.length === 1 ? '1 ensaio selecionado' : `${selected.length} ensaios selecionados`}</p>
        <div>
          <button type="button" className="secondary-button" disabled={submitting} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="primary-button"
            disabled={submitting || selected.length === 0}
            onClick={() =>
              onConfirm(ensaios.filter((sessao) => selected.includes(etiquetaKey(sessao))))
            }
          >
            {submitting ? 'Gerando...' : 'Gerar PDF'}
          </button>
        </div>
      </footer>
    </div>,
    document.body,
  )
}

export function AnalisadoresTensaoPanel({
  readOnly = false,
  currentUserId = null,
  isAdmin = false,
}: {
  readOnly?: boolean
  currentUserId?: string | null
  isAdmin?: boolean
}) {
  const [analisadores, setAnalisadores] = useState<AnalisadorTensaoRecord[]>([])
  const [modelos, setModelos] = useState<AnalisadorModeloCatalogEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [numeroSerie, setNumeroSerie] = useState('')
  const [identificacaoLaudo, setIdentificacaoLaudo] = useState('')
  const [modelo, setModelo] = useState('')
  const [dataUltimaCalibracao, setDataUltimaCalibracao] = useState('')
  const [resultadoUltimaCalibracao, setResultadoUltimaCalibracao] = useState<
    'Aprovado' | 'Reprovado' | ''
  >('')
  const [primeiraCalibracao, setPrimeiraCalibracao] = useState(false)
  const [creating, setCreating] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  )
  const [searchNumeroSerie, setSearchNumeroSerie] = useState('')
  const [situacaoFilter, setSituacaoFilter] = useState<SituacaoFilter>('Todos')
  const [tableSort, setTableSort] = useState<{ column: 'id' | 'calibracao'; direction: 'asc' | 'desc' }>({
    column: 'calibracao',
    direction: 'asc',
  })
  const [laudoAnalisador, setLaudoAnalisador] = useState<AnalisadorTensaoRecord | null>(null)
  const [laudoEnsaioId, setLaudoEnsaioId] = useState<string | null>(null)

  const [showEnsaiosRealizados, setShowEnsaiosRealizados] = useState(false)
  const [searchEnsaio, setSearchEnsaio] = useState('')
  const [ensaioListaTab, setEnsaioListaTab] = useState<'pendente' | 'aprovado' | 'reprovado'>(
    'pendente',
  )
  const [decidingEnsaioKey, setDecidingEnsaioKey] = useState<string | null>(null)
  const [reprovarTarget, setReprovarTarget] = useState<EnsaioSessaoRecord | null>(null)
  const [reprovarJustificativa, setReprovarJustificativa] = useState('')
  const [ensaiosSessoes, setEnsaiosSessoes] = useState<EnsaioSessaoRecord[]>([])
  const [loadingEnsaiosSessoes, setLoadingEnsaiosSessoes] = useState(false)
  const [selectedEnsaio, setSelectedEnsaio] = useState<{
    ensaioId: string
    numeroSerie: string
  } | null>(null)
  const [selectedAnalise, setSelectedAnalise] = useState<{
    ensaioId: string
    numeroSerie: string
  } | null>(null)
  const [ensaioToDelete, setEnsaioToDelete] = useState<EnsaioSessaoRecord | null>(null)
  const [deletingEnsaio, setDeletingEnsaio] = useState(false)
  const [etiquetaOpen, setEtiquetaOpen] = useState(false)
  const [generatingEtiquetas, setGeneratingEtiquetas] = useState(false)
  const [downloadingExcel, setDownloadingExcel] = useState(false)

  const [showEnsaiarForm, setShowEnsaiarForm] = useState(false)
  const [ensaiarSerieInput, setEnsaiarSerieInput] = useState('')
  const [ensaiarQueue, setEnsaiarQueue] = useState<AnalisadorTensaoRecord[]>([])
  const [ensaioPhase, setEnsaioPhase] = useState<'selecao' | 'medicoes'>('selecao')
  const [ensaioStepIndex, setEnsaioStepIndex] = useState(0)
  const [medicoes, setMedicoes] = useState<StepMedicao[]>([])
  const [ensaiando, setEnsaiando] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [{ analisadores: rows }, { modelos: catalog }] = await Promise.all([
        api.listAnalisadoresTensao(),
        api.listAnalisadorModelos(),
      ])
      setAnalisadores(rows)
      setModelos(catalog)
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível carregar os analisadores de tensão.',
      })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const resetForm = () => {
    setNumeroSerie('')
    setIdentificacaoLaudo('')
    setModelo('')
    setDataUltimaCalibracao('')
    setResultadoUltimaCalibracao('')
    setPrimeiraCalibracao(false)
  }

  const resetEnsaiarForm = () => {
    setEnsaiarSerieInput('')
    setEnsaiarQueue([])
    setEnsaioPhase('selecao')
    setEnsaioStepIndex(0)
    setMedicoes([])
  }

  const addEnsaiarSerie = () => {
    const query = ensaiarSerieInput.trim()
    if (!query) return

    const match = analisadores.find(
      (item) => item.numeroSerie.toLowerCase() === query.toLowerCase(),
    )
    if (!match) {
      setFeedback({
        type: 'error',
        message: `Nenhum analisador cadastrado com o número de série "${query}".`,
      })
      return
    }
    if (ensaiarQueue.some((item) => item.id === match.id)) {
      setFeedback({ type: 'error', message: 'Esse analisador já foi adicionado.' })
      return
    }

    setEnsaiarQueue((current) => [...current, match])
    setEnsaiarSerieInput('')
    setFeedback(null)
  }

  const removeEnsaiarSerie = (id: string) => {
    setEnsaiarQueue((current) => current.filter((item) => item.id !== id))
  }

  const selectedModelo = modelos.find((entry) => entry.modelo === modelo) ?? null

  const filteredAnalisadores = useMemo(() => {
    const query = searchNumeroSerie.trim().toLowerCase()
    return analisadores
      .filter((item) => {
        if (
          query &&
          !item.numeroSerie.toLowerCase().includes(query) &&
          !certificadoId(item.identificacaoLaudo).toLowerCase().includes(query)
        ) {
          return false
        }
        if (situacaoFilter !== 'Todos' && getSituacao(item) !== situacaoFilter) return false
        return true
      })
      .sort((a, b) => {
        const direction = tableSort.direction === 'asc' ? 1 : -1
        if (tableSort.column === 'id') {
          return (
            certificadoId(a.identificacaoLaudo).localeCompare(certificadoId(b.identificacaoLaudo), 'pt-BR', {
              numeric: true,
            }) * direction
          )
        }
        if (!a.dataUltimaCalibracao && !b.dataUltimaCalibracao) return 0
        if (!a.dataUltimaCalibracao) return 1
        if (!b.dataUltimaCalibracao) return -1
        return a.dataUltimaCalibracao.localeCompare(b.dataUltimaCalibracao) * direction
      })
  }, [analisadores, searchNumeroSerie, situacaoFilter, tableSort])

  const filteredEnsaios = useMemo(() => {
    const query = searchEnsaio.trim().toLowerCase()
    return ensaiosSessoes.filter((sessao) => {
      const status = sessao.approvalStatus ?? 'Pendente'
      if (ensaioListaTab === 'pendente' && status !== 'Pendente') return false
      if (ensaioListaTab === 'aprovado' && status !== 'Aprovado') return false
      if (ensaioListaTab === 'reprovado' && status !== 'Reprovado') return false
      if (!query) return true
      const responsavel = `${sessao.createdByName ?? ''} ${sessao.createdByRegistration ?? ''} ${sessao.approvalJustification ?? ''}`
      return (
        sessao.numeroSerie.toLowerCase().includes(query) ||
        (sessao.identificacaoLaudo ?? '').toLowerCase().includes(query) ||
        responsavel.toLowerCase().includes(query) ||
        formatAuditDate(sessao.createdAt).toLowerCase().includes(query)
      )
    })
  }, [ensaiosSessoes, searchEnsaio, ensaioListaTab])

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault()

    if (!numeroSerie.trim() || !identificacaoLaudo.trim() || !modelo.trim()) {
      setFeedback({
        type: 'error',
        message: 'Informe número de série, identificação do certificado e modelo.',
      })
      return
    }

    if (!primeiraCalibracao && !dataUltimaCalibracao) {
      setFeedback({
        type: 'error',
        message: 'Informe a data da última calibração ou marque primeira calibração.',
      })
      return
    }

    if (!primeiraCalibracao && !resultadoUltimaCalibracao) {
      setFeedback({
        type: 'error',
        message: 'Informe o resultado da última calibração.',
      })
      return
    }

    setCreating(true)
    setFeedback(null)
    try {
      const { analisador } = await api.createAnalisadorTensao({
        numeroSerie: numeroSerie.trim(),
        identificacaoLaudo: identificacaoLaudo.trim(),
        modelo: modelo.trim(),
        primeiraCalibracao,
        dataUltimaCalibracao: primeiraCalibracao ? undefined : dataUltimaCalibracao,
        resultadoUltimaCalibracao: primeiraCalibracao
          ? undefined
          : resultadoUltimaCalibracao || undefined,
      })
      setAnalisadores((current) => [analisador, ...current])
      resetForm()
      setShowForm(false)
      setFeedback({
        type: 'success',
        message: `Analisador ${analisador.equipmentNumber} cadastrado com sucesso.`,
      })
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof ApiError ? error.message : 'Não foi possível cadastrar o analisador.',
      })
    } finally {
      setCreating(false)
    }
  }

  const startEnsaioWizard = () => {
    if (!ensaiarQueue.length) {
      setFeedback({ type: 'error', message: 'Adicione ao menos um número de série para ensaiar.' })
      return
    }
    setMedicoes(buildInitialMedicoes(ensaiarQueue))
    setEnsaioStepIndex(0)
    setEnsaioPhase('medicoes')
    setFeedback(null)
  }

  const updatePadraoFase = (field: keyof FaseInput, value: string) => {
    const digits = sanitizeFaseDigits(value)
    setMedicoes((current) =>
      current.map((step, idx) =>
        idx === ensaioStepIndex ? { ...step, padrao: { ...step.padrao, [field]: digits } } : step,
      ),
    )
  }

  const updateLeituraFase = (analisadorId: string, field: keyof FaseInput, value: string) => {
    const digits = sanitizeFaseDigits(value)
    setMedicoes((current) =>
      current.map((step, idx) =>
        idx === ensaioStepIndex
          ? {
              ...step,
              leituras: {
                ...step.leituras,
                [analisadorId]: { ...step.leituras[analisadorId], [field]: digits },
              },
            }
          : step,
      ),
    )
  }

  const isCurrentStepComplete = () => {
    const step = medicoes[ensaioStepIndex]
    if (!step) return false
    if (!step.padrao.a.trim() || !step.padrao.b.trim() || !step.padrao.c.trim()) return false
    return ensaiarQueue.every((item) => {
      const leitura = step.leituras[item.id]
      return leitura && leitura.a.trim() && leitura.b.trim() && leitura.c.trim()
    })
  }

  const handleVoltarStep = () => {
    if (ensaioStepIndex === 0) {
      setEnsaioPhase('selecao')
      return
    }
    setEnsaioStepIndex((current) => current - 1)
  }

  const handleFinishEnsaio = async () => {
    setEnsaiando(true)
    setFeedback(null)
    try {
      const rows = medicoes.flatMap((step, idx) => {
        const { voltage, testeNumero } = TESTE_STEPS[idx]
        return ensaiarQueue.map((item) => {
          const leitura = step.leituras[item.id]
          return {
            analisadorId: item.id,
            voltage,
            testeNumero,
            padraoFaseA: faseDigitsToNumber(step.padrao.a),
            padraoFaseB: faseDigitsToNumber(step.padrao.b),
            padraoFaseC: faseDigitsToNumber(step.padrao.c),
            equipamentoFaseA: faseDigitsToNumber(leitura.a),
            equipamentoFaseB: faseDigitsToNumber(leitura.b),
            equipamentoFaseC: faseDigitsToNumber(leitura.c),
          }
        })
      })

      const { analisadores: updated } = await api.registrarEnsaioAnalisadores({ rows })
      setAnalisadores((current) =>
        current.map((row) => updated.find((item) => item.id === row.id) ?? row),
      )

      const serieList = ensaiarQueue.map((item) => item.numeroSerie).join(', ')
      const resultados = updated
        .map(
          (item) =>
            `${item.numeroSerie}: ${item.identificacaoLaudo} (${item.resultadoUltimaCalibracao || 'sem resultado'})`,
        )
        .join(', ')
      resetEnsaiarForm()
      setShowEnsaiarForm(false)
      if (updated.length === 1) {
        setLaudoEnsaioId(null)
        setLaudoAnalisador(updated[0])
      }
      setFeedback({
        type: 'success',
        message:
          updated.length === 1
            ? `Ensaio registrado para o analisador ${serieList}. Laudo ${updated[0].identificacaoLaudo}. Resultado: ${updated[0].resultadoUltimaCalibracao || 'sem resultado'}.`
            : `Ensaio registrado para ${updated.length} analisadores (${resultados}). O certificado de cada um está na lista.`,
      })
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof ApiError ? error.message : 'Não foi possível registrar o ensaio.',
      })
    } finally {
      setEnsaiando(false)
    }
  }

  const handleAvancarStep = async () => {
    if (!isCurrentStepComplete()) {
      setFeedback({
        type: 'error',
        message: 'Preencha o Padrão de Energia e as fases de todos os equipamentos deste teste.',
      })
      return
    }
    setFeedback(null)
    if (ensaioStepIndex < TESTE_STEPS.length - 1) {
      setEnsaioStepIndex((current) => current + 1)
      return
    }
    await handleFinishEnsaio()
  }

  const loadEnsaiosRealizados = useCallback(async () => {
    setLoadingEnsaiosSessoes(true)
    try {
      const { ensaios } = await api.listEnsaiosRealizados()
      setEnsaiosSessoes(ensaios)
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível carregar os ensaios realizados.',
      })
    } finally {
      setLoadingEnsaiosSessoes(false)
    }
  }, [])

  const toggleEnsaiosRealizados = () => {
    setShowEnsaiarForm(false)
    setShowForm(false)
    setFeedback(null)
    setShowEnsaiosRealizados((current) => {
      const next = !current
      if (next) void loadEnsaiosRealizados()
      return next
    })
  }

  const applyEnsaioDecisao = (
    sessao: EnsaioSessaoRecord,
    decision: {
      approvalStatus: 'Aprovado' | 'Reprovado'
      approvalJustification: string
      decidedAt: string
      decidedByUserId: string | null
      decidedByName: string | null
    },
  ) => {
    setEnsaiosSessoes((current) =>
      current.map((item) =>
        item.ensaioId === sessao.ensaioId && item.analisadorId === sessao.analisadorId
          ? { ...item, ...decision }
          : item,
      ),
    )
  }

  const decidirEnsaio = async (
    sessao: EnsaioSessaoRecord,
    decision: 'Aprovado' | 'Reprovado',
    justification = '',
  ) => {
    const key = `${sessao.ensaioId}-${sessao.analisadorId}`
    setDecidingEnsaioKey(key)
    setFeedback(null)
    try {
      const saved = await api.decidirEnsaioAnalisador(sessao.ensaioId, {
        analisadorId: sessao.analisadorId,
        decision,
        justification,
      })
      applyEnsaioDecisao(sessao, saved)
      setReprovarTarget(null)
      setReprovarJustificativa('')
      setEnsaioListaTab(decision === 'Aprovado' ? 'aprovado' : 'reprovado')
      setFeedback({
        type: 'success',
        message:
          decision === 'Aprovado'
            ? `Laudo do analisador ${sessao.numeroSerie} aprovado.`
            : `Laudo do analisador ${sessao.numeroSerie} reprovado.`,
      })
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof ApiError ? error.message : 'Não foi possível decidir o laudo.',
      })
    } finally {
      setDecidingEnsaioKey(null)
    }
  }

  const handleDownloadExcel = async () => {
    setDownloadingExcel(true)
    setFeedback(null)
    try {
      await api.downloadEnsaiosAnalisadoresExcel()
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível baixar o Excel dos ensaios.',
      })
    } finally {
      setDownloadingExcel(false)
    }
  }

  const confirmDeleteEnsaio = async () => {
    if (!ensaioToDelete) return
    setDeletingEnsaio(true)
    setFeedback(null)
    try {
      await api.deleteEnsaioRealizado(ensaioToDelete.ensaioId, ensaioToDelete.numeroSerie)
      setEnsaiosSessoes((current) =>
        current.filter(
          (item) =>
            !(
              item.ensaioId === ensaioToDelete.ensaioId &&
              item.numeroSerie === ensaioToDelete.numeroSerie
            ),
        ),
      )
      if (
        selectedEnsaio?.ensaioId === ensaioToDelete.ensaioId &&
        selectedEnsaio.numeroSerie === ensaioToDelete.numeroSerie
      ) {
        setSelectedEnsaio(null)
      }
      if (
        selectedAnalise?.ensaioId === ensaioToDelete.ensaioId &&
        selectedAnalise.numeroSerie === ensaioToDelete.numeroSerie
      ) {
        setSelectedAnalise(null)
      }
      setFeedback({
        type: 'success',
        message: `Ensaio do analisador ${ensaioToDelete.numeroSerie} excluído.`,
      })
      setEnsaioToDelete(null)
      void load()
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof ApiError ? error.message : 'Não foi possível excluir o ensaio.',
      })
    } finally {
      setDeletingEnsaio(false)
    }
  }

  return (
    <div className="analisadores-tensao-panel">
      <div className="area-actions right-aligned-actions">
        {readOnly ? null : (
          <>
            {!showForm && !showEnsaiosRealizados ? (
              <button
                type="button"
                className={`secondary-button${showEnsaiarForm ? ' analisador-form-close-button' : ''}`}
                aria-label={showEnsaiarForm ? 'Fechar formulário' : undefined}
                onClick={() => {
                  setShowEnsaiarForm((current) => !current)
                  setShowForm(false)
                  setShowEnsaiosRealizados(false)
                  setFeedback(null)
                  resetEnsaiarForm()
                }}
              >
                {showEnsaiarForm ? '×' : 'Ensaiar analisador'}
              </button>
            ) : null}
            {!showForm && !showEnsaiarForm ? (
              <button
                type="button"
                className={`secondary-button${showEnsaiosRealizados ? ' analisador-form-close-button' : ''}`}
                aria-label={showEnsaiosRealizados ? 'Fechar' : undefined}
                onClick={toggleEnsaiosRealizados}
              >
                {showEnsaiosRealizados ? '×' : 'Ensaios realizados'}
              </button>
            ) : null}
            {!showEnsaiarForm && !showEnsaiosRealizados ? (
              <button
                type="button"
                className={`primary-button${showForm ? ' analisador-form-close-button' : ''}`}
                aria-label={showForm ? 'Fechar formulário' : undefined}
                onClick={() => {
                  setShowForm((current) => !current)
                  setShowEnsaiarForm(false)
                  setShowEnsaiosRealizados(false)
                  setFeedback(null)
                  resetForm()
                }}
              >
                {showForm ? '×' : 'Cadastrar analisador'}
              </button>
            ) : null}
          </>
        )}
        {showEnsaiosRealizados ? (
          <button
            type="button"
            className="secondary-button"
            disabled={!ensaiosSessoes.some((sessao) => sessao.approvalStatus === 'Aprovado')}
            title={
              ensaiosSessoes.some((sessao) => sessao.approvalStatus === 'Aprovado')
                ? 'Gerar etiqueta dos laudos aprovados'
                : 'Só é possível gerar etiqueta de laudo aprovado.'
            }
            onClick={() => {
              setFeedback(null)
              setEtiquetaOpen(true)
            }}
          >
            Gerar etiqueta
          </button>
        ) : null}
        {!showForm && !showEnsaiarForm ? (
          <button
            type="button"
            className="icon-button"
            onClick={() => void handleDownloadExcel()}
            disabled={downloadingExcel}
            aria-label="Baixar dados de ensaio em Excel"
            title="Baixar dados de ensaio em Excel"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V8z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
              <path
                d="M14 3v5h5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
              <path
                d="M8 13h8M8 16.5h5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
              <path
                d="M17.2 19.2v-3.4M15.6 17.8L17.2 19.4 18.8 17.8"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        ) : null}
      </div>

      {feedback ? (
        <LoginFeedback
          type={feedback.type}
          message={feedback.message}
          onClose={feedback.type === 'success' ? () => setFeedback(null) : undefined}
        />
      ) : null}

      {showForm && !readOnly ? (
        <form className="material-form-grid" onSubmit={(event) => void handleCreate(event)}>
          <label>
            Número de série
            <input
              type="text"
              value={numeroSerie}
              onChange={(event) => setNumeroSerie(event.target.value)}
              placeholder="Número de série do equipamento"
              required
              disabled={creating}
            />
          </label>
          <label>
            Identificação do certificado
            <input
              type="text"
              value={identificacaoLaudo}
              onChange={(event) => setIdentificacaoLaudo(event.target.value)}
              placeholder="Identificação do certificado"
              required
              disabled={creating}
            />
          </label>
          <label>
            Modelo
            <select
              value={modelo}
              onChange={(event) => setModelo(event.target.value)}
              required
              disabled={creating}
            >
              <option value="">Selecione o modelo</option>
              {modelos.map((entry) => (
                <option key={entry.modelo} value={entry.modelo}>
                  {entry.modelo}
                </option>
              ))}
            </select>
          </label>

          {primeiraCalibracao ? null : (
            <label>
              Data da última calibração
              <input
                type="date"
                value={dataUltimaCalibracao}
                onChange={(event) => setDataUltimaCalibracao(event.target.value)}
                required={!primeiraCalibracao}
                disabled={creating}
              />
            </label>
          )}

          {primeiraCalibracao ? null : (
            <fieldset className="radio-fieldset full-width">
              <legend>Resultado da última calibração</legend>
              <div
                className="ratm-choice-group"
                role="radiogroup"
                aria-label="Resultado da última calibração"
              >
                {(['Aprovado', 'Reprovado'] as const).map((option) => {
                  const selected = resultadoUltimaCalibracao === option
                  const tone = option === 'Aprovado' ? 'positive' : 'negative'
                  return (
                    <button
                      key={option}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`ratm-choice-btn tone-${tone}${selected ? ' is-selected' : ''}`}
                      disabled={creating}
                      onClick={() => setResultadoUltimaCalibracao(option)}
                    >
                      <span>{option}</span>
                    </button>
                  )
                })}
              </div>
            </fieldset>
          )}
          <label className="full-width checkbox-field">
            <input
              type="checkbox"
              checked={primeiraCalibracao}
              disabled={creating}
              onChange={(event) => {
                setPrimeiraCalibracao(event.target.checked)
                if (event.target.checked) setDataUltimaCalibracao('')
              }}
            />
            <span>Primeira calibração</span>
          </label>

          {selectedModelo ? (
            <dl className="user-detail-grid analisador-modelo-info full-width">
              <div>
                <dt>Fabricante</dt>
                <dd>{selectedModelo.fabricante}</dd>
              </div>
              <div>
                <dt>Classe</dt>
                <dd>{selectedModelo.classe}</dd>
              </div>
              <div>
                <dt>VN</dt>
                <dd>{selectedModelo.vn}</dd>
              </div>
              <div>
                <dt>Vmáx</dt>
                <dd>{selectedModelo.vmax}</dd>
              </div>
              <div className="user-detail-full">
                <dt>Instrumento</dt>
                <dd>{selectedModelo.instrumento}</dd>
              </div>
            </dl>
          ) : null}

          <div className="agenda-form-actions full-width">
            <button
              type="button"
              className="secondary-button"
              disabled={creating}
              onClick={() => {
                resetForm()
                setShowForm(false)
              }}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="primary-button"
              disabled={
                creating ||
                !numeroSerie.trim() ||
                !identificacaoLaudo.trim() ||
                !modelo.trim() ||
                (!primeiraCalibracao && !dataUltimaCalibracao) ||
                (!primeiraCalibracao && !resultadoUltimaCalibracao)
              }
            >
              {creating ? 'Salvando…' : 'Salvar analisador'}
            </button>
          </div>
        </form>
      ) : null}

      {showEnsaiarForm && !readOnly && ensaioPhase === 'selecao' ? (
        <div className="material-form-grid">
          <div className="full-width">
            <label>
              Números de série para ensaiar
              <div className="ensaiar-serie-input-row">
                <input
                  type="text"
                  list="analisadores-numero-serie-options"
                  value={ensaiarSerieInput}
                  onChange={(event) => setEnsaiarSerieInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      addEnsaiarSerie()
                    }
                  }}
                  placeholder="Digite o número de série e pressione Enter"
                />
                <button type="button" className="secondary-button" onClick={addEnsaiarSerie}>
                  Adicionar
                </button>
              </div>
            </label>
            <datalist id="analisadores-numero-serie-options">
              {analisadores.map((item) => (
                <option key={item.id} value={item.numeroSerie} />
              ))}
            </datalist>

            {ensaiarQueue.length ? (
              <div className="ensaiar-serie-list">
                {ensaiarQueue.map((item) => (
                  <span key={item.id} className="ensaiar-serie-tag">
                    {item.numeroSerie}
                    <button
                      type="button"
                      aria-label={`Remover ${item.numeroSerie}`}
                      onClick={() => removeEnsaiarSerie(item.id)}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          <div className="agenda-form-actions full-width">
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                resetEnsaiarForm()
                setShowEnsaiarForm(false)
              }}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="primary-button"
              onClick={startEnsaioWizard}
              disabled={!ensaiarQueue.length}
            >
              Iniciar ensaio
            </button>
          </div>
        </div>
      ) : null}

      {showEnsaiarForm && !readOnly && ensaioPhase === 'medicoes' ? (
        <div className="material-form-grid">
          <p className="full-width ensaio-step-title">
            {TESTE_STEPS[ensaioStepIndex].voltage} · Teste{' '}
            {TESTE_STEPS[ensaioStepIndex].testeNumero} de 5
          </p>

          <fieldset className="radio-fieldset full-width">
            <legend>Padrão de Energia</legend>
            <div className="fase-input-row">
              {(['a', 'b', 'c'] as const).map((field) => {
                const currentDigits = medicoes[ensaioStepIndex]?.padrao[field] ?? ''
                return (
                  <label key={field}>
                    {`Fase ${field.toUpperCase()}`}
                    <input
                      type="text"
                      inputMode="decimal"
                      className="fase-input"
                      placeholder="000,00"
                      value={faseDigitsToDisplay(currentDigits)}
                      onChange={() => {}}
                      onKeyDown={(event) =>
                        handleFaseKeyDown(event, currentDigits, (digits) =>
                          updatePadraoFase(field, digits),
                        )
                      }
                      onPaste={(event) =>
                        handleFasePaste(event, currentDigits, (digits) =>
                          updatePadraoFase(field, digits),
                        )
                      }
                      disabled={ensaiando}
                    />
                  </label>
                )
              })}
            </div>
          </fieldset>

          <div className="full-width entrada-table-wrap">
            <table className="data-table ensaio-medicao-table">
              <thead>
                <tr>
                  <th>Número de série</th>
                  <th>Fase A</th>
                  <th>Fase B</th>
                  <th>Fase C</th>
                </tr>
              </thead>
              <tbody>
                {ensaiarQueue.map((item) => {
                  const leitura = medicoes[ensaioStepIndex]?.leituras[item.id] ?? emptyFase()
                  return (
                    <tr key={item.id}>
                      <td>{item.numeroSerie}</td>
                      {(['a', 'b', 'c'] as const).map((field) => {
                        const currentDigits = leitura[field]
                        return (
                          <td key={field}>
                            <input
                              type="text"
                              inputMode="decimal"
                              className="fase-input"
                              placeholder="000,00"
                              value={faseDigitsToDisplay(currentDigits)}
                              onChange={() => {}}
                              onKeyDown={(event) =>
                                handleFaseKeyDown(event, currentDigits, (digits) =>
                                  updateLeituraFase(item.id, field, digits),
                                )
                              }
                              onPaste={(event) =>
                                handleFasePaste(event, currentDigits, (digits) =>
                                  updateLeituraFase(item.id, field, digits),
                                )
                              }
                              disabled={ensaiando}
                            />
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div className="agenda-form-actions full-width">
            <button
              type="button"
              className="secondary-button"
              disabled={ensaiando}
              onClick={handleVoltarStep}
            >
              Voltar
            </button>
            <button
              type="button"
              className="primary-button"
              disabled={ensaiando}
              onClick={() => void handleAvancarStep()}
            >
              {ensaiando
                ? 'Salvando…'
                : ensaioStepIndex === TESTE_STEPS.length - 1
                  ? 'Concluir ensaio'
                  : 'Próximo'}
            </button>
          </div>
        </div>
      ) : null}

      {showEnsaiosRealizados ? (
        loadingEnsaiosSessoes ? (
          <p className="entrada-panel-empty">Carregando ensaios realizados...</p>
        ) : ensaiosSessoes.length ? (
          <>
          <div className="consultar-toolbar ensaios-realizados-toolbar">
            <label className="consultar-search">
              <span className="sr-only">Pesquisar ensaios realizados</span>
              <span className="consultar-search-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
                  <path
                    d="M20 20l-3.5-3.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
              <input
                type="search"
                value={searchEnsaio}
                onChange={(event) => setSearchEnsaio(event.target.value)}
                placeholder="Pesquisar por série, certificado ou responsável"
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            <p className="consultar-count" aria-live="polite">
              {filteredEnsaios.length} ensaio(s)
            </p>
          </div>
          <div
            className="panel-switch users-view-switch lab-agendar-switch"
            role="tablist"
            aria-label="Aprovação dos laudos"
          >
            {(
              [
                ['pendente', 'Pendente aprovação'],
                ['aprovado', 'Aprovados'],
                ['reprovado', 'Reprovados'],
              ] as const
            ).map(([id, label]) => {
              const total = ensaiosSessoes.filter((sessao) => {
                const status = sessao.approvalStatus ?? 'Pendente'
                return (
                  (id === 'pendente' && status === 'Pendente') ||
                  (id === 'aprovado' && status === 'Aprovado') ||
                  (id === 'reprovado' && status === 'Reprovado')
                )
              }).length
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={ensaioListaTab === id}
                  className={ensaioListaTab === id ? 'active' : ''}
                  onClick={() => setEnsaioListaTab(id)}
                >
                  {label} ({total})
                </button>
              )
            })}
          </div>
          {filteredEnsaios.length ? (
          <div className="entrada-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Número de série</th>
                  <th>Certificado</th>
                  <th>Registrado por</th>
                  <th>Em</th>
                  <th>Resultado</th>
                  {ensaioListaTab === 'reprovado' ? <th>Justificativa</th> : null}
                  <th aria-label="Ações" />
                </tr>
              </thead>
              <tbody>
                {filteredEnsaios.map((sessao) => (
                  <tr key={`${sessao.ensaioId}-${sessao.numeroSerie}`}>
                    <td>{sessao.numeroSerie}</td>
                    <td>{sessao.identificacaoLaudo?.trim() || '—'}</td>
                    <td>{sessao.createdByName || sessao.createdByRegistration || '—'}</td>
                    <td>{formatAuditDate(sessao.createdAt)}</td>
                    <td>
                      {sessao.resultado ? (
                        <span
                          className={`demm-status-badge ensaio-resultado ${
                            sessao.resultado === 'Aprovado' ? 'is-aprovado' : 'is-reprovado'
                          }`}
                        >
                          {sessao.resultado}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    {ensaioListaTab === 'reprovado' ? (
                      <td>{sessao.approvalJustification?.trim() || '—'}</td>
                    ) : null}
                    <td className="ensaios-realizados-actions">
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() =>
                          setSelectedEnsaio({
                            ensaioId: sessao.ensaioId,
                            numeroSerie: sessao.numeroSerie,
                          })
                        }
                      >
                        Medições
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() =>
                          setSelectedAnalise({
                            ensaioId: sessao.ensaioId,
                            numeroSerie: sessao.numeroSerie,
                          })
                        }
                      >
                        Análises
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => {
                          const analisador =
                            analisadores.find((item) => item.numeroSerie === sessao.numeroSerie) ??
                            null
                          if (!analisador) {
                            setFeedback({
                              type: 'error',
                              message: `Não foi possível abrir o certificado do analisador ${sessao.numeroSerie}.`,
                            })
                            return
                          }
                          setLaudoEnsaioId(sessao.ensaioId)
                          setLaudoAnalisador(analisador)
                        }}
                      >
                        Certificado
                      </button>
                      {ensaioListaTab === 'pendente' && !readOnly ? (
                        <>
                          <button
                            type="button"
                            className="success-button compact-button"
                            disabled={
                              decidingEnsaioKey === `${sessao.ensaioId}-${sessao.analisadorId}` ||
                              isAdmin ||
                              Boolean(currentUserId && sessao.createdByUserId === currentUserId)
                            }
                            title={
                              currentUserId && sessao.createdByUserId === currentUserId
                                ? 'Quem realizou o ensaio não pode aprovar o próprio laudo.'
                                : isAdmin
                                  ? 'O administrador não pode aprovar o laudo.'
                                  : 'Aprovar laudo'
                            }
                            onClick={() => void decidirEnsaio(sessao, 'Aprovado')}
                          >
                            Aprovar
                          </button>
                          <button
                            type="button"
                            className="danger-button compact-button"
                            disabled={
                              decidingEnsaioKey === `${sessao.ensaioId}-${sessao.analisadorId}` ||
                              isAdmin ||
                              Boolean(currentUserId && sessao.createdByUserId === currentUserId)
                            }
                            title={
                              currentUserId && sessao.createdByUserId === currentUserId
                                ? 'Quem realizou o ensaio não pode aprovar o próprio laudo.'
                                : isAdmin
                                  ? 'O administrador não pode aprovar o laudo.'
                                  : 'Reprovar laudo'
                            }
                            onClick={() => {
                              setReprovarTarget(sessao)
                              setReprovarJustificativa('')
                            }}
                          >
                            Reprovar
                          </button>
                        </>
                      ) : null}
                      {readOnly ? null : (
                        <button
                          type="button"
                          className="ensaio-delete-button"
                          disabled={deletingEnsaio}
                          aria-label={`Excluir ensaio do analisador ${sessao.numeroSerie}`}
                          title="Excluir"
                          onClick={() => setEnsaioToDelete(sessao)}
                        >
                          <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path
                              d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          ) : (
            <p className="entrada-panel-empty">
              {searchEnsaio.trim()
                ? 'Nenhum ensaio encontrado com essa pesquisa.'
                : ensaioListaTab === 'pendente'
                  ? 'Nenhum laudo aguardando aprovação.'
                  : ensaioListaTab === 'aprovado'
                    ? 'Nenhum laudo aprovado.'
                    : 'Nenhum laudo reprovado.'}
            </p>
          )}
          </>
        ) : (
          <p className="entrada-panel-empty">Nenhum ensaio registrado ainda.</p>
        )
      ) : showEnsaiarForm ? null : loading ? (
        <p className="entrada-panel-empty">Carregando analisadores...</p>
      ) : analisadores.length ? (
        <>
          <div className="consultar-toolbar">
            <label className="consultar-search">
              <span className="sr-only">Pesquisar por ID ou número de série</span>
              <span className="consultar-search-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
                  <path
                    d="M20 20l-3.5-3.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
              <input
                type="search"
                value={searchNumeroSerie}
                onChange={(event) => setSearchNumeroSerie(event.target.value)}
                placeholder="Pesquisar por ID ou número de série"
                autoComplete="off"
                spellCheck={false}
              />
            </label>

            <label>
              Situação
              <select
                value={situacaoFilter}
                onChange={(event) => setSituacaoFilter(event.target.value as SituacaoFilter)}
              >
                {SITUACAO_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>

            <p className="consultar-count" aria-live="polite">
              {filteredAnalisadores.length === analisadores.length
                ? `${analisadores.length} analisador(es) cadastrado(s)`
                : `${filteredAnalisadores.length} de ${analisadores.length} analisador(es)`}
            </p>
          </div>

          {filteredAnalisadores.length ? (
            <div className="entrada-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>
                      <button
                        type="button"
                        className={`table-date-sort${
                          tableSort.column === 'id' ? (tableSort.direction === 'asc' ? ' is-asc' : ' is-desc') : ''
                        }`}
                        onClick={() =>
                          setTableSort((current) =>
                            current.column === 'id'
                              ? { column: 'id', direction: current.direction === 'asc' ? 'desc' : 'asc' }
                              : { column: 'id', direction: 'asc' },
                          )
                        }
                        aria-label={
                          tableSort.column === 'id' && tableSort.direction === 'asc'
                            ? 'ID do menor para o maior. Ordenar do maior para o menor.'
                            : 'Ordenar pelo ID, do menor para o maior.'
                        }
                        title={
                          tableSort.column === 'id' && tableSort.direction === 'desc'
                            ? 'Maior para menor'
                            : 'Menor para maior'
                        }
                      >
                        ID
                        <span className="table-date-sort-icon" aria-hidden="true">
                          <svg viewBox="0 0 12 16">
                            <path className="sort-up" d="M6 1.2 10.2 6.2H1.8z" />
                            <path className="sort-down" d="M6 14.8 1.8 9.8h8.4z" />
                          </svg>
                        </span>
                      </button>
                    </th>
                    <th>Número de série</th>
                    <th>Identificação do certificado</th>
                    <th>Modelo</th>
                    <th>Fabricante</th>
                    <th>Classe</th>
                    <th>VN</th>
                    <th>Vmáx</th>
                    <th>Instrumento</th>
                    <th>
                      <button
                        type="button"
                        className={`table-date-sort${
                          tableSort.column === 'calibracao'
                            ? tableSort.direction === 'asc'
                              ? ' is-asc'
                              : ' is-desc'
                            : ''
                        }`}
                        onClick={() =>
                          setTableSort((current) =>
                            current.column === 'calibracao'
                              ? { column: 'calibracao', direction: current.direction === 'asc' ? 'desc' : 'asc' }
                              : { column: 'calibracao', direction: 'asc' },
                          )
                        }
                        aria-label={
                          tableSort.column === 'calibracao' && tableSort.direction === 'asc'
                            ? 'Última calibração do menor para o maior. Ordenar do maior para o menor.'
                            : 'Ordenar pela última calibração, do menor para o maior.'
                        }
                        title={
                          tableSort.column === 'calibracao' && tableSort.direction === 'desc'
                            ? 'Maior para menor'
                            : 'Menor para maior'
                        }
                      >
                        Última calibração
                        <span className="table-date-sort-icon" aria-hidden="true">
                          <svg viewBox="0 0 12 16">
                            <path className="sort-up" d="M6 1.2 10.2 6.2H1.8z" />
                            <path className="sort-down" d="M6 14.8 1.8 9.8h8.4z" />
                          </svg>
                        </span>
                      </button>
                    </th>
                    <th>Resultado</th>
                    <th>Situação</th>
                    <th>Cadastrado por</th>
                    <th>Em</th>
                    <th aria-label="Ações" />
                  </tr>
                </thead>
                <tbody>
                  {filteredAnalisadores.map((item) => (
                    <tr key={item.id}>
                      <td>{certificadoId(item.identificacaoLaudo) || '—'}</td>
                      <td>{item.numeroSerie}</td>
                      <td>{item.identificacaoLaudo}</td>
                      <td>{item.modelo}</td>
                      <td>{item.fabricante}</td>
                      <td>{item.classe}</td>
                      <td>{item.vn}</td>
                      <td>{item.vmax}</td>
                      <td>{item.instrumento}</td>
                      <td>
                        {item.primeiraCalibracao
                          ? 'Primeira calibração'
                          : item.dataUltimaCalibracao
                            ? formatCalibrationDate(item.dataUltimaCalibracao)
                            : '—'}
                      </td>
                      <td>{item.resultadoUltimaCalibracao || '—'}</td>
                      <td>
                        {getSituacao(item) === 'Sem calibração' ? (
                          '—'
                        ) : getSituacao(item) === 'Aferição vencida' ? (
                          <span className="schedule-late-badge">Aferição vencida</span>
                        ) : (
                          <span className="schedule-ok-badge">Válida</span>
                        )}
                      </td>
                      <td>{item.createdByName || item.createdByRegistration || '—'}</td>
                      <td>{formatAuditDate(item.createdAt)}</td>
                      <td>
                        <button
                          type="button"
                          className="icon-button"
                          onClick={() => {
                            setLaudoEnsaioId(null)
                            setLaudoAnalisador(item)
                          }}
                          aria-label="Visualizar certificado"
                          title="Visualizar certificado"
                        >
                          <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path
                              d="M7 3h7l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.8"
                              strokeLinejoin="round"
                            />
                            <path
                              d="M14 3v5h5"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.8"
                              strokeLinejoin="round"
                            />
                            <path
                              d="M9 13h6M9 17h6"
                              stroke="currentColor"
                              strokeWidth="1.8"
                              strokeLinecap="round"
                            />
                          </svg>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="entrada-panel-empty">Nenhum analisador encontrado com esses filtros.</p>
          )}
        </>
      ) : (
        <p className="entrada-panel-empty">Nenhum analisador cadastrado.</p>
      )}

      {reprovarTarget
        ? createPortal(
            <div
              className="ensaios-block-modal-overlay"
              role="presentation"
              onClick={() => {
                if (!decidingEnsaioKey) setReprovarTarget(null)
              }}
            >
              <div
                className="ensaios-block-modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="reprovar-ensaio-title"
                onClick={(event) => event.stopPropagation()}
              >
                <h3 id="reprovar-ensaio-title">Reprovar laudo</h3>
                <div className="approval-reject-form">
                  <p className="approval-reject-notice">
                    Analisador {reprovarTarget.numeroSerie}. A justificativa fica registrada na aba
                    Reprovados.
                  </p>
                  <label>
                    Justificativa da reprovação
                    <textarea
                      rows={4}
                      maxLength={2000}
                      value={reprovarJustificativa}
                      onChange={(event) => setReprovarJustificativa(event.target.value)}
                      placeholder="Descreva o motivo da reprovação (mínimo de 5 caracteres)"
                      disabled={Boolean(decidingEnsaioKey)}
                    />
                  </label>
                </div>
                <div className="ensaios-block-modal-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={Boolean(decidingEnsaioKey)}
                    onClick={() => setReprovarTarget(null)}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    className="primary-button"
                    disabled={
                      Boolean(decidingEnsaioKey) || reprovarJustificativa.trim().length < 5
                    }
                    onClick={() =>
                      void decidirEnsaio(reprovarTarget, 'Reprovado', reprovarJustificativa.trim())
                    }
                  >
                    {decidingEnsaioKey ? 'Salvando...' : 'Reprovar'}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}

      <AnalisadorLaudoModal
        analisador={laudoAnalisador}
        ensaioId={laudoEnsaioId}
        onClose={() => {
          setLaudoAnalisador(null)
          setLaudoEnsaioId(null)
        }}
      />
      <EnsaioSessaoModal
        ensaioId={selectedEnsaio?.ensaioId ?? null}
        numeroSerie={selectedEnsaio?.numeroSerie ?? null}
        onClose={() => setSelectedEnsaio(null)}
        onSaved={() => void loadEnsaiosRealizados()}
      />
      <AnalisadorAnaliseModal
        ensaioId={selectedAnalise?.ensaioId ?? null}
        numeroSerie={selectedAnalise?.numeroSerie ?? null}
        onClose={() => setSelectedAnalise(null)}
      />
      {etiquetaOpen ? (
        <GerarEtiquetaModal
          ensaios={ensaiosSessoes.filter((sessao) => sessao.approvalStatus === 'Aprovado')}
          submitting={generatingEtiquetas}
          onClose={() => {
            if (!generatingEtiquetas) setEtiquetaOpen(false)
          }}
          onConfirm={(ensaios) => {
            setGeneratingEtiquetas(true)
            setFeedback(null)
            void api
              .openAnalisadorEtiquetas(
                ensaios.map((sessao) => ({
                  analisadorId: sessao.analisadorId,
                  ensaioId: sessao.ensaioId,
                })),
              )
              .then(() => setEtiquetaOpen(false))
              .catch((error: unknown) => {
                setFeedback({
                  type: 'error',
                  message:
                    error instanceof ApiError
                      ? error.message
                      : 'Não foi possível gerar as etiquetas.',
                })
              })
              .finally(() => setGeneratingEtiquetas(false))
          }}
        />
      ) : null}
      {ensaioToDelete ? (
        <ConfirmDeleteEnsaioModal
          numeroSerie={ensaioToDelete.numeroSerie}
          submitting={deletingEnsaio}
          onClose={() => {
            if (!deletingEnsaio) setEnsaioToDelete(null)
          }}
          onConfirm={() => void confirmDeleteEnsaio()}
        />
      ) : null}
    </div>
  )
}
