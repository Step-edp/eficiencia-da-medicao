import { useEffect, useState } from 'react'
import { api, ApiError } from '../api'
import { LoginFeedback } from '../LoginFeedback'
import { RatmLaudoViewer } from './RatmLaudoViewer'
import { formatRatmLaudoNumber, mapRatmLaudoFromApi, type RatmLaudo } from './laudos'
import { downloadRatmLaudoPdf, openRatmLaudoPdf } from './laudoPdf'

type RatmAprovacaoPanelProps = {
  laudos: RatmLaudo[]
  onLaudoUpdated: (laudo: RatmLaudo) => void
  onLaudoApproved: (laudo: RatmLaudo) => void
  onLaudoDeleted?: (laudoId: string) => void
  onLaudoRedone?: (laudo: RatmLaudo, revoked: RatmLaudo) => void
  readOnly?: boolean
  isAdmin?: boolean
  approvedOnly?: boolean
  approverUserId?: string
  approverIsLab?: boolean
  loading?: boolean
}

export function RatmAprovacaoPanel({
  laudos,
  onLaudoUpdated,
  onLaudoApproved,
  onLaudoDeleted,
  onLaudoRedone,
  readOnly = false,
  isAdmin = false,
  approvedOnly = false,
  approverUserId,
  approverIsLab = false,
  loading = false,
}: RatmAprovacaoPanelProps) {
  const [viewingLaudo, setViewingLaudo] = useState<RatmLaudo | null>(null)
  const [viewerMode, setViewerMode] = useState<'view' | 'edit'>('view')
  const [redoingLaudo, setRedoingLaudo] = useState(false)
  const [search, setSearch] = useState('')
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [approvingId, setApprovingId] = useState<string | null>(null)
  const [downloadingSheet, setDownloadingSheet] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [tab, setTab] = useState<'pending' | 'approved'>('pending')
  const query = search.trim().toLocaleLowerCase('pt-BR')
  const matchesSearch = (laudo: RatmLaudo) => {
    if (!query) return true
    const haystack = [
      formatRatmLaudoNumber(laudo.ratmNumber, laudo.createdAt),
      laudo.meter,
      laudo.client,
      laudo.createdByName,
      laudo.createdByRegistration,
      new Date(laudo.createdAt).toLocaleString('pt-BR'),
    ]
      .join(' ')
      .toLocaleLowerCase('pt-BR')
    return haystack.includes(query)
  }
  const pendingLaudos = laudos.filter((laudo) => laudo.status === 'Pendente' && !laudo.revokedAt)
  const approvedLaudos = laudos.filter((laudo) => laudo.status === 'Aprovado' && !laudo.revokedAt)
  const visiblePending = pendingLaudos.filter(matchesSearch)
  const visibleApproved = approvedLaudos.filter(matchesSearch)

  useEffect(() => {
    if (!successMessage) return
    const timer = window.setTimeout(() => setSuccessMessage(''), 5000)
    return () => window.clearTimeout(timer)
  }, [successMessage])

  const approveLaudo = async (laudo: RatmLaudo) => {
    setApprovingId(laudo.id)
    setDeleteError('')
    setSuccessMessage('')
    try {
      const response = await api.approveRatmLaudo(laudo.id, { clientPresent: 'Não' })
      const approved = mapRatmLaudoFromApi(response.laudo)
      onLaudoApproved(approved)
      setSuccessMessage(
        `Laudo ${formatRatmLaudoNumber(approved.ratmNumber, approved.createdAt)} aprovado com sucesso.`,
      )
      setTab('approved')
    } catch (error) {
      setDeleteError(error instanceof ApiError ? error.message : 'Não foi possível aprovar o laudo.')
    } finally {
      setApprovingId(null)
    }
  }

  const downloadApprovedSheet = async () => {
    setDownloadingSheet(true)
    setDeleteError('')
    try {
      await api.downloadApprovedRatmLaudosExcel()
    } catch (error) {
      setDeleteError(
        error instanceof ApiError ? error.message : 'Não foi possível baixar a planilha.',
      )
    } finally {
      setDownloadingSheet(false)
    }
  }

  const deleteLaudo = async (laudo: RatmLaudo) => {
    const number = formatRatmLaudoNumber(laudo.ratmNumber, laudo.createdAt)
    const confirmed = window.confirm(`Excluir o laudo ${number} do medidor ${laudo.meter}?`)
    if (!confirmed) return

    setDeletingId(laudo.id)
    setDeleteError('')
    try {
      await api.deleteRatmLaudo(laudo.id)
      onLaudoDeleted?.(laudo.id)
      if (viewingLaudo?.id === laudo.id) setViewingLaudo(null)
    } catch (error) {
      setDeleteError(
        error instanceof ApiError ? error.message : 'Não foi possível excluir o laudo.',
      )
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <>
      <label className="approval-search">
        Pesquisar
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Laudo, medidor ou cliente"
        />
      </label>

      {successMessage ? (
        <LoginFeedback
          type="success"
          message={successMessage}
          fixed={false}
          onClose={() => setSuccessMessage('')}
        />
      ) : null}

      {deleteError ? (
        <div className="login-feedback error" role="status">
          {deleteError}
        </div>
      ) : null}

      {approvedOnly ? null : (
      <div
        className="panel-switch users-view-switch lab-agendar-switch"
        role="tablist"
        aria-label="Aprovação de laudos"
      >
        <button
          className={tab === 'pending' ? 'active' : ''}
          type="button"
          role="tab"
          aria-selected={tab === 'pending'}
          onClick={() => setTab('pending')}
        >
          Pendente Aprovação
        </button>
        <button
          className={tab === 'approved' ? 'active' : ''}
          type="button"
          role="tab"
          aria-selected={tab === 'approved'}
          onClick={() => setTab('approved')}
        >
          Relatórios Aprovados
        </button>
      </div>
      )}

      {!approvedOnly && tab === 'pending' ? (
      <section className="approval-section">
        <div className="approval-list" aria-label="Laudos de RATM pendentes">
          {loading && pendingLaudos.length === 0 ? (
            <p className="generated-password-empty">Carregando laudos...</p>
          ) : pendingLaudos.length === 0 ? (
            <p className="generated-password-empty">
              Nenhum laudo de RATM aguardando aprovação.
            </p>
          ) : visiblePending.length === 0 ? (
            <p className="generated-password-empty">
              Nenhum laudo encontrado com essa pesquisa.
            </p>
          ) : (
            visiblePending.map((laudo) => (
              <article key={laudo.id} className="approval-item">
                <div className="approval-item-info">
                  <strong>Laudo {formatRatmLaudoNumber(laudo.ratmNumber, laudo.createdAt)}</strong>
                  <span>Medidor: {laudo.meter}</span>
                  <span>Cliente: {laudo.client}</span>
                  <span>
                    Ensaio realizado por:{' '}
                    {laudo.createdByName || laudo.createdByRegistration
                      ? `${laudo.createdByName || '—'}${
                          laudo.createdByRegistration ? ` (${laudo.createdByRegistration})` : ''
                        }`
                      : '—'}
                  </span>
                  <span>Gerado em {new Date(laudo.createdAt).toLocaleString('pt-BR')}</span>
                </div>
                <div className="approval-item-actions">
                  <button
                    className="secondary-button approval-action-button"
                    type="button"
                    onClick={() => openRatmLaudoPdf(laudo.id)}
                  >
                    Visualizar PDF
                  </button>
                  <button
                    className="secondary-button approval-action-button"
                    type="button"
                    onClick={() => {
                      void downloadRatmLaudoPdf(laudo.id).catch(() => {
                        setDeleteError('Não foi possível baixar o PDF.')
                      })
                    }}
                  >
                    Baixar PDF
                  </button>
                  {readOnly ? null : (
                    <button
                      className="secondary-button approval-action-button"
                      type="button"
                      onClick={() => {
                        void api
                          .getRatmLaudo(laudo.id)
                          .then((response) => {
                            setViewerMode('edit')
                            setViewingLaudo(mapRatmLaudoFromApi(response.laudo))
                          })
                          .catch(() => {
                            setDeleteError('Não foi possível abrir o laudo para edição.')
                          })
                      }}
                    >
                      Editar
                    </button>
                  )}
                  {readOnly ? null : (
                    <button
                      className="secondary-button approval-action-button is-approve"
                      type="button"
                      disabled={isAdmin || approvingId === laudo.id}
                      title={isAdmin ? 'O administrador não pode aprovar o laudo.' : undefined}
                      onClick={() => void approveLaudo(laudo)}
                    >
                      Aprovar
                    </button>
                  )}
                  {isAdmin ? (
                    <button
                      className="secondary-button approval-action-button is-delete"
                      type="button"
                      disabled={deletingId === laudo.id}
                      onClick={() => void deleteLaudo(laudo)}
                    >
                      Excluir
                    </button>
                  ) : null}
                </div>
              </article>
            ))
          )}
        </div>
      </section>
      ) : (
      <section className="approval-section">
        <div className="approval-toolbar">
          <button
            className="secondary-button"
            type="button"
            disabled={downloadingSheet || loading || approvedLaudos.length === 0}
            onClick={() => void downloadApprovedSheet()}
          >
            {downloadingSheet ? 'Baixando...' : 'Baixar planilha'}
          </button>
        </div>
        <div className="approval-list" aria-label="Relatórios RATM aprovados">
          {loading && approvedLaudos.length === 0 ? (
            <p className="generated-password-empty">Carregando laudos...</p>
          ) : approvedLaudos.length === 0 ? (
            <p className="generated-password-empty">Nenhum relatório aprovado.</p>
          ) : visibleApproved.length === 0 ? (
            <p className="generated-password-empty">
              Nenhum laudo encontrado com essa pesquisa.
            </p>
          ) : (
            visibleApproved.map((laudo) => (
              <article key={laudo.id} className="approval-item">
                <div className="approval-item-info">
                  <strong>Laudo {formatRatmLaudoNumber(laudo.ratmNumber, laudo.createdAt)}</strong>
                  <span>Medidor: {laudo.meter}</span>
                  <span>Cliente: {laudo.client}</span>
                  <span>
                    Ensaio realizado por:{' '}
                    {laudo.createdByName || laudo.createdByRegistration
                      ? `${laudo.createdByName || '—'}${
                          laudo.createdByRegistration ? ` (${laudo.createdByRegistration})` : ''
                        }`
                      : '—'}
                  </span>
                  <span>Gerado em {new Date(laudo.createdAt).toLocaleString('pt-BR')}</span>
                </div>
                <div className="approval-item-actions">
                  {approverIsLab && !readOnly ? (
                    <button
                      className="secondary-button approval-action-button"
                      type="button"
                      onClick={() => {
                        setDeleteError('')
                        void api
                          .getRatmLaudo(laudo.id)
                          .then((response) => {
                            setRedoingLaudo(true)
                            setViewerMode('edit')
                            setViewingLaudo(mapRatmLaudoFromApi(response.laudo))
                          })
                          .catch(() => {
                            setDeleteError('Não foi possível abrir o laudo para refazer.')
                          })
                      }}
                    >
                      Refazer RATM
                    </button>
                  ) : null}
                  <button
                    className="secondary-button approval-action-button"
                    type="button"
                    onClick={() => openRatmLaudoPdf(laudo.id)}
                  >
                    Visualizar PDF
                  </button>
                  <button
                    className="secondary-button approval-action-button"
                    type="button"
                    onClick={() => {
                      void downloadRatmLaudoPdf(laudo.id).catch(() => {
                        setDeleteError('Não foi possível baixar o PDF.')
                      })
                    }}
                  >
                    Baixar PDF
                  </button>
                  {isAdmin ? (
                    <button
                      className="secondary-button approval-action-button is-delete"
                      type="button"
                      disabled={deletingId === laudo.id}
                      onClick={() => void deleteLaudo(laudo)}
                    >
                      Excluir
                    </button>
                  ) : null}
                </div>
              </article>
            ))
          )}
        </div>
      </section>
      )}

      {viewingLaudo ? (
        <RatmLaudoViewer
          laudo={viewingLaudo}
          initialMode={viewerMode}
          redo={redoingLaudo}
          readOnly={readOnly}
          approverUserId={approverUserId}
          approverIsLab={approverIsLab}
          onRedone={(created, revoked) => {
            onLaudoRedone?.(created, revoked)
            setViewingLaudo(null)
            setRedoingLaudo(false)
            setTab('pending')
            setSuccessMessage(
              `Laudo ${formatRatmLaudoNumber(created.ratmNumber, created.createdAt)} gerado. O laudo ${formatRatmLaudoNumber(revoked.ratmNumber, revoked.createdAt)} foi revogado.`,
            )
          }}
          onClose={() => {
            setViewingLaudo(null)
            setRedoingLaudo(false)
          }}
          onUpdated={(laudo) => {
            onLaudoUpdated(laudo)
            setViewingLaudo(laudo)
          }}
          onApproved={(laudo) => {
            onLaudoApproved(laudo)
            setViewingLaudo(null)
          }}
        />
      ) : null}
    </>
  )
}
