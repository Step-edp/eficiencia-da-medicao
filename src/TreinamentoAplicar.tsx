import { FormEvent, MouseEvent, useEffect, useId, useState } from 'react'
import QRCode from 'qrcode'
import {
  api,
  ApiError,
  type TreinamentoEventoRecord,
  type TreinamentoRecord,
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

function situacao(data: string, horario: string) {
  const [ano, mes, dia] = data.split('-').map(Number)
  const [hora, minuto] = horario.split(':').map(Number)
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

function EventoCard({
  evento,
  onEvento,
  onErro,
  onOk,
}: {
  evento: TreinamentoEventoRecord
  onEvento: (evento: TreinamentoEventoRecord) => void
  onErro: (mensagem: string) => void
  onOk: (mensagem: string) => void
}) {
  const inputId = useId()
  const [digitalAberto, setDigitalAberto] = useState(false)
  const [enviandoFotos, setEnviandoFotos] = useState(false)
  const [enviandoLista, setEnviandoLista] = useState(false)
  const [copiado, setCopiado] = useState(false)
  const link = linkCheckin(evento.shareToken)
  const estado = situacao(evento.data, evento.horario)

  const copiar = async () => {
    try {
      const resultado = await compartilharEvento(evento.shareToken, 'Inscrição no treinamento')
      if (resultado !== 'copied') return
      setCopiado(true)
      window.setTimeout(() => setCopiado(false), 2000)
    } catch {
      onErro('Não foi possível compartilhar o evento. Selecione o endereço e copie manualmente.')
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
      <header className="treinamento-evento-topo">
        <div>
          <h3>
            {formatarData(evento.data)} · {evento.horario}
          </h3>
          <p>
            {evento.aplicadorNome} ({evento.aplicadorMatricula})
          </p>
        </div>
        <div className="treinamento-badges">
          <span className={`treinamento-badge ${estado === 'Programado' ? 'programado' : 'realizado'}`}>
            {estado}
          </span>
          <span className={`treinamento-badge ${evento.modalidade}`}>
            {evento.modalidade === 'online' ? 'Online' : 'Presencial'}
          </span>
        </div>
      </header>

      <div className="treinamento-bloco">
        <h4>Link para inscrição</h4>
        <div className="treinamento-link-row">
          <input type="text" readOnly value={link} onFocus={(event) => event.currentTarget.select()} />
          <button type="button" className="secondary-button" onClick={() => void copiar()}>
            {copiado ? 'Link copiado' : 'Compartilhar'}
          </button>
        </div>
      </div>

      <div className="treinamento-bloco">
        <h4>Evidências</h4>
        <label className="secondary-button prefaturamento-importar" htmlFor={`${inputId}-fotos`}>
          {enviandoFotos ? 'Enviando fotos...' : 'Enviar fotos'}
        </label>
        <input
          id={`${inputId}-fotos`}
          className="sr-only"
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,image/gif"
          disabled={enviandoFotos}
          onChange={(event) => {
            const lista = event.target.files
            event.target.value = ''
            if (lista?.length) void enviarFotos(lista)
          }}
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
        <label className="secondary-button prefaturamento-importar" htmlFor={`${inputId}-lista`}>
          {enviandoLista ? 'Enviando lista...' : 'Enviar foto ou PDF'}
        </label>
        <input
          id={`${inputId}-lista`}
          className="sr-only"
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,.pdf"
          disabled={enviandoLista}
          onChange={(event) => {
            const lista = event.target.files
            event.target.value = ''
            if (lista?.length) void enviarLista(lista)
          }}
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

      <button
        type="button"
        className="treinamento-digital-button"
        onClick={() => setDigitalAberto((aberto) => !aberto)}
      >
        Lista de presença digital
        {evento.checkins.length ? ` · ${evento.checkins.length}` : ''}
      </button>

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
                  <span>{new Date(pessoa.createdAt).toLocaleString('pt-BR')} · ciência confirmada</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="field-hint">Ninguém fez check-in ainda.</p>
          )}
        </div>
      ) : null}
    </article>
  )
}

