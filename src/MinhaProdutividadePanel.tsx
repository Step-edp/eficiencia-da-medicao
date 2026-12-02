import { useEffect, useMemo, useState } from 'react'
import { api, type AppUser, type EnsaioSessaoRecord, type InspectionAnalysisActivity } from './api'
import { isLabMedicaoOperator } from './profilesAccess'
import { mapRatmLaudoFromApi, type RatmLaudo } from './ratm/laudos'

type MinhaProdutividadePanelProps = {
  userId: string
  userName: string
  laudos: RatmLaudo[]
  team?: boolean
}

type TeamRow = {
  key: string
  name: string
  ratms: number
  analisadores: number
  documentais: number
  aprovacoes: number
}

const MEDIDOR_COLOR = '#3ec6e0'
const ANALISADOR_COLOR = '#7dff3a'
const DOCUMENTAL_COLOR = '#c084fc'
const APROVACAO_COLOR = '#f08a3c'

type DayCounts = {
  medidores: number
  analisadores: number
  documentais: number
  aprovacoes: number
}

const EMPTY_DAY: DayCounts = { medidores: 0, analisadores: 0, documentais: 0, aprovacoes: 0 }

const ACTIVITY_SERIES = [
  { key: 'medidores' as const, label: 'Medidores', color: MEDIDOR_COLOR },
  { key: 'analisadores' as const, label: 'Analisadores', color: ANALISADOR_COLOR },
  { key: 'documentais' as const, label: 'Análise documental', color: DOCUMENTAL_COLOR },
  { key: 'aprovacoes' as const, label: 'Aprovações', color: APROVACAO_COLOR },
]

const LIVRE_COLOR = '#8aa0b4'
const JORNADA_INICIO = 8 * 60
const ALMOCO_INICIO = 12 * 60
const ALMOCO_FIM = 13 * 60
const JORNADA_FIM = 17 * 60

type TempoAtividade = 'medidores' | 'analisadores' | 'documentais' | 'aprovacoes'

const TEMPO_SERIES: Array<{ key: TempoAtividade | 'livre'; label: string; color: string }> = [
  ...ACTIVITY_SERIES,
  { key: 'livre', label: 'Sem registro', color: LIVRE_COLOR },
]

function minutosNaJornada(de: number, ate: number) {
  if (ate <= de) return 0
  const blocos: Array<[number, number]> = [
    [JORNADA_INICIO, ALMOCO_INICIO],
    [ALMOCO_FIM, JORNADA_FIM],
  ]
  return blocos.reduce((total, [inicio, fim]) => {
    const a = Math.max(de, inicio)
    const b = Math.min(ate, fim)
    return total + (b > a ? b - a : 0)
  }, 0)
}

function minutoDoDia(iso: string) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return date.getHours() * 60 + date.getMinutes()
}

function diaUtil(key: string) {
  const [year, month, day] = key.split('-').map(Number)
  const weekday = new Date(year, month - 1, day).getDay()
  return weekday !== 0 && weekday !== 6
}

function formatarDuracao(minutos: number) {
  const horas = Math.floor(minutos / 60)
  const resto = minutos % 60
  if (horas && resto) return `${horas}h ${resto}min`
  if (horas) return `${horas}h`
  return `${resto}min`
}

function percentuais(partes: number[]) {
  const total = partes.reduce((soma, valor) => soma + valor, 0)
  if (!total) return partes.map(() => 0)
  const arredondados = partes.map((valor) => Math.round((valor / total) * 1000) / 10)
  const maior = arredondados.indexOf(Math.max(...arredondados))
  const folga = Math.round((100 - arredondados.reduce((soma, valor) => soma + valor, 0)) * 10) / 10
  arredondados[maior] = Math.round((arredondados[maior] + folga) * 10) / 10
  return arredondados
}

