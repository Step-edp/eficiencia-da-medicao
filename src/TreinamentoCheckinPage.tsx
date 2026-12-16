import { FormEvent, useEffect, useState } from 'react'
import { EdpLogo } from './EdpLogo'

type CheckinInfo = {
  treinamento: string
  data: string
  horario: string
  horarioFim?: string
  modalidade: 'presencial' | 'online' | 'hibrido'
  aplicadorNome: string
  aplicadorMatricula: string
  iniciado?: boolean
  encerrado?: boolean
  cancelado?: boolean
}

function formatarData(iso: string) {
  const [ano, mes, dia] = iso.split('-')
  if (!ano || !mes || !dia) return iso
  return `${dia}/${mes}/${ano}`
}

export function TreinamentoCheckinPage({ token }: { token: string }) {
  const [loading, setLoading] = useState(true)
  const [enviando, setEnviando] = useState(false)
  const [baixando, setBaixando] = useState(false)
  const [info, setInfo] = useState<CheckinInfo | null>(null)
  const [confirmado, setConfirmado] = useState(false)
  const [nome, setNome] = useState('')
  const [matricula, setMatricula] = useState('')
  const [whatsapp, setWhatsapp] = useState('')
  const [termo, setTermo] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  useEffect(() => {
    let ativo = true
    void fetch(`/api/public/treinamento-checkin/${encodeURIComponent(token)}`)
      .then(async (response) => {
        const payload = (await response.json()) as CheckinInfo & { error?: string }
        if (!response.ok) throw new Error(payload.error ?? 'Não foi possível abrir o check-in.')
        if (ativo) setInfo(payload)
      })
      .catch((erro) => {
        if (!ativo) return
        setFeedback({
          type: 'error',
          message: erro instanceof Error ? erro.message : 'Não foi possível abrir o check-in.',
        })
      })
      .finally(() => {
        if (ativo) setLoading(false)
      })
    return () => {
      ativo = false
    }
  }, [token])

  const enviar = async (event: FormEvent) => {
    event.preventDefault()
    if (!termo) {
      setFeedback({ type: 'error', message: 'Marque o termo de ciência para confirmar o check-in.' })
      return
    }
    setEnviando(true)
    setFeedback(null)
    try {
      const response = await fetch(`/api/public/treinamento-checkin/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nome: nome.trim(),
          matricula: matricula.trim(),
          whatsapp: whatsapp.trim(),
          termoAceito: true,
        }),
      })
      const payload = (await response.json().catch(() => ({}))) as { error?: string; message?: string }
      if (!response.ok) throw new Error(payload.error ?? 'Não foi possível confirmar o check-in.')
      setConfirmado(true)
      setFeedback({ type: 'success', message: payload.message ?? 'Check-in confirmado.' })
    } catch (erro) {
      setFeedback({
        type: 'error',
        message: erro instanceof Error ? erro.message : 'Não foi possível confirmar o check-in.',
      })
    } finally {
      setEnviando(false)
    }
  }

  const baixarComprovante = async () => {
    setBaixando(true)
    try {
      const resposta = await fetch(
        `/api/public/treinamento-checkin/${encodeURIComponent(token)}/comprovante?matricula=${encodeURIComponent(matricula.trim())}`,
      )
      if (!resposta.ok) {
        const payload = (await resposta.json().catch(() => ({}))) as { error?: string }
        throw new Error(payload.error ?? 'Não foi possível baixar o comprovante.')
      }
      const blob = await resposta.blob()
      const url = URL.createObjectURL(blob)
      const ancora = document.createElement('a')
      ancora.href = url
      ancora.download = `comprovante-check-in-${matricula.trim() || 'participante'}.pdf`
      document.body.appendChild(ancora)
      ancora.click()
      ancora.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1500)
    } catch (erro) {
      setFeedback({
        type: 'error',
        message: erro instanceof Error ? erro.message : 'Não foi possível baixar o comprovante.',
      })
    } finally {
      setBaixando(false)
    }
  }

  return (
    <main className="shell">
      <section className="home-card satisfaction-survey-card">
        <EdpLogo />
        <p className="section-tag">Telemedição</p>
        <h2>Check-in do treinamento</h2>

        {loading ? <p>Carregando treinamento...</p> : null}

        {feedback ? (
          <div className={`login-feedback ${feedback.type}`} role="status">
            {feedback.message}
          </div>
        ) : null}

        {info ? (
          <div className="satisfaction-survey-summary">
            <strong>{info.treinamento}</strong>
            <p>
              {formatarData(info.data)} · {info.horario}
              {info.horarioFim && info.horarioFim !== info.horario ? ` às ${info.horarioFim}` : ''} ·{' '}
              {info.modalidade === 'online' ? 'Online' : info.modalidade === 'hibrido' ? 'Híbrido' : 'Presencial'}
            </p>
            <p>
              Aplicado por {info.aplicadorNome} ({info.aplicadorMatricula})
            </p>
          </div>
        ) : null}

        {confirmado ? (
          <button
            type="button"
            className="primary-button"
            disabled={baixando}
            onClick={() => void baixarComprovante()}
          >
            {baixando ? 'Gerando comprovante...' : 'Baixar comprovante de check-in'}
          </button>
        ) : null}

        {info?.cancelado ? (
          <p className="treinamento-checkin-aguardando">Este evento foi cancelado.</p>
        ) : null}

        {info && !info.cancelado && !info.iniciado && !confirmado ? (
          <p className="treinamento-checkin-aguardando">Esse evento ainda não iniciou</p>
        ) : null}

        {info && !info.cancelado && info.encerrado && !confirmado ? (
          <p className="treinamento-checkin-aguardando">O check-in deste evento já encerrou.</p>
        ) : null}

        {info?.iniciado && !info.encerrado && !info.cancelado && !confirmado ? (
          <form className="satisfaction-survey-form" onSubmit={(event) => void enviar(event)}>
            <label className="full-width">
              Nome completo
              <input
                type="text"
                value={nome}
                onChange={(event) => setNome(event.target.value)}
                autoComplete="name"
                required
                disabled={enviando}
              />
            </label>
            <label className="full-width">
              Matrícula
              <input
                type="text"
                value={matricula}
                onChange={(event) => setMatricula(event.target.value)}
                autoComplete="off"
                required
                disabled={enviando}
              />
            </label>
            <label className="full-width">
              WhatsApp
              <input
                type="tel"
                value={whatsapp}
                onChange={(event) => setWhatsapp(event.target.value)}
                placeholder="(00) 00000-0000"
                autoComplete="tel"
                required
                disabled={enviando}
              />
            </label>
            <label className="treinamento-termo">
              <input
                type="checkbox"
                checked={termo}
                onChange={(event) => setTermo(event.target.checked)}
                disabled={enviando}
              />
              <span>
                Declaro ciência da minha participação neste treinamento e do conteúdo apresentado.
              </span>
            </label>
            <button type="submit" className="primary-button" disabled={enviando}>
              {enviando ? 'Confirmando...' : 'Confirmar check-in'}
            </button>
          </form>
        ) : null}
      </section>
    </main>
  )
}
