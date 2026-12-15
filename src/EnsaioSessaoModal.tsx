import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { api, ApiError, type EnsaioSessaoMedicaoRecord } from './api'

type EnsaioSessaoModalProps = {
  ensaioId: string | null
  numeroSerie: string | null
  onClose: () => void
  onSaved?: () => void
}

function formatFase(value: string) {
  const number = Number(value)
  if (!Number.isFinite(number)) return value
  return number.toFixed(2).replace('.', ',')
}

const LIMITE_ERRO = 0.01

const FASES_EQUIPAMENTO = [
  { label: 'Equip. A', padrao: 'padraoFaseA', equipamento: 'equipamentoFaseA' },
  { label: 'Equip. B', padrao: 'padraoFaseB', equipamento: 'equipamentoFaseB' },
  { label: 'Equip. C', padrao: 'padraoFaseC', equipamento: 'equipamentoFaseC' },
] as const

function leituraForaDoLimite(padrao: string, equipamento: string) {
  const padraoNumero = Number(padrao)
  const equipamentoNumero = Number(equipamento)
  if (!Number.isFinite(padraoNumero) || padraoNumero === 0 || !Number.isFinite(equipamentoNumero)) {
    return false
  }
  return Math.abs((equipamentoNumero - padraoNumero) / padraoNumero) > LIMITE_ERRO
}

const CAMPOS_EDITAVEIS = [
  'padraoFaseA',
  'padraoFaseB',
  'padraoFaseC',
  'equipamentoFaseA',
  'equipamentoFaseB',
  'equipamentoFaseC',
] as const

type CampoEditavel = (typeof CAMPOS_EDITAVEIS)[number]

function valorEditavel(valor: string) {
  return formatFase(valor)
}

