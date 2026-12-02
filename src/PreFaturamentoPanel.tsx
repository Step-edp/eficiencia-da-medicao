import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, ApiError, type EscalaFaturamentoMes, type EscalaEmailStatus } from './api'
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

function formatarData(iso: string | null) {
  if (!iso) return '—'
  const [ano, mes, dia] = iso.slice(0, 10).split('-')
  if (!ano || !mes || !dia) return iso
  return `${dia}/${mes}/${ano}`
}

function formatarInstante(iso: string | null) {
  if (!iso) return ''
  const data = new Date(iso)
  if (Number.isNaN(data.getTime())) return ''
  return data.toLocaleString('pt-BR')
}

export function PreFaturamentoPanel() {
  const agora = new Date()
  const [ano, setAno] = useState(agora.getFullYear())
  const [mesSelecionado, setMesSelecionado] = useState(agora.getMonth() + 1)
  const [meses, setMeses] = useState<EscalaFaturamentoMes[]>([])
  const [email, setEmail] = useState<EscalaEmailStatus | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [importando, setImportando] = useState(false)
  const [consultando, setConsultando] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  )

  const carregar = useCallback(async (anoPedido: number) => {
    setCarregando(true)
    try {
      const resposta = await api.listarEscalaFaturamento(anoPedido)
      setMeses(resposta.meses)
      setEmail(resposta.email)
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

  async function consultarEmail() {
    setConsultando(true)
    setFeedback(null)
    try {
      const resposta = await api.consultarEmailEscala()
      setEmail(resposta.status)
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

      <div className="prefaturamento-meses" role="tablist" aria-label="Meses da escala">
        {MESES.map((nome, indice) => {
          const numero = indice + 1
          const tem = meses.some((item) => item.mes === numero)
          return (
            <button
              key={nome}
              type="button"
              role="tab"
              aria-selected={mesSelecionado === numero}
              className={`prefaturamento-mes${mesSelecionado === numero ? ' is-selected' : ''}${tem ? ' has-data' : ''}`}
              onClick={() => setMesSelecionado(numero)}
            >
              {nome.slice(0, 3)}
            </button>
          )
        })}
      </div>

      {carregando ? <p>Carregando a escala...</p> : null}

      {!carregando && !atual ? (
        <p className="prefaturamento-vazio">
          {MESES[mesSelecionado - 1]} de {ano} ainda não tem escala. Ela entra sozinha quando o
          e-mail chegar, ou pelo botão Importar planilha.
        </p>
      ) : null}

      {atual ? (
        <section className="prefaturamento-resumo">
          <h3>
            {MESES[atual.mes - 1]} de {atual.ano}
          </h3>
          <dl>
            <div>
              <dt>Leitura no Hemera</dt>
              <dd>{formatarData(atual.dataLeitura)}</dd>
            </div>
            <div>
              <dt>Faturamento</dt>
              <dd>{formatarData(atual.dataFaturamento)}</dd>
            </div>
            <div>
              <dt>Origem</dt>
              <dd>
                {atual.origem === 'email' ? 'E-mail' : 'Importação manual'}
                {atual.arquivoNome ? ` · ${atual.arquivoNome}` : ''}
              </dd>
            </div>
            <div>
              <dt>Registrada em</dt>
              <dd>
                {formatarInstante(atual.importadoEm)}
                {atual.importadoPor ? ` · ${atual.importadoPor}` : ''}
              </dd>
            </div>
          </dl>
          {atual.observacao ? (
            <p className="prefaturamento-feriados">Feriados: {atual.observacao}</p>
          ) : null}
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

      <p className="prefaturamento-email">
        {email?.configurado
          ? `A caixa ${email.caixa} é consultada automaticamente. ${
              email.ultimaConsulta
                ? `Última consulta: ${formatarInstante(email.ultimaConsulta)}.`
                : 'A primeira consulta começa pouco depois de o servidor subir.'
            }`
          : 'A consulta automática ainda não tem caixa configurada. Enquanto isso, use Importar planilha.'}
      </p>
    </div>
  )
}
