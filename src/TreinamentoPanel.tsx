import { FormEvent, useCallback, useEffect, useId, useMemo, useState } from 'react'
import { api, ApiError, type TreinamentoRecord } from './api'
import { LoginFeedback } from './LoginFeedback'
import { readAttachmentAsDataUrl } from './readAttachmentAsDataUrl'
import { readImageAsDataUrl } from './readImageAsDataUrl'
import { TreinamentoAplicar } from './TreinamentoAplicar'

type ArquivoSelecionado = {
  name: string
  dataUrl: string
}

const MAX_ARQUIVOS = 6
const MAX_BYTES = 40_000_000

function pessoa(nome?: string, matricula?: string) {
  if (!nome && !matricula) return ''
  return `${nome || '—'}${matricula ? ` (${matricula})` : ''}`
}

function normalizar(texto: string) {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

export function TreinamentoPanel() {
  const [treinamentos, setTreinamentos] = useState<TreinamentoRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [formAberto, setFormAberto] = useState(false)
  const [criando, setCriando] = useState(false)
  const [baixandoId, setBaixandoId] = useState<number | null>(null)
  const [nome, setNome] = useState('')
  const [descricao, setDescricao] = useState('')
  const [publico, setPublico] = useState('')
  const [capa, setCapa] = useState('')
  const [arquivos, setArquivos] = useState<ArquivoSelecionado[]>([])
  const [pesquisa, setPesquisa] = useState('')
  const [aberto, setAberto] = useState<{ treinamento: TreinamentoRecord; aplicar: boolean } | null>(
    null,
  )
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  )
  const inputId = useId()

  const carregar = useCallback(async () => {
    setLoading(true)
    try {
      const resposta = await api.listTreinamentos()
      setTreinamentos(resposta.treinamentos)
    } catch (erro) {
      setTreinamentos([])
      setFeedback({
        type: 'error',
        message: erro instanceof ApiError ? erro.message : 'Não foi possível carregar os treinamentos.',
      })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void carregar()
  }, [carregar])

  const termo = normalizar(pesquisa.trim())
  const filtrados = useMemo(() => {
    if (!termo) return treinamentos
    return treinamentos.filter((item) => {
      const texto = normalizar(
        [item.name, item.description, item.audience, ...item.arquivos.map((arquivo) => arquivo.name)].join(' '),
      )
      return texto.includes(termo)
    })
  }, [termo, treinamentos])

  const limparFormulario = () => {
    setNome('')
    setDescricao('')
    setPublico('')
    setCapa('')
    setArquivos([])
  }

  const escolherCapa = async (arquivo: File) => {
    setFeedback(null)
    try {
      const dataUrl = await readImageAsDataUrl(arquivo, {
        maxBytes: 12_000_000,
        maxDimension: 1600,
        quality: 0.82,
      })
      setCapa(dataUrl)
    } catch (erro) {
      setFeedback({
        type: 'error',
        message: erro instanceof Error ? erro.message : 'Não foi possível ler a foto de capa.',
      })
    }
  }

  const adicionarArquivos = async (lista: FileList) => {
    setFeedback(null)
    const escolhidos = [...lista]
    if (arquivos.length + escolhidos.length > MAX_ARQUIVOS) {
      setFeedback({
        type: 'error',
        message: `Envie no máximo ${MAX_ARQUIVOS} arquivos por treinamento.`,
      })
      return
    }
    try {
      const lidos: ArquivoSelecionado[] = []
      for (const arquivo of escolhidos) {
        const dataUrl = await readAttachmentAsDataUrl(arquivo, {
          maxBytes: MAX_BYTES,
          allowOfficeDocuments: true,
        })
        lidos.push({ name: arquivo.name, dataUrl })
      }
      setArquivos((atual) => [...atual, ...lidos])
    } catch (erro) {
      setFeedback({
        type: 'error',
        message: erro instanceof Error ? erro.message : 'Não foi possível ler o arquivo.',
      })
    }
  }

  const criar = async (event: FormEvent) => {
    event.preventDefault()
    if (!nome.trim()) {
      setFeedback({ type: 'error', message: 'Informe o nome do treinamento.' })
      return
    }
    if (!descricao.trim()) {
      setFeedback({ type: 'error', message: 'Informe a descrição do treinamento.' })
      return
    }
    if (!publico.trim()) {
      setFeedback({ type: 'error', message: 'Informe o público do treinamento.' })
      return
    }
    if (!capa) {
      setFeedback({ type: 'error', message: 'Envie a foto de capa do treinamento.' })
      return
    }
    if (arquivos.length === 0) {
      setFeedback({ type: 'error', message: 'Envie pelo menos um arquivo do material.' })
      return
    }
    setCriando(true)
    setFeedback(null)
    try {
      const { treinamento } = await api.createTreinamento({
        name: nome.trim(),
        description: descricao.trim(),
        audience: publico.trim(),
        coverPhoto: capa,
        files: arquivos,
      })
      setTreinamentos((atual) => [treinamento, ...atual])
      limparFormulario()
      setFormAberto(false)
      setFeedback({ type: 'success', message: `Treinamento "${treinamento.name}" criado.` })
    } catch (erro) {
      setFeedback({
        type: 'error',
        message: erro instanceof ApiError ? erro.message : 'Não foi possível criar o treinamento.',
      })
    } finally {
      setCriando(false)
    }
  }

  const baixar = async (id: number, nomeArquivo: string) => {
    setBaixandoId(id)
    setFeedback(null)
    try {
      await api.downloadTreinamentoArquivo(id, nomeArquivo)
    } catch (erro) {
      setFeedback({
        type: 'error',
        message: erro instanceof ApiError ? erro.message : 'Não foi possível baixar o arquivo.',
      })
    } finally {
      setBaixandoId(null)
    }
  }

  if (aberto) {
    return (
      <TreinamentoAplicar
        key={aberto.treinamento.id}
        treinamento={aberto.treinamento}
        iniciarFormulario={aberto.aplicar}
        onBack={() => setAberto(null)}
      />
    )
  }

  return (
    <div className="softwares-panel">
      <div className="treinamento-criar-bar">
        <button
          type="button"
          className="treinamento-criar-button"
          onClick={() => {
            setFeedback(null)
            if (formAberto) limparFormulario()
            setFormAberto((aberto) => !aberto)
          }}
        >
          <span className="treinamento-criar-icone" aria-hidden="true">
            {formAberto ? (
              <svg viewBox="0 0 24 24">
                <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24">
                <path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
              </svg>
            )}
          </span>
          {formAberto ? 'Fechar formulário' : 'Criar treinamento'}
        </button>
      </div>

      {feedback ? (
        <LoginFeedback
          type={feedback.type}
          message={feedback.message}
          onClose={feedback.type === 'success' ? () => setFeedback(null) : undefined}
        />
      ) : null}

      {formAberto ? (
        <form className="material-form-grid apresentacao-form" onSubmit={(event) => void criar(event)}>
          <label className="full-width">
            Nome do treinamento
            <input
              type="text"
              value={nome}
              onChange={(event) => setNome(event.target.value)}
              placeholder="Ex.: Leitura de telemedição"
              disabled={criando}
              required
            />
          </label>
          <label className="full-width">
            Descrição do treinamento
            <textarea
              rows={4}
              value={descricao}
              onChange={(event) => setDescricao(event.target.value)}
              placeholder="O que esse treinamento cobre"
              disabled={criando}
              required
            />
          </label>
          <label className="full-width">
            Público
            <input
              type="text"
              value={publico}
              onChange={(event) => setPublico(event.target.value)}
              placeholder="Ex.: Técnicos de campo e backoffice"
              maxLength={240}
              disabled={criando}
              required
            />
          </label>
          <div className="full-width">
            <label className="secondary-button prefaturamento-importar" htmlFor={`${inputId}-capa`}>
              Foto de capa
            </label>
            <input
              id={`${inputId}-capa`}
              className="sr-only"
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              disabled={criando}
              onChange={(event) => {
                const arquivo = event.target.files?.[0]
                event.target.value = ''
                if (arquivo) void escolherCapa(arquivo)
              }}
            />
            <p className="field-hint">JPG, PNG ou WebP, com no máximo 12 MB.</p>
            {capa ? (
              <div className="treinamento-capa-preview">
                <img src={capa} alt="Foto de capa do treinamento" />
                <button
                  type="button"
                  className="secondary-button compact-button"
                  disabled={criando}
                  onClick={() => setCapa('')}
                >
                  Remover capa
                </button>
              </div>
            ) : null}
          </div>
          <div className="full-width">
            <label className="secondary-button prefaturamento-importar" htmlFor={inputId}>
              Enviar material
            </label>
            <input
              id={inputId}
              className="sr-only"
              type="file"
              multiple
              accept=".pdf,.ppt,.pptx,.pps,.ppsx,.doc,.docx,.xls,.xlsx,application/pdf"
              disabled={criando}
              onChange={(event) => {
                const lista = event.target.files
                event.target.value = ''
                if (lista?.length) void adicionarArquivos(lista)
              }}
            />
            <p className="field-hint">
              PowerPoint, PDF, Word ou Excel. Até {MAX_ARQUIVOS} arquivos, com no máximo 40 MB cada.
            </p>
            {arquivos.length ? (
              <ul className="treinamento-arquivos">
                {arquivos.map((arquivo, indice) => (
                  <li key={`${arquivo.name}-${indice}`} className="treinamento-arquivo-chip">
                    <span>{arquivo.name}</span>
                    <button
                      type="button"
                      className="secondary-button compact-button"
                      disabled={criando}
                      onClick={() =>
                        setArquivos((atual) => atual.filter((_, posicao) => posicao !== indice))
                      }
                    >
                      Remover
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <div className="full-width area-actions">
            <button type="submit" className="primary-button" disabled={criando}>
              {criando ? 'Salvando...' : 'Salvar treinamento'}
            </button>
          </div>
        </form>
      ) : null}

      {loading ? <p className="entrada-panel-empty">Carregando treinamentos...</p> : null}

      {!loading && treinamentos.length === 0 ? (
        <p className="entrada-panel-empty">Nenhum treinamento cadastrado ainda.</p>
      ) : null}

      {!loading && treinamentos.length > 0 ? (
        <div className="consultar-toolbar">
          <label className="consultar-search">
            <span className="sr-only">Pesquisar treinamentos</span>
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
              value={pesquisa}
              onChange={(event) => setPesquisa(event.target.value)}
              placeholder="Pesquisar por nome, descrição, público ou arquivo"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
        </div>
      ) : null}

      {!loading && treinamentos.length > 0 && filtrados.length === 0 ? (
        <p className="entrada-panel-empty">Nenhum treinamento encontrado para essa pesquisa.</p>
      ) : null}

      {filtrados.length ? (
        <div className="software-list">
          {filtrados.map((item) => {
            const autor = pessoa(item.createdByName, item.createdByRegistration)
            return (
              <article
                key={item.id}
                className="software-card treinamento-card"
                onClick={() => setAberto({ treinamento: item, aplicar: false })}
              >
                {item.coverPhoto ? (
                  <img className="treinamento-capa" src={item.coverPhoto} alt="" />
                ) : null}
                <header className="software-card-header">
                  <h3>{item.name}</h3>
                </header>
                <p>{item.description}</p>
                {item.audience ? <p className="treinamento-publico">Público: {item.audience}</p> : null}
                <p className="software-version-line">
                  {new Date(item.createdAt).toLocaleString('pt-BR')}
                  {autor ? ` · ${autor}` : ''}
                </p>
                <ul className="treinamento-arquivos">
                  {item.arquivos.map((arquivo) => (
                    <li key={arquivo.id}>
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={baixandoId === arquivo.id}
                        onClick={(event) => {
                          event.stopPropagation()
                          void baixar(arquivo.id, arquivo.name)
                        }}
                      >
                        {arquivo.name}
                      </button>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  className="treinamento-aplicar-button"
                  onClick={(event) => {
                    event.stopPropagation()
                    setAberto({ treinamento: item, aplicar: true })
                  }}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <rect x="4" y="5" width="16" height="15" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
                    <path d="M8 3v4M16 3v4M4 10h16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                  Aplicar treinamento
                </button>
              </article>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