export function TreinamentoAplicar({
  treinamento,
  iniciarFormulario,
  podeAplicar,
  onBack,
}: {
  treinamento: TreinamentoRecord
  iniciarFormulario: boolean
  podeAplicar: boolean
  onBack: () => void
}) {
  const formId = useId()
  const [eventos, setEventos] = useState<TreinamentoEventoRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [formAberto, setFormAberto] = useState(iniciarFormulario && podeAplicar)
  const [salvando, setSalvando] = useState(false)
  const [data, setData] = useState(hoje())
  const [horario, setHorario] = useState('08:00')
  const [modalidade, setModalidade] = useState<'presencial' | 'online'>('presencial')
  const [aplicadorNome, setAplicadorNome] = useState('')
  const [aplicadorMatricula, setAplicadorMatricula] = useState('')
  const [feedback, setFeedback] = useState<Feedback | null>(null)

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
      setFeedback({ type: 'error', message: 'Informe o horário do treinamento.' })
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
        modalidade,
        aplicadorNome: aplicadorNome.trim(),
        aplicadorMatricula: aplicadorMatricula.trim(),
      })
      setEventos((atual) => [resposta.evento, ...atual.filter((item) => item.id !== resposta.evento.id)])
      setFormAberto(false)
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
      <div className="area-actions">
        <button type="button" className="secondary-button" onClick={onBack}>
          Voltar para a lista
        </button>
      </div>

      <article className="treinamento-poster-destaque">
        {treinamento.coverPhoto ? (
          <img className="treinamento-poster-capa" src={treinamento.coverPhoto} alt="" />
        ) : null}
        <div className="treinamento-poster-corpo">
          <h3>{treinamento.name}</h3>
          <p>{treinamento.description}</p>
          {treinamento.audience ? (
            <p className="treinamento-publico">
              <span className="treinamento-publico-rotulo">Público sugerido</span>
              {treinamento.audience
                .split(';')
                .map((item) => item.trim())
                .filter(Boolean)
                .join(' • ')}
            </p>
          ) : null}
          {(() => {
            const aberta = eventos.find((evento) => situacao(evento.data, evento.horario) === 'Programado')
            if (!aberta) return null
            return (
              <>
                <p className="treinamento-turma-aviso">Nova turma aberta</p>
                <AcoesDaTurma
                  token={aberta.shareToken}
                  titulo={treinamento.name}
                  inscritos={aberta.checkins.length}
                  onErro={(mensagem) => setFeedback({ type: 'error', message: mensagem })}
                />
              </>
            )
          })()}
        </div>
      </article>

      {feedback ? (
        <LoginFeedback
          type={feedback.type}
          message={feedback.message}
          onClose={feedback.type === 'success' ? () => setFeedback(null) : undefined}
        />
      ) : null}

      {podeAplicar ? (
      <button
        type="button"
        className="treinamento-aplicar-button"
        onClick={() => {
          setFeedback(null)
          setFormAberto((aberto) => !aberto)
        }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="4" y="5" width="16" height="15" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M8 3v4M16 3v4M4 10h16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
        {formAberto ? 'Fechar formulário' : 'Aplicar treinamento'}
      </button>
      ) : null}

      {formAberto ? (
        <form className="material-form-grid apresentacao-form" onSubmit={(event) => void aplicar(event)}>
          <label>
            Dia
            <input type="date" value={data} onChange={(event) => setData(event.target.value)} required disabled={salvando} />
          </label>
          <label>
            Horário
            <input
              type="time"
              value={horario}
              onChange={(event) => setHorario(event.target.value)}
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
              <button
                type="button"
                className={modalidade === 'presencial' ? 'ativo' : ''}
                onClick={() => setModalidade('presencial')}
                disabled={salvando}
              >
                Presencial
              </button>
              <button
                type="button"
                className={modalidade === 'online' ? 'ativo' : ''}
                onClick={() => setModalidade('online')}
                disabled={salvando}
              >
                Online
              </button>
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
              {salvando ? 'Salvando...' : 'Salvar aplicação'}
            </button>
          </div>
        </form>
      ) : null}

      {loading ? <p className="entrada-panel-empty">Carregando aplicações...</p> : null}
      {eventos.map((evento) => (
        <EventoCard
          key={evento.id}
          evento={evento}
          onEvento={(atualizado) =>
            setEventos((lista) => lista.map((item) => (item.id === atualizado.id ? atualizado : item)))
          }
          onErro={(mensagem) => setFeedback({ type: 'error', message: mensagem })}
          onOk={(mensagem) => setFeedback({ type: 'success', message: mensagem })}
        />
      ))}
    </div>
  )
}
