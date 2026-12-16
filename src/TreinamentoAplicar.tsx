import { FormEvent, MouseEvent, ReactNode, useCallback, useEffect, useId, useState } from 'react'
import QRCode from 'qrcode'
import {
  api,
  ApiError,
  type TreinamentoEventoRecord,
  type TreinamentoRecord,
  type TreinamentoRevisaoRecord,
} from './api'
import { LoginFeedback } from './LoginFeedback'
import { readAttachmentAsDataUrl } from './readAttachmentAsDataUrl'
import { readImageAsDataUrl } from './readImageAsDataUrl'

const MAX_EVIDENCIAS = 12
const MAX_PRESENCAS = 6

type Feedback = { type: 'success' | 'error'; message: string }

function formatarData(iso: string) {
  const [ano, mes, dia] = iso.split('-')
  if (!ano || !mes || !dia) return iso
  return `${dia}/${mes}/${ano}`
}

function situacao(
  data: string,
  horario: string,
  horarioFim?: string | null,
  cancelado?: boolean,
) {
  if (cancelado) return 'Cancelado'
  const limite = horarioFim && horarioFim > horario ? horarioFim : horario
  const [ano, mes, dia] = data.split('-').map(Number)
  const [hora, minuto] = limite.split(':').map(Number)
  const instante = new Date(ano, (mes || 1) - 1, dia || 1, hora || 0, minuto || 0)
  return instante.getTime() > Date.now() ? 'Programado' : 'Realizado'
}

function hoje() {
  const agora = new Date()
  const mes = String(agora.getMonth() + 1).padStart(2, '0')
  const dia = String(agora.getDate()).padStart(2, '0')
  return `${agora.getFullYear()}-${mes}-${dia}`
}

export function linkCheckin(token: string) {
  return `${window.location.origin}${window.location.pathname}#/treinamento/checkin/${encodeURIComponent(token)}`
}

export async function compartilharEvento(token: string, titulo: string) {
  const url = linkCheckin(token)
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: titulo, text: titulo, url })
      return 'shared' as const
    } catch (erro) {
      if (erro instanceof DOMException && erro.name === 'AbortError') return 'cancelled' as const
    }
  }
  await navigator.clipboard.writeText(url)
  return 'copied' as const
}

export function AcoesDaTurma({
  token,
  titulo,
  inscritos,
  onErro,
}: {
  token: string
  titulo: string
  inscritos: number
  onErro?: (mensagem: string) => void
}) {
  const [copiado, setCopiado] = useState(false)

  const compartilhar = async (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    try {
      const resultado = await compartilharEvento(token, titulo)
      if (resultado !== 'copied') return
      setCopiado(true)
      window.setTimeout(() => setCopiado(false), 2000)
    } catch {
      onErro?.('Não foi possível compartilhar o evento.')
    }
  }

  return (
    <div className="treinamento-acoes" onClick={(event) => event.stopPropagation()}>
      <button
        type="button"
        className="treinamento-inscrever-button"
        onClick={() => {
          window.location.hash = `#/treinamento/checkin/${encodeURIComponent(token)}`
        }}
      >
        Se inscrever
        <span>{inscritos === 1 ? '1 inscrito' : `${inscritos} inscritos`}</span>
      </button>
      <button type="button" className="treinamento-compartilhar-button" onClick={(event) => void compartilhar(event)}>
        {copiado ? 'Link copiado' : 'Compartilhar'}
      </button>
    </div>
  )
}

function ehImagem(nome: string) {
  return /\.(png|jpe?g|webp|gif)$/i.test(nome)
}

function QrDoEvento({ valor }: { valor: string }) {
  const [src, setSrc] = useState('')

  useEffect(() => {
    let ativo = true
    void QRCode.toDataURL(valor, {
      margin: 1,
      width: 280,
      errorCorrectionLevel: 'M',
      color: { dark: '#042033', light: '#ffffff' },
    })
      .then((url) => {
        if (ativo) setSrc(url)
      })
      .catch(() => {
        if (ativo) setSrc('')
      })
    return () => {
      ativo = false
    }
  }, [valor])

  if (!src) return <p className="field-hint">Gerando QR Code...</p>
  return <img className="treinamento-qr" src={src} alt="QR Code para check-in no treinamento" />
}

function pessoa(nome?: string, matricula?: string) {
  if (!nome && !matricula) return ''
  return `${nome || '—'}${matricula ? ` (${matricula})` : ''}`
}

function publicoComBolinhas(valor: string) {
  return valor
    .split(';')
    .map((item) => item.trim())
    .filter(Boolean)
    .join(' • ')
}

