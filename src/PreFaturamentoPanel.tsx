import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, ApiError, type EscalaFaturamentoMes } from './api'
import {
  formatarDataHemera,
  intervaloIntegralizacaoHemera,
  limparPlanilhaHemera,
} from './hemeraIntegralizacao'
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

function HemeraIntegralizacao({
  ano,
  mes,
  limpando,
  onArquivo,
}: {
  ano: number
  mes: number
  limpando: boolean
  onArquivo: (arquivo: File) => void
}) {
  const intervalo = intervaloIntegralizacaoHemera(ano, mes)
  return (
    <div className="prefaturamento-hemera">
      <p>
        No Hemera, em Integração &gt; Resumo por status de Registro, pesquise de{' '}
        <strong>{formatarDataHemera(intervalo.inicio)}</strong> a{' '}
        <strong>{formatarDataHemera(intervalo.fim)}</strong>. Exporte pelo número do Totalizador,
        feche as abas do dia 29 e do lote 41, e envie o arquivo aqui.
      </p>
      <label className="secondary-button prefaturamento-importar">
        {limpando ? 'Limpando...' : 'Limpar planilha do Hemera'}
        <input
          type="file"
          accept=".xlsx,.xlsm,.xls"
          disabled={limpando}
          onChange={(event) => {
            const arquivo = event.target.files?.[0]
            event.target.value = ''
            if (arquivo) onArquivo(arquivo)
          }}
        />
      </label>
    </div>
  )
}

