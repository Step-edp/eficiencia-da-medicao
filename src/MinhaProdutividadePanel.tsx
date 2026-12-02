import { useEffect, useMemo, useState } from 'react'
import { api, type EnsaioSessaoRecord, type InspectionAnalysisActivity } from './api'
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

function personLabel(name?: string | null) {
  const text = (name ?? '').trim()
  return text || 'Sem identificação'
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
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    Promise.allSettled([
      api.listEnsaiosRealizados(),
      api.listRatmLaudos(),
      api.listCompletedInspectionAnalyses(),
    ]).then(([ensaiosResult, laudosResult, analisesResult]) => {
      if (cancelled) return
      setEnsaios(ensaiosResult.status === 'fulfilled' ? ensaiosResult.value.ensaios : [])
      setLoadedLaudos(
        laudosResult.status === 'fulfilled'
          ? laudosResult.value.laudos.map(mapRatmLaudoFromApi)
          : [],
      )
      setAnalises(analisesResult.status === 'fulfilled' ? analisesResult.value.analyses : [])
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [userId])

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
      if (includePerson(laudo.approvedByUserId, null) && laudo.approvedAt) {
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
        includePerson(laudo.approvedByUserId, null) &&
        personMatches(laudo.approvedByUserId, null) &&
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
    const names = new Map<string, string>()
    const remember = (id?: string | null, name?: string | null) => {
      const key = personKey(id, name)
      if (!key) return ''
      const label = personLabel(name)
      const current = names.get(key)
      if (!current || current === 'Sem identificação') names.set(key, label)
      return key
    }
    for (const laudo of sourceLaudos) {
      remember(laudo.createdByUserId, laudo.createdByName)
      remember(laudo.approvedByUserId, null)
    }
    for (const ensaio of ensaios) remember(ensaio.createdByUserId, ensaio.createdByName)
    for (const analise of analises) remember(analise.completedByUserId, analise.completedByName)

    const rows = new Map<string, TeamRow>()
    const rowFor = (key: string) => {
      const current = rows.get(key)
      if (current) return current
      const created: TeamRow = {
        key,
        name: names.get(key) || 'Sem identificação',
        ratms: 0,
        analisadores: 0,
        documentais: 0,
        aprovacoes: 0,
      }
      rows.set(key, created)
      return created
    }

    for (const laudo of sourceLaudos) {
      if (laudo.revokedAt) continue
      if (inPeriod(laudo.createdAt)) {
        const key = personKey(laudo.createdByUserId, laudo.createdByName)
        if (key) rowFor(key).ratms += 1
      }
      if (laudo.approvedAt && inPeriod(laudo.approvedAt)) {
        const key = personKey(laudo.approvedByUserId, null)
        if (key) rowFor(key).aprovacoes += 1
      }
    }
    for (const ensaio of ensaios) {
      if (!inPeriod(ensaio.createdAt)) continue
      const key = personKey(ensaio.createdByUserId, ensaio.createdByName)
      if (key) rowFor(key).analisadores += 1
    }
    for (const analise of analises) {
      if (!inPeriod(analise.completedAt)) continue
      const key = personKey(analise.completedByUserId, analise.completedByName)
      if (key) rowFor(key).documentais += 1
    }

    return [...rows.values()]
      .filter((row) => row.ratms + row.analisadores + row.documentais + row.aprovacoes > 0)
      .sort((a, b) => {
        const totalA = a.ratms + a.analisadores + a.documentais + a.aprovacoes
        const totalB = b.ratms + b.analisadores + b.documentais + b.aprovacoes
        return totalB - totalA || a.name.localeCompare(b.name, 'pt-BR')
      })
  }, [team, selectedMonth, sourceLaudos, ensaios, analises])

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
            <p className="lab-bi-empty">Nenhuma atividade da equipe no período selecionado.</p>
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