function ZonaUpload({
  id,
  titulo,
  detalhe,
  enviando,
  textoEnviando,
  accept,
  icone,
  onArquivos,
}: {
  id: string
  titulo: string
  detalhe: string
  enviando: boolean
  textoEnviando: string
  accept: string
  icone: ReactNode
  onArquivos: (lista: FileList) => void
}) {
  const [sobre, setSobre] = useState(false)
  return (
    <label
      className={`treinamento-drop treinamento-upload-zona${sobre ? ' sobre' : ''}${enviando ? ' is-busy' : ''}`}
      onDragOver={(event) => {
        event.preventDefault()
        if (!enviando) setSobre(true)
      }}
      onDragLeave={() => setSobre(false)}
      onDrop={(event) => {
        event.preventDefault()
        setSobre(false)
        if (enviando) return
        if (event.dataTransfer.files?.length) onArquivos(event.dataTransfer.files)
      }}
    >
      <span className="treinamento-drop-icone" aria-hidden="true">
        {icone}
      </span>
      <strong>{enviando ? textoEnviando : titulo}</strong>
      <span>{detalhe}</span>
      <input
        id={id}
        className="sr-only"
        type="file"
        multiple
        accept={accept}
        disabled={enviando}
        onChange={(event) => {
          const lista = event.target.files
          event.target.value = ''
          if (lista?.length) onArquivos(lista)
        }}
      />
    </label>
  )
}