export function PreFaturamentoPanel() {
  const agora = new Date()
  const [ano, setAno] = useState(agora.getFullYear())
  const [mesSelecionado, setMesSelecionado] = useState(agora.getMonth() + 1)
  const [meses, setMeses] = useState<EscalaFaturamentoMes[]>([])
  const [carregando, setCarregando] = useState(true)
  const [importando, setImportando] = useState(false)
  const [consultando, setConsultando] = useState(false)
  const [limpando, setLimpando] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  )

  const carregar = useCallback(async (anoPedido: number) => {
    setCarregando(true)
    try {
      const resposta = await api.listarEscalaFaturamento(anoPedido)
      setMeses(resposta.meses)
    } catch (erro) {
      setFeedback({
        type: 'error',
        message: erro instanceof ApiError ? erro.message : 'Não foi possível carregar a escala.',
      })
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => {
    void carregar(ano)
  }, [ano, carregar])

  useEffect(() => {
    if (carregando || meses.length === 0) return
    if (meses.some((item) => item.mes === mesSelecionado)) return
    const mesAtual = new Date().getMonth() + 1
    const preferido = meses.find((item) => item.mes === mesAtual) ?? meses[meses.length - 1]
    setMesSelecionado(preferido.mes)
  }, [carregando, meses, mesSelecionado])

  const atual = useMemo(
    () => meses.find((item) => item.mes === mesSelecionado) ?? null,
    [meses, mesSelecionado],
  )
  const grupos = useMemo(() => {
    if (!atual?.colunas.includes('Grupo')) return []
    return [...new Set(atual.linhas.map((linha) => linha.Grupo).filter(Boolean))]
  }, [atual])
  const [grupoSelecionado, setGrupoSelecionado] = useState('')
  const grupoAtivo = grupos.includes(grupoSelecionado) ? grupoSelecionado : (grupos[0] ?? '')

  const linhasVisiveis = useMemo(() => {
    if (!atual) return []
    if (!grupos.length || !grupoAtivo) return atual.linhas
    return atual.linhas.filter((linha) => linha.Grupo === grupoAtivo)
  }, [atual, grupoAtivo, grupos.length])
  const colunasVisiveis = useMemo(() => {
    if (!atual) return []
    return atual.colunas.filter((coluna) => {
      if (coluna === 'Grupo') return false
      return linhasVisiveis.some((linha) => (linha[coluna] || '').trim() !== '')
    })
  }, [atual, linhasVisiveis])

  async function importarArquivo(arquivo: File) {
    setImportando(true)
    setFeedback(null)
    try {
      const fileBase64 = await new Promise<string>((resolve, reject) => {
        const leitor = new FileReader()
        leitor.onload = () => {
          const resultado = String(leitor.result ?? '')
          resolve(resultado.slice(resultado.indexOf(',') + 1))
        }
        leitor.onerror = () => reject(new Error('Não foi possível ler o arquivo.'))
        leitor.readAsDataURL(arquivo)
      })
      const resposta = await api.importarEscalaFaturamento({
        fileName: arquivo.name,
        fileBase64,
      })
      const anoImportado = resposta.anos[0]
      if (anoImportado && anoImportado !== ano) setAno(anoImportado)
      else await carregar(ano)
      setFeedback({
        type: 'success',
        message: `Escala importada. ${resposta.meses} mês${resposta.meses === 1 ? '' : 'es'} na plataforma.`,
      })
    } catch (erro) {
      setFeedback({
        type: 'error',
        message: erro instanceof ApiError ? erro.message : 'Não foi possível importar a planilha.',
      })
    } finally {
      setImportando(false)
    }
  }

  async function limparHemera(arquivo: File) {
    setLimpando(true)
    setFeedback(null)
    try {
      const buffer = await arquivo.arrayBuffer()
      const blob = await limparPlanilhaHemera(buffer)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      const competencia = atual
        ? `${atual.ano}-${String(atual.mes).padStart(2, '0')}`
        : 'hemera'
      link.href = url
      link.download = `integralizacao-hemera-${competencia}.xlsx`
      link.rel = 'noopener'
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1500)
      setFeedback({
        type: 'success',
        message: 'Planilha do Hemera pronta, sem a primeira linha e sem as abas do dia 29 e do lote 41.',
      })
    } catch (erro) {
      setFeedback({
        type: 'error',
        message: erro instanceof Error ? erro.message : 'Não foi possível limpar a planilha do Hemera.',
      })
    } finally {
      setLimpando(false)
    }
  }

  async function consultarEmail() {
    setConsultando(true)
    setFeedback(null)
    try {
      const resposta = await api.consultarEmailEscala()
      await carregar(ano)
      setFeedback({
        type: resposta.status.ultimoErro ? 'error' : 'success',
        message: resposta.status.ultimaMensagem || 'Consulta do e-mail concluída.',
      })
    } catch (erro) {
      setFeedback({
        type: 'error',
        message: erro instanceof ApiError ? erro.message : 'Não foi possível consultar o e-mail.',
      })
    } finally {
      setConsultando(false)
    }
  }

  return (
    <div className="prefaturamento">
      <p>
        Um dia antes do fechamento, a escala mostra em que dia o Hemera captura as leituras dos
        clientes cativos. O faturamento desses clientes é no dia 1. A plataforma consulta o e-mail
        todo mês e entra a mensagem cujo título é <strong>Escala de Faturamento</strong>.
      </p>

      {feedback ? (
        <LoginFeedback
          type={feedback.type}
          message={feedback.message}
          onClose={() => setFeedback(null)}
        />
      ) : null}

      <div className="prefaturamento-acoes">
        <label className="prefaturamento-ano">
          Ano
          <input
            type="number"
            min={2020}
            max={2100}
            value={ano}
            onChange={(event) => setAno(Number(event.target.value) || agora.getFullYear())}
          />
        </label>
        <label className="primary-button prefaturamento-importar">
          {importando ? 'Importando...' : 'Importar planilha'}
          <input
            type="file"
            accept=".xlsx,.xlsm,.xls,.csv"
            disabled={importando}
            onChange={(event) => {
              const arquivo = event.target.files?.[0]
              event.target.value = ''
              if (arquivo) void importarArquivo(arquivo)
            }}
          />
        </label>
        <button
          className="secondary-button"
          type="button"
          disabled={consultando}
          onClick={() => void consultarEmail()}
        >
          {consultando ? 'Consultando e-mail...' : 'Consultar e-mail agora'}
        </button>
      </div>

      {meses.length > 0 ? (
        <div className="prefaturamento-meses" role="tablist" aria-label="Meses da escala">
          {meses
            .slice()
            .sort((a, b) => a.mes - b.mes)
            .map((item) => (
              <button
                key={item.mes}
                type="button"
                role="tab"
                aria-selected={mesSelecionado === item.mes}
                className={`prefaturamento-mes${mesSelecionado === item.mes ? ' is-selected' : ''} has-data`}
                onClick={() => setMesSelecionado(item.mes)}
              >
                {MESES[item.mes - 1].slice(0, 3)}
              </button>
            ))}
        </div>
      ) : null}

      {carregando ? <p>Carregando a escala...</p> : null}

      {!carregando && meses.length === 0 ? (
        <p className="prefaturamento-vazio">
          {ano} ainda não tem escala. Ela entra sozinha quando o e-mail chegar, ou pelo botão
          Importar planilha.
        </p>
      ) : null}

      {atual ? (
        <section className="prefaturamento-resumo">
          <h3>
            {MESES[atual.mes - 1]} de {atual.ano}
          </h3>
          <HemeraIntegralizacao
            ano={atual.ano}
            mes={atual.mes}
            limpando={limpando}
            onArquivo={(arquivo) => void limparHemera(arquivo)}
          />
          {grupos.length > 1 ? (
            <div className="prefaturamento-grupos" role="tablist" aria-label="Grupos da escala">
              {grupos.map((grupo) => (
                <button
                  key={grupo}
                  type="button"
                  role="tab"
                  aria-selected={grupoAtivo === grupo}
                  className={`prefaturamento-mes${grupoAtivo === grupo ? ' is-selected' : ''}`}
                  onClick={() => setGrupoSelecionado(grupo)}
                >
                  {grupo}
                </button>
              ))}
            </div>
          ) : null}
          {linhasVisiveis.length > 0 ? (
            <div className="prefaturamento-tabela-wrap">
              <table className="prefaturamento-tabela">
                <thead>
                  <tr>
                    {colunasVisiveis.map((coluna) => (
                      <th key={coluna}>{coluna}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {linhasVisiveis.map((linha, indice) => (
                    <tr key={`${atual.ano}-${atual.mes}-${grupoAtivo}-${indice}`}>
                      {colunasVisiveis.map((coluna) => (
                        <td key={coluna}>{linha[coluna] || '—'}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  )
}
