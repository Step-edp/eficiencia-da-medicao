import { DragEvent, FormEvent, PointerEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { api, ApiError, type TreinamentoRecord } from './api'
import { LoginFeedback } from './LoginFeedback'
import { readAttachmentAsDataUrl } from './readAttachmentAsDataUrl'
import { readImageAsDataUrl } from './readImageAsDataUrl'
import { AcoesDaTurma, TreinamentoAplicar } from './TreinamentoAplicar'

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

function dataTurma(iso?: string | null) {
  if (!iso) return ''
  const [ano, mes, dia] = iso.split('-')
  if (!ano || !mes || !dia) return iso
  return `${dia}/${mes}/${ano}`
}

function publicoComBolinhas(valor: string) {
  return valor
    .split(';')
    .map((item) => item.trim())
    .filter(Boolean)
    .join(' • ')
}

function limitarPosicao(valor: number) {
  return Math.min(100, Math.max(0, valor))
}

function recortarCapa(dataUrl: string, posX: number, posY: number, aspecto: number) {
  return new Promise<string>((resolve, reject) => {
    const image = new Image()
    image.onload = () => {
      const largura = 1600
      const altura = Math.max(1, Math.round(largura / Math.max(aspecto, 0.5)))
      const canvas = document.createElement('canvas')
      canvas.width = largura
      canvas.height = altura
      const context = canvas.getContext('2d')
      if (!context) {
        reject(new Error('Não foi possível posicionar a capa.'))
        return
      }
      const escala = Math.max(largura / image.width, altura / image.height)
      const desenhadaLargura = image.width * escala
      const desenhadaAltura = image.height * escala
      const x = -(desenhadaLargura - largura) * (limitarPosicao(posX) / 100)
      const y = -(desenhadaAltura - altura) * (limitarPosicao(posY) / 100)
      context.drawImage(image, x, y, desenhadaLargura, desenhadaAltura)
      resolve(canvas.toDataURL('image/jpeg', 0.86))
    }
    image.onerror = () => reject(new Error('Não foi possível posicionar a capa.'))
    image.src = dataUrl
  })
}

export function TreinamentoPanel({
  podeAplicar = false,
  podeCancelar = false,
  registrarVoltar,
}: {
  podeAplicar?: boolean
  podeCancelar?: boolean
  registrarVoltar?: (fechar: (() => void) | null) => void
}) {
  const [treinamentos, setTreinamentos] = useState<TreinamentoRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [formAberto, setFormAberto] = useState(false)
  const [criando, setCriando] = useState(false)
  const [baixandoId, setBaixandoId] = useState<number | null>(null)
  const [nome, setNome] = useState('')
  const [descricao, setDescricao] = useState('')
  const [publicosSelecionados, setPublicosSelecionados] = useState<string[]>([])
  const [publicos, setPublicos] = useState<{ id: number; name: string }[]>([])
  const [outrosAberto, setOutrosAberto] = useState(false)
  const [novoPublico, setNovoPublico] = useState('')
  const [adicionandoPublico, setAdicionandoPublico] = useState(false)
  const [capa, setCapa] = useState('')
  const [capaPosicao, setCapaPosicao] = useState({ x: 50, y: 50 })
  const [capaSobre, setCapaSobre] = useState(false)
  const [materialSobre, setMaterialSobre] = useState(false)
  const quadroRef = useRef<HTMLDivElement>(null)
  const rolarRef = useRef<HTMLDivElement>(null)
  const arrasteRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null)
  const [arquivos, setArquivos] = useState<ArquivoSelecionado[]>([])
  const [pesquisa, setPesquisa] = useState('')
  const [aberto, setAberto] = useState<{ treinamento: TreinamentoRecord; aplicar: boolean } | null>(
    null,
  )
  const registrarVoltarRef = useRef(registrarVoltar)
  registrarVoltarRef.current = registrarVoltar
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  )
  const inputId = useId()

  useEffect(() => {
    registrarVoltarRef.current?.(aberto ? () => setAberto(null) : null)
    return () => registrarVoltarRef.current?.(null)
  }, [aberto])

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

  useEffect(() => {
    void api
      .listTreinamentoPublicos()
      .then((resposta) => setPublicos(resposta.publicos))
      .catch(() => setPublicos([]))
  }, [])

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
    setPublicosSelecionados([])
    setOutrosAberto(false)
    setNovoPublico('')
    setCapa('')
    setCapaPosicao({ x: 50, y: 50 })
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
      setCapaPosicao({ x: 50, y: 50 })
    } catch (erro) {
      setFeedback({
        type: 'error',
        message: erro instanceof Error ? erro.message : 'Não foi possível ler a foto de capa.',
      })
    }
  }

  const adicionarArquivos = async (lista: File[]) => {
    setFeedback(null)
    const escolhidos = lista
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
    if (publicosSelecionados.length === 0) {
      setFeedback({
        type: 'error',
        message: outrosAberto
          ? 'Adicione o novo público ou escolha ao menos um da lista.'
          : 'Escolha ao menos um público sugerido.',
      })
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
      const aspecto =
        (quadroRef.current?.clientWidth || 1200) / (quadroRef.current?.clientHeight || 180)
      const coverPhoto = await recortarCapa(capa, capaPosicao.x, capaPosicao.y, aspecto)
      const { treinamento } = await api.createTreinamento({
        name: nome.trim(),
        description: descricao.trim(),
        audience: publicosSelecionados.join('; '),
        coverPhoto,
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

  const adicionarPublico = async () => {
    const nome = novoPublico.trim()
    if (!nome) {
      setFeedback({ type: 'error', message: 'Informe o nome do novo público.' })
      return
    }
    setAdicionandoPublico(true)
    setFeedback(null)
    try {
      const { publico: criado } = await api.createTreinamentoPublico(nome)
      setPublicos((atual) => (atual.some((item) => item.id === criado.id) ? atual : [...atual, criado]))
      setPublicosSelecionados((atual) =>
        atual.includes(criado.name) ? atual : [...atual, criado.name],
      )
      setNovoPublico('')
      setOutrosAberto(false)
    } catch (erro) {
      setFeedback({
        type: 'error',
        message: erro instanceof ApiError ? erro.message : 'Não foi possível adicionar o público.',
      })
    } finally {
      setAdicionandoPublico(false)
    }
  }

  const iniciarArraste = (event: PointerEvent<HTMLDivElement>) => {
    if (!capa) return
    event.currentTarget.setPointerCapture(event.pointerId)
    arrasteRef.current = {
      x: event.clientX,
      y: event.clientY,
      px: capaPosicao.x,
      py: capaPosicao.y,
    }
  }

  const moverArraste = (event: PointerEvent<HTMLDivElement>) => {
    const inicio = arrasteRef.current
    const quadro = quadroRef.current
    if (!inicio || !quadro) return
    const dx = event.clientX - inicio.x
    const dy = event.clientY - inicio.y
    const rect = quadro.getBoundingClientRect()
    setCapaPosicao({
      x: limitarPosicao(inicio.px - (dx / Math.max(rect.width, 1)) * 100),
      y: limitarPosicao(inicio.py - (dy / Math.max(rect.height, 1)) * 100),
    })
  }

  const soltarArquivos = (event: DragEvent, destino: 'capa' | 'material') => {
    event.preventDefault()
    if (destino === 'capa') setCapaSobre(false)
    else setMaterialSobre(false)
    const lista = event.dataTransfer.files
    if (!lista?.length) return
    if (destino === 'capa') {
      const imagem = [...lista].find((arquivo) => arquivo.type.startsWith('image/'))
      if (imagem) void escolherCapa(imagem)
      return
    }
    void adicionarArquivos([...lista])
  }

  if (aberto) {
    return (
      <TreinamentoAplicar
        key={aberto.treinamento.id}
        treinamento={aberto.treinamento}
        iniciarFormulario={aberto.aplicar && podeAplicar}
        podeAplicar={podeAplicar}
        podeCancelar={podeCancelar}
        onAtualizado={(atualizado) => {
          setTreinamentos((lista) =>
            lista.map((item) => (item.id === atualizado.id ? { ...item, ...atualizado } : item)),
          )
          setAberto((abertoAtual) =>
            abertoAtual && abertoAtual.treinamento.id === atualizado.id
              ? { ...abertoAtual, treinamento: { ...abertoAtual.treinamento, ...atualizado } }
              : abertoAtual,
          )
        }}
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
          <div className="full-width">
            <span className="treinamento-campo-titulo">Público sugerido</span>
            <div className="treinamento-publicos" role="listbox" aria-label="Público sugerido" aria-multiselectable="true">
              {publicos.map((item) => {
                const selecionado = publicosSelecionados.includes(item.name)
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={selecionado ? 'ativo' : ''}
                    aria-pressed={selecionado}
                    disabled={criando || adicionandoPublico}
                    onClick={() =>
                      setPublicosSelecionados((atual) =>
                        atual.includes(item.name)
                          ? atual.filter((nome) => nome !== item.name)
                          : [...atual, item.name],
                      )
                    }
                  >
                    {item.name}
                  </button>
                )
              })}
              <button
                type="button"
                className={outrosAberto ? 'ativo' : ''}
                aria-pressed={outrosAberto}
                disabled={criando || adicionandoPublico}
                onClick={() => setOutrosAberto((aberto) => !aberto)}
              >
                Outros
              </button>
            </div>
            {outrosAberto ? (
              <div className="treinamento-publico-novo">
                <input
                  type="text"
                  value={novoPublico}
                  onChange={(event) => setNovoPublico(event.target.value)}
                  placeholder="Nome do novo público"
                  maxLength={80}
                  disabled={criando || adicionandoPublico}
                />
                <button
                  type="button"
                  className="treinamento-upload-acao"
                  disabled={criando || adicionandoPublico}
                  onClick={() => void adicionarPublico()}
                >
                  {adicionandoPublico ? 'Adicionando...' : 'Adicionar'}
                </button>
              </div>
            ) : null}
          </div>
          <div className="full-width treinamento-upload">
            <span className="treinamento-campo-titulo">Foto de capa</span>
            {capa ? (
              <div className="treinamento-capa-editor">
                <div className="treinamento-capa-palco">
                  <div
                    ref={quadroRef}
                    className="treinamento-capa-quadro"
                    onPointerDown={iniciarArraste}
                    onPointerMove={moverArraste}
                    onPointerUp={() => {
                      arrasteRef.current = null
                    }}
                    onPointerCancel={() => {
                      arrasteRef.current = null
                    }}
                  >
                    <img
                      src={capa}
                      alt="Prévia da capa do treinamento"
                      draggable={false}
                      style={{ objectPosition: `${capaPosicao.x}% ${capaPosicao.y}%` }}
                    />
                    <span className="treinamento-capa-dica">Arraste para posicionar</span>
                  </div>
                  <div className="treinamento-capa-legenda">
                    <strong>{nome.trim() || 'Nome do treinamento'}</strong>
                    <span className="treinamento-publico-rotulo">Público sugerido</span>
                    <span>{publicosSelecionados.join(' • ') || 'Nenhum público escolhido'}</span>
                  </div>
                </div>
                <div className="treinamento-upload-acoes">
                  <label className="treinamento-upload-acao" htmlFor={`${inputId}-capa`}>
                    Trocar foto
                  </label>
                  <button
                    type="button"
                    className="treinamento-upload-acao"
                    disabled={criando}
                    onClick={() => {
                      setCapa('')
                      setCapaPosicao({ x: 50, y: 50 })
                    }}
                  >
                    Remover
                  </button>
                </div>
              </div>
            ) : (
              <label
                className={`treinamento-drop ${capaSobre ? 'sobre' : ''}`}
                htmlFor={`${inputId}-capa`}
                onDragOver={(event) => {
                  event.preventDefault()
                  setCapaSobre(true)
                }}
                onDragLeave={() => setCapaSobre(false)}
                onDrop={(event) => soltarArquivos(event, 'capa')}
              >
                <span className="treinamento-drop-icone" aria-hidden="true">
                  <svg viewBox="0 0 24 24">
                    <rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
                    <circle cx="9" cy="10" r="1.4" fill="currentColor" />
                    <path d="M7 16l3.2-3.2a1 1 0 0 1 1.4 0L16 17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </svg>
                </span>
                <strong>Arraste a foto ou clique para escolher</strong>
                <span>JPG, PNG ou WebP, até 12 MB</span>
              </label>
            )}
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
          </div>
          <div className="full-width treinamento-upload">
            <span className="treinamento-campo-titulo">Material</span>
            <label
              className={`treinamento-drop ${materialSobre ? 'sobre' : ''}`}
              htmlFor={inputId}
              onDragOver={(event) => {
                event.preventDefault()
                setMaterialSobre(true)
              }}
              onDragLeave={() => setMaterialSobre(false)}
              onDrop={(event) => soltarArquivos(event, 'material')}
            >
              <span className="treinamento-drop-icone" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <path d="M12 4v11" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  <path d="M8 8l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M5 20h14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              </span>
              <strong>Arraste os arquivos ou clique para escolher</strong>
              <span>PowerPoint, PDF, Word ou Excel. Até {MAX_ARQUIVOS} arquivos de 40 MB.</span>
            </label>
            <input
              id={inputId}
              className="sr-only"
              type="file"
              multiple
              accept=".pdf,.ppt,.pptx,.pps,.ppsx,.pot,.potx,.pptm,.doc,.docx,.xls,.xlsx,application/pdf"
              disabled={criando}
              onChange={(event) => {
                const lista = event.target.files ? [...event.target.files] : []
                event.target.value = ''
                if (lista.length) void adicionarArquivos(lista)
              }}
            />
            {arquivos.length ? (
              <ul className="treinamento-arquivos">
                {arquivos.map((arquivo, indice) => (
                  <li key={`${arquivo.name}-${indice}`} className="treinamento-arquivo-chip">
                    <span>{arquivo.name}</span>
                    <button
                      type="button"
                      disabled={criando}
                      aria-label={`Remover ${arquivo.name}`}
                      onClick={() =>
                        setArquivos((atual) => atual.filter((_, posicao) => posicao !== indice))
                      }
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <div className="full-width treinamento-salvar-bar">
            <button type="submit" className="treinamento-salvar-button" disabled={criando}>
              <span className="treinamento-salvar-icone" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <path d="M6 12.5l4 4 8-9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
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
        <div className="treinamento-vitrine">
          {filtrados.length > 1 ? (
            <button
              type="button"
              className="treinamento-rolar"
              aria-label="Ver treinamentos anteriores"
              onClick={() => rolarRef.current?.scrollBy({ left: -300, behavior: 'smooth' })}
            >
              ‹
            </button>
          ) : null}
          <div className="treinamento-rolagem" ref={rolarRef}>
            {filtrados.map((item) => {
              const autor = pessoa(item.createdByName, item.createdByRegistration)
              const turma = item.proximaTurmaData
                ? `Próxima turma · ${dataTurma(item.proximaTurmaData)}${
                    item.proximaTurmaHorario
                      ? ` · ${item.proximaTurmaHorario}${
                          item.proximaTurmaHorarioFim && item.proximaTurmaHorarioFim !== item.proximaTurmaHorario
                            ? ` às ${item.proximaTurmaHorarioFim}`
                            : ''
                        }`
                      : ''
                  }`
                : 'Sem turma prevista'
              return (
                <article
                  key={item.id}
                  className="treinamento-poster"
                  onClick={() => setAberto({ treinamento: item, aplicar: false })}
                >
                  {item.coverPhoto ? (
                    <img className="treinamento-poster-capa" src={item.coverPhoto} alt="" />
                  ) : (
                    <div className="treinamento-poster-capa treinamento-poster-sem-capa" />
                  )}
                  <div className="treinamento-poster-corpo">
                    <h3>{item.name}</h3>
                    <p className="treinamento-poster-desc">{item.description}</p>
                    {item.audience ? (
                      <p className="treinamento-publico">
                        <span className="treinamento-publico-rotulo">Público sugerido</span>
                        {publicoComBolinhas(item.audience)}
                      </p>
                    ) : null}
                    <p
                      className={
                        item.proximaTurmaData
                          ? 'treinamento-turma-aviso'
                          : 'treinamento-turma-aviso treinamento-turma-vazia'
                      }
                    >
                      {turma}
                    </p>
                    {item.proximaTurmaToken ? (
                      <AcoesDaTurma
                        token={item.proximaTurmaToken}
                        titulo={item.name}
                        inscritos={item.proximaTurmaInscritos ?? 0}
                        onErro={(mensagem) => setFeedback({ type: 'error', message: mensagem })}
                      />
                    ) : null}
                    {podeAplicar ? (
                      <p className="software-version-line">
                        {new Date(item.createdAt).toLocaleString('pt-BR')}
                        {autor ? ` · ${autor}` : ''}
                      </p>
                    ) : null}
                    {item.arquivos.length ? (
                      <>
                        {podeAplicar ? null : (
                          <p className="field-hint">Material liberado após a conclusão do evento.</p>
                        )}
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
                      </>
                    ) : null}
                    {podeAplicar ? (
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
                    ) : null}
                  </div>
                </article>
              )
            })}
          </div>
          {filtrados.length > 1 ? (
            <button
              type="button"
              className="treinamento-rolar"
              aria-label="Ver próximos treinamentos"
              onClick={() => rolarRef.current?.scrollBy({ left: 300, behavior: 'smooth' })}
            >
              ›
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