function EventoCard({
  evento,
  podeAplicar,
  podeCancelar,
  onEvento,
  onErro,
  onOk,
}: {
  evento: TreinamentoEventoRecord
  podeAplicar: boolean
  podeCancelar: boolean
  onEvento: (evento: TreinamentoEventoRecord) => void
  onErro: (mensagem: string) => void
  onOk: (mensagem: string) => void
}) {
  const inputId = useId()
  const [digitalAberto, setDigitalAberto] = useState(false)
  const [detalheAberto, setDetalheAberto] = useState(false)
  const [baixandoLista, setBaixandoLista] = useState(false)
  const [enviandoFotos, setEnviandoFotos] = useState(false)
  const [enviandoLista, setEnviandoLista] = useState(false)
  const [copiado, setCopiado] = useState(false)
  const [cancelando, setCancelando] = useState(false)
  const [justificativa, setJustificativa] = useState('')
  const [salvandoCancelamento, setSalvandoCancelamento] = useState(false)
  const link = linkCheckin(evento.shareToken)
  const cancelado = Boolean(evento.cancelado)
  const estado = situacao(evento.data, evento.horario, evento.horarioFim, cancelado)

  const copiarLink = async () => {
    try {
      await navigator.clipboard.writeText(link)
      setCopiado(true)
      window.setTimeout(() => setCopiado(false), 2000)
    } catch {
      onErro('Não foi possível copiar o link.')
    }
  }

  const compartilhar = async () => {
    try {
      await compartilharEvento(evento.shareToken, 'Inscrição no treinamento')
    } catch {
      onErro('Não foi possível compartilhar o evento.')
    }
  }

  const enviarFotos = async (lista: FileList) => {
    const escolhidos = [...lista]
    if (evento.evidencias.length + escolhidos.length > MAX_EVIDENCIAS) {
      onErro(`Envie no máximo ${MAX_EVIDENCIAS} fotos de evidência.`)
      return
    }
    setEnviandoFotos(true)
    try {
      const files = []
      for (const arquivo of escolhidos) {
        const dataUrl = await readImageAsDataUrl(arquivo, {
          maxBytes: 12_000_000,
          maxDimension: 1600,
          quality: 0.82,
        })
        files.push({ name: arquivo.name, dataUrl })
      }
      const resposta = await api.addTreinamentoEvidencias(evento.id, files)
      onEvento(resposta.evento)
      onOk('Fotos de evidência enviadas.')
    } catch (erro) {
      onErro(erro instanceof Error ? erro.message : 'Não foi possível enviar as fotos.')
    } finally {
      setEnviandoFotos(false)
    }
  }

  const enviarLista = async (lista: FileList) => {
    const escolhidos = [...lista]
    if (evento.presencas.length + escolhidos.length > MAX_PRESENCAS) {
      onErro(`Envie no máximo ${MAX_PRESENCAS} arquivos de lista de presença.`)
      return
    }
    setEnviandoLista(true)
    try {
      const files = []
      for (const arquivo of escolhidos) {
        const pdf = arquivo.type === 'application/pdf' || /\.pdf$/i.test(arquivo.name)
        const dataUrl = pdf
          ? await readAttachmentAsDataUrl(arquivo, { maxBytes: 20_000_000 })
          : await readImageAsDataUrl(arquivo, {
              maxBytes: 12_000_000,
              maxDimension: 1600,
              quality: 0.82,
            })
        files.push({ name: arquivo.name, dataUrl })
      }
      const resposta = await api.addTreinamentoPresenca(evento.id, files)
      onEvento(resposta.evento)
      onOk('Lista de presença enviada.')
    } catch (erro) {
      onErro(erro instanceof Error ? erro.message : 'Não foi possível enviar a lista de presença.')
    } finally {
      setEnviandoLista(false)
    }
  }

  return (
    <article className="software-card treinamento-evento">
      <button
        type="button"
        className="treinamento-evento-topo treinamento-evento-resumo"
        aria-expanded={detalheAberto}
        onClick={() => setDetalheAberto((aberto) => !aberto)}
      >
        <div>
          <h3>{formatarData(evento.data)}</h3>
          <p>
            {evento.horario}–{evento.horarioFim || evento.horario} · {evento.aplicadorNome}
          </p>
        </div>
        <div className="treinamento-evento-lado">
          <div className="treinamento-badges">
            <span
              className={`treinamento-badge ${
                estado === 'Programado' ? 'programado' : estado === 'Cancelado' ? 'cancelado' : 'realizado'
              }`}
            >
              {estado}
            </span>
            <span className={`treinamento-badge ${evento.modalidade}`}>
              {evento.modalidade === 'online' ? 'Online' : evento.modalidade === 'hibrido' ? 'Híbrido' : 'Presencial'}
            </span>
          </div>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      </button>

      {detalheAberto ? (
      <>
      {cancelado ? (
        <p className="treinamento-cancelado-motivo">
          Cancelado{evento.justificativaCancelamento ? `: ${evento.justificativaCancelamento}` : '.'}
        </p>
      ) : null}

      {podeCancelar && !cancelado ? (
        <div className="treinamento-bloco">
          {cancelando ? (
            <>
              <label className="full-width">
                Justificativa do cancelamento
                <textarea
                  value={justificativa}
                  onChange={(event) => setJustificativa(event.target.value)}
                  rows={3}
                  placeholder="Descreva o motivo do cancelamento"
                  disabled={salvandoCancelamento}
                />
              </label>
              <div className="area-actions">
                <button
                  type="button"
                  className="secondary-button"
                  disabled={salvandoCancelamento}
                  onClick={() => {
                    setCancelando(false)
                    setJustificativa('')
                  }}
                >
                  Voltar
                </button>
                <button
                  type="button"
                  className="danger-button"
                  disabled={salvandoCancelamento || justificativa.trim().length < 5}
                  onClick={() => {
                    setSalvandoCancelamento(true)
                    void api
                      .cancelTreinamentoEvento(evento.id, justificativa.trim())
                      .then(({ evento: atualizado }) => {
                        onEvento(atualizado)
                        onOk('Evento cancelado.')
                        setCancelando(false)
                        setJustificativa('')
                      })
                      .catch((erro: unknown) => {
                        onErro(erro instanceof Error ? erro.message : 'Não foi possível cancelar o evento.')
                      })
                      .finally(() => setSalvandoCancelamento(false))
                  }}
                >
                  {salvandoCancelamento ? 'Cancelando...' : 'Confirmar cancelamento'}
                </button>
              </div>
            </>
          ) : (
            <button type="button" className="treinamento-cancelar" onClick={() => setCancelando(true)}>
              Cancelar evento
            </button>
          )}
        </div>
      ) : null}

      {evento.conteudo ? (
        <div className="treinamento-bloco">
          <h4>{podeAplicar ? 'Conteúdo aplicado nesta turma' : 'Material do treinamento'}</h4>
          <p>
            <strong>{evento.conteudo.name}</strong>
          </p>
          <p>{evento.conteudo.description}</p>
          {evento.conteudo.audience ? (
            <p className="field-hint">Público sugerido · {publicoComBolinhas(evento.conteudo.audience)}</p>
          ) : null}
          {evento.conteudo.arquivos.length ? (
            <ul className="treinamento-arquivos">
              {evento.conteudo.arquivos.map((arquivo) => (
                <li key={arquivo.id}>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() =>
                      void api.downloadTreinamentoArquivo(arquivo.id, arquivo.name).catch(() => {
                        onErro('Não foi possível baixar o arquivo.')
                      })
                    }
                  >
                    {arquivo.name}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="field-hint">Esta versão não tem material anexado.</p>
          )}
        </div>
      ) : null}

      <div className="treinamento-bloco">
        <h4>Link para inscrição</h4>
        <div className="treinamento-link-row">
          <input type="text" readOnly value={link} onFocus={(event) => event.currentTarget.select()} />
          <button type="button" className="secondary-button" onClick={() => void compartilhar()}>
            Compartilhar
          </button>
          <button type="button" className="secondary-button" onClick={() => void copiarLink()}>
            {copiado ? 'Link copiado' : 'Copiar link'}
          </button>
        </div>
      </div>

      <div className="treinamento-bloco">
        <h4>Evidências</h4>
        <ZonaUpload
          id={`${inputId}-fotos`}
          titulo="Arraste as fotos ou clique para enviar"
          detalhe="JPG, PNG ou WebP"
          enviando={enviandoFotos}
          textoEnviando="Enviando fotos..."
          accept="image/jpeg,image/png,image/webp,image/gif"
          onArquivos={(lista) => void enviarFotos(lista)}
          icone={
            <svg viewBox="0 0 24 24">
              <rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
              <circle cx="9" cy="10" r="1.4" fill="currentColor" />
              <path d="M7 16l3.2-3.2a1 1 0 0 1 1.4 0L16 17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          }
        />
        {evento.evidencias.length ? (
          <div className="treinamento-fotos">
            {evento.evidencias.map((arquivo) => (
              <a
                key={arquivo.id}
                href={`/api/treinamentos/eventos/midias/evidencias/${arquivo.id}`}
                target="_blank"
                rel="noreferrer"
              >
                <img
                  src={`/api/treinamentos/eventos/midias/evidencias/${arquivo.id}`}
                  alt={arquivo.name}
                />
              </a>
            ))}
          </div>
        ) : (
          <p className="field-hint">Nenhuma foto enviada ainda.</p>
        )}
      </div>

      <div className="treinamento-bloco">
        <h4>Lista de presença física</h4>
        <ZonaUpload
          id={`${inputId}-lista`}
          titulo="Arraste a lista ou clique para enviar"
          detalhe="Foto ou PDF"
          enviando={enviandoLista}
          textoEnviando="Enviando lista..."
          accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,.pdf"
          onArquivos={(lista) => void enviarLista(lista)}
          icone={
            <svg viewBox="0 0 24 24">
              <path d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V8z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
              <path d="M14 3v5h5M8 13h8M8 17h5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          }
        />
        {evento.presencas.length ? (
          <ul className="treinamento-arquivos">
            {evento.presencas.map((arquivo) => (
              <li key={arquivo.id}>
                {ehImagem(arquivo.name) ? (
                  <a
                    href={`/api/treinamentos/eventos/midias/presenca/${arquivo.id}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <img
                      className="treinamento-lista-thumb"
                      src={`/api/treinamentos/eventos/midias/presenca/${arquivo.id}`}
                      alt={arquivo.name}
                    />
                  </a>
                ) : null}
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => void api.downloadTreinamentoEventoMidia('presenca', arquivo.id, arquivo.name)}
                >
                  {arquivo.name}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="field-hint">Nenhuma lista física enviada ainda.</p>
        )}
      </div>

      <div className="treinamento-digital-acoes">
        <button
          type="button"
          className="treinamento-digital-button"
          onClick={() => setDigitalAberto((aberto) => !aberto)}
        >
          Lista de presença digital
          {evento.checkins.length ? ` · ${evento.checkins.length}` : ''}
        </button>
        <button
          type="button"
          className="treinamento-digital-download"
          aria-label="Baixar lista de presença digital"
          title="Baixar lista de presença digital"
          disabled={baixandoLista}
          onClick={() => {
            setBaixandoLista(true)
            void api
              .downloadTreinamentoPresencaDigital(evento.id)
              .catch(() => onErro('Não foi possível baixar a lista de presença.'))
              .finally(() => setBaixandoLista(false))
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 4v10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            <path d="M8 10l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M5 19h14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      {digitalAberto ? (
        <div className="treinamento-digital">
          <p>QR Code único deste evento. Quem escanear preenche o check-in.</p>
          <QrDoEvento valor={link} />
          {evento.checkins.length ? (
            <ul className="treinamento-checkins">
              {evento.checkins.map((pessoa) => (
                <li key={pessoa.id}>
                  <strong>{pessoa.nome}</strong>
                  <span>
                    {pessoa.matricula} · {pessoa.whatsapp}
                  </span>
                  <span>
                    Check-in{' '}
                    {new Date(pessoa.createdAt).toLocaleString('pt-BR', {
                      timeZone: 'America/Sao_Paulo',
                      day: '2-digit',
                      month: '2-digit',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="field-hint">Ninguém fez check-in ainda.</p>
          )}
        </div>
      ) : null}
      </>
      ) : null}
    </article>
  )
}

function FormularioEdicao({
  treinamento,
  onSalvo,
  onErro,
  onOk,
}: {
  treinamento: TreinamentoRecord
  onSalvo: (treinamento: TreinamentoRecord) => void
  onErro: (mensagem: string) => void
  onOk: (mensagem: string) => void
}) {
  const inputId = useId()
  const [nome, setNome] = useState(treinamento.name)
  const [descricao, setDescricao] = useState(treinamento.description)
  const [publicos, setPublicos] = useState<{ id: number; name: string }[]>([])
  const [selecionados, setSelecionados] = useState(
    (treinamento.audience || '')
      .split(';')
      .map((item) => item.trim())
      .filter(Boolean),
  )
  const [outrosAberto, setOutrosAberto] = useState(false)
  const [novoPublico, setNovoPublico] = useState('')
  const [adicionandoPublico, setAdicionandoPublico] = useState(false)
  const [mantidos, setMantidos] = useState(treinamento.arquivos)
  const [novos, setNovos] = useState<{ name: string; dataUrl: string }[]>([])
  const [capaNova, setCapaNova] = useState('')
  const [salvando, setSalvando] = useState(false)

  useEffect(() => {
    let ativo = true
    void api
      .listTreinamentoPublicos()
      .then((resposta) => {
        if (ativo) setPublicos(resposta.publicos)
      })
      .catch(() => {
        if (ativo) onErro('Não foi possível carregar os públicos sugeridos.')
      })
    return () => {
      ativo = false
    }
    // Carrega a lista uma vez ao abrir a edição.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const nomesPublico = [
    ...publicos.map((item) => item.name),
    ...selecionados.filter((nomePublico) => !publicos.some((item) => item.name === nomePublico)),
  ]

  const escolherCapa = async (arquivo?: File) => {
    if (!arquivo) return
    try {
      const dataUrl = await readImageAsDataUrl(arquivo, {
        maxBytes: 12_000_000,
        maxDimension: 1600,
        quality: 0.82,
      })
      setCapaNova(dataUrl)
    } catch (erro) {
      onErro(erro instanceof Error ? erro.message : 'Não foi possível ler a foto de capa.')
    }
  }

  const escolherArquivos = async (lista: File[]) => {
    if (mantidos.length + novos.length + lista.length > 6) {
      onErro('A versão atual aceita no máximo 6 arquivos.')
      return
    }
    try {
      const lidos: { name: string; dataUrl: string }[] = []
      for (const arquivo of lista) {
        const dataUrl = await readAttachmentAsDataUrl(arquivo, {
          maxBytes: 40_000_000,
          allowOfficeDocuments: true,
        })
        lidos.push({ name: arquivo.name, dataUrl })
      }
      setNovos((atual) => [...atual, ...lidos])
    } catch (erro) {
      onErro(erro instanceof Error ? erro.message : 'Não foi possível ler o arquivo.')
    }
  }

  const adicionarPublico = async () => {
    const nomePublico = novoPublico.trim()
    if (!nomePublico) {
      onErro('Informe o nome do novo público.')
      return
    }
    setAdicionandoPublico(true)
    try {
      const { publico } = await api.createTreinamentoPublico(nomePublico)
      setPublicos((atual) => (atual.some((item) => item.id === publico.id) ? atual : [...atual, publico]))
      setSelecionados((atual) => (atual.includes(publico.name) ? atual : [...atual, publico.name]))
      setNovoPublico('')
      setOutrosAberto(false)
    } catch (erro) {
      onErro(erro instanceof ApiError ? erro.message : 'Não foi possível adicionar o público.')
    } finally {
      setAdicionandoPublico(false)
    }
  }

  const salvar = async (event: FormEvent) => {
    event.preventDefault()
    if (!nome.trim() || !descricao.trim()) {
      onErro('Informe o nome e a descrição do treinamento.')
      return
    }
    if (selecionados.length === 0) {
      onErro('Escolha ao menos um público sugerido.')
      return
    }
    if (mantidos.length + novos.length === 0) {
      onErro('Mantenha ou envie pelo menos um arquivo do material.')
      return
    }
    setSalvando(true)
    try {
      const { treinamento: atualizado } = await api.updateTreinamento(treinamento.id, {
        name: nome.trim(),
        description: descricao.trim(),
        audience: selecionados.join('; '),
        coverPhoto: capaNova,
        manterArquivoIds: mantidos.map((arquivo) => arquivo.id),
        files: novos,
      })
      onSalvo(atualizado)
      onOk('Treinamento atualizado. A versão anterior permanece no histórico.')
    } catch (erro) {
      onErro(erro instanceof ApiError ? erro.message : 'Não foi possível editar o treinamento.')
    } finally {
      setSalvando(false)
    }
  }

  return (
    <form className="material-form-grid apresentacao-form" onSubmit={(event) => void salvar(event)}>
      <p className="field-hint full-width">
        A alteração gera uma nova versão. O material antigo continua salvo, e as turmas já aplicadas permanecem com o
        conteúdo daquela versão.
      </p>
      <label className="full-width" htmlFor={`${inputId}-nome`}>
        Nome
        <input id={`${inputId}-nome`} value={nome} onChange={(event) => setNome(event.target.value)} disabled={salvando} required />
      </label>
      <label className="full-width" htmlFor={`${inputId}-descricao`}>
        Descrição
        <textarea
          id={`${inputId}-descricao`}
          value={descricao}
          onChange={(event) => setDescricao(event.target.value)}
          disabled={salvando}
          rows={4}
          required
        />
      </label>
      <div className="full-width">
        <span className="treinamento-campo-titulo">Público sugerido</span>
        <div className="treinamento-publicos">
          {nomesPublico.map((nomePublico) => (
            <button
              key={nomePublico}
              type="button"
              className={selecionados.includes(nomePublico) ? 'ativo' : ''}
              disabled={salvando}
              onClick={() =>
                setSelecionados((atual) =>
                  atual.includes(nomePublico) ? atual.filter((item) => item !== nomePublico) : [...atual, nomePublico],
                )
              }
            >
              {nomePublico}
            </button>
          ))}
          <button type="button" className={outrosAberto ? 'ativo' : ''} disabled={salvando} onClick={() => setOutrosAberto((aberto) => !aberto)}>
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
              disabled={salvando || adicionandoPublico}
            />
            <button type="button" className="treinamento-upload-acao" disabled={salvando || adicionandoPublico} onClick={() => void adicionarPublico()}>
              {adicionandoPublico ? 'Adicionando...' : 'Adicionar'}
            </button>
          </div>
        ) : null}
      </div>
      <div className="full-width treinamento-upload">
        <span className="treinamento-campo-titulo">Foto de capa</span>
        <img className="treinamento-edicao-capa" src={capaNova || treinamento.coverPhoto} alt="" />
        <label className="treinamento-upload-acao" htmlFor={`${inputId}-capa`}>
          Trocar foto
        </label>
        <input
          id={`${inputId}-capa`}
          className="sr-only"
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          disabled={salvando}
          onChange={(event) => {
            const arquivo = event.target.files?.[0]
            event.target.value = ''
            void escolherCapa(arquivo)
          }}
        />
      </div>
      <div className="full-width">
        <span className="treinamento-campo-titulo">Material desta versão</span>
        <ul className="treinamento-arquivos">
          {mantidos.map((arquivo) => (
            <li key={arquivo.id}>
              <span>{arquivo.name}</span>
              <button
                type="button"
                className="secondary-button"
                disabled={salvando}
                onClick={() => setMantidos((atual) => atual.filter((item) => item.id !== arquivo.id))}
              >
                Tirar desta versão
              </button>
            </li>
          ))}
          {novos.map((arquivo) => (
            <li key={arquivo.name}>
              <span>{arquivo.name}</span>
              <button
                type="button"
                className="secondary-button"
                disabled={salvando}
                onClick={() => setNovos((atual) => atual.filter((item) => item !== arquivo))}
              >
                Remover
              </button>
            </li>
          ))}
        </ul>
        <label className="treinamento-upload-acao" htmlFor={`${inputId}-material`}>
          Adicionar arquivo
        </label>
        <input
          id={`${inputId}-material`}
          className="sr-only"
          type="file"
          multiple
          accept=".pdf,.ppt,.pptx,.pps,.ppsx,.pot,.potx,.pptm,.doc,.docx,.xls,.xlsx,application/pdf"
          disabled={salvando}
          onChange={(event) => {
            const lista = event.target.files ? [...event.target.files] : []
            event.target.value = ''
            if (lista.length) void escolherArquivos(lista)
          }}
        />
      </div>
      <div className="full-width area-actions">
        <button type="submit" className="primary-button" disabled={salvando}>
          {salvando ? 'Salvando...' : 'Salvar alteração'}
        </button>
      </div>
    </form>
  )
}

export function TreinamentoAplicar({
  treinamento,
  iniciarFormulario,
  podeAplicar,
  podeCancelar = false,
  onAtualizado,
}: {
  treinamento: TreinamentoRecord
  iniciarFormulario: boolean
  podeAplicar: boolean
  podeCancelar?: boolean
  onAtualizado?: (treinamento: TreinamentoRecord) => void
}) {
  const formId = useId()
  const [eventos, setEventos] = useState<TreinamentoEventoRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [aba, setAba] = useState<'nova' | 'historico' | 'turmas' | null>(
    iniciarFormulario && podeAplicar ? 'nova' : null,
  )
  const [salvando, setSalvando] = useState(false)
  const [data, setData] = useState(hoje())
  const [horario, setHorario] = useState('08:00')
  const [horarioFim, setHorarioFim] = useState('10:00')
  const [modalidade, setModalidade] = useState<'presencial' | 'online' | 'hibrido'>('presencial')
  const [aplicadorNome, setAplicadorNome] = useState('')
  const [aplicadorMatricula, setAplicadorMatricula] = useState('')
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [atual, setAtual] = useState(treinamento)
  const [editando, setEditando] = useState(false)
  const [historico, setHistorico] = useState<TreinamentoRevisaoRecord[]>([])

  const carregarHistorico = useCallback(() => {
    if (!podeAplicar) return
    void api
      .listTreinamentoHistorico(treinamento.id)
      .then((resposta) => setHistorico(resposta.revisoes))
      .catch((erro) => {
        setFeedback({
          type: 'error',
          message: erro instanceof ApiError ? erro.message : 'Não foi possível carregar o histórico.',
        })
      })
  }, [podeAplicar, treinamento.id])

  useEffect(() => {
    carregarHistorico()
  }, [carregarHistorico])

  useEffect(() => {
    let ativo = true
    void api
      .listTreinamentoEventos(treinamento.id)
      .then((resposta) => {
        if (ativo) setEventos(resposta.eventos)
      })
      .catch((erro) => {
        if (!ativo) return
        setFeedback({
          type: 'error',
          message: erro instanceof ApiError ? erro.message : 'Não foi possível carregar as aplicações.',
        })
      })
      .finally(() => {
        if (ativo) setLoading(false)
      })
    return () => {
      ativo = false
    }
  }, [treinamento.id])

  const aplicar = async (event: FormEvent) => {
    event.preventDefault()
    if (!data) {
      setFeedback({ type: 'error', message: 'Informe o dia do treinamento.' })
      return
    }
    if (!horario) {
      setFeedback({ type: 'error', message: 'Informe o horário de início.' })
      return
    }
    if (!horarioFim || horarioFim <= horario) {
      setFeedback({ type: 'error', message: 'O horário de fim precisa ser depois do início.' })
      return
    }
    if (aplicadorNome.trim().length < 3 || !aplicadorMatricula.trim()) {
      setFeedback({ type: 'error', message: 'Informe nome e matrícula de quem aplica o treinamento.' })
      return
    }
    setSalvando(true)
    setFeedback(null)
    try {
      const resposta = await api.createTreinamentoEvento(treinamento.id, {
        data,
        horario,
        horarioFim,
        modalidade,
        aplicadorNome: aplicadorNome.trim(),
        aplicadorMatricula: aplicadorMatricula.trim(),
      })
      setEventos((atual) => [resposta.evento, ...atual.filter((item) => item.id !== resposta.evento.id)])
      setAba('turmas')
      setAplicadorNome('')
      setAplicadorMatricula('')
      setFeedback({ type: 'success', message: 'Treinamento aplicado. O link e o QR Code já estão disponíveis.' })
    } catch (erro) {
      setFeedback({
        type: 'error',
        message: erro instanceof ApiError ? erro.message : 'Não foi possível aplicar o treinamento.',
      })
    } finally {
      setSalvando(false)
    }
  }

  return (
    <div className="treinamento-aplicar">
      {podeAplicar ? (
        <div className="area-actions">
          <button
            type="button"
            className={editando ? 'secondary-button ativo' : 'secondary-button'}
            aria-pressed={editando}
            onClick={() => {
              setFeedback(null)
              setEditando(true)
              setAba(null)
            }}
          >
            Editar treinamento
          </button>
          {(
            [
              ['nova', 'Nova turma'],
              ['historico', 'Histórico'],
              ['turmas', 'Turmas'],
            ] as const
          ).map(([id, rotulo]) => (
            <button
              key={id}
              type="button"
              className={aba === id ? 'secondary-button ativo' : 'secondary-button'}
              aria-pressed={aba === id}
              onClick={() => {
                setFeedback(null)
                setEditando(false)
                setAba(id)
              }}
            >
              {rotulo}
            </button>
          ))}
        </div>
      ) : null}

      {!editando && !aba ? (
      <article className="treinamento-poster-destaque">
        {atual.coverPhoto ? (
          <img className="treinamento-poster-capa" src={atual.coverPhoto} alt="" />
        ) : null}
        <div className="treinamento-poster-corpo">
          <h3>{atual.name}</h3>
          <p>{atual.description}</p>
          {atual.audience ? (
            <p className="treinamento-publico">
              <span className="treinamento-publico-rotulo">Público sugerido</span>
              {atual.audience
                .split(';')
                .map((item) => item.trim())
                .filter(Boolean)
                .join(' • ')}
            </p>
          ) : null}
          {(() => {
            const aberta = eventos
              .filter(
                (evento) =>
                  !evento.cancelado &&
                  situacao(evento.data, evento.horario, evento.horarioFim, evento.cancelado) === 'Programado',
              )
              .sort((a, b) => `${a.data}T${a.horario}`.localeCompare(`${b.data}T${b.horario}`))[0]
            if (!aberta) {
              return <p className="treinamento-turma-aviso treinamento-turma-vazia">Sem turma prevista</p>
            }
            const horario =
              aberta.horarioFim && aberta.horarioFim !== aberta.horario
                ? `${aberta.horario} às ${aberta.horarioFim}`
                : aberta.horario
            return (
              <>
                <p className="treinamento-turma-aviso">
                  Próxima turma · {aberta.data.split('-').reverse().join('/')} · {horario}
                </p>
                <AcoesDaTurma
                  token={aberta.shareToken}
                  titulo={atual.name}
                  inscritos={aberta.checkins.length}
                  onErro={(mensagem) => setFeedback({ type: 'error', message: mensagem })}
                />
              </>
            )
          })()}
        </div>
      </article>
      ) : null}

      {editando && podeAplicar ? (
        <FormularioEdicao
          treinamento={atual}
          onErro={(mensagem) => setFeedback({ type: 'error', message: mensagem })}
          onOk={(mensagem) => setFeedback({ type: 'success', message: mensagem })}
          onSalvo={(atualizado) => {
            const mesclado = {
              ...atual,
              ...atualizado,
              proximaTurmaData: atual.proximaTurmaData,
              proximaTurmaHorario: atual.proximaTurmaHorario,
              proximaTurmaToken: atual.proximaTurmaToken,
              proximaTurmaInscritos: atual.proximaTurmaInscritos,
            }
            setAtual(mesclado)
            onAtualizado?.(mesclado)
            carregarHistorico()
          }}
        />
      ) : null}

      {podeAplicar && !editando && aba === 'nova' ? (
        <section className="treinamento-bloco">
          <h3>Nova turma</h3>
          <p className="field-hint">Marque o dia e o horário da próxima aplicação deste treinamento.</p>
          <form className="material-form-grid apresentacao-form" onSubmit={(event) => void aplicar(event)}>
              <label className="full-width">
                Dia
                <input type="date" value={data} onChange={(event) => setData(event.target.value)} required disabled={salvando} />
              </label>
            <label>
            Horário de início
            <input
                  type="time"
                  value={horario}
                  onChange={(event) => setHorario(event.target.value)}
                  required
                  disabled={salvando}
                />
              </label>
            <label>
            Horário de fim
            <input
                  type="time"
                  value={horarioFim}
                  onChange={(event) => setHorarioFim(event.target.value)}
                  required
                  disabled={salvando}
                />
              </label>
              <p className="field-hint full-width">
                Pode ser o dia em que o treinamento já foi realizado ou a data programada.
              </p>
              <div className="full-width">
                <span className="treinamento-campo-titulo">Formato</span>
                <div className="treinamento-modalidade">
                  {(
                    [
                      ['presencial', 'Presencial'],
                      ['online', 'Online'],
                      ['hibrido', 'Híbrido'],
                    ] as const
                  ).map(([id, rotulo]) => (
                    <button
                      key={id}
                      type="button"
                      className={modalidade === id ? 'ativo' : ''}
                      onClick={() => setModalidade(id)}
                      disabled={salvando}
                    >
                      {rotulo}
                    </button>
                  ))}
                </div>
              </div>
              <label htmlFor={`${formId}-nome`}>
                Nome de quem aplica
                <input
                  id={`${formId}-nome`}
                  type="text"
                  value={aplicadorNome}
                  onChange={(event) => setAplicadorNome(event.target.value)}
                  placeholder="Nome completo"
                  disabled={salvando}
                  required
                />
              </label>
              <label htmlFor={`${formId}-matricula`}>
                Matrícula de quem aplica
                <input
                  id={`${formId}-matricula`}
                  type="text"
                  value={aplicadorMatricula}
                  onChange={(event) => setAplicadorMatricula(event.target.value)}
                  placeholder="Matrícula"
                  disabled={salvando}
                  required
                />
              </label>
              <div className="full-width area-actions">
                <button type="submit" className="primary-button" disabled={salvando}>
                  {salvando ? 'Salvando...' : 'Salvar turma'}
                </button>
              </div>
            </form>
        </section>
      ) : null}

      {podeAplicar && !editando && aba === 'historico' ? (
        <section className="treinamento-historico treinamento-bloco">
          <h3>Histórico de alterações</h3>
          {historico.length === 0 ? <p className="entrada-panel-empty">Nenhuma alteração registrada.</p> : null}
          {historico.map((revisao) => {
            const autor = pessoa(revisao.createdByName, revisao.createdByRegistration)
            return (
              <article key={revisao.id} className="software-card">
                <p className="software-version-line">
                  {new Date(revisao.createdAt).toLocaleString('pt-BR')}
                  {autor ? ` · ${autor}` : ''}
                </p>
                <p className="treinamento-turma-aviso">{revisao.mudancas.join(' · ')}</p>
                <h4>{revisao.name}</h4>
                <p>{revisao.description}</p>
                {revisao.audience ? (
                  <p className="field-hint">Público sugerido · {publicoComBolinhas(revisao.audience)}</p>
                ) : null}
                {revisao.arquivos.length ? (
                  <ul className="treinamento-arquivos">
                    {revisao.arquivos.map((arquivo) => (
                      <li key={arquivo.id}>
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() =>
                            void api.downloadTreinamentoArquivo(arquivo.id, arquivo.name).catch(() => {
                              setFeedback({ type: 'error', message: 'Não foi possível baixar o arquivo.' })
                            })
                          }
                        >
                          {arquivo.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </article>
            )
          })}
        </section>
      ) : null}

      {feedback ? (
        <LoginFeedback
          type={feedback.type}
          message={feedback.message}
          onClose={feedback.type === 'success' ? () => setFeedback(null) : undefined}
        />
      ) : null}

      {(aba === 'turmas' && !editando) || !podeAplicar ? (
      <section className="treinamento-bloco">
        <h3>Turmas</h3>
        {loading ? <p className="entrada-panel-empty">Carregando turmas...</p> : null}
        {!loading && eventos.length === 0 ? (
          <p className="entrada-panel-empty">Nenhuma turma registrada.</p>
        ) : null}
        {eventos.map((evento) => (
          <EventoCard
            key={evento.id}
            evento={evento}
            podeAplicar={podeAplicar}
            podeCancelar={podeCancelar}
            onEvento={(atualizado) =>
              setEventos((lista) => lista.map((item) => (item.id === atualizado.id ? atualizado : item)))
            }
            onErro={(mensagem) => setFeedback({ type: 'error', message: mensagem })}
            onOk={(mensagem) => setFeedback({ type: 'success', message: mensagem })}
          />
        ))}
      </section>
      ) : null}
    </div>
  )
}
