import { FormEvent, KeyboardEvent, useEffect, useMemo, useState } from 'react'
import {
  api,
  ApiError,
  type AlinhamentoEquipamentoRecord,
  type AlinhamentoMedicaoRecord,
  type AlinhamentoPadroesSnapshot,
  type AlinhamentoReferenciaRecord,
} from './api'
import { LoginFeedback } from './LoginFeedback'

const MESES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
]

const POSICOES_PADRAO = 10
const UMA_POSICAO = new Set(['49093', '49107'])

const COLUNAS_MEDICAO = 3

function alternarSinal(valor: string) {
  return valor.startsWith('-') ? valor.slice(1) : `-${valor}`
}

function moverCelulaMedicao(event: KeyboardEvent<HTMLInputElement>) {
  const deslocamento =
    event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowDown' ? COLUNAS_MEDICAO : event.key === 'ArrowUp' ? -COLUNAS_MEDICAO : 0
  if (!deslocamento) return
  const tabela = event.currentTarget.closest('table')
  if (!tabela) return
  const celulas = [...tabela.querySelectorAll<HTMLInputElement>('tbody input')]
  const atual = celulas.indexOf(event.currentTarget)
  const destino = celulas[atual + deslocamento]
  if (atual < 0 || !destino) return
  event.preventDefault()
  destino.focus()
  destino.select()
}

function quantidadePosicoes(codigo: string) {
  return UMA_POSICAO.has(codigo.trim()) ? 1 : POSICOES_PADRAO
}

type Tab = 'medicoes' | 'equipamentos' | 'referencia' | 'dash'
type Modo = 'medir' | 'manutencao'
type Grandeza = 'nominal' | 'indutiva' | 'pequena'

type PosicaoDraft = {
  nominal: string
  indutiva: string
  pequena: string
}

type EquipamentoDraft = {
  equipamentoId: string
  modo: Modo
  posicoes: PosicaoDraft[]
}

type ReferenciaDraft = Omit<AlinhamentoReferenciaRecord, 'id' | 'updatedAt'>

const emptyReferencia: ReferenciaDraft = {
  fabricante: '',
  modelo: '',
  classe: '',
  tensaoNominal: '',
  correnteNominal: '',
  frequencia: '',
  khKe: '',
  portariaInmetro: '',
  numeroSerie: '',
}

const REFERENCIA_CAMPOS = [
  ['fabricante', 'Fabricante'],
  ['modelo', 'Modelo'],
  ['classe', 'Classe'],
  ['tensaoNominal', 'Tensão nominal'],
  ['correnteNominal', 'Corrente nominal'],
  ['frequencia', 'Frequência'],
  ['khKe', 'Kh/Ke'],
  ['portariaInmetro', 'Portaria do INMETRO'],
  ['numeroSerie', 'Número de série'],
] as const

function emptyPosicoes(total: number): PosicaoDraft[] {
  return Array.from({ length: total }, () => ({ nominal: '', indutiva: '', pequena: '' }))
}

function equipamentoLabel(item: Pick<AlinhamentoEquipamentoRecord, 'identificacao' | 'codigo'>) {
  if (item.identificacao.trim() === item.codigo.trim()) return item.codigo
  return `${item.identificacao} - ${item.codigo}`
}

function formatErro(value: string) {
  return value.replace('.', ',')
}

function medicaoKey(equipamentoId: string, ano: number, mes: number) {
  return `${equipamentoId}:${ano}:${mes}`
}

function draftFromMedicao(
  medicao: AlinhamentoMedicaoRecord | undefined,
  equipamentoId: string,
  totalPosicoes: number,
): EquipamentoDraft {
  const posicoes = emptyPosicoes(totalPosicoes)
  if (!medicao) return { equipamentoId, modo: 'medir', posicoes }
  for (const item of medicao.posicoes) {
    const index = item.posicao - 1
    if (index < 0 || index >= posicoes.length) continue
    posicoes[index] = {
      nominal: formatErro(item.nominal),
      indutiva: formatErro(item.indutiva),
      pequena: formatErro(item.pequena),
    }
  }
  return {
    equipamentoId,
    modo: medicao.emManutencao ? 'manutencao' : 'medir',
    posicoes,
  }
}