export function EnsaioSessaoModal({ ensaioId, numeroSerie, onClose, onSaved }: EnsaioSessaoModalProps) {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [medicoes, setMedicoes] = useState<EnsaioSessaoMedicaoRecord[]>([])
  const [rascunho, setRascunho] = useState<Record<number, Record<CampoEditavel, string>>>({})

  useEffect(() => {
    if (!ensaioId) return
    setLoading(true)
    setError(null)
    setEditing(false)
    setMedicoes([])

    api
      .getEnsaioSessaoMedicoes(ensaioId)
      .then(({ medicoes: rows }) =>
        setMedicoes(
          numeroSerie ? rows.filter((row) => row.numeroSerie === numeroSerie) : rows,
        ),
      )
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : 'Não foi possível carregar o ensaio.')
      })
      .finally(() => setLoading(false))
  }, [ensaioId, numeroSerie])

  useEffect(() => {
    if (!ensaioId) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [ensaioId, onClose])

  const medicoesFora = useMemo(
    () =>
      medicoes.flatMap((row) =>
        FASES_EQUIPAMENTO.filter((fase) => leituraForaDoLimite(row[fase.padrao], row[fase.equipamento])).map(
          (fase) => ({
            texto: `${row.voltage}, teste ${row.testeNumero}, ${fase.label}`,
          }),
        ),
      ),
    [medicoes],
  )

  const iniciarEdicao = () => {
    const proximo: Record<number, Record<CampoEditavel, string>> = {}
    for (const row of medicoes) {
      proximo[row.id] = {
        padraoFaseA: valorEditavel(row.padraoFaseA),
        padraoFaseB: valorEditavel(row.padraoFaseB),
        padraoFaseC: valorEditavel(row.padraoFaseC),
        equipamentoFaseA: valorEditavel(row.equipamentoFaseA),
        equipamentoFaseB: valorEditavel(row.equipamentoFaseB),
        equipamentoFaseC: valorEditavel(row.equipamentoFaseC),
      }
    }
    setRascunho(proximo)
    setError(null)
    setEditing(true)
  }

  const salvarEdicao = async () => {
    if (!ensaioId) return
    setSaving(true)
    setError(null)
    try {
      const { medicoes: rows } = await api.updateEnsaioSessaoMedicoes(
        ensaioId,
        medicoes.map((row) => ({
          id: row.id,
          ...rascunho[row.id],
        })),
      )
      setMedicoes(numeroSerie ? rows.filter((row) => row.numeroSerie === numeroSerie) : rows)
      setEditing(false)
      onSaved?.()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar as medições.')
    } finally {
      setSaving(false)
    }
  }

  if (!ensaioId) return null

  return createPortal(
    <div className="ensaios-block-modal-overlay" role="presentation" onClick={onClose}>
      <div
        className="ensaios-block-modal analisador-laudo-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ensaio-sessao-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
        {medicoes.length ? (
          <button
            type="button"
            className="icon-button ensaio-medicao-editar"
            onClick={() => (editing ? void salvarEdicao() : iniciarEdicao())}
            disabled={loading || saving}
            aria-label={editing ? 'Salvar medições' : 'Editar medições'}
            title={editing ? 'Salvar medições' : 'Editar medições'}
          >
            {editing ? (
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path
                  d="M5 12.5l4.5 4.5L19 7"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path
                  d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
                <path d="M13.5 6.5l3 3" fill="none" stroke="currentColor" strokeWidth="2" />
              </svg>
            )}
          </button>
        ) : null}
        <button
          type="button"
          className="icon-button schedule-slot-modal-close"
          onClick={onClose}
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

        <h3 id="ensaio-sessao-modal-title">
          Medições do ensaio{numeroSerie ? ` · ${numeroSerie}` : ''}
        </h3>

        {loading ? (
          <p className="entrada-panel-empty">Carregando medições...</p>
        ) : !medicoes.length ? (
          error ? (
            <div className="login-feedback error" role="alert">
              {error}
            </div>
          ) : (
            <p className="entrada-panel-empty">Nenhuma medição encontrada.</p>
          )
        ) : (
          <>
            {error ? (
              <div className="login-feedback error" role="alert">
                {error}
              </div>
            ) : null}
            {medicoesFora.length && !editing ? (
              <p className="ensaio-medicao-fora-nota" role="status">
                Fora do limite de ±1% em relação ao padrão:{' '}
                {medicoesFora.map((item) => item.texto).join('; ')}.
              </p>
            ) : null}
            <div className="entrada-table-wrap">
            <table className="data-table ensaio-medicao-table">
              <thead>
                <tr>
                  {numeroSerie ? null : <th>Número de série</th>}
                  <th>Tensão</th>
                  <th>Teste</th>
                  <th>Padrão A</th>
                  <th>Padrão B</th>
                  <th>Padrão C</th>
                  <th>Equip. A</th>
                  <th>Equip. B</th>
                  <th>Equip. C</th>
                </tr>
              </thead>
              <tbody>
                {medicoes.map((row, index) => {
                  const anterior = medicoes[index - 1]
                  const divisoria = Boolean(anterior && anterior.voltage !== row.voltage)
                  const campos: CampoEditavel[] = [
                    'padraoFaseA',
                    'padraoFaseB',
                    'padraoFaseC',
                    'equipamentoFaseA',
                    'equipamentoFaseB',
                    'equipamentoFaseC',
                  ]
                  return (
                    <tr key={row.id} className={divisoria ? 'ensaio-medicao-divisoria' : undefined}>
                      {numeroSerie ? null : <td>{row.numeroSerie}</td>}
                      <td>{row.voltage}</td>
                      <td>{row.testeNumero}</td>
                      {campos.map((campo) => {
                        const fase = FASES_EQUIPAMENTO.find(
                          (item) => item.padrao === campo || item.equipamento === campo,
                        )
                        const padrao = fase
                          ? editing
                            ? (rascunho[row.id]?.[fase.padrao] ?? row[fase.padrao]).replace(',', '.')
                            : row[fase.padrao]
                          : ''
                        const equipamento = fase
                          ? editing
                            ? (rascunho[row.id]?.[fase.equipamento] ?? row[fase.equipamento]).replace(',', '.')
                            : row[fase.equipamento]
                          : ''
                        const fora = fase ? leituraForaDoLimite(padrao, equipamento) : false
                        const ehEquipamento = fase?.equipamento === campo
                        return (
                          <td
                            key={campo}
                            className={ehEquipamento && fora ? 'ensaio-medicao-fora' : undefined}
                            title={ehEquipamento && fora ? 'Fora do limite de ±1% em relação ao padrão desta fase' : undefined}
                          >
                            {editing ? (
                              <input
                                className="ensaio-medicao-input"
                                value={rascunho[row.id]?.[campo] ?? ''}
                                inputMode="decimal"
                                aria-label={`${row.voltage} teste ${row.testeNumero} ${campo}`}
                                disabled={saving}
                                onChange={(event) =>
                                  setRascunho((atual) => ({
                                    ...atual,
                                    [row.id]: { ...atual[row.id], [campo]: event.target.value },
                                  }))
                                }
                              />
                            ) : (
                              formatFase(row[campo])
                            )}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          </>
        )}

        <div className="ensaios-block-modal-actions">
          <button type="button" className="primary-button" onClick={onClose}>
            Fechar
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