function UsoDoTempo({
  minutos,
}: {
  minutos: Record<TempoAtividade | 'livre', number>
}) {
  const valores = TEMPO_SERIES.map((item) => minutos[item.key])
  const total = valores.reduce((soma, valor) => soma + valor, 0)
  const partes = percentuais(valores)
  return (
    <>
      <div className="tempo-bar" role="img" aria-label="Percentual da jornada por atividade">
        {TEMPO_SERIES.map((item, index) =>
          valores[index] > 0 ? (
            <span
              key={item.key}
              style={{ width: `${partes[index]}%`, background: item.color }}
              title={`${item.label}: ${partes[index]}%`}
            />
          ) : null,
        )}
      </div>
      <ul className="tempo-share">
        {TEMPO_SERIES.map((item, index) => (
          <li key={item.key}>
            <i style={{ background: item.color }} />
            <span>{item.label}</span>
            <strong>{partes[index].toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</strong>
            <em>{formatarDuracao(valores[index])}</em>
          </li>
        ))}
      </ul>
      <p className="lab-bi-note">
        {formatarDuracao(total)} de jornada medida, das 08:00 às 17:00, fora do almoço de 12:00 às
        13:00.
      </p>
    </>
  )
}

function monthKey(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  return `${year}-${month}`
}

function dayKey(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function dayLabel(key: string, fullMonth = false): string {
  const [year, month, day] = key.split('-').map(Number)
  if (!fullMonth) return String(day)
  const date = new Date(year, month - 1, day)
  const longMonth = date.toLocaleDateString('pt-BR', { month: 'long' }).replace('.', '')
  return `${day} de ${longMonth}`
}

function daysOfMonth(key: string): string[] {
  const [year, month] = key.split('-').map(Number)
  const total = new Date(year, month, 0).getDate()
  const monthText = String(month).padStart(2, '0')
  return Array.from({ length: total }, (_, index) => {
    const day = String(index + 1).padStart(2, '0')
    return `${year}-${monthText}-${day}`
  })
}

function monthLabel(key: string): string {
  if (!key) return 'Todos'
  const [year, month] = key.split('-')
  const date = new Date(Number(year), Number(month) - 1, 1)
  return date.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
}

function samePerson(userId: string, userName: string, id?: string | null, name?: string | null) {
  if (id && id === userId) return true
  const expected = userName.trim().toLocaleLowerCase('pt-BR')
  const actual = (name ?? '').trim().toLocaleLowerCase('pt-BR')
  return Boolean(expected && actual && expected === actual)
}

function ProdutividadeChart({
  points,
  showMonthName,
}: {
  points: Array<{ label: string } & DayCounts>
  showMonthName: boolean
}) {
  const width = 760
  const height = 230
  const pad = { left: 28, right: 12, top: 22, bottom: 32 }
  const max = Math.max(
    1,
    ...points.flatMap((point) => ACTIVITY_SERIES.map((item) => point[item.key])),
  )
  const innerW = width - pad.left - pad.right
  const innerH = height - pad.top - pad.bottom
  const slot = innerW / Math.max(points.length, 1)
  const gap = Math.min(10, slot * 0.22)
  const groupWidth = Math.max(slot - gap, 8)
  const barWidth = groupWidth / ACTIVITY_SERIES.length
  const radius = Math.min(8, barWidth / 2)
  const labelStep = showMonthName ? Math.ceil(points.length / 6) : points.length > 16 ? 2 : 1

  return (
    <svg className="lab-bi-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Atividades por dia">
      {points.map((point, index) => {
        const groupX = pad.left + index * slot + gap / 2
        const total = ACTIVITY_SERIES.reduce((sum, item) => sum + point[item.key], 0)
        const tallest = Math.max(...ACTIVITY_SERIES.map((item) => point[item.key]))
        const totalY = pad.top + innerH - (tallest / max) * innerH - 6
        return (
          <g key={`${point.label}-${index}`}>
            {ACTIVITY_SERIES.map((item, seriesIndex) => {
              const value = point[item.key]
              if (!value) return null
              const barH = Math.max((value / max) * innerH, radius * 2)
              const x = groupX + seriesIndex * barWidth
              const y = pad.top + innerH - barH
              return (
                <g key={item.key}>
                  <rect
                    x={x + 1}
                    y={y}
                    width={Math.max(barWidth - 2, 3)}
                    height={barH}
                    rx={radius}
                    fill={item.color}
                  >
                    <title>{`${item.label}: ${value}`}</title>
                  </rect>
                  <text
                    x={x + barWidth / 2}
                    y={y + barH / 2 + 4}
                    className="lab-bi-point lab-bi-on-bar"
                    textAnchor="middle"
                    fill="#f4fbff"
                  >
                    {value}
                  </text>
                </g>
              )
            })}
            {total > 0 ? (
              <text
                x={groupX + groupWidth / 2}
                y={Math.max(12, totalY)}
                className="lab-bi-point lab-bi-on-bar"
                textAnchor="middle"
                fill="#f4fbff"
              >
                {total}
              </text>
            ) : null}
            {index % labelStep === 0 ? (
              <text x={groupX + groupWidth / 2} y={height - 8} className="lab-bi-axis" textAnchor="middle">
                {point.label}
              </text>
            ) : null}
          </g>
        )
      })}
    </svg>
  )
}

function personKey(id?: string | null, name?: string | null) {
  if (id) return `id:${id}`
  const label = (name ?? '').trim().toLocaleLowerCase('pt-BR')
  return label ? `name:${label}` : ''
}

function isLabTeamMember(user: AppUser) {
  return (
    user.role !== 'admin' &&
    user.approvalStatus === 'approved' &&
    isLabMedicaoOperator(user)
  )
}

export function MinhaProdutividadePanel({
  userId,
  userName,
  laudos,
  team = false,
}: MinhaProdutividadePanelProps) {
  const [ensaios, setEnsaios] = useState<EnsaioSessaoRecord[]>([])
  const [analises, setAnalises] = useState<InspectionAnalysisActivity[]>([])
  const [loadedLaudos, setLoadedLaudos] = useState<RatmLaudo[] | null>(null)
  const [labUsers, setLabUsers] = useState<AppUser[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    const tasks: Promise<unknown>[] = [
      api.listEnsaiosRealizados().then(
        (result) => {
          if (!cancelled) setEnsaios(result.ensaios)
        },
        () => {
          if (!cancelled) setEnsaios([])
        },
      ),
      api.listRatmLaudos().then(
        (result) => {
          if (!cancelled) setLoadedLaudos(result.laudos.map(mapRatmLaudoFromApi))
        },
        () => {
          if (!cancelled) setLoadedLaudos([])
        },
      ),
      api.listCompletedInspectionAnalyses().then(
        (result) => {
          if (!cancelled) setAnalises(result.analyses)
        },
        () => {
          if (!cancelled) setAnalises([])
        },
      ),
    ]
    if (team) {
      tasks.push(
        api.listUsers().then(
          (result) => {
            if (!cancelled) setLabUsers(result.users.filter(isLabTeamMember))
          },
          () => {
            if (!cancelled) setLabUsers([])
          },
        ),
      )
    } else {
      setLabUsers([])
    }
    Promise.allSettled(tasks).then(() => {
      if (!cancelled) setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [userId, team])

  const sourceLaudos = loadedLaudos ?? laudos
  const includePerson = (id?: string | null, name?: string | null) =>
    team || samePerson(userId, userName, id, name)

  const myLaudos = useMemo(
    () =>
      sourceLaudos
        .filter((laudo) => !laudo.revokedAt && includePerson(laudo.createdByUserId, laudo.createdByName))
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        ),
    [sourceLaudos, userId, userName, team],
  )

  const myEnsaios = useMemo(
    () => ensaios.filter((ensaio) => includePerson(ensaio.createdByUserId, ensaio.createdByName)),
    [ensaios, userId, userName, team],
  )

  const myAnalises = useMemo(
    () => analises.filter((item) => includePerson(item.completedByUserId, item.completedByName)),
    [analises, userId, userName, team],
  )

  const monthOptions = useMemo(() => {
    const keys = new Set<string>()
    for (const laudo of sourceLaudos) {
      if (laudo.revokedAt) continue
      if (includePerson(laudo.createdByUserId, laudo.createdByName)) {
        const key = monthKey(laudo.createdAt)
        if (key) keys.add(key)
      }
      if (includePerson(laudo.approvedByUserId, laudo.approvedByName) && laudo.approvedAt) {
        const key = monthKey(laudo.approvedAt)
        if (key) keys.add(key)
      }
    }
    for (const ensaio of myEnsaios) {
      const key = monthKey(ensaio.createdAt)
      if (key) keys.add(key)
    }
    for (const analise of myAnalises) {
      const key = monthKey(analise.completedAt)
      if (key) keys.add(key)
    }
    return [...keys].sort((a, b) => b.localeCompare(a))
  }, [sourceLaudos, myEnsaios, myAnalises, userId, userName, team])

  const [selectedMonth, setSelectedMonth] = useState('Todos')
  const [selectedPerson, setSelectedPerson] = useState('Todos')

  const personMatches = (id?: string | null, name?: string | null) =>
    !team || selectedPerson === 'Todos' || personKey(id, name) === selectedPerson

  const filtered = useMemo(() => {
    const byPerson = myLaudos.filter((laudo) =>
      personMatches(laudo.createdByUserId, laudo.createdByName),
    )
    if (selectedMonth === 'Todos') return byPerson
    return byPerson.filter((laudo) => monthKey(laudo.createdAt) === selectedMonth)
  }, [myLaudos, selectedMonth, selectedPerson, team])

  const dailyPoints = useMemo(() => {
    const inPeriod = (iso: string | null | undefined) => {
      if (!iso) return false
      if (selectedMonth === 'Todos') return true
      return monthKey(iso) === selectedMonth
    }
    const days = new Map<string, DayCounts>()
    const bump = (iso: string, field: keyof DayCounts) => {
      const key = dayKey(iso)
      if (!key) return
      const current = days.get(key) ?? { ...EMPTY_DAY }
      current[field] += 1
      days.set(key, current)
    }
    for (const laudo of sourceLaudos) {
      if (laudo.revokedAt) continue
      if (
        includePerson(laudo.createdByUserId, laudo.createdByName) &&
        personMatches(laudo.createdByUserId, laudo.createdByName) &&
        inPeriod(laudo.createdAt)
      ) {
        bump(laudo.createdAt, 'medidores')
      }
      if (
        includePerson(laudo.approvedByUserId, laudo.approvedByName) &&
        personMatches(laudo.approvedByUserId, laudo.approvedByName) &&
        laudo.approvedAt &&
        inPeriod(laudo.approvedAt)
      ) {
        bump(laudo.approvedAt, 'aprovacoes')
      }
    }
    for (const ensaio of myEnsaios) {
      if (
        inPeriod(ensaio.createdAt) &&
        personMatches(ensaio.createdByUserId, ensaio.createdByName)
      ) {
        bump(ensaio.createdAt, 'analisadores')
      }
    }
    for (const analise of myAnalises) {
      if (
        inPeriod(analise.completedAt) &&
        personMatches(analise.completedByUserId, analise.completedByName)
      ) {
        bump(analise.completedAt, 'documentais')
      }
    }
    const months =
      selectedMonth === 'Todos'
        ? [...new Set([...days.keys()].map((key) => key.slice(0, 7)))].sort()
        : [selectedMonth]
    const showMonthName = months.length > 1
    return months.flatMap((month) =>
      daysOfMonth(month).map((key) => {
        const value = days.get(key) ?? EMPTY_DAY
        return {
          label: dayLabel(key, showMonthName),
          ...value,
        }
      }),
    )
  }, [sourceLaudos, myEnsaios, myAnalises, selectedMonth, selectedPerson, userId, userName, team])

  const stats = useMemo(() => {
    const total = filtered.length
    const pendentes = filtered.filter((item) => item.status === 'Pendente').length
    const aprovados = filtered.filter((item) => item.status === 'Aprovado').length
    const reprovados = filtered.filter((item) => item.status === 'Reprovado').length
    return { total, pendentes, aprovados, reprovados }
  }, [filtered])

  const teamRows = useMemo(() => {
    if (!team) return []
    const inPeriod = (iso: string | null | undefined) => {
      if (!iso) return false
      if (selectedMonth === 'Todos') return true
      return monthKey(iso) === selectedMonth
    }
    const rows = new Map<string, TeamRow>()
    const byName = new Map<string, string>()
    for (const user of labUsers) {
      const key = personKey(user.id, user.name)
      if (!key) continue
      rows.set(key, {
        key,
        name: user.name.trim() || user.registration,
        ratms: 0,
        analisadores: 0,
        documentais: 0,
        aprovacoes: 0,
      })
      const label = user.name.trim().toLocaleLowerCase('pt-BR')
      if (label) byName.set(label, key)
    }
    const rowFor = (id?: string | null, name?: string | null) => {
      if (id) {
        const byId = rows.get(`id:${id}`)
        if (byId) return byId
      }
      const label = (name ?? '').trim().toLocaleLowerCase('pt-BR')
      const key = label ? byName.get(label) : undefined
      return key ? rows.get(key) : undefined
    }

    for (const laudo of sourceLaudos) {
      if (laudo.revokedAt) continue
      if (inPeriod(laudo.createdAt)) {
        const row = rowFor(laudo.createdByUserId, laudo.createdByName)
        if (row) row.ratms += 1
      }
      if (laudo.approvedAt && inPeriod(laudo.approvedAt)) {
        const row = rowFor(laudo.approvedByUserId, laudo.approvedByName)
        if (row) row.aprovacoes += 1
      }
    }
    for (const ensaio of ensaios) {
      if (!inPeriod(ensaio.createdAt)) continue
      const row = rowFor(ensaio.createdByUserId, ensaio.createdByName)
      if (row) row.analisadores += 1
    }
    for (const analise of analises) {
      if (!inPeriod(analise.completedAt)) continue
      const row = rowFor(analise.completedByUserId, analise.completedByName)
      if (row) row.documentais += 1
    }

    return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  }, [team, selectedMonth, sourceLaudos, ensaios, analises, labUsers])

  const collaboratorOptions = useMemo(
    () => [...teamRows].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    [teamRows],
  )

  useEffect(() => {
    if (selectedPerson === 'Todos') return
    if (!teamRows.some((row) => row.key === selectedPerson)) setSelectedPerson('Todos')
  }, [teamRows, selectedPerson])

  const visibleTeamRows =
    selectedPerson === 'Todos'
      ? teamRows
      : teamRows.filter((row) => row.key === selectedPerson)

  const usoDoTempo = useMemo(() => {
    const vazio = { medidores: 0, analisadores: 0, documentais: 0, aprovacoes: 0, livre: 0 }
    const pessoas = team
      ? labUsers.filter((user) => selectedPerson === 'Todos' || personKey(user.id, user.name) === selectedPerson)
      : [{ id: userId, name: userName, registration: '' }]
    const combina = (
      pessoa: { id: string; name: string },
      id?: string | null,
      name?: string | null,
    ) => {
      if (id && id === pessoa.id) return true
      if (id && id !== pessoa.id) return false
      const esperado = pessoa.name.trim().toLocaleLowerCase('pt-BR')
      const atual = (name ?? '').trim().toLocaleLowerCase('pt-BR')
      return Boolean(esperado && atual && esperado === atual)
    }
    const porPessoaDia = new Map<string, Map<string, Array<{ minuto: number; tipo: TempoAtividade }>>>()
    const guardar = (
      iso: string | null | undefined,
      tipo: TempoAtividade,
      id?: string | null,
      name?: string | null,
    ) => {
      if (!iso) return
      const dia = dayKey(iso)
      const minuto = minutoDoDia(iso)
      if (!dia || minuto === null || !diaUtil(dia)) return
      if (selectedMonth !== 'Todos' && monthKey(iso) !== selectedMonth) return
      for (const pessoa of pessoas) {
        if (!combina(pessoa, id, name)) continue
        const chave = personKey(pessoa.id, pessoa.name)
        const dias = porPessoaDia.get(chave) ?? new Map()
        const eventos = dias.get(dia) ?? []
        eventos.push({ minuto, tipo })
        dias.set(dia, eventos)
        porPessoaDia.set(chave, dias)
      }
    }
    for (const laudo of sourceLaudos) {
      if (laudo.revokedAt) continue
      guardar(laudo.createdAt, 'medidores', laudo.createdByUserId, laudo.createdByName)
      guardar(laudo.approvedAt, 'aprovacoes', laudo.approvedByUserId, laudo.approvedByName)
    }
    for (const ensaio of ensaios) {
      guardar(ensaio.createdAt, 'analisadores', ensaio.createdByUserId, ensaio.createdByName)
    }
    for (const analise of analises) {
      guardar(analise.completedAt, 'documentais', analise.completedByUserId, analise.completedByName)
    }
    const minutos = { ...vazio }
    for (const dias of porPessoaDia.values()) {
      for (const eventos of dias.values()) {
        const ordem = [...eventos].sort((a, b) => a.minuto - b.minuto)
        let cursor = JORNADA_INICIO
        for (const evento of ordem) {
          minutos[evento.tipo] += minutosNaJornada(cursor, evento.minuto)
          cursor = Math.max(cursor, Math.min(evento.minuto, JORNADA_FIM))
          if (evento.minuto >= ALMOCO_INICIO && cursor < ALMOCO_FIM) cursor = ALMOCO_FIM
          if (evento.minuto >= JORNADA_FIM) cursor = JORNADA_FIM
        }
        minutos.livre += minutosNaJornada(cursor, JORNADA_FIM)
      }
    }
    const total = TEMPO_SERIES.reduce((soma, item) => soma + minutos[item.key], 0)
    return { minutos, total }
  }, [
    team,
    labUsers,
    selectedPerson,
    selectedMonth,
    userId,
    userName,
    sourceLaudos,
    ensaios,
    analises,
  ])

  return (
    <div className="produtividade-panel">
      <p className="produtividade-intro">
        {team ? (
          <>
            Acompanhe os ensaios, RATMs, análises e aprovações da equipe do Laboratório de
            Medição.
          </>
        ) : (
          <>
            Acompanhe os ensaios/RATMs registrados por <strong>{userName}</strong> no
            Laboratório de Medição.
          </>
        )}
      </p>

      <div className="produtividade-filters">
        <label>
          Período
          <select
            value={selectedMonth}
            onChange={(event) => setSelectedMonth(event.target.value)}
          >
            <option value="Todos">Todos</option>
            {monthOptions.map((key) => (
              <option key={key} value={key}>
                {monthLabel(key)}
              </option>
            ))}
          </select>
        </label>
        {team ? (
          <label>
            Colaborador
            <select
              value={selectedPerson}
              onChange={(event) => setSelectedPerson(event.target.value)}
            >
              <option value="Todos">Todos</option>
              {collaboratorOptions.map((row) => (
                <option key={row.key} value={row.key}>
                  {row.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      <div className="produtividade-stats" aria-label="Indicadores de produtividade">
        <article className="produtividade-stat">
          <span className="produtividade-stat-label">RATMs</span>
          <strong className="produtividade-stat-value">{loading ? '…' : stats.total}</strong>
        </article>
        <article className="produtividade-stat">
          <span className="produtividade-stat-label">Pendentes</span>
          <strong className="produtividade-stat-value">{loading ? '…' : stats.pendentes}</strong>
        </article>
        <article className="produtividade-stat">
          <span className="produtividade-stat-label">Aprovados</span>
          <strong className="produtividade-stat-value">{loading ? '…' : stats.aprovados}</strong>
        </article>
        <article className="produtividade-stat">
          <span className="produtividade-stat-label">Reprovados</span>
          <strong className="produtividade-stat-value">{loading ? '…' : stats.reprovados}</strong>
        </article>
      </div>

      <section className="lab-bi-card produtividade-chart">
        <h4>Atividades por dia</h4>
        {selectedMonth !== 'Todos' ? (
          <p className="lab-bi-note">{monthLabel(selectedMonth)}</p>
        ) : monthOptions.length === 1 ? (
          <p className="lab-bi-note">{monthLabel(monthOptions[0])}</p>
        ) : null}
        <div className="lab-bi-legend">
          {ACTIVITY_SERIES.map((item) => (
            <span key={item.key}>
              <i style={{ background: item.color }} /> {item.label}
            </span>
          ))}
        </div>
        {loading ? (
          <p className="lab-bi-empty">Carregando...</p>
        ) : dailyPoints.length ? (
          <ProdutividadeChart
            points={dailyPoints}
            showMonthName={selectedMonth === 'Todos' && monthOptions.length > 1}
          />
        ) : (
          <p className="lab-bi-empty">Nenhuma atividade no período selecionado.</p>
        )}
      </section>

      <section className="lab-bi-card produtividade-chart">
        <h4>Uso do tempo</h4>
        <p className="lab-bi-note">
          Jornada de 08:00 às 17:00, com pausa de almoço das 12:00 às 13:00. O tempo desde o
          registro anterior conta para a atividade que acaba de ser concluída.
        </p>
        {loading ? (
          <p className="lab-bi-empty">Carregando...</p>
        ) : usoDoTempo.total > 0 ? (
          <UsoDoTempo minutos={usoDoTempo.minutos} />
        ) : (
          <p className="lab-bi-empty">Nenhum dia útil com atividade no período selecionado.</p>
        )}
      </section>

      {team ? (
        <section className="lab-bi-card produtividade-chart">
          <h4>Por pessoa</h4>
          {loading ? (
            <p className="lab-bi-empty">Carregando...</p>
          ) : visibleTeamRows.length ? (
            <div className="entrada-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Pessoa</th>
                    <th>RATMs</th>
                    <th>Analisadores</th>
                    <th>Análise documental</th>
                    <th>Aprovações</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleTeamRows.map((row) => (
                    <tr key={row.key}>
                      <td>{row.name}</td>
                      <td>{row.ratms}</td>
                      <td>{row.analisadores}</td>
                      <td>{row.documentais}</td>
                      <td>{row.aprovacoes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="lab-bi-empty">Nenhum usuário com perfil de Laboratório de Medição.</p>
          )}
        </section>
      ) : null}

      <div className="entrada-table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>RATM</th>
              <th>Medidor</th>
              <th>Cliente</th>
              {team ? <th>Registrado por</th> : null}
              <th>Status</th>
              <th>Data</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={team ? 6 : 5}>Carregando...</td>
              </tr>
            ) : filtered.length ? (
              filtered.slice(0, 100).map((laudo) => (
                <tr key={laudo.id}>
                  <td>{laudo.ratmNumber}</td>
                  <td>{laudo.meter}</td>
                  <td>{laudo.client || '—'}</td>
                  {team ? (
                    <td>{laudo.createdByName || laudo.createdByRegistration || '—'}</td>
                  ) : null}
                  <td>{laudo.status}</td>
                  <td>{new Date(laudo.createdAt).toLocaleString('pt-BR')}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={team ? 6 : 5}>Nenhum RATM encontrado para o período selecionado.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