const CORES_POSICAO = ['#3ec6ff', '#7dffb2', '#ffd166', '#ff8fab', '#c4b5fd', '#fb923c', '#67e8f9', '#f9a8d4', '#a3e635', '#fcd34d']

function numeroMedicao(valor: string) {
  const numero = Number(valor.replace(',', '.'))
  return Number.isFinite(numero) ? numero : null
}

function campoPreenchido(valor: string) {
  const texto = valor.trim()
  return texto !== '' && texto !== '-'
}

function GraficoDegradacao({
  nome,
  ano,
  medicoes,
  grandeza,
}: {
  nome: string
  ano: number
  medicoes: AlinhamentoMedicaoRecord[]
  grandeza: Grandeza
}) {
  const doAno = medicoes.filter((item) => item.ano === ano && !item.emManutencao)
  const posicoes = [...new Set(doAno.flatMap((item) => item.posicoes.map((posicao) => posicao.posicao)))].sort(
    (a, b) => a - b,
  )
  const series = posicoes.map((posicao) => ({
    posicao,
    cor: CORES_POSICAO[(posicao - 1) % CORES_POSICAO.length],
    valores: MESES.map((_, index) => {
      const mes = doAno.find((item) => item.mes === index + 1)
      const leitura = mes?.posicoes.find((item) => item.posicao === posicao)
      return leitura ? numeroMedicao(leitura[grandeza]) : null
    }),
  }))
  const numeros = series.flatMap((serie) => serie.valores.filter((valor): valor is number => valor != null))
  if (!numeros.length) {
    return <p className="alinhamento-legenda">Sem medição neste ano. Mês em manutenção não entra no gráfico.</p>
  }

  const width = 760
  const height = 250
  const pad = { left: 46, right: 16, top: 16, bottom: 28 }
  const innerW = width - pad.left - pad.right
  const innerH = height - pad.top - pad.bottom
  let minimo = Math.min(0, ...numeros)
  let maximo = Math.max(0, ...numeros)
  if (minimo === maximo) {
    minimo -= 0.1
    maximo += 0.1
  }
  const folga = (maximo - minimo) * 0.12
  minimo -= folga
  maximo += folga
  const xAt = (index: number) => pad.left + (index / (MESES.length - 1)) * innerW
  const yAt = (valor: number) => pad.top + innerH - ((valor - minimo) / (maximo - minimo)) * innerH
  const marcas = [maximo, (maximo + minimo) / 2, minimo]

  return (
    <>
      <svg className="lab-bi-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Degradação de ${nome}`}>
        {marcas.map((marca) => (
          <g key={marca}>
            <line x1={pad.left} x2={width - pad.right} y1={yAt(marca)} y2={yAt(marca)} stroke="rgba(158,183,203,0.25)" />
            <text x={pad.left - 8} y={yAt(marca) + 4} fill="#9eb7cb" fontSize="11" textAnchor="end">
              {marca.toFixed(2).replace('.', ',')}
            </text>
          </g>
        ))}
        {series.map((serie) => {
          const grupos: Array<Array<{ index: number; valor: number }>> = []
          let grupo: Array<{ index: number; valor: number }> = []
          serie.valores.forEach((valor, index) => {
            if (valor == null) {
              if (grupo.length) grupos.push(grupo)
              grupo = []
            } else {
              grupo.push({ index, valor })
            }
          })
          if (grupo.length) grupos.push(grupo)
          return (
            <g key={serie.posicao}>
              {grupos.map((pontos) =>
                pontos.length > 1 ? (
                  <polyline
                    key={`${serie.posicao}-${pontos[0].index}`}
                    points={pontos.map((ponto) => `${xAt(ponto.index)},${yAt(ponto.valor)}`).join(' ')}
                    fill="none"
                    stroke={serie.cor}
                    strokeWidth="2.2"
                  />
                ) : null,
              )}
              {grupos.flat().map((ponto) => (
                <circle
                  key={`${serie.posicao}-${ponto.index}`}
                  cx={xAt(ponto.index)}
                  cy={yAt(ponto.valor)}
                  r="3.2"
                  fill={serie.cor}
                />
              ))}
            </g>
          )
        })}
        {MESES.map((mes, index) => (
          <text key={mes} x={xAt(index)} y={height - 8} fill="#9eb7cb" fontSize="11" textAnchor="middle">
            {mes.slice(0, 3)}
          </text>
        ))}
      </svg>
      <div className="alinhamento-dash-legenda">
        {series
          .filter((serie) => serie.valores.some((valor) => valor != null))
          .map((serie) => (
            <span key={serie.posicao}>
              <i style={{ background: serie.cor }} />
              Posição {serie.posicao}
            </span>
          ))}
      </div>
    </>
  )
}

function MedicaoResumo({ medicao }: { medicao: AlinhamentoMedicaoRecord | undefined }) {
  if (!medicao) return <span className="alinhamento-vazio">—</span>
  if (medicao.emManutencao) return <>Em manutenção</>
  const primeira = medicao.posicoes.find((item) => item.posicao === 1) ?? medicao.posicoes[0]
  if (!primeira) return <span className="alinhamento-vazio">—</span>
  return (
    <span className="alinhamento-leitura">
      <span>N {formatErro(primeira.nominal)}</span>
      <span>I {formatErro(primeira.indutiva)}</span>
      <span>P {formatErro(primeira.pequena)}</span>
    </span>
  )
}

export function AlinhamentoPadroesPanel({ readOnly = false }: { readOnly?: boolean }) {
  const [tab, setTab] = useState<Tab>('medicoes')
  const [ano, setAno] = useState(() => new Date().getFullYear())
  const [grandeza, setGrandeza] = useState<Grandeza>('nominal')
  const [snapshot, setSnapshot] = useState<AlinhamentoPadroesSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)
  const [mesAberto, setMesAberto] = useState<number | null>(null)
  const [equipamentoAberto, setEquipamentoAberto] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<EquipamentoDraft[]>([])
  const [equipamentoForm, setEquipamentoForm] = useState({ identificacao: '', codigo: '' })
  const [referencia, setReferencia] = useState<ReferenciaDraft>(emptyReferencia)
  const [editandoReferencia, setEditandoReferencia] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    api
      .getAlinhamentoPadroes()
      .then((data) => {
        if (cancelled) return
        setSnapshot(data)
        setReferencia(data.referencia ? { ...emptyReferencia, ...data.referencia } : emptyReferencia)
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setFeedback({
          type: 'error',
          message: error instanceof ApiError ? error.message : 'Não foi possível carregar o alinhamento.',
        })
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const medicoesPorChave = useMemo(() => {
    const map = new Map<string, AlinhamentoMedicaoRecord>()
    for (const medicao of snapshot?.medicoes ?? []) {
      map.set(medicaoKey(medicao.equipamentoId, medicao.ano, medicao.mes), medicao)
    }
    return map
  }, [snapshot])

  const equipamentos = snapshot?.equipamentos ?? []

  function abrirMes(mes: number) {
    setMesAberto(mes)
    setEquipamentoAberto(null)
    setDrafts(
      equipamentos.map((item) =>
        draftFromMedicao(
          medicoesPorChave.get(medicaoKey(item.id, ano, mes)),
          item.id,
          quantidadePosicoes(item.codigo),
        ),
      ),
    )
    setFeedback(null)
  }

  function updateDraft(equipamentoId: string, next: Partial<EquipamentoDraft>) {
    setDrafts((current) =>
      current.map((item) => (item.equipamentoId === equipamentoId ? { ...item, ...next } : item)),
    )
  }

  function updatePosicao(equipamentoId: string, index: number, field: keyof PosicaoDraft, value: string) {
    setDrafts((current) =>
      current.map((item) => {
        if (item.equipamentoId !== equipamentoId) return item
        const posicoes = item.posicoes.map((posicao, posicaoIndex) =>
          posicaoIndex === index ? { ...posicao, [field]: value } : posicao,
        )
        return { ...item, posicoes }
      }),
    )
  }

  async function salvarMedicoes(event: FormEvent) {
    event.preventDefault()
    if (mesAberto == null || !equipamentoAberto) return
    const itens = drafts.map((draft) => {
      const posicoes = draft.posicoes
        .map((posicao, index) => ({ posicao: index + 1, ...posicao }))
        .filter(
          (posicao) =>
            campoPreenchido(posicao.nominal) ||
            campoPreenchido(posicao.indutiva) ||
            campoPreenchido(posicao.pequena),
        )
      return { draft, posicoes }
    })
    const item = itens.find((entry) => entry.draft.equipamentoId === equipamentoAberto)
    if (!item) return
    const equipamento = equipamentos.find((entry) => entry.id === equipamentoAberto)
    const nome = equipamento ? equipamentoLabel(equipamento) : 'o equipamento'
    if (
      item.draft.modo === 'medir' &&
      item.posicoes.some(
        (posicao) =>
          !campoPreenchido(posicao.nominal) ||
          !campoPreenchido(posicao.indutiva) ||
          !campoPreenchido(posicao.pequena),
      )
    ) {
      setFeedback({
        type: 'error',
        message: 'Preencha Nominal, Indutiva e Pequena em cada posição iniciada.',
      })
      return
    }
    if (item.draft.modo === 'medir' && !item.posicoes.length) {
      setFeedback({
        type: 'error',
        message: `Informe ao menos uma posição de ${nome}, ou marque Em manutenção.`,
      })
      return
    }

    setSaving(true)
    setFeedback(null)
    try {
      const data = await api.saveAlinhamentoMedicoes({
        ano,
        mes: mesAberto,
        itens: [
          {
            equipamentoId: item.draft.equipamentoId,
            emManutencao: item.draft.modo === 'manutencao',
            posicoes: item.draft.modo === 'manutencao' ? [] : item.posicoes,
          },
        ],
      })
      setSnapshot(data)
      const salva = data.medicoes.find(
        (medicao) =>
          medicao.equipamentoId === item.draft.equipamentoId && medicao.ano === ano && medicao.mes === mesAberto,
      )
      setDrafts((current) =>
        current.map((draft) =>
          draft.equipamentoId === item.draft.equipamentoId
            ? draftFromMedicao(
                salva,
                draft.equipamentoId,
                quantidadePosicoes(equipamento?.codigo ?? ''),
              )
            : draft,
        ),
      )
      setFeedback({ type: 'success', message: `Medições de ${nome} salvas.` })
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof ApiError ? error.message : 'Não foi possível registrar as medições.',
      })
    } finally {
      setSaving(false)
    }
  }

  async function salvarEquipamento(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    setFeedback(null)
    try {
      const { equipamento } = await api.createAlinhamentoEquipamento(equipamentoForm)
      setSnapshot((current) =>
        current
          ? { ...current, equipamentos: [...current.equipamentos, equipamento] }
          : { referencia: null, equipamentos: [equipamento], medicoes: [] },
      )
      setEquipamentoForm({ identificacao: '', codigo: '' })
      setFeedback({ type: 'success', message: 'Equipamento cadastrado.' })
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof ApiError ? error.message : 'Não foi possível cadastrar o equipamento.',
      })
    } finally {
      setSaving(false)
    }
  }

  async function removerEquipamento(item: AlinhamentoEquipamentoRecord) {
    if (!window.confirm(`Excluir o equipamento ${equipamentoLabel(item)} e as medições dele?`)) return
    setSaving(true)
    setFeedback(null)
    try {
      await api.deleteAlinhamentoEquipamento(item.id)
      setSnapshot((current) =>
        current
          ? {
              ...current,
              equipamentos: current.equipamentos.filter((equipamento) => equipamento.id !== item.id),
              medicoes: current.medicoes.filter((medicao) => medicao.equipamentoId !== item.id),
            }
          : current,
      )
      setFeedback({ type: 'success', message: 'Equipamento excluído.' })
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof ApiError ? error.message : 'Não foi possível excluir o equipamento.',
      })
    } finally {
      setSaving(false)
    }
  }

  function referenciaSalva(): ReferenciaDraft {
    return snapshot?.referencia ? { ...emptyReferencia, ...snapshot.referencia } : emptyReferencia
  }

  function cancelarEdicaoReferencia() {
    setReferencia(referenciaSalva())
    setEditandoReferencia(false)
  }

  async function salvarReferencia(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    setFeedback(null)
    try {
      const { referencia: saved } = await api.saveAlinhamentoReferencia(referencia)
      setSnapshot((current) =>
        current ? { ...current, referencia: saved } : { referencia: saved, equipamentos: [], medicoes: [] },
      )
      setReferencia({ ...emptyReferencia, ...saved })
      setEditandoReferencia(false)
      setFeedback({ type: 'success', message: 'Medidor referência salvo.' })
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof ApiError ? error.message : 'Não foi possível salvar o medidor referência.',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="alinhamento-padroes-panel">
      {mesAberto != null && tab === 'medicoes' && !readOnly ? null : (
      <div className="alinhamento-tabs">
        <div className="alinhamento-tab-group" role="tablist">
          {(
            [
              ['medicoes', 'Medições'],
              ['dash', 'Dash'],
              ['equipamentos', 'Equipamentos'],
              ['referencia', 'Medidor referência'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`alinhamento-chip${tab === id ? ' is-selected' : ''}`}
              onClick={() => {
                if (tab === 'referencia' && id !== 'referencia' && editandoReferencia) {
                  setReferencia(referenciaSalva())
                  setEditandoReferencia(false)
                }
                setTab(id)
                setMesAberto(null)
                setFeedback(null)
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {readOnly ? null : (
          <button
            type="button"
            className="alinhamento-chip alinhamento-chip-action"
            disabled={!equipamentos.length}
            onClick={() => {
              setTab('medicoes')
              setFeedback(null)
              abrirMes(new Date().getMonth() + 1)
            }}
          >
            Registrar medições
          </button>
        )}
      </div>
      )}

      {feedback ? (
        <LoginFeedback
          type={feedback.type}
          message={feedback.message}
          onClose={feedback.type === 'success' ? () => setFeedback(null) : undefined}
        />
      ) : null}

      {loading ? <p>Carregando alinhamento de padrões...</p> : null}

      {!loading && tab === 'medicoes' && mesAberto != null && !readOnly ? (
        <form className="material-form-grid alinhamento-medicao-form" onSubmit={salvarMedicoes}>
          <div className="alinhamento-registro-topo full-width">
            <button type="button" className="alinhamento-chip" onClick={() => setMesAberto(null)}>
              Voltar
            </button>
            <h3>
              Medições de {MESES[mesAberto - 1]} de {ano}
            </h3>
          </div>
          <p className="full-width alinhamento-legenda">Abra o equipamento pela seta. O salvamento grava só ele.</p>
          <div className="alinhamento-escolha full-width">
            {equipamentos.map((item) => {
              const medicao = medicoesPorChave.get(medicaoKey(item.id, ano, mesAberto))
              const situacao = !medicao ? 'A medir' : medicao.emManutencao ? 'Em manutenção' : 'Medido'
              const aberto = equipamentoAberto === item.id
              const draft = drafts.find((entrada) => entrada.equipamentoId === item.id)
              return (
                <article key={item.id} className={`alinhamento-equipamento-item${aberto ? ' is-open' : ''}`}>
                  <button
                    type="button"
                    className={`alinhamento-equipamento-opcao${aberto ? ' is-selected' : ''}`}
                    aria-expanded={aberto}
                    onClick={() => {
                      setEquipamentoAberto(aberto ? null : item.id)
                      setFeedback(null)
                    }}
                  >
                    <svg className="alinhamento-seta" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    <span>{equipamentoLabel(item)}</span>
                    <small>{situacao}</small>
                  </button>
                  {aberto && draft ? (
                    <div className="alinhamento-equipamento-corpo">
                      <div className="alinhamento-tab-group">
                        <button
                          type="button"
                          className={`alinhamento-chip${draft.modo === 'medir' ? ' is-selected' : ''}`}
                          onClick={() => updateDraft(draft.equipamentoId, { modo: 'medir' })}
                        >
                          Medir
                        </button>
                        <button
                          type="button"
                          className={`alinhamento-chip${draft.modo === 'manutencao' ? ' is-selected' : ''}`}
                          onClick={() => updateDraft(draft.equipamentoId, { modo: 'manutencao' })}
                        >
                          Em manutenção
                        </button>
                      </div>
                      {draft.modo === 'medir' ? (
                        <div className="entrada-table-wrap alinhamento-posicoes-wrap">
                          <table className="data-table alinhamento-posicoes-table">
                            <thead>
                              <tr>
                                <th>Posição</th>
                                <th>Nominal</th>
                                <th>Indutiva</th>
                                <th>Pequena</th>
                              </tr>
                            </thead>
                            <tbody>
                              {draft.posicoes.map((posicao, index) => (
                                <tr key={index}>
                                  <td>{index + 1}</td>
                                  {(['nominal', 'indutiva', 'pequena'] as const).map((field) => (
                                    <td key={field}>
                                      <div className="alinhamento-valor">
                                        <button
                                          type="button"
                                          className={`alinhamento-sinal${posicao[field].startsWith('-') ? ' is-negativo' : ''}`}
                                          aria-pressed={posicao[field].startsWith('-')}
                                          aria-label={
                                            posicao[field].startsWith('-')
                                              ? 'Tirar o sinal negativo'
                                              : 'Marcar como negativo'
                                          }
                                          onPointerDown={(event) => event.preventDefault()}
                                          onClick={() =>
                                            updatePosicao(
                                              draft.equipamentoId,
                                              index,
                                              field,
                                              alternarSinal(posicao[field]),
                                            )
                                          }
                                        >
                                          −
                                        </button>
                                        <input
                                          type="text"
                                          inputMode="decimal"
                                          value={posicao[field]}
                                          onChange={(event) =>
                                            updatePosicao(draft.equipamentoId, index, field, event.target.value)
                                          }
                                          onKeyDown={moverCelulaMedicao}
                                        />
                                      </div>
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <p>Este equipamento fica marcado como em manutenção neste mês.</p>
                      )}
                      <div className="agenda-form-actions">
                        <button type="submit" className="alinhamento-chip alinhamento-chip-action" disabled={saving}>
                          {saving ? 'Salvando...' : 'Salvar este equipamento'}
                        </button>
                      </div>
                    </div>
                  ) : null}
                </article>
              )
            })}
          </div>
          <div className="agenda-form-actions full-width">
            <button type="button" className="alinhamento-chip" onClick={() => setMesAberto(null)}>
              Voltar
            </button>
          </div>
        </form>
      ) : null}

      {!loading && tab === 'medicoes' && mesAberto == null ? (
        <>
          <div className="alinhamento-toolbar">
            <label className="alinhamento-ano">
              Ano
              <input
                type="number"
                min={2000}
                max={2100}
                value={ano}
                onChange={(event) => {
                  setAno(Number(event.target.value))
                  setMesAberto(null)
                }}
              />
            </label>
          </div>
          <p className="alinhamento-legenda">
            A grade mostra a posição 1 de cada mês. N é nominal, I é indutiva e P é pequena. Clique no mês
            ou em Registrar medições para abrir a tela de registro.
          </p>

          {!equipamentos.length ? (
            <p>Cadastre os equipamentos antes de registrar as medições do mês.</p>
          ) : (
            <div className="entrada-table-wrap">
              <table className="data-table alinhamento-ano-table">
                <thead>
                  <tr>
                    <th>Equipamento</th>
                    {MESES.map((nome, index) => (
                      <th key={nome}>
                        {readOnly ? (
                          nome.slice(0, 3)
                        ) : (
                          <button type="button" className="link-button" onClick={() => abrirMes(index + 1)}>
                            {nome.slice(0, 3)}
                          </button>
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {equipamentos.map((equipamento) => (
                    <tr key={equipamento.id}>
                      <td>{equipamentoLabel(equipamento)}</td>
                      {MESES.map((nome, index) => {
                        const medicao = medicoesPorChave.get(medicaoKey(equipamento.id, ano, index + 1))
                        return (
                          <td key={nome} className={medicao?.emManutencao ? 'alinhamento-manutencao' : undefined}>
                            <MedicaoResumo medicao={medicao} />
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}

      {!loading && tab === 'dash' ? (
        <>
          <div className="alinhamento-toolbar">
            <label className="alinhamento-ano">
              Ano
              <input
                type="number"
                min={2000}
                max={2100}
                value={ano}
                onChange={(event) => setAno(Number(event.target.value))}
              />
            </label>
            <div className="alinhamento-tab-group">
              {(
                [
                  ['nominal', 'Nominal'],
                  ['indutiva', 'Indutiva'],
                  ['pequena', 'Pequena'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`alinhamento-chip${grandeza === id ? ' is-selected' : ''}`}
                  onClick={() => setGrandeza(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <p className="alinhamento-legenda">
            Cada linha é uma posição do equipamento. O gráfico acompanha o valor mês a mês.
          </p>
          {!equipamentos.length ? (
            <p>Cadastre os equipamentos para ver a degradação.</p>
          ) : (
            <div className="alinhamento-dash">
              {equipamentos.map((equipamento) => (
                <article key={equipamento.id} className="alinhamento-dash-card">
                  <h3>{equipamentoLabel(equipamento)}</h3>
                  <GraficoDegradacao
                    nome={equipamentoLabel(equipamento)}
                    ano={ano}
                    medicoes={(snapshot?.medicoes ?? []).filter((item) => item.equipamentoId === equipamento.id)}
                    grandeza={grandeza}
                  />
                </article>
              ))}
            </div>
          )}
        </>
      ) : null}

      {!loading && tab === 'equipamentos' ? (
        <>
          {readOnly ? null : (
            <form className="material-form-grid" onSubmit={salvarEquipamento}>
              <label>
                Identificação
                <input
                  value={equipamentoForm.identificacao}
                  onChange={(event) =>
                    setEquipamentoForm((current) => ({ ...current, identificacao: event.target.value }))
                  }
                  placeholder="SRS 121.3"
                  required
                />
              </label>
              <label>
                Código
                <input
                  value={equipamentoForm.codigo}
                  onChange={(event) =>
                    setEquipamentoForm((current) => ({ ...current, codigo: event.target.value }))
                  }
                  placeholder="45079"
                  required
                />
              </label>
              <div className="agenda-form-actions">
                <button type="submit" className="alinhamento-chip alinhamento-chip-action" disabled={saving}>
                  {saving ? 'Salvando...' : 'Cadastrar equipamento'}
                </button>
              </div>
            </form>
          )}
          <div className="entrada-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Identificação</th>
                  <th>Código</th>
                  {readOnly ? null : <th />}
                </tr>
              </thead>
              <tbody>
                {equipamentos.length ? (
                  equipamentos.map((item) => (
                    <tr key={item.id}>
                      <td>{item.identificacao}</td>
                      <td>{item.codigo}</td>
                      {readOnly ? null : (
                        <td>
                          <button
                            type="button"
                            className="alinhamento-chip alinhamento-chip-danger"
                            disabled={saving}
                            onClick={() => void removerEquipamento(item)}
                          >
                            Excluir
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={readOnly ? 2 : 3}>Nenhum equipamento cadastrado.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      {!loading && tab === 'referencia' ? (
        editandoReferencia && !readOnly ? (
          <form className="material-form-grid" onSubmit={salvarReferencia}>
            {REFERENCIA_CAMPOS.map(([field, label]) => (
              <label key={field}>
                {label}
                <input
                  value={referencia[field]}
                  onChange={(event) =>
                    setReferencia((current) => ({ ...current, [field]: event.target.value }))
                  }
                  required={field === 'numeroSerie'}
                />
              </label>
            ))}
            <div className="agenda-form-actions">
              <button
                type="button"
                className="alinhamento-chip"
                disabled={saving}
                onClick={cancelarEdicaoReferencia}
              >
                Cancelar
              </button>
              <button type="submit" className="alinhamento-chip alinhamento-chip-action" disabled={saving}>
                {saving ? 'Salvando...' : 'Salvar medidor referência'}
              </button>
            </div>
          </form>
        ) : (
          <>
            <dl className="user-detail-grid alinhamento-referencia-leitura">
              {REFERENCIA_CAMPOS.map(([field, label]) => (
                <div key={field}>
                  <dt>{label}</dt>
                  <dd>{referencia[field].trim() || '—'}</dd>
                </div>
              ))}
            </dl>
            {readOnly ? null : (
              <div className="agenda-form-actions">
                <button
                  type="button"
                  className="alinhamento-chip alinhamento-chip-action"
                  onClick={() => setEditandoReferencia(true)}
                >
                  Editar
                </button>
              </div>
            )}
          </>
        )
      ) : null}
    </div>
  )
}
