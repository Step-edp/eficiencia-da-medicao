import { FormEvent, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { EdpLogo } from './EdpLogo'
import { ScheduleAgendarForm } from './ScheduleAgendarForm'
import { LabAgendarPanel } from './LabAgendarPanel'
import { LabDashboardPanel } from './LabDashboardPanel'
import { FieldTeamCadastrarForm } from './FieldTeamCadastrarForm'
import { FieldTeamConsultarPanel } from './FieldTeamConsultarPanel'
import { PontoFocalDashboard } from './PontoFocalDashboard'
import { EnviarDocumentosPanel } from './EnviarDocumentosPanel'
import { ScheduleDateAdjustmentsPanel } from './ScheduleDateAdjustmentsPanel'
import { DeviationsPanel } from './DeviationsPanel'
import { DeviationAnalysisPanel } from './DeviationAnalysisPanel'
import { EnsaiarForm } from './EnsaiarForm'
import { CadastrosPanel } from './CadastrosPanel'
import { UserDetailModal } from './UserDetailModal'
import { ErrorBoundary } from './ErrorBoundary'
import { UserProfilePhoto } from './UserProfilePhoto'
import { UsersDashboard } from './UsersDashboard'
import { GestaoDashboard, CellResponsibleEditor, CreateOrgAreaForm, AreaLeadershipEditor, GestaoPessoasPanel } from './GestaoDashboard'
import { AgendaPanel, agendaViewTitle, type AgendaView } from './AgendaPanel'
import { CiscPanel } from './CiscPanel'
import {
  ADMIN_PREVIEW_PROFILE_ID,
  CADASTRO_PROFILES,
  getCadastroProfile,
  getHomeAreasForProfilePreview,
  getHomeAreasForUser,
  getAccessiblePortals,
  isFieldTeamCsdScope,
  isCsdLeiturasFaturamentoScope,
  isLavraturaBackofficeScope,
  isLavraturaEquipeCampoScope,
  isLavraturaPontoFocalScope,
  isMedicaoEstagiario,
  isLabMedicaoViewOnly,
  isLabMedicaoOperator,
  isTelemedicaoBackoffice,
  isConsumoIrregular,
  isConsumoIrregularAnalista,
  isPureComprasPortal,
  skipsVacationAgenda,
  listUsersForCadastroProfile,
  PORTAL_AREAS,
} from './profilesAccess'
import { CONSUMO_IRREGULAR_LAB_PROCESSES } from './registrationOptions'
import { ConsultarRatmPanel } from './ratm/ConsultarRatmPanel'
import { RatmAprovacaoPanel } from './ratm/RatmAprovacaoPanel'
import { SatisfactionSurveyPage } from './ratm/SatisfactionSurveyPage'
import { formatRatmLaudoNumber, mapRatmLaudoFromApi, type RatmLaudo } from './ratm/laudos'
import type { RatmFormData } from './ratm/types'
import { LabMeasurementTrail, LabTrailNav } from './LabMeasurementTrail'
import { EnsaiosCalendar } from './EnsaiosCalendar'
import { CsdsPanel } from './CsdsPanel'
import { CriarModeloPanel } from './CriarModeloPanel'
import { PadronizarDocumentosPanel } from './PadronizarDocumentosPanel'
import { ApresentacaoPanel } from './ApresentacaoPanel'
import { CertificadosPadroesPanel } from './CertificadosPadroesPanel'
import { SoftwaresPanel } from './SoftwaresPanel'
import { TreinamentoPanel } from './TreinamentoPanel'
import { TreinamentoCheckinPage } from './TreinamentoCheckinPage'
import { IrregularityCodesPanel } from './IrregularityCodesPanel'
import { AnalisadoresTensaoPanel } from './AnalisadoresTensaoPanel'
import { AlinhamentoPadroesPanel } from './AlinhamentoPadroesPanel'
import { GrandesClientesPanel } from './GrandesClientesPanel'
import { ReagendarPanel } from './ReagendarPanel'
import { MinhaProdutividadePanel } from './MinhaProdutividadePanel'
import { InventarioPanel } from './InventarioPanel'
import { ConsolidacaoCargaPanel } from './ConsolidacaoCargaPanel'
import { ExecutadasPanel } from './memoryMass/ExecutadasPanel'
import { PreFaturamentoPanel } from './PreFaturamentoPanel'
import { NotasPanel } from './memoryMass/NotasPanel'
import { GalleryPanel } from './GalleryPanel'
import { SupportRequestModal } from './SupportRequestModal'
import { SupportPanel } from './SupportPanel'
import { LoginFeedback } from './LoginFeedback'
import { PassivoPanel } from './PassivoPanel'
import { AuditPanel } from './AuditPanel'
import { EntradaPanel } from './EntradaPanel'
import { CONSOLIDACAO_CARGA_TRAIL_STEPS, ENTRADA_TRAIL_STEP, ENSAIAR_TRAIL_STEP, ENSAIOS_CALENDAR_SECTION, APROVACAO_TRAIL_STEP, getLabTrailLabel, HOMOLOGATION_TRAIL_STEPS, LAB_TRAIL_KEYS, MEMORY_MASS_TRAIL_STEPS } from './labTrailSteps'
import {
  api,
  ApiError,
  type AppUser,
  type HomologationRequest,
  type MaterialRecord,
  type PasswordRecord,
  type PasswordType,
} from './api'
import {
  buildRequestedProfile,
  DEFAULT_AREA_OPTIONS,
  DEFAULT_LOCALITIES,
  EDP_SCOPE_OPTIONS,
  encodeAccessProcess,
  ENGINEER_HOME_SUBAREAS,
  getHomeSubareaProcessGroups,
  isEngineerProcessSubtype,
  isEngineerSubcellSubtype,
  isEngineerAreaSubtype,
  mapTakenSubcellAreas,
  subtypesForCargo,
  TECHNICIAN_SCOPES_BY_AREA,
} from './registrationOptions'
import {
  buildOrgCellsFromRecords,
  DEFAULT_ORG_AREA_LEADERSHIP,
  getOrgCell,
  leadershipPendingReason,
  ORG_STRUCTURE,
  type OrgAreaLeadership,
} from './orgStructure'
import {
  clearHomeNavState,
  loadHomeNavState,
  saveHomeNavState,
  type GestaoHomeTab,
  type UsersViewTab,
} from './homeNavState'

const FIXED_PURCHASE_REQUEST_HASH = '#/compras/pedidos-homologacao'

/** Nome exibido do card. O identificador interno permanece para acesso e navegação salva. */
function measurementSectionTitle(section: string) {
  if (section === 'Geração de senha') return 'Senhas'
  return section
}

const THIRD_PARTY_COMPANIES = ['BMB', 'Cosampa', 'Engelmig', 'Engeserv', 'Provider', 'ROTARY', 'TIVIT'] as const

const AREA_OPTIONS = [...DEFAULT_AREA_OPTIONS] as const

type Panel = 'login' | 'cadastro'
type AppRoute = 'default' | 'compras-homologacao' | 'pesquisa-satisfacao' | 'treinamento-checkin'

function parseAppRoute(hash: string): { route: AppRoute; surveyLaudoId?: string; checkinToken?: string } {
  const normalized = (hash || '').trim()
  if (
    normalized === FIXED_PURCHASE_REQUEST_HASH ||
    normalized.startsWith(`${FIXED_PURCHASE_REQUEST_HASH}?`) ||
    normalized.startsWith(`${FIXED_PURCHASE_REQUEST_HASH}/`)
  ) {
    return { route: 'compras-homologacao' }
  }

  const surveyMatch = normalized.match(/^#\/pesquisa\/([^/?#]+)/)
  if (surveyMatch?.[1]) {
    return { route: 'pesquisa-satisfacao', surveyLaudoId: surveyMatch[1] }
  }

  const checkinMatch = normalized.match(/^#\/treinamento\/checkin\/([^/?#]+)/)
  if (checkinMatch?.[1]) {
    return { route: 'treinamento-checkin', checkinToken: decodeURIComponent(checkinMatch[1]) }
  }

  return { route: 'default' }
}

function getRouteFromHash(hash: string): AppRoute {
  return parseAppRoute(hash).route
}

function extractSsoTokenFromHash(hash: string): string | null {
  const match = hash.match(/(?:^#|[#&])sso=([^&]+)/)
  return match?.[1] ? decodeURIComponent(match[1]) : null
}

function primaryPasswordLabel(record: {
  password: string
  passwordExtras?: Array<{ label: string; value: string }>
}) {
  return record.passwordExtras?.find((item) => item.value && item.value === record.password)?.label || 'Senha'
}

function visiblePasswordExtras(record: {
  password: string
  passwordAk?: string
  passwordEk?: string
  passwordLls?: string
  passwordComplement?: string
  passwordHex?: string
  masterPassword?: string
  passwordExtras?: Array<{ label: string; value: string }>
}) {
  const shown = new Set(
    [
      record.password,
      record.passwordAk,
      record.passwordEk,
      record.passwordLls,
      record.passwordComplement,
      record.passwordHex,
      record.masterPassword,
    ]
      .map((value) => value?.trim())
      .filter(Boolean),
  )
  return (record.passwordExtras ?? []).filter((item) => item.value && !shown.has(item.value))
}

export default function App() {
  const [activePanel, setActivePanel] = useState<Panel>('login')
  const [activeRoute, setActiveRoute] = useState<AppRoute>(() =>
    getRouteFromHash(window.location.hash),
  )
  const [surveyLaudoId, setSurveyLaudoId] = useState<string | undefined>(() =>
    parseAppRoute(window.location.hash).surveyLaudoId,
  )
  const [checkinToken, setCheckinToken] = useState<string | undefined>(() =>
    parseAppRoute(window.location.hash).checkinToken,
  )
  const [bootstrapping, setBootstrapping] = useState(true)
  const [registeredUsers, setRegisteredUsers] = useState<AppUser[]>([])
  const [authenticatedUser, setAuthenticatedUser] = useState<AppUser | null>(null)
  const [homologationRequests, setHomologationRequests] = useState<HomologationRequest[]>([])
  const [authBannerFeedback, setAuthBannerFeedback] = useState<{
    type: 'success' | 'error'
    message: string
  } | null>(null)
  const [showAuthSupport, setShowAuthSupport] = useState(false)
  const [userProfilePhotos, setUserProfilePhotos] = useState<Record<string, string>>({})

  const loadUsersDirectory = useCallback(async () => {
    const usersResponse = await api.listUsers()
    setRegisteredUsers(usersResponse.users)
  }, [])

  const loadAdminData = useCallback(async () => {
    const [usersResponse, requestsResponse] = await Promise.all([
      api.listUsers(),
      api.listHomologationRequests(),
    ])
    setRegisteredUsers(usersResponse.users)
    setHomologationRequests(requestsResponse.requests)
  }, [])

  const loadUserProfilePhotos = useCallback((userIds: string[]) => {
    setUserProfilePhotos((current) => {
      const missingIds = userIds.filter((id) => !(id in current))
      if (!missingIds.length) return current

      void api
        .listUserProfilePhotos(missingIds)
        .then(({ photos }) => {
          setUserProfilePhotos((prev) => ({ ...prev, ...photos }))
        })
        .catch(() => {})

      return current
    })
  }, [])

  useEffect(() => {
    const handleHashChange = () => {
      const parsedRoute = parseAppRoute(window.location.hash)
      setActiveRoute(parsedRoute.route)
      setSurveyLaudoId(parsedRoute.surveyLaudoId)
      setCheckinToken(parsedRoute.checkinToken)
    }

    handleHashChange()
    window.addEventListener('hashchange', handleHashChange)

    return () => {
      window.removeEventListener('hashchange', handleHashChange)
    }
  }, [])

  useEffect(() => {
    let active = true

    async function bootstrap() {
      try {
        const ssoToken = extractSsoTokenFromHash(window.location.hash)
        if (ssoToken) {
          await api.exchangeSsoToken(ssoToken)
          window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
        }

        const { user } = await api.me()
        if (!active) return

        setAuthenticatedUser(user)
        if (user.role === 'admin') {
          void loadAdminData().catch(() => {
            if (active) {
              setRegisteredUsers([])
              setHomologationRequests([])
            }
          })
        } else if (isLabMedicaoOperator(user) || isTelemedicaoBackoffice(user)) {
          void loadUsersDirectory().catch(() => {
            if (active) {
              setRegisteredUsers([])
            }
          })
        }
      } catch {
        if (active) {
          setAuthenticatedUser(null)
        }
      } finally {
        if (active) {
          setBootstrapping(false)
        }
      }
    }

    void bootstrap()

    return () => {
      active = false
    }
  }, [loadAdminData, loadUsersDirectory])

  const fixedRequestLink = `${window.location.origin}${window.location.pathname}${FIXED_PURCHASE_REQUEST_HASH}`

  const handleRegisterUser = async (payload: {
    name: string
    registration: string
    birthDate: string
    email: string
    jobTitle: string
    cpf: string
    password: string
    personalDescription: string
    hobby: string
    whatsapp: string
    employmentType: string
    thirdPartyCompany: string
    workArea: string
    workSubtype: string
    locality: string
    edpUnit: string
    profilePhoto: string
  }) => {
    await api.register(payload)
  }

  const handleApproveUser = async (userId: string, payload?: ApproveUserPayload) => {
    const { user } = await api.approveUser(userId, payload)
    setRegisteredUsers((prev) => prev.map((item) => (item.id === user.id ? user : item)))
    await loadAdminData()
  }

  const handleRejectUser = async (userId: string, reason: string) => {
    const result = await api.rejectUser(userId, { reason })
    setRegisteredUsers((prev) =>
      prev.map((item) =>
        item.id === userId
          ? {
              ...item,
              approvalStatus: 'rejected',
              rejectedAt: new Date().toISOString(),
              rejectionReason: reason,
            }
          : item,
      ),
    )
    return result
  }

  const handleCreateHomologationRequest = async (
    payload: Omit<
      HomologationRequest,
      | 'id'
      | 'requesterUserId'
      | 'requesterName'
      | 'requesterRegistration'
      | 'requesterEmail'
      | 'requesterArea'
      | 'requestedAt'
      | 'status'
    >,
  ) => {
    const { request } = await api.createHomologationRequest(payload)
    setHomologationRequests((prev) => [request, ...prev])
  }

  const handleLogout = async () => {
    try {
      await api.logout()
    } finally {
      clearHomeNavState()
      setAuthenticatedUser(null)
      setRegisteredUsers([])
      setHomologationRequests([])
    }
  }

  if (
    bootstrapping &&
    activeRoute !== 'pesquisa-satisfacao' &&
    activeRoute !== 'treinamento-checkin'
  ) {
    return (
      <main className="shell">
        <section className="home-card">
          <p>Carregando portal...</p>
        </section>
      </main>
    )
  }

  if (activeRoute === 'pesquisa-satisfacao' && surveyLaudoId) {
    return <SatisfactionSurveyPage laudoId={surveyLaudoId} />
  }

  if (activeRoute === 'treinamento-checkin' && checkinToken) {
    return <TreinamentoCheckinPage token={checkinToken} />
  }

  if (bootstrapping) {
    return (
      <main className="shell">
        <section className="home-card">
          <p>Carregando portal...</p>
        </section>
      </main>
    )
  }

  if (authenticatedUser) {
    return (
      <ErrorBoundary>
      <HomePanel
        currentUser={authenticatedUser}
        activeRoute={activeRoute}
        fixedRequestLink={fixedRequestLink}
        users={registeredUsers}
        homologationRequests={homologationRequests}
        onApproveUser={handleApproveUser}
        onRejectUser={handleRejectUser}
        onUpdateUser={(user) => {
          setRegisteredUsers((prev) => prev.map((item) => (item.id === user.id ? user : item)))
          setUserProfilePhotos((prev) => {
            const next = { ...prev }
            if (user.profilePhoto?.trim()) {
              next[user.id] = user.profilePhoto.trim()
            }
            return next
          })
        }}
        onDeleteUser={(user) => {
          setRegisteredUsers((prev) =>
            prev.map((item) => (item.id === user.id ? user : item)),
          )
        }}
        onPermanentlyDeleteUser={(userId) => {
          setRegisteredUsers((prev) => prev.filter((item) => item.id !== userId))
          setUserProfilePhotos((prev) => {
            if (!(userId in prev)) return prev
            const next = { ...prev }
            delete next[userId]
            return next
          })
        }}
        onCurrentUserChange={setAuthenticatedUser}
        onCreateHomologationRequest={handleCreateHomologationRequest}
        onLogout={handleLogout}
        onRefreshAdminData={
          authenticatedUser.role === 'admin'
            ? loadAdminData
            : isLabMedicaoOperator(authenticatedUser) ||
                isTelemedicaoBackoffice(authenticatedUser)
              ? loadUsersDirectory
              : undefined
        }
        userProfilePhotos={userProfilePhotos}
        onLoadUserProfilePhotos={loadUserProfilePhotos}
      />
      </ErrorBoundary>
    )
  }

  return (
    <main className="shell">
      <section className="hero-card">
        <button
          type="button"
          className="icon-button hero-support-button"
          onClick={() => setShowAuthSupport(true)}
          aria-label="Suporte"
          title="Suporte"
        >
          <ItemIcon title="Suporte" />
        </button>

        <div className="brand-column">
          <EdpLogo />
          <div>
            <p className="eyebrow">Eficiência da Medição</p>
            <h1>Changing tomorrow now</h1>
          </div>

          <div className="panel-switch" role="tablist" aria-label="Autenticação">
            <button
              className={activePanel === 'login' ? 'active' : ''}
              onClick={() => setActivePanel('login')}
              type="button"
              role="tab"
              aria-selected={activePanel === 'login'}
            >
              Login
            </button>
            <button
              className={activePanel === 'cadastro' ? 'active' : ''}
              onClick={() => setActivePanel('cadastro')}
              type="button"
              role="tab"
              aria-selected={activePanel === 'cadastro'}
            >
              Cadastrar
            </button>
          </div>
        </div>

        <div className="panel-column">
          {activePanel === 'login' ? (
            <LoginPanel
              bannerFeedback={authBannerFeedback}
              onLoginSuccess={(user) => {
                setAuthBannerFeedback(null)
                setAuthenticatedUser(user)
                if (user.role === 'admin') {
                  void loadAdminData()
                } else if (isLabMedicaoOperator(user) || isTelemedicaoBackoffice(user)) {
                  void loadUsersDirectory()
                }
              }}
            />
          ) : (
            <RegisterPanel
              activeRoute={activeRoute}
              onRegister={handleRegisterUser}
              onRegistered={(message) => {
                setAuthBannerFeedback({
                  type: 'success',
                  message:
                    message ||
                    'Cadastro enviado para aprovação. Aguarde a liberação do ADM para entrar.',
                })
                setActivePanel('login')
              }}
            />
          )}
        </div>
      </section>

      <AuthSupportModal
        open={showAuthSupport}
        onClose={() => setShowAuthSupport(false)}
      />
    </main>
  )
}

type LoginPanelProps = {
  onLoginSuccess: (user: AppUser) => void
  bannerFeedback?: { type: 'success' | 'error'; message: string } | null
}

type PasswordInputProps = {
  id?: string
  label: string
  value: string
  placeholder?: string
  autoComplete?: string
  required?: boolean
  onChange: (value: string) => void
}

function PasswordInput({
  id,
  label,
  value,
  placeholder,
  autoComplete,
  required = false,
  onChange,
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false)

  return (
    <label className="password-field" htmlFor={id}>
      {required ? (
        <span className="required-label">
          <span className="required-mark" aria-hidden="true">
            *
          </span>
          {label}
        </span>
      ) : (
        label
      )}
      <div className="password-input-wrap">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          placeholder={placeholder}
          value={value}
          autoComplete={autoComplete}
          required={required}
          onChange={(event) => onChange(event.target.value)}
        />
        <button
          type="button"
          className="password-visibility-toggle"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
          title={visible ? 'Ocultar senha' : 'Mostrar senha'}
        >
          {visible ? (
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M3 3l18 18M10.6 10.6A3 3 0 0012 15a3 3 0 002.4-4.8M9.9 5.1A10.5 10.5 0 0121 12c-1 1.7-2.3 3.1-3.8 4.1M6.1 6.1C4.5 7.3 3.2 8.9 2.1 12c2.2 3.8 5.7 6 9.9 6 1.2 0 2.3-.2 3.4-.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              />
              <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" strokeWidth="2" />
            </svg>
          )}
        </button>
      </div>
    </label>
  )
}

function LoginPanel({ onLoginSuccess, bannerFeedback = null }: LoginPanelProps) {
  const [registration, setRegistration] = useState('')
  const [password, setPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordReset, setPasswordReset] = useState<{
    registration: string
    name: string
  } | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error'
    message: string
  } | null>(bannerFeedback)

  useEffect(() => {
    if (bannerFeedback) {
      setFeedback(bannerFeedback)
    }
  }, [bannerFeedback])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSubmitting(true)
    setFeedback(null)

    try {
      const result = await api.login(registration, password)
      if (result.requiresPasswordReset) {
        setPasswordReset({
          registration: result.registration,
          name: result.name,
        })
        setPassword('')
        setNewPassword('')
        setConfirmPassword('')
        setFeedback({
          type: 'success',
          message: 'Sua senha foi redefinida. Cadastre uma nova senha para entrar.',
        })
        return
      }
      onLoginSuccess(result.user)
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível entrar. Tente novamente.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  const handleCompleteReset = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!passwordReset) return

    if (newPassword.trim() !== confirmPassword.trim()) {
      setFeedback({ type: 'error', message: 'As senhas não coincidem.' })
      return
    }

    setSubmitting(true)
    setFeedback(null)

    try {
      const { user } = await api.completePasswordReset(
        passwordReset.registration,
        newPassword.trim(),
      )
      onLoginSuccess(user)
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível salvar a nova senha.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="auth-panel">
      {feedback ? (
        <LoginFeedback
          fixed={false}
          type={feedback.type}
          message={feedback.message}
          onClose={() => setFeedback(null)}
        />
      ) : null}

      {passwordReset ? (
        <form className="form-grid" onSubmit={(event) => void handleCompleteReset(event)}>
          <p className="login-reset-hint">
            Olá, {passwordReset.name}. Informe a nova senha para a matrícula{' '}
            <strong>{passwordReset.registration}</strong>.
          </p>

          <PasswordInput
            id="login-new-password"
            label="Nova senha"
            placeholder="Digite a nova senha"
            autoComplete="new-password"
            required
            value={newPassword}
            onChange={setNewPassword}
          />

          <PasswordInput
            id="login-confirm-password"
            label="Confirmar senha"
            placeholder="Repita a nova senha"
            autoComplete="new-password"
            required
            value={confirmPassword}
            onChange={setConfirmPassword}
          />

          <button className="primary-button login-enter-button" type="submit" disabled={submitting}>
            {submitting ? 'Salvando...' : 'Salvar nova senha e entrar'}
          </button>
        </form>
      ) : (
        <form className="form-grid" onSubmit={handleSubmit}>
          <label>
            Matrícula
            <input
              type="text"
              placeholder="Digite sua matrícula"
              value={registration}
              onChange={(event) => setRegistration(event.target.value)}
            />
          </label>

          <PasswordInput
            id="login-password"
            label="Senha"
            placeholder="Digite sua senha"
            autoComplete="current-password"
            value={password}
            onChange={setPassword}
          />

          <button className="primary-button login-enter-button" type="submit" disabled={submitting}>
            {submitting ? 'Entrando...' : 'Entrar'}
          </button>
        </form>
      )}
    </section>
  )
}

function AuthSupportModal({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const [name, setName] = useState('')
  const [registration, setRegistration] = useState('')
  const [whatsapp, setWhatsapp] = useState('')
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error'
    message: string
  } | null>(null)
  const [ticketNumber, setTicketNumber] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setName('')
    setRegistration('')
    setWhatsapp('')
    setSubject('')
    setMessage('')
    setFeedback(null)
    setTicketNumber(null)
    setSubmitting(false)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSubmitting(true)
    setFeedback(null)

    try {
      const { ticket } = await api.createSupportTicket({
        name: name.trim(),
        registration: registration.trim(),
        whatsapp: whatsapp.trim(),
        subject: subject.trim(),
        message: message.trim(),
      })
      setTicketNumber(ticket.ticketNumber)
      setFeedback({
        type: 'success',
        message: `Solicitação enviada. Seu número de chamado é ${ticket.ticketNumber}.`,
      })
      setSubject('')
      setMessage('')
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível enviar a solicitação.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  if (!open) return null

  return createPortal(
    <div
      className="ensaios-block-modal-overlay"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="ensaios-block-modal support-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-support-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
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

        <h3 id="auth-support-modal-title">Suporte</h3>
        <p className="auth-support-lead">
          Abra um chamado sem precisar entrar no portal. Informe seus dados e WhatsApp para
          receber o retorno.
        </p>

        {feedback ? (
          <LoginFeedback
            type={feedback.type}
            message={feedback.message}
            onClose={() => setFeedback(null)}
          />
        ) : null}

        {ticketNumber ? (
          <p className="csds-form-hint">
            Guarde o número <strong>{ticketNumber}</strong>. A equipe responderá pelo menu
            Suporte após você entrar no portal.
          </p>
        ) : null}

        <form className="support-request-form" onSubmit={(event) => void handleSubmit(event)}>
          <label>
            Nome
            <input
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Seu nome completo"
              required
            />
          </label>

          <label>
            Matrícula
            <input
              type="text"
              value={registration}
              onChange={(event) => setRegistration(event.target.value)}
              placeholder="Digite sua matrícula (se tiver)"
            />
          </label>

          <label>
            WhatsApp
            <input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={whatsapp}
              onChange={(event) => setWhatsapp(event.target.value)}
              placeholder="DDD + número para retorno"
              required
            />
          </label>

          <label>
            Assunto
            <input
              type="text"
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              placeholder="Ex.: Erro ao fazer login"
              maxLength={120}
            />
          </label>

          <label>
            Solicitação
            <textarea
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              placeholder="Descreva o que precisa com o máximo de detalhes possível."
              rows={5}
              required
            />
          </label>

          <div className="ensaios-block-modal-actions">
            <button
              type="button"
              className="secondary-button"
              onClick={onClose}
              disabled={submitting}
            >
              Cancelar
            </button>
            <button type="submit" className="primary-button" disabled={submitting}>
              {submitting ? 'Enviando...' : 'Enviar solicitação'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  )
}

type HomePanelProps = {
  currentUser: AppUser
  activeRoute: AppRoute
  fixedRequestLink: string
  users: AppUser[]
  homologationRequests: HomologationRequest[]
  onApproveUser: (userId: string, payload?: ApproveUserPayload) => Promise<void>
  onRejectUser: (userId: string, reason: string) => Promise<{ emailSent?: boolean; warning?: string }>
  onUpdateUser: (user: AppUser) => void
  onDeleteUser: (user: AppUser) => void
  onCurrentUserChange: (user: AppUser) => void
  onCreateHomologationRequest: (
    payload: Omit<
      HomologationRequest,
      | 'id'
      | 'requesterUserId'
      | 'requesterName'
      | 'requesterRegistration'
      | 'requesterEmail'
      | 'requesterArea'
      | 'requestedAt'
      | 'status'
    >,
  ) => Promise<void>
  onLogout: () => Promise<void>
  onRefreshAdminData?: () => Promise<void>
  onPermanentlyDeleteUser: (userId: string) => void
  userProfilePhotos: Record<string, string>
  onLoadUserProfilePhotos: (userIds: string[]) => void
}

type Area = {
  title: string
  description: string
  details: string
}

type PasswordTypeSelection = PasswordType | ''

type MaterialCatalogItem = {
  equipmentType: string
  code: string
  description: string
}

const defaultMaterialTypes = ['17000001', '17000002']

type GeneratedPasswordResult = {
  meter: string
  password: string
  status: 'generated' | 'duplicate'
  createdAt: string
}

type TopActionBarProps = {
  onBack?: () => void
  onHome?: () => void
  onLogout: () => void
}

function TopActionBar({ onBack, onHome, onLogout }: TopActionBarProps) {
  return (
    <div className="top-action-bar" aria-label="Acoes da tela">
      <EdpLogo className="top-brand-logo" compact />
      <div className="top-action-group left">
        {onBack ? (
          <button
            className="icon-button"
            type="button"
            onClick={onBack}
            aria-label="Voltar"
            title="Voltar"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M15 5l-7 7 7 7"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        ) : null}
      </div>
      <div className="top-action-group right">
        {onHome ? (
          <button
            className="icon-button"
            type="button"
            onClick={onHome}
            aria-label="Voltar para Home"
            title="Voltar para Home"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M3 10.5L12 3l9 7.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M6 9.5V21h12V9.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        ) : null}
        <button
          className="icon-button"
          type="button"
          onClick={onLogout}
          aria-label="Sair"
          title="Sair"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M10 17l5-5-5-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M15 12H3"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M21 21V3h-6"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
    </div>
  )
}

const AUDITORIA_AREAS = [
  'Apresentação',
  'Gestão de Mudanças',
  'Certificados',
  'Controle de equipamentos',
  'Fornecedores',
  'Alinhamento de Padrões',
  'Pesquisa de Satisfação',
] as const

function ItemIcon({ title }: { title: string }) {
  const iconByTitle: Record<string, 'chart' | 'flask' | 'calendar' | 'search' | 'inbox' | 'cube' | 'check' | 'image' | 'bolt' | 'ruler' | 'smile' | 'shield' | 'archive' | 'trash' | 'presentation' | 'truck' | 'book' | 'code' | 'lock' | 'key' | 'database' | 'repeat' | 'building' | 'layer' | 'monitor' | 'star' | 'users' | 'headset' | 'clock' | 'barcode' | 'file'> = {
    Dashboard: 'chart',
    Ensaiar: 'flask',
    Agendar: 'calendar',
    'Consultar RATM': 'search',
    'Consultar Medidor': 'search',
    'Relatórios Aprovados': 'check',
    'Base de medidores recebidos': 'database',
    'Calendário de ensaios': 'calendar',
    Reagendar: 'repeat',
    'Alteração de data': 'clock',
    Desvios: 'shield',
    'Análise de desvios': 'chart',
    'Minha produtividade': 'chart',
    'Produtividade da equipe': 'users',
    'Adicionar passivo': 'calendar',
    'Entrada de medidores': 'inbox',
    'Criar Modelo': 'cube',
    'Aprovação de RATM': 'check',
    Galeria: 'image',
    'Analisadores de Tensão': 'bolt',
    'Aferição de Padrões BT': 'ruler',
    'Grandes Clientes': 'building',
    'Retirada Grandes Clientes': 'building',
    'Padrões': 'ruler',
    'Pesquisa de satisfação': 'smile',
    'Pesquisa de Satisfação': 'smile',
    'Log do sistema': 'shield',
    Auditoria: 'shield',
    'Gestão de Mudanças': 'repeat',
    'Certificados': 'check',
    'Controle de equipamentos': 'cube',
    'Alinhamento de Padrões': 'ruler',
    Inventário: 'archive',
    Sucata: 'trash',
    Apresentação: 'presentation',
    Fornecedores: 'truck',
    CSDs: 'building',
    Suporte: 'headset',
    Treinamentos: 'book',
    Treinamento: 'book',
    Softwares: 'code',
    'Código de irregularidade': 'barcode',
    'Faturamento de clientes livres': 'chart',
    'Consolidação da Carga': 'layer',
    'Informações iniciais': 'inbox',
    Exportação: 'archive',
    Tratamento: 'flask',
    Campo: 'truck',
    'Faturamento de clientes cativos': 'chart',
    'Pré-faturamento': 'calendar',
    'Faturamento de consumo próprio': 'chart',
    'Memória de massa': 'database',
    Notas: 'inbox',
    Executadas: 'check',
    Conferência: 'search',
    'Notas baixadas': 'archive',
    'Todas as notas': 'layer',
    'Medidas inconsistentes': 'search',
    Migração: 'repeat',
    Arcesp: 'building',
    Pirâmide: 'layer',
    Capex: 'chart',
    'Geração de senha': 'lock',
    'Consultar senhas': 'lock',
    'Geração de número de série': 'key',
    'Sap Hana': 'monitor',
    'Padronizar documentos': 'file',
    Ensaio: 'flask',
    'Pedidos de Homologação': 'archive',
    'Código de materiais': 'code',
    Homologações: 'check',
    'Equipe de campo': 'truck',
    Usuários: 'users',
    Cadastros: 'archive',
    CISC: 'building',
    Agenda: 'calendar',
    Consultar: 'search',
    'Meus TOIs': 'inbox',
    'Enviar documentos': 'archive',
    'Medidores atrasados': 'clock',
    'Apontamentos de desvio': 'shield',
  }

  const icon = iconByTitle[title] ?? 'star'

  return (
    <span className="item-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24">
        {icon === 'chart' ? (
          <>
            <path d="M5 19V5" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M5 19h14" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M9 16v-4" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M13 16v-7" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M17 16v-2" fill="none" stroke="currentColor" strokeWidth="2" />
          </>
        ) : null}
        {icon === 'flask' ? (
          <>
            <path d="M10 3h4" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M11 3v5l-5 8a3 3 0 002 5h8a3 3 0 002-5l-5-8V3" fill="none" stroke="currentColor" strokeWidth="2" />
          </>
        ) : null}
        {icon === 'calendar' ? (
          <>
            <rect x="4" y="6" width="16" height="14" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M8 3v6M16 3v6M4 10h16" fill="none" stroke="currentColor" strokeWidth="2" />
          </>
        ) : null}
        {icon === 'search' ? <path d="M11 4a7 7 0 105.2 11.7L20 19.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /> : null}
        {icon === 'inbox' ? <path d="M4 6h16l-2 10H6L4 6zm2 10h12M9 12h6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /> : null}
        {icon === 'cube' ? <path d="M12 3l8 4.5-8 4.5-8-4.5L12 3zm-8 4.5V16.5L12 21l8-4.5V7.5" fill="none" stroke="currentColor" strokeWidth="2" /> : null}
        {icon === 'check' ? <path d="M5 12l4 4L19 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /> : null}
        {icon === 'image' ? <path d="M4 5h16v14H4zM8 10h.01M6 17l4-4 3 3 3-2 2 3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /> : null}
        {icon === 'bolt' ? <path d="M13 2L6 13h5l-1 9 7-11h-5l1-9z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /> : null}
        {icon === 'ruler' ? <path d="M4 16L16 4l4 4L8 20H4v-4zM12 8l4 4" fill="none" stroke="currentColor" strokeWidth="2" /> : null}
        {icon === 'smile' ? <path d="M12 21a9 9 0 100-18 9 9 0 000 18zm-4-7a6 6 0 008 0M9 10h.01M15 10h.01" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /> : null}
        {icon === 'shield' ? <path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z" fill="none" stroke="currentColor" strokeWidth="2" /> : null}
        {icon === 'archive' ? <path d="M3 7h18v4H3V7zm2 4h14v10H5V11zm5 4h4" fill="none" stroke="currentColor" strokeWidth="2" /> : null}
        {icon === 'trash' ? <path d="M4 7h16M9 7V4h6v3m-8 0l1 13h8l1-13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /> : null}
        {icon === 'presentation' ? <path d="M4 5h16v11H4V5zm8 11v4m-3 0h6" fill="none" stroke="currentColor" strokeWidth="2" /> : null}
        {icon === 'truck' ? <path d="M3 7h11v8H3V7zm11 3h4l3 3v2h-7v-5zM7 18a2 2 0 100-4 2 2 0 000 4zm10 0a2 2 0 100-4 2 2 0 000 4z" fill="none" stroke="currentColor" strokeWidth="2" /> : null}
        {icon === 'book' ? <path d="M5 4h12a2 2 0 012 2v14H7a2 2 0 01-2-2V4zm2 0v14" fill="none" stroke="currentColor" strokeWidth="2" /> : null}
        {icon === 'code' ? <path d="M8 8l-4 4 4 4m8-8l4 4-4 4M14 4l-4 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /> : null}
        {icon === 'lock' ? <path d="M7 11V8a5 5 0 0110 0v3M6 11h12v9H6v-9z" fill="none" stroke="currentColor" strokeWidth="2" /> : null}
        {icon === 'key' ? <path d="M14 10a4 4 0 11-2-3.5L20 6v3h-2v2h-2v2h-2.3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /> : null}
        {icon === 'database' ? <path d="M12 4c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zm8 8c0 1.7-3.6 3-8 3s-8-1.3-8-3m16 5c0 1.7-3.6 3-8 3s-8-1.3-8-3" fill="none" stroke="currentColor" strokeWidth="2" /> : null}
        {icon === 'repeat' ? <path d="M17 1l4 4-4 4M3 11V9a4 4 0 014-4h14M7 23l-4-4 4-4M21 13v2a4 4 0 01-4 4H3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /> : null}
        {icon === 'building' ? <path d="M4 21h16M6 21V7h12v14M9 10h2m2 0h2m-6 4h2m2 0h2" fill="none" stroke="currentColor" strokeWidth="2" /> : null}
        {icon === 'layer' ? <path d="M12 4l8 4-8 4-8-4 8-4zm8 8l-8 4-8-4m16 4l-8 4-8-4" fill="none" stroke="currentColor" strokeWidth="2" /> : null}
        {icon === 'file' ? (
          <>
            <path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
            <path d="M14 3v5h5M9 13h6M9 17h6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </>
        ) : null}
        {icon === 'monitor' ? <path d="M3 5h18v12H3V5zm6 16h6m-4-4h2" fill="none" stroke="currentColor" strokeWidth="2" /> : null}
        {icon === 'users' ? (
          <>
            <path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            <circle cx="9" cy="7" r="3" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M22 21v-2a4 4 0 00-3-3.87M16 3.13a3 3 0 010 5.74" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </>
        ) : null}
        {icon === 'headset' ? (
          <>
            <path
              d="M4 14v-3a8 8 0 0116 0v3"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <path
              d="M4 14v2a2 2 0 002 2h1v-6H6a2 2 0 00-2 2zM20 14v2a2 2 0 01-2 2h-1v-6h1a2 2 0 012 2z"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M12 19a3 3 0 003-3"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </>
        ) : null}
        {icon === 'clock' ? (
          <>
            <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="2" />
            <path
              d="M12 8v5l3.5 2"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        ) : null}
        {icon === 'barcode' ? (
          <>
            <path
              d="M4 7V4h3M17 4h3v3M4 17v3h3M17 20h3v-3"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path d="M8 8v8M11 8v8M13 8v8M16 8v8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </>
        ) : null}
        {icon === 'star' ? <path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9L12 3z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /> : null}
      </svg>
    </span>
  )
}

function LateMetersCountBadge({
  count,
  label,
}: {
  count: number
  label?: string
}) {
  if (count <= 0) return null

  return (
    <span
      className="support-alert-badge"
      aria-label={label ?? `${count} medidor(es) atrasado(s)`}
    >
      {count}
    </span>
  )
}

type ApproveUserPayload = {
  thirdPartyCompany?: string
  workSubtype?: string
  accessAreas?: string[]
  accessProcesses?: string[]
}

type PendingApprovalItemProps = {
  user: AppUser
  approvedUsers: AppUser[]
  orgCells: Array<{
    id: string
    responsibleUserId?: string | null
    responsibleName?: string | null
  }>
  terceiraOptions: string[]
  csdScopeOptions: string[]
  showPassword?: boolean
  allowManage?: boolean
  allowEdit?: boolean
  onApprove: (userId: string, payload: ApproveUserPayload) => Promise<void>
  onReject: (
    userId: string,
    reason: string,
  ) => Promise<{ emailSent?: boolean; warning?: string }>
  onEdit: (user: AppUser) => void
  onFeedback: (feedback: { type: 'success' | 'error'; message: string }) => void
  userProfilePhotos: Record<string, string>
}

function PendingApprovalItem({
  user,
  approvedUsers,
  orgCells,
  terceiraOptions,
  csdScopeOptions,
  showPassword = false,
  allowManage = true,
  allowEdit = true,
  onApprove,
  onReject,
  onEdit,
  onFeedback,
  userProfilePhotos,
}: PendingApprovalItemProps) {
  const [expanded, setExpanded] = useState(false)
  const [showRejectForm, setShowRejectForm] = useState(false)
  const [rejectReason, setRejectReason] = useState('')
  const [thirdPartyCompany, setThirdPartyCompany] = useState('')
  const [workSubtype, setWorkSubtype] = useState('')
  const [selectedSubareas, setSelectedSubareas] = useState<string[]>([])
  const [selectedProcesses, setSelectedProcesses] = useState<string[]>([])
  const [selectedProcessAreas, setSelectedProcessAreas] = useState<string[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const jobTitle = user.jobTitle?.trim() ?? ''
  const subtypeOptions = [...subtypesForCargo(jobTitle, user.workArea ?? '', {
    csdScopes: csdScopeOptions,
  })]
  const needsCompany = user.employmentType === 'Terceira'
  const needsSubtype = subtypeOptions.length > 0
  const needsHomeSubareas =
    jobTitle === 'Engenheiro' && isEngineerSubcellSubtype(workSubtype)
  const isCellOwnerSubtype =
    jobTitle === 'Engenheiro' && isEngineerAreaSubtype(workSubtype)
  const needsSpecificProcesses =
    jobTitle === 'Engenheiro' && isEngineerProcessSubtype(workSubtype)
  const needsInternProcesses =
    jobTitle === 'Estagiário' && (user.workArea?.trim() ?? '') === 'Medição'
  const needsProcessAssignment = needsSpecificProcesses || needsInternProcesses
  const takenSubcellAreas = mapTakenSubcellAreas(approvedUsers, undefined, {
    candidateId: user.id,
    candidateSubtype: workSubtype,
    orgCells: orgCells.map((cell) => ({
      id: cell.id,
      responsibleUserId: cell.responsibleUserId ?? null,
      responsibleName: cell.responsibleName ?? null,
    })),
  })
  const homeSubareaProcesses = getHomeSubareaProcessGroups()
  const builtProfile = buildRequestedProfile(
    user.jobTitle,
    workSubtype,
    user.workArea ?? '',
  )

  const toggleSubarea = (area: string) => {
    setSelectedSubareas((current) =>
      current.includes(area)
        ? current.filter((item) => item !== area)
        : [...current, area],
    )
  }

  const toggleProcessArea = (area: string) => {
    setSelectedProcessAreas((current) => {
      if (current.includes(area)) {
        setSelectedProcesses((processes) =>
          processes.filter((encoded) => !encoded.startsWith(`${area}::`)),
        )
        return current.filter((item) => item !== area)
      }
      return [...current, area]
    })
  }

  const toggleProcess = (area: string, process: string) => {
    const encoded = encodeAccessProcess(area, process)
    setSelectedProcesses((current) =>
      current.includes(encoded)
        ? current.filter((item) => item !== encoded)
        : [...current, encoded],
    )
  }

  const handleApprove = async () => {
    if (needsCompany && !thirdPartyCompany) {
      onFeedback({ type: 'error', message: 'Selecione a empresa terceira antes de aprovar.' })
      return
    }
    if (needsSubtype && !workSubtype) {
      onFeedback({
        type: 'error',
        message:
          jobTitle === 'Engenheiro'
            ? 'Selecione a abrangência do engenheiro antes de aprovar.'
            : 'Selecione o escopo antes de aprovar.',
      })
      return
    }
    if (needsHomeSubareas && selectedSubareas.length === 0) {
      onFeedback({
        type: 'error',
        message: 'Selecione ao menos uma subárea da home para o engenheiro.',
      })
      return
    }
    if (needsHomeSubareas) {
      const conflict = selectedSubareas.find((area) => takenSubcellAreas.has(area))
      if (conflict) {
        onFeedback({
          type: 'error',
          message: `A subárea "${conflict}" já possui responsável: ${takenSubcellAreas.get(conflict)}.`,
        })
        return
      }
    }
    if (needsSpecificProcesses) {
      if (selectedProcessAreas.length === 0 || selectedProcesses.length === 0) {
        onFeedback({
          type: 'error',
          message:
            'Selecione a(s) subárea(s) e ao menos um processo específico dentro delas.',
        })
        return
      }
    }

    setSubmitting(true)
    try {
      await onApprove(user.id, {
        thirdPartyCompany: needsCompany ? thirdPartyCompany : '',
        workSubtype: needsSubtype ? workSubtype : '',
        accessAreas: needsHomeSubareas ? selectedSubareas : [],
        accessProcesses: needsProcessAssignment ? selectedProcesses : [],
      })
      onFeedback({
        type: 'success',
        message: `Acesso de ${user.name} aprovado com sucesso.`,
      })
    } catch (error) {
      onFeedback({
        type: 'error',
        message:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível aprovar o usuário.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  const handleReject = async () => {
    const reason = rejectReason.trim()
    if (reason.length < 5) {
      onFeedback({
        type: 'error',
        message: 'Informe a justificativa da reprovação (mínimo de 5 caracteres).',
      })
      return
    }

    setRejecting(true)
    try {
      const result = await onReject(user.id, reason)
      onFeedback({
        type: 'success',
        message: result.emailSent
          ? `Cadastro de ${user.name} reprovado. A justificativa foi enviada por e-mail.`
          : result.warning
            ? `Cadastro de ${user.name} reprovado. ${result.warning}`
            : `Cadastro de ${user.name} reprovado.`,
      })
      setShowRejectForm(false)
      setRejectReason('')
    } catch (error) {
      onFeedback({
        type: 'error',
        message:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível reprovar o cadastro.',
      })
    } finally {
      setRejecting(false)
    }
  }

  return (
    <article className={`approval-item${expanded ? ' is-expanded' : ' is-collapsed'}`}>
      <button
        type="button"
        className="approval-item-summary"
        aria-expanded={expanded}
        onClick={() => setExpanded((current) => !current)}
      >
        <UserProfilePhoto
          name={user.name}
          photoSrc={userProfilePhotos[user.id] ?? user.profilePhoto}
          hasProfilePhoto={user.hasProfilePhoto ?? Boolean(user.profilePhoto)}
        />
        <strong>{user.name}</strong>
        <span className="approval-item-toggle" aria-hidden="true">
          {expanded ? '▾' : '▸'}
        </span>
      </button>

      {expanded ? (
        <>
          <dl className="user-detail-grid approval-item-details-grid">
            <div>
              <dt>Matrícula</dt>
              <dd>{user.registration || '—'}</dd>
            </div>
            {showPassword ? (
              <div>
                <dt>Senha</dt>
                <dd className="user-password-value">
                  {user.password?.trim() ? user.password : 'Indisponível (cadastro antigo)'}
                </dd>
              </div>
            ) : null}
            <div>
              <dt>E-mail</dt>
              <dd>{user.email || '—'}</dd>
            </div>
            <div>
              <dt>WhatsApp</dt>
              <dd>{user.whatsapp || '—'}</dd>
            </div>
            <div>
              <dt>CPF</dt>
              <dd>{user.cpf || '—'}</dd>
            </div>
            <div>
              <dt>Data de nascimento</dt>
              <dd>{user.birthDate || '—'}</dd>
            </div>
            <div>
              <dt>Tipo</dt>
              <dd>{user.employmentType || '—'}</dd>
            </div>
            <div>
              <dt>Abrangência EDP</dt>
              <dd>{user.edpUnit || '—'}</dd>
            </div>
            <div>
              <dt>Área</dt>
              <dd>{user.workArea || '—'}</dd>
            </div>
            <div>
              <dt>Cargo</dt>
              <dd>{user.jobTitle || '—'}</dd>
            </div>
            <div>
              <dt>Localidade</dt>
              <dd>{user.locality || '—'}</dd>
            </div>
            {user.employmentType === 'Terceira' ? (
              <div>
                <dt>Empresa terceira</dt>
                <dd>{user.thirdPartyCompany || '—'}</dd>
              </div>
            ) : null}
            <div>
              <dt>{jobTitle === 'Engenheiro' ? 'Abrangência' : 'Escopo'}</dt>
              <dd>{user.workSubtype || '—'}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>Pendente</dd>
            </div>
            <div>
              <dt>Data do cadastro</dt>
              <dd>{new Date(user.requestedAt).toLocaleString('pt-BR')}</dd>
            </div>
            {builtProfile ? (
              <div className="user-detail-full">
                <dt>Perfil a aprovar</dt>
                <dd>{builtProfile}</dd>
              </div>
            ) : null}
          </dl>

          {allowManage ? (
          <div className="approval-completion-fields">
            {needsCompany ? (
              <label>
                Empresa terceira
                <select
                  value={thirdPartyCompany}
                  onChange={(event) => setThirdPartyCompany(event.target.value)}
                >
                  <option value="" disabled hidden />
                  {terceiraOptions.map((company) => (
                    <option key={company} value={company}>
                      {company}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            {needsSubtype ? (
              <label>
                {jobTitle === 'Engenheiro' ? 'Abrangência do engenheiro' : 'Escopo'}
                <select
                  value={workSubtype}
                  onChange={(event) => {
                    setWorkSubtype(event.target.value)
                    setSelectedSubareas([])
                    setSelectedProcessAreas([])
                    setSelectedProcesses([])
                  }}
                >
                  <option value="" disabled>
                    {jobTitle === 'Engenheiro'
                      ? 'Selecione a abrangência'
                      : 'Selecione o escopo'}
                  </option>
                  {subtypeOptions.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            {isCellOwnerSubtype ? (
              <p className="approval-subareas-hint" role="note">
                Como responsável pela célula, este engenheiro cobre todas as subáreas da
                área e não pode ser responsável por subárea individual.
              </p>
            ) : null}

            {needsHomeSubareas ? (
              <fieldset className="approval-subareas">
                <legend>Subáreas da home</legend>
                <p className="approval-subareas-hint">
                  Cada subárea pode ter apenas um responsável por sub-célula.
                </p>
                <div className="approval-subareas-grid">
                  {ENGINEER_HOME_SUBAREAS.map((area) => {
                    const takenBy = takenSubcellAreas.get(area)
                    const isTaken = Boolean(takenBy)
                    return (
                      <label
                        key={area}
                        className={`approval-subarea-option${isTaken ? ' is-taken' : ''}`}
                      >
                        <input
                          type="checkbox"
                          checked={selectedSubareas.includes(area)}
                          disabled={isTaken}
                          onChange={() => {
                            if (isTaken) return
                            toggleSubarea(area)
                          }}
                        />
                        <span>
                          {area}
                          {isTaken ? (
                            <small className="approval-subarea-taken">
                              Já responsável: {takenBy}
                            </small>
                          ) : null}
                        </span>
                      </label>
                    )
                  })}
                </div>
              </fieldset>
            ) : null}

            {needsProcessAssignment ? (
              <fieldset className="approval-subareas">
                <legend>
                  {needsInternProcesses
                    ? 'Processos atribuídos ao estagiário'
                    : 'Processos específicos por subárea'}
                </legend>
                <p className="approval-subareas-hint">
                  {needsInternProcesses
                    ? 'Opcional. Selecione as subáreas e os processos que este estagiário poderá visualizar na home (Seus processos).'
                    : 'Selecione as subáreas da home e, em cada uma, os processos específicos de responsabilidade deste engenheiro.'}
                </p>
                <div className="approval-subareas-grid">
                  {homeSubareaProcesses.map(({ area }) => (
                    <label key={area} className="approval-subarea-option">
                      <input
                        type="checkbox"
                        checked={selectedProcessAreas.includes(area)}
                        onChange={() => toggleProcessArea(area)}
                      />
                      <span>{area}</span>
                    </label>
                  ))}
                </div>
                {selectedProcessAreas.map((area) => {
                  const group = homeSubareaProcesses.find((item) => item.area === area)
                  if (!group) return null
                  return (
                    <div key={area} className="approval-process-group">
                      <p className="approval-process-group-title">Processos de {area}</p>
                      <div className="approval-subareas-grid">
                        {group.processes?.map((process) => {
                          const encoded = encodeAccessProcess(area, process)
                          return (
                            <label key={encoded} className="approval-subarea-option">
                              <input
                                type="checkbox"
                                checked={selectedProcesses.includes(encoded)}
                                onChange={() => toggleProcess(area, process)}
                              />
                              <span>{process}</span>
                            </label>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </fieldset>
            ) : null}
          </div>
          ) : null}

          {allowManage ? (
            <>
          <div className="approval-item-actions">
            {allowEdit ? (
              <button
                className="secondary-button compact-button"
                type="button"
                onClick={() => onEdit(user)}
              >
                Editar
              </button>
            ) : null}
            <button
              className="danger-button compact-button"
              type="button"
              disabled={submitting || rejecting}
              onClick={() => setShowRejectForm((current) => !current)}
            >
              {showRejectForm ? 'Cancelar reprovação' : 'Reprovar cadastro'}
            </button>
            <button
              className="success-button compact-button"
              type="button"
              disabled={submitting || rejecting || showRejectForm}
              onClick={() => void handleApprove()}
            >
              {submitting ? 'Aprovando...' : 'Aprovar acesso'}
            </button>
          </div>

          {showRejectForm ? (
            <div className="approval-reject-form">
              <label>
                Justificativa da reprovação
                <textarea
                  rows={4}
                  value={rejectReason}
                  onChange={(event) => setRejectReason(event.target.value)}
                  placeholder="Descreva o motivo da reprovação..."
                  maxLength={2000}
                />
              </label>
              <p className="approval-reject-notice" role="note">
                Esta justificativa será enviada por e-mail ao usuário, na mensagem:
                “Seu cadastro foi reprovado com a seguinte justificativa”.
              </p>
              <button
                className="danger-button compact-button"
                type="button"
                disabled={rejecting || rejectReason.trim().length < 5}
                onClick={() => void handleReject()}
              >
                {rejecting ? 'Reprovando...' : 'Confirmar reprovação e enviar e-mail'}
              </button>
            </div>
          ) : null}
            </>
          ) : null}
        </>
      ) : null}
    </article>
  )
}

function UserRegistrationDetailsGrid({
  user,
  showPassword = false,
  statusLabel,
  trailingFields,
  profilePhotoSrc = '',
}: {
  user: AppUser
  showPassword?: boolean
  statusLabel: string
  trailingFields?: ReactNode
  profilePhotoSrc?: string
}) {
  const builtProfile = buildRequestedProfile(
    user.jobTitle,
    user.workSubtype ?? '',
    user.workArea ?? '',
  )
  const scopeLabel = user.jobTitle === 'Engenheiro' ? 'Abrangência' : 'Escopo'

  return (
    <dl className="user-detail-grid approval-item-details-grid">
      <div>
        <dt>Matrícula</dt>
        <dd>{user.registration || '—'}</dd>
      </div>
      {showPassword ? (
        <div>
          <dt>Senha</dt>
          <dd className="user-password-value">
            {user.password?.trim() ? user.password : 'Indisponível (cadastro antigo)'}
          </dd>
        </div>
      ) : null}
      <div>
        <dt>E-mail</dt>
        <dd>{user.email || '—'}</dd>
      </div>
      <div>
        <dt>WhatsApp</dt>
        <dd>{user.whatsapp || '—'}</dd>
      </div>
      <div>
        <dt>CPF</dt>
        <dd>{user.cpf || '—'}</dd>
      </div>
      <div>
        <dt>Data de nascimento</dt>
        <dd>{user.birthDate || '—'}</dd>
      </div>
      <div>
        <dt>Tipo</dt>
        <dd>{user.employmentType || '—'}</dd>
      </div>
      <div>
        <dt>Abrangência EDP</dt>
        <dd>{user.edpUnit || '—'}</dd>
      </div>
      <div>
        <dt>Área</dt>
        <dd>{user.workArea || '—'}</dd>
      </div>
      <div>
        <dt>Cargo</dt>
        <dd>{user.jobTitle || '—'}</dd>
      </div>
      <div>
        <dt>Localidade</dt>
        <dd>{user.locality || '—'}</dd>
      </div>
      {user.employmentType === 'Terceira' ? (
        <div>
          <dt>Empresa terceira</dt>
          <dd>{user.thirdPartyCompany || '—'}</dd>
        </div>
      ) : null}
      <div>
        <dt>{scopeLabel}</dt>
        <dd>{user.workSubtype || '—'}</dd>
      </div>
      <div>
        <dt>Status</dt>
        <dd>{statusLabel}</dd>
      </div>
      <div>
        <dt>Data do cadastro</dt>
        <dd>{user.requestedAt ? new Date(user.requestedAt).toLocaleString('pt-BR') : '—'}</dd>
      </div>
      {user.personalDescription?.trim() ? (
        <div className="user-detail-full">
          <dt>Observação</dt>
          <dd>{user.personalDescription.trim()}</dd>
        </div>
      ) : null}
      {user.hobby?.trim() ? (
        <div className="user-detail-full">
          <dt>Hobby</dt>
          <dd>{user.hobby.trim()}</dd>
        </div>
      ) : null}
      {(profilePhotoSrc || user.hasProfilePhoto || user.profilePhoto) ? (
        <div className="user-detail-full">
          <dt>Foto de perfil</dt>
          <dd>
            <UserProfilePhoto
              name={user.name}
              photoSrc={profilePhotoSrc || user.profilePhoto}
              hasProfilePhoto={
                user.hasProfilePhoto ?? Boolean(profilePhotoSrc || user.profilePhoto)
              }
              detail
            />
          </dd>
        </div>
      ) : null}
      {builtProfile ? (
        <div className="user-detail-full">
          <dt>Perfil solicitado</dt>
          <dd>{builtProfile}</dd>
        </div>
      ) : null}
      {trailingFields}
    </dl>
  )
}

function RejectedUserItem({
  user,
  showPassword = false,
  userProfilePhotos,
  allowManage = false,
  deleting = false,
  onPermanentDelete,
}: {
  user: AppUser
  showPassword?: boolean
  userProfilePhotos: Record<string, string>
  allowManage?: boolean
  deleting?: boolean
  onPermanentDelete?: (user: AppUser) => void
}) {
  const [expanded, setExpanded] = useState(false)

  return (
    <article className={`approval-item${expanded ? ' is-expanded' : ' is-collapsed'}`}>
      <button
        type="button"
        className="approval-item-summary"
        aria-expanded={expanded}
        onClick={() => setExpanded((current) => !current)}
      >
        <UserProfilePhoto
          name={user.name}
          photoSrc={userProfilePhotos[user.id] ?? user.profilePhoto}
          hasProfilePhoto={user.hasProfilePhoto ?? Boolean(user.profilePhoto)}
        />
        <strong>{user.name}</strong>
        <span className="approval-item-toggle" aria-hidden="true">
          {expanded ? '▾' : '▸'}
        </span>
      </button>

      {expanded ? (
        <>
          <UserRegistrationDetailsGrid
            user={user}
            showPassword={showPassword}
            statusLabel="Reprovado"
            profilePhotoSrc={userProfilePhotos[user.id] ?? user.profilePhoto}
            trailingFields={
              <>
                <div>
                  <dt>Reprovado em</dt>
                  <dd>
                    {user.rejectedAt ? new Date(user.rejectedAt).toLocaleString('pt-BR') : '—'}
                  </dd>
                </div>
                <div className="user-detail-full">
                  <dt>Justificativa</dt>
                  <dd>{user.rejectionReason || '—'}</dd>
                </div>
              </>
            }
          />
          {allowManage && onPermanentDelete ? (
            <div className="approval-item-actions">
              <button
                type="button"
                className="danger-button compact-button"
                disabled={deleting}
                onClick={() => onPermanentDelete(user)}
              >
                {deleting ? 'Apagando...' : 'Apagar definitivamente'}
              </button>
            </div>
          ) : null}
        </>
      ) : null}
    </article>
  )
}

function HomePanel({
  currentUser,
  activeRoute,
  fixedRequestLink,
  users,
  homologationRequests,
  onApproveUser,
  onRejectUser,
  onUpdateUser,
  onDeleteUser,
  onCurrentUserChange,
  onCreateHomologationRequest,
  onLogout,
  onRefreshAdminData,
  onPermanentlyDeleteUser,
  userProfilePhotos,
  onLoadUserProfilePhotos,
}: HomePanelProps) {
  const savedNav = useMemo(() => loadHomeNavState(currentUser.id), [currentUser.id])
  const [navReady, setNavReady] = useState(() => !savedNav?.selectedAreaTitle)

  const [selectedArea, setSelectedArea] = useState<Area | null>(null)
  const [agendaView, setAgendaView] = useState<AgendaView>('overview')
  const [selectedMeasurementSection, setSelectedMeasurementSection] = useState<string | null>(
    () => savedNav?.selectedMeasurementSection ?? null,
  )
  const [selectedMemoryMassStep, setSelectedMemoryMassStep] = useState(
    () => MEMORY_MASS_TRAIL_STEPS[0]?.key ?? 'Notas',
  )
  const [selectedLabMeasurementSection, setSelectedLabMeasurementSection] = useState<
    string | null
  >(() => savedNav?.selectedLabMeasurementSection ?? null)
  const [selectedAuditArea, setSelectedAuditArea] = useState<string | null>(null)
  const [inventarioMonthTitle, setInventarioMonthTitle] = useState<string | null>(null)
  const [showPurchaseRequestForm, setShowPurchaseRequestForm] = useState(
    () => activeRoute === 'compras-homologacao',
  )
  const [selectedFieldTeamSection, setSelectedFieldTeamSection] = useState<string | null>(null)
  const [csdResponsible, setCsdResponsible] = useState(false)
  const [lateMetersCount, setLateMetersCount] = useState(0)
  const [scheduleDateDeviationCount, setScheduleDateDeviationCount] = useState(0)
  const [labDateAdjustmentCount, setLabDateAdjustmentCount] = useState(0)
  const [labDeviationsCount, setLabDeviationsCount] = useState(0)
  const [ensaiarPrefillMeter, setEnsaiarPrefillMeter] = useState<string | null>(null)
  const [ensaiarReceivedRequest, setEnsaiarReceivedRequest] = useState(0)
  const [selectedHomologationSection, setSelectedHomologationSection] = useState<string | null>(
    () => savedNav?.selectedHomologationSection ?? null,
  )
  const [selectedTelemedicaoSection, setSelectedTelemedicaoSection] = useState<string | null>(
    null,
  )
  const [selectedUserDetail, setSelectedUserDetail] = useState<AppUser | null>(null)
  const [userDetailStartEditing, setUserDetailStartEditing] = useState(false)
  const [usersView, setUsersView] = useState<UsersViewTab>(
    () => savedNav?.usersView ?? 'usuarios',
  )
  const [gestaoHomeTab, setGestaoHomeTab] = useState<GestaoHomeTab>(
    () => savedNav?.gestaoHomeTab ?? 'dash',
  )
  const [terceiraOptions, setTerceiraOptions] = useState<string[]>([...THIRD_PARTY_COMPANIES])
  const [csdScopeOptions, setCsdScopeOptions] = useState<string[]>([
    ...TECHNICIAN_SCOPES_BY_AREA.CSD,
  ])
  const [previewMode, setPreviewMode] = useState<'profile' | 'user'>('profile')
  const [previewProfileId, setPreviewProfileId] = useState(ADMIN_PREVIEW_PROFILE_ID)
  const [previewUserId, setPreviewUserId] = useState('')
  const resolvedPreviewProfileId =
    previewProfileId === ADMIN_PREVIEW_PROFILE_ID
      ? ADMIN_PREVIEW_PROFILE_ID
      : (getCadastroProfile(previewProfileId)?.id ?? ADMIN_PREVIEW_PROFILE_ID)
  const previewProfileOptions = useMemo(
    () =>
      [...CADASTRO_PROFILES].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    [],
  )
  const [showSupport, setShowSupport] = useState(false)
  const [openSupportCount, setOpenSupportCount] = useState(0)
  const [assignedProcesses, setAssignedProcesses] = useState<
    Array<{ processKey: string; area: string; process: string }>
  >([])
  const [assignedProcessesLoading, setAssignedProcessesLoading] = useState(false)
  const [selectedOrgCell, setSelectedOrgCell] = useState<string | null>(
    () => savedNav?.selectedOrgCell ?? null,
  )
  const [selectedOrgSubcell, setSelectedOrgSubcell] = useState<string | null>(
    () => savedNav?.selectedOrgSubcell ?? null,
  )
  const [orgCells, setOrgCells] = useState(() => [...ORG_STRUCTURE.cells])
  const [orgAreas, setOrgAreas] = useState<OrgAreaLeadership[]>([DEFAULT_ORG_AREA_LEADERSHIP])
  const [orgArea, setOrgArea] = useState<OrgAreaLeadership>(DEFAULT_ORG_AREA_LEADERSHIP)
  const [selectedOrgAreaId, setSelectedOrgAreaId] = useState<string | null>(
    () => savedNav?.selectedOrgAreaId ?? null,
  )
  const [orgCellsBusy, setOrgCellsBusy] = useState(false)
  const [orgCellsError, setOrgCellsError] = useState<string | null>(null)
  const [selectedCodeMaterialsAction, setSelectedCodeMaterialsAction] = useState<
    'create' | 'edit' | null
  >(() => savedNav?.selectedCodeMaterialsAction ?? null)
  const [selectedPasswordAction, setSelectedPasswordAction] = useState<string | null>(
    () => savedNav?.selectedPasswordAction ?? null,
  )
  const [selectedFaturamentoLivresAction, setSelectedFaturamentoLivresAction] = useState<
    string | null
  >(null)
  const [selectedFaturamentoCativosAction, setSelectedFaturamentoCativosAction] = useState<
    string | null
  >(null)
  const [selectedConsolidacaoCargaStep, setSelectedConsolidacaoCargaStep] = useState(
    () => CONSOLIDACAO_CARGA_TRAIL_STEPS[0]?.key ?? 'Informações iniciais',
  )

  useEffect(() => {
    void api
      .listCatalogOptions()
      .then(({ catalogs }) => {
        const terceira = catalogs.find((catalog) => catalog.key === 'terceira')
        if (terceira?.options.length) {
          setTerceiraOptions(terceira.options.map((option) => option.value))
        }
        const escopoCsd = catalogs.find((catalog) => catalog.key === 'escopo_csd')
        if (escopoCsd?.options.length) {
          setCsdScopeOptions(escopoCsd.options.map((option) => option.value))
        }
      })
      .catch(() => {
        // Mantém fallback local.
      })
  }, [])

  useEffect(() => {
    if (selectedArea?.title !== 'Laboratório de Medição') return

    let cancelled = false
    const refreshOpenSupportCount = async () => {
      try {
        const { tickets } = await api.listSupportTickets()
        if (!cancelled) {
          setOpenSupportCount(
            tickets.filter((ticket) => ticket.status === 'aberto').length,
          )
        }
      } catch {
        if (!cancelled) setOpenSupportCount(0)
      }
    }

    const refreshLabDateAdjustments = async () => {
      try {
        const [dateResponse, deviationsResponse] = await Promise.all([
          api.listScheduleDateAdjustments('all', 'schedule_date_mismatch'),
          api.listScheduleDateAdjustments('all'),
        ])
        if (!cancelled) {
          setLabDateAdjustmentCount(dateResponse.total)
          setLabDeviationsCount(deviationsResponse.total)
        }
      } catch {
        if (!cancelled) {
          setLabDateAdjustmentCount(0)
          setLabDeviationsCount(0)
        }
      }
    }

    void refreshOpenSupportCount()
    void refreshLabDateAdjustments()
    const intervalId = window.setInterval(() => {
      void refreshOpenSupportCount()
      void refreshLabDateAdjustments()
    }, 20000)

    return () => {
      cancelled = true
      window.clearInterval(intervalId)
    }
  }, [selectedArea?.title, selectedLabMeasurementSection])

  useEffect(() => {
    if (activeRoute === 'compras-homologacao') {
      setShowPurchaseRequestForm(true)
    }
  }, [activeRoute])

  useEffect(() => {
    const mapArea = (area: {
      id: string
      label: string
      description: string
      responsibleUserId: string | null
      responsibleName: string | null
      substituteUserId: string | null
      substituteName: string | null
      status: 'pendente' | 'ativa'
    }): OrgAreaLeadership => ({
      id: area.id,
      label: area.label,
      description: area.description,
      responsibleUserId: area.responsibleUserId,
      responsibleName: area.responsibleName,
      substituteUserId: area.substituteUserId,
      substituteName: area.substituteName,
      status: area.status,
    })

    void api
      .listOrgCells()
      .then(({ areas, area, cells }) => {
        const mappedAreas = (areas?.length ? areas : area ? [area] : []).map(mapArea)
        const nextAreas = mappedAreas.length ? mappedAreas : [DEFAULT_ORG_AREA_LEADERSHIP]
        setOrgAreas(nextAreas)
        setOrgCells(
          buildOrgCellsFromRecords(
            cells.map((cell) => ({
              id: cell.id,
              areaId: cell.areaId,
              label: cell.label,
              description: cell.description,
              responsibleUserId: cell.responsibleUserId,
              responsibleName: cell.responsibleName,
              substituteUserId: cell.substituteUserId,
              substituteName: cell.substituteName,
              status: cell.status,
            })),
          ),
        )

        const adminUser = currentUser.role === 'admin'
        const preferredAreaId = savedNav?.selectedOrgAreaId
        const preferredArea = preferredAreaId
          ? nextAreas.find((item) => item.id === preferredAreaId)
          : null

        if (preferredArea) {
          setSelectedOrgAreaId(preferredArea.id)
          setOrgArea(preferredArea)
        } else if (!adminUser && nextAreas.length === 1) {
          setSelectedOrgAreaId(nextAreas[0].id)
          setOrgArea(nextAreas[0])
        } else if (nextAreas.length === 1) {
          setOrgArea(nextAreas[0])
        }

        if (
          savedNav?.selectedOrgCell &&
          !cells.some((cell) => cell.id === savedNav.selectedOrgCell)
        ) {
          setSelectedOrgCell(null)
          setSelectedOrgSubcell(null)
        }
      })
      .catch(() => {
        setOrgAreas([DEFAULT_ORG_AREA_LEADERSHIP])
        setOrgArea(DEFAULT_ORG_AREA_LEADERSHIP)
        setOrgCells([...ORG_STRUCTURE.cells])
      })
  }, [currentUser.role, savedNav?.selectedOrgAreaId, savedNav?.selectedOrgCell])
  const [trailStepCounts, setTrailStepCounts] = useState<Record<string, number>>({})
  const [ratmLaudos, setRatmLaudos] = useState<RatmLaudo[]>([])
  const [ratmLaudosLoading, setRatmLaudosLoading] = useState(true)
  const ratmLaudosLoads = useRef(0)
  const [meterNumbersInput, setMeterNumbersInput] = useState('')
  const [passwordDigitsInput, setPasswordDigitsInput] = useState('')
  const [passwordType, setPasswordType] = useState<PasswordTypeSelection>('')
  const [manufacturers, setManufacturers] = useState<string[]>([])
  const [selectedManufacturer, setSelectedManufacturer] = useState('')
  const [selectedMaterialType, setSelectedMaterialType] = useState('')
  const [orderNumber, setOrderNumber] = useState('')
  const [newManufacturer, setNewManufacturer] = useState('')
  const [generatedPasswords, setGeneratedPasswords] = useState<GeneratedPasswordResult[]>([])
  const [passwordRecords, setPasswordRecords] = useState<PasswordRecord[]>([])
  const [importingPasswordSheet, setImportingPasswordSheet] = useState(false)
  const passwordSheetInputRef = useRef<HTMLInputElement>(null)
  const fecharTreinamentoRef = useRef<(() => void) | null>(null)
  const [materialRows, setMaterialRows] = useState<MaterialRecord[]>([])
  const [materialForm, setMaterialForm] = useState<MaterialRecord>({
    material: '',
    oldCode: '',
    newCode: '',
    description: '',
    manufacturer: '',
    prefix: '',
    equipmentType: '',
  })
  const [materialCodeFilter, setMaterialCodeFilter] = useState('')
  const [materialOldCodeFilter, setMaterialOldCodeFilter] = useState('')
  const [materialDescriptionFilter, setMaterialDescriptionFilter] = useState('')
  const [materialEquipmentTypeFilter, setMaterialEquipmentTypeFilter] = useState('Todos')
  const [_dataLoading, setDataLoading] = useState(true)
  const [filterMetersInput, setFilterMetersInput] = useState('')
  const [filterManufacturer, setFilterManufacturer] = useState('Todos')
  const [filterMaterialType, setFilterMaterialType] = useState('Todos')
  const [filterStartDate, setFilterStartDate] = useState('')
  const [filterEndDate, setFilterEndDate] = useState('')
  const [passwordFeedback, setPasswordFeedback] = useState<{
    type: 'success' | 'error'
    message: string
  } | null>(null)
  const [deletingPasswordIds, setDeletingPasswordIds] = useState<string[] | null>(null)
  const [materialFeedback, setMaterialFeedback] = useState<{
    type: 'success' | 'error'
    message: string
  } | null>(null)
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null)
  const [userPendingDelete, setUserPendingDelete] = useState<AppUser | null>(null)
  const [deleteReason, setDeleteReason] = useState('')
  const [permanentlyDeletingUserId, setPermanentlyDeletingUserId] = useState<string | null>(
    null,
  )
  const [userPendingPermanentDelete, setUserPendingPermanentDelete] = useState<AppUser | null>(
    null,
  )
  const [userSearchFilter, setUserSearchFilter] = useState('')
  const isAdmin = currentUser.role === 'admin'
  const telemedicaoBackoffice = isTelemedicaoBackoffice(currentUser)
  const canAccessUsers = isAdmin || isLabMedicaoOperator(currentUser) || telemedicaoBackoffice
  const canManageUsers = isAdmin

  useEffect(() => {
    if (selectedArea?.title === 'Usuários' && canAccessUsers && onRefreshAdminData) {
      void onRefreshAdminData()
    }
  }, [selectedArea?.title, canAccessUsers, onRefreshAdminData])

  useEffect(() => {
    if (selectedArea?.title !== 'Usuários' || !canAccessUsers) return

    const idsForTab = users
      .filter((user) => {
        if (!user.hasProfilePhoto) return false
        if (!isAdmin) {
          const area = user.workArea?.trim() ?? ''
          if (telemedicaoBackoffice && area !== 'Telemedição') return false
          if (isLabMedicaoOperator(currentUser) && area === 'Telemedição') return false
        }
        if (usersView === 'pendentes') {
          return user.role === 'compras' && user.approvalStatus === 'pending'
        }
        if (usersView === 'reprovados') {
          return user.role === 'compras' && user.approvalStatus === 'rejected'
        }
        if (usersView === 'usuarios') {
          return user.role !== 'admin' && user.approvalStatus === 'approved'
        }
        return false
      })
      .map((user) => user.id)

    if (idsForTab.length) {
      onLoadUserProfilePhotos(idsForTab)
    }
  }, [selectedArea?.title, canAccessUsers, telemedicaoBackoffice, usersView, users, onLoadUserProfilePhotos])

  const directoryUsers = users.filter((user) => {
    if (isAdmin) return true
    if (telemedicaoBackoffice) return user.workArea?.trim() === 'Telemedição'
    if (isLabMedicaoOperator(currentUser)) return user.workArea?.trim() !== 'Telemedição'
    return true
  })
  const pendingApprovalUsers = directoryUsers.filter(
    (user) => user.role === 'compras' && user.approvalStatus === 'pending',
  )
  const rejectedUsers = directoryUsers.filter(
    (user) => user.role === 'compras' && user.approvalStatus === 'rejected',
  )
  const registeredUsers = directoryUsers.filter(
    (user) => user.role !== 'admin' && user.approvalStatus === 'approved',
  )
  const filteredRegisteredUsers = useMemo(() => {
    const query = userSearchFilter.trim().toLowerCase()
    if (!query) return registeredUsers

    return registeredUsers.filter((user) => {
      const name = (user.name ?? '').toLowerCase()
      const registration = (user.registration ?? '').toLowerCase()
      return name.includes(query) || registration.includes(query)
    })
  }, [registeredUsers, userSearchFilter])
  const previewUserOptions = useMemo(
    () =>
      [...registeredUsers].sort((a, b) =>
        (a.name ?? '').localeCompare(b.name ?? '', 'pt-BR'),
      ),
    [registeredUsers],
  )
  const previewUser =
    isAdmin && previewMode === 'user' && previewUserId
      ? (previewUserOptions.find((user) => user.id === previewUserId) ?? null)
      : null

  useEffect(() => {
    const userId = previewUser?.id ?? (isAdmin ? null : currentUser.id)
    if (!userId) {
      setCsdResponsible(false)
      return
    }

    let cancelled = false
    void api
      .listCsds()
      .then(({ csds }) => {
        if (cancelled) return
        setCsdResponsible(csds.some((csd) => csd.responsibleUserId === userId))
      })
      .catch(() => {
        if (!cancelled) setCsdResponsible(false)
      })

    return () => {
      cancelled = true
    }
  }, [previewUser?.id, isAdmin, currentUser.id])

  useEffect(() => {
    const userId = previewUser?.id ?? (isAdmin ? null : currentUser.id)
    const showLateMetersCard =
      Boolean(userId) &&
      (csdResponsible ||
        isLavraturaPontoFocalScope(previewUser?.workSubtype ?? currentUser.workSubtype) ||
        isLavraturaBackofficeScope(previewUser?.workSubtype ?? currentUser.workSubtype))

    if (!userId || !showLateMetersCard) {
      setLateMetersCount(0)
      return
    }

    let cancelled = false
    void api
      .getPontoFocalDashboard(isAdmin && previewUser ? previewUser.id : undefined)
      .then((data) => {
        if (cancelled) return
        setLateMetersCount(data.lateMeters?.length ?? data.current?.late ?? 0)
      })
      .catch(() => {
        if (!cancelled) setLateMetersCount(0)
      })

    return () => {
      cancelled = true
    }
  }, [
    csdResponsible,
    previewUser,
    isAdmin,
    currentUser.id,
    currentUser.workSubtype,
    selectedArea,
    selectedFieldTeamSection,
  ])

  useEffect(() => {
    let cancelled = false
    const forUserId = isAdmin && previewUser ? previewUser.id : undefined
    void api
      .listScheduleDateAdjustments('mine', undefined, forUserId)
      .then((response) => {
        if (!cancelled) setScheduleDateDeviationCount(response.total)
      })
      .catch(() => {
        if (!cancelled) setScheduleDateDeviationCount(0)
      })

    return () => {
      cancelled = true
    }
  }, [currentUser.id, isAdmin, previewUser, selectedArea, selectedFieldTeamSection])
  const isAdminFullPreview =
    isAdmin &&
    ((previewMode === 'profile' &&
      resolvedPreviewProfileId === ADMIN_PREVIEW_PROFILE_ID) ||
      (previewMode === 'user' && !previewUser))
  const canViewUserPasswords = isAdminFullPreview
  const measurementSections = [
    'Faturamento de clientes livres',
    'Faturamento de clientes cativos',
    'Faturamento de consumo próprio',
    'Memória de massa',
    'Medidas inconsistentes',
    'Migração',
    'Arcesp',
    'Pirâmide',
    'Capex',
    'Geração de senha',
    'Geração de número de série',
    'Sap Hana',
    'Padronizar documentos',
  ]

  const labHighlightedSections = [
    'Auditoria',
    'Analisadores de Tensão',
    'Inventário',
    'Aferição de Padrões BT',
    'Grandes Clientes',
    'Alinhamento de Padrões',
  ]
  const labOtherSections = [
    'Dashboard',
    'Minha produtividade',
    'Consultar RATM',
    'Relatórios Aprovados',
    'Consultar Medidor',
    'Base de medidores recebidos',
    'Reagendar',
    'Alteração de data',
    'Desvios',
    'Análise de desvios',
    'Log do sistema',
    'Criar Modelo',
    'Galeria',
    'Apresentação',
    'Fornecedores',
    'CSDs',
    'Suporte',
    'Treinamentos',
    'Softwares',
    'Código de irregularidade',
    'Adicionar passivo',
  ]

  const allAreas: Area[] = [
    {
      title: 'Gestão Operacional',
      description:
        'Painel para acompanhamento de indicadores, metas e decisões operacionais.',
      details:
        'Visualize indicadores de desempenho, acompanhe metas do setor e consolide decisões com rastreabilidade operacional.',
    },
    {
      title: 'Medição',
      description:
        'Acesso aos recursos de análise, validação e rastreabilidade das medições.',
      details:
        'Consulte medições, valide consistência de dados e acompanhe históricos técnicos para suportar auditorias internas.',
    },
    {
      title: 'Laboratório de Medição',
      description:
        'Ambiente laboratorial para ensaios, calibração e estudos técnicos da medição.',
      details: '',
    },
    {
      title: 'Laboratório de Homologação',
      description:
        'Ambiente para testes controlados, homologações e documentação de resultados.',
      details:
        'Execute cenários de homologação, registre evidências e mantenha documentação de conformidade dos processos.',
      },
    {
      title: 'Telemedição',
      description:
        'Monitoramento remoto, coleta de dados em tempo real e gestão de alertas.',
      details: '',
    },
    {
      title: 'Equipe de campo',
      description:
        'Agendar e consultar medidores provenientes de lavratura de TOI e demais atividades de campo.',
      details: '',
    },
    {
      title: 'Usuários',
      description: 'Cadastros, aprovações e perfis de acesso ao portal.',
      details:
        'Consulte usuários cadastrados, aprove solicitações pendentes e acompanhe o perfil de cada matrícula.',
    },
    {
      title: 'Cadastros',
      description: 'Cadastros operacionais e dados de apoio do portal.',
      details:
        'Centralize cadastros de apoio da área de Medição, como bases, parâmetros e informações operacionais.',
    },
    {
      title: 'CISC',
      description: 'Relatos de Experiência a partir da voz do cliente.',
      details:
        'A frente transforma experiências reais em relatos validados e os disponibiliza às demais frentes da CISC.',
    },
    {
      title: 'Agenda',
      description: 'Registro opcional de férias e demais ausências.',
      details:
        'Informe férias ou outra ausência quando quiser. O registro é opcional e não bloqueia o portal.',
    },
  ]

  const allowedHomeAreas = (() => {
    if (!isAdmin) return getHomeAreasForUser(currentUser)
    if (previewUser) return getHomeAreasForUser(previewUser)
    return getHomeAreasForProfilePreview(resolvedPreviewProfileId)
  })()

  const previewProfile =
    isAdmin &&
    previewMode === 'profile' &&
    resolvedPreviewProfileId !== ADMIN_PREVIEW_PROFILE_ID
      ? getCadastroProfile(resolvedPreviewProfileId) ?? null
      : null

  const gcWorkArea = (
    previewUser?.workArea ??
    previewProfile?.match.workArea ??
    currentUser.workArea ??
    ''
  ).trim()
  const showGcRetirada = gcWorkArea === 'Grandes Clientes'
  const gcSignerName = previewUser?.name ?? currentUser.name

  const showConsumoIrregularLab =
    (!isAdmin && isConsumoIrregular(currentUser)) ||
    (previewUser != null && isConsumoIrregular(previewUser)) ||
    previewProfile?.id === 'consumo-irregular' ||
    previewProfile?.id === 'consumo-irregular-analista' ||
    previewProfile?.id === 'consumo-irregular-engenheiro'

  const placeSupportBesideApproved =
    (!isAdmin && isConsumoIrregularAnalista(currentUser)) ||
    (previewUser != null && isConsumoIrregularAnalista(previewUser)) ||
    previewProfile?.id === 'consumo-irregular-analista'

  const effectiveLabJobTitle =
    previewUser?.jobTitle ??
    previewProfile?.match.jobTitle ??
    currentUser.jobTitle
  const showMinhaProdutividade =
    (effectiveLabJobTitle?.trim() ?? '') !== 'Engenheiro'
  const labSectionTitle = (section: string) => {
    if (isAdminFullPreview && section === 'Minha produtividade') return 'Produtividade da equipe'
    if (showConsumoIrregularLab && section === 'Consultar Medidor') return 'Consulta de Medidores'
    return section
  }

  const visibleLabHighlightedSections = showConsumoIrregularLab
    ? []
    : labHighlightedSections
  const visibleLabOtherSections = (() => {
    let sections = showConsumoIrregularLab
      ? labOtherSections.filter((section) =>
          (CONSUMO_IRREGULAR_LAB_PROCESSES as readonly string[]).includes(section),
        )
      : [...labOtherSections]

    if (showMinhaProdutividade) {
      if (!sections.includes('Minha produtividade')) {
        sections = ['Minha produtividade', ...sections]
      }
    } else {
      sections = sections.filter((section) => section !== 'Minha produtividade')
    }

    return sections
  })()
  const showLabTrail = !showConsumoIrregularLab

  const activeFieldTeamSubtype =
    previewUser?.workSubtype ??
    previewProfile?.match.workSubtype ??
    currentUser.workSubtype

  const isLeiturasFaturamentoProfile = isCsdLeiturasFaturamentoScope(
    activeFieldTeamSubtype,
  )

  const fieldTeamSections = (() => {
    const hasLavraturaAccess =
      isFieldTeamCsdScope(currentUser.workSubtype) ||
      isFieldTeamCsdScope(previewUser?.workSubtype) ||
      isFieldTeamCsdScope(previewProfile?.match.workSubtype) ||
      isAdminFullPreview

    let sections: string[]
    if (!hasLavraturaAccess) {
      sections = ['Agendar', 'Consultar']
    } else if (isLavraturaEquipeCampoScope(activeFieldTeamSubtype)) {
      sections = ['Agendar', 'Meus TOIs', 'Apontamentos de desvio']
    } else if (isLavraturaPontoFocalScope(activeFieldTeamSubtype)) {
      sections = ['Agendar', 'Consultar', 'Dashboard', 'Enviar documentos', 'Medidores atrasados', 'Apontamentos de desvio']
    } else if (isLavraturaBackofficeScope(activeFieldTeamSubtype)) {
      sections = ['Agendar', 'Consultar', 'Meus TOIs', 'Enviar documentos', 'Medidores atrasados', 'Apontamentos de desvio']
    } else {
      sections = ['Agendar', 'Consultar', 'Meus TOIs', 'Apontamentos de desvio']
    }

    if (csdResponsible && !sections.includes('Enviar documentos')) {
      sections = [...sections, 'Enviar documentos']
    }
    if (csdResponsible && !sections.includes('Medidores atrasados')) {
      sections = [...sections, 'Medidores atrasados']
    }

    return sections
  })()

  const enviarDocumentosScopeUserId = (() => {
    const target = isAdmin && previewUser ? previewUser : isAdmin ? null : currentUser
    if (!target) return undefined
    if (csdResponsible || isLavraturaPontoFocalScope(target.workSubtype)) {
      return target.id
    }
    return undefined
  })()

  /** Perfis de Lavratura: home mostra as opções direto, sem o card Equipe de campo. */
  const flattenFieldTeamHome =
    isFieldTeamCsdScope(currentUser.workSubtype) ||
    isFieldTeamCsdScope(previewUser?.workSubtype) ||
    isFieldTeamCsdScope(previewProfile?.match.workSubtype)

  const fieldTeamArea = allAreas.find((area) => area.title === 'Equipe de campo') ?? null
  const medicaoArea = allAreas.find((area) => area.title === 'Medição') ?? null

  const areas = allAreas.filter((area) => {
    if (!allowedHomeAreas.includes(area.title as (typeof allowedHomeAreas)[number])) {
      return false
    }
    if (flattenFieldTeamHome && area.title === 'Equipe de campo') {
      return false
    }
    // Leituras de faturamento: Consultar senhas fica na home, sem card Medição.
    if (isLeiturasFaturamentoProfile && area.title === 'Medição') {
      return false
    }
    return true
  })

  const openConsultarSenhas = () => {
    if (!medicaoArea) return
    setSelectedOrgCell(null)
    setSelectedOrgSubcell(null)
    setSelectedArea(medicaoArea)
    setSelectedMeasurementSection('Geração de senha')
    setSelectedPasswordAction('consultar')
  }

  const showEstagiarioHome =
    (previewUser != null && isMedicaoEstagiario(previewUser)) ||
    previewProfile?.id === 'estagiario-medicao' ||
    (!isAdmin && isMedicaoEstagiario(currentUser))

  const labMedicaoReadOnly =
    !isAdminFullPreview &&
    (previewUser
      ? isLabMedicaoViewOnly(previewUser)
      : previewProfile
        ? isLabMedicaoViewOnly({
            jobTitle: previewProfile.match.jobTitle,
            workArea: previewProfile.match.workArea,
            workSubtype: previewProfile.match.workSubtype,
          })
        : isLabMedicaoViewOnly(currentUser))

  const assignedProcessesUserId =
    previewUser?.id ?? (!isAdmin ? currentUser.id : null)

  const showAssignedProcesses =
    Boolean(assignedProcessesUserId) || previewProfile?.id === 'estagiario-medicao'

  useEffect(() => {
    if (!assignedProcessesUserId) {
      setAssignedProcesses([])
      setAssignedProcessesLoading(false)
      return
    }

    let cancelled = false
    setAssignedProcessesLoading(true)
    void api
      .listAssignedProcessesForUser(assignedProcessesUserId)
      .then(({ processes }) => {
        if (cancelled) return
        setAssignedProcesses(
          processes.map((item) => ({
            processKey: item.processKey,
            area: item.area,
            process: item.process,
          })),
        )
      })
      .catch(() => {
        if (cancelled) return
        setAssignedProcesses([])
      })
      .finally(() => {
        if (!cancelled) setAssignedProcessesLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [assignedProcessesUserId])

  const openAssignedProcess = (areaTitle: string, processName: string) => {
    const area = allAreas.find((item) => item.title === areaTitle)
    if (!area) return

    setSelectedOrgAreaId(null)
    setSelectedOrgCell(null)
    setSelectedOrgSubcell(null)
    setSelectedPasswordAction(null)
    setSelectedCodeMaterialsAction(null)
    setUsersView('usuarios')
    setGestaoHomeTab('dash')
    setSelectedMeasurementSection(null)
    setSelectedLabMeasurementSection(null)
    setSelectedFieldTeamSection(null)
    setSelectedHomologationSection(null)
    setSelectedArea(area)

    if (areaTitle === 'Medição') {
      setSelectedMeasurementSection(processName)
      return
    }
    if (areaTitle === 'Laboratório de Medição') {
      setSelectedAuditArea(null)
      setSelectedLabMeasurementSection(processName)
      return
    }
    if (areaTitle === 'Laboratório de Homologação') {
      setSelectedHomologationSection(processName)
      return
    }
    if (areaTitle === 'Equipe de campo') {
      setSelectedFieldTeamSection(processName)
    }
  }

  const accessiblePortals = (() => {
    if (isAdminFullPreview) {
      return [...PORTAL_AREAS]
    }
    if (previewUser) {
      return [...getAccessiblePortals(previewUser)]
    }
    if (isAdmin && previewProfile) {
      const consumoIrregularAnalista =
        previewProfile.match.workArea === 'Consumo Irregular' &&
        previewProfile.match.jobTitle === 'Analista'
      const areas = [...previewProfile.areas] as Array<(typeof PORTAL_AREAS)[number]>
      if (
        !consumoIrregularAnalista &&
        !skipsVacationAgenda(previewProfile.match.workSubtype) &&
        !areas.includes('Agenda')
      ) {
        areas.push('Agenda')
      }
      return areas.filter(
        (area) =>
          (area !== 'Agenda' ||
            (!consumoIrregularAnalista &&
              !skipsVacationAgenda(previewProfile.match.workSubtype))) &&
          !(consumoIrregularAnalista && area === 'Laboratório de Medição'),
      )
    }
    return getAccessiblePortals(currentUser)
  })()

  const gestaoArea = allAreas.find((area) => area.title === 'Gestão Operacional') ?? null

  const coveringFor = currentUser.coveringFor ?? []
  const coveringKey = coveringFor.map((item) => item.userId).join('|')
  const [coveringAlertDismissed, setCoveringAlertDismissed] = useState(false)

  useEffect(() => {
    setCoveringAlertDismissed(false)
  }, [coveringKey])

  const isGestorView = !isAdmin && currentUser.jobTitle === 'Gestor'

  const clearAreaSections = () => {
    setSelectedMeasurementSection(null)
    setSelectedLabMeasurementSection(null)
    setSelectedFieldTeamSection(null)
    setSelectedHomologationSection(null)
    setSelectedTelemedicaoSection(null)
    setSelectedPasswordAction(null)
    setSelectedCodeMaterialsAction(null)
    setUsersView('usuarios')
    setSelectedUserDetail(null)
    setUserDetailStartEditing(false)
  }

  const exitToHome = () => {
    setSelectedOrgCell(null)
    setSelectedOrgSubcell(null)
    setGestaoHomeTab('dash')
    clearAreaSections()
    if (isGestorView && gestaoArea) {
      setSelectedArea(gestaoArea)
      if (!isAdmin && orgAreas.length === 1) {
        setSelectedOrgAreaId(orgAreas[0].id)
        setOrgArea(orgAreas[0])
      } else {
        setSelectedOrgAreaId(null)
      }
      return
    }
    setSelectedOrgAreaId(null)
    setSelectedArea(null)
  }

  const refreshCurrentUser = async () => {
    const response = await api.me()
    onCurrentUserChange(response.user)
  }

  useEffect(() => {
    if (selectedArea?.title !== 'Agenda') {
      setAgendaView('overview')
    }
  }, [selectedArea?.title])

  useEffect(() => {
    if (navReady) return
    const savedTitle = savedNav?.selectedAreaTitle
    if (!savedTitle) {
      setNavReady(true)
      return
    }
    const area = allAreas.find((item) => item.title === savedTitle) ?? null
    if (area) {
      setSelectedArea(area)
    }
    setNavReady(true)
  }, [navReady, savedNav?.selectedAreaTitle, allAreas])

  useEffect(() => {
    if (!navReady) return
    saveHomeNavState({
      userId: currentUser.id,
      selectedAreaTitle: selectedArea?.title ?? null,
      selectedOrgAreaId,
      selectedOrgCell,
      selectedOrgSubcell,
      gestaoHomeTab,
      selectedMeasurementSection,
      selectedLabMeasurementSection,
      selectedHomologationSection,
      selectedPasswordAction,
      selectedCodeMaterialsAction,
      usersView,
    })
  }, [
    navReady,
    currentUser.id,
    selectedArea?.title,
    selectedOrgAreaId,
    selectedOrgCell,
    selectedOrgSubcell,
    gestaoHomeTab,
    selectedMeasurementSection,
    selectedLabMeasurementSection,
    selectedHomologationSection,
    selectedPasswordAction,
    selectedCodeMaterialsAction,
    usersView,
  ])

  useEffect(() => {
    if (!navReady) return
    void api
      .me()
      .then(({ user }) => onCurrentUserChange(user))
      .catch(() => {
        // Mantém a sessão atual se a atualização falhar.
      })
  }, [navReady, onCurrentUserChange])

  useEffect(() => {
    if (!flattenFieldTeamHome) return
    if (selectedArea?.title === 'Equipe de campo' && !selectedFieldTeamSection) {
      setSelectedArea(null)
    }
  }, [flattenFieldTeamHome, selectedArea?.title, selectedFieldTeamSection])

  useEffect(() => {
    if (!isLeiturasFaturamentoProfile) return
    if (selectedArea?.title !== 'Medição') return
    if (selectedPasswordAction === 'consultar') return
    setSelectedMeasurementSection('Geração de senha')
    setSelectedPasswordAction('consultar')
  }, [
    isLeiturasFaturamentoProfile,
    selectedArea?.title,
    selectedPasswordAction,
  ])

  useEffect(() => {
    if (
      selectedFieldTeamSection === 'Consultar' &&
      isLavraturaEquipeCampoScope(activeFieldTeamSubtype)
    ) {
      setSelectedFieldTeamSection(null)
    }
  }, [selectedFieldTeamSection, activeFieldTeamSubtype])

  useEffect(() => {
    if (!navReady) return
    if (!isGestorView || !gestaoArea) return
    if (!selectedArea) {
      setSelectedArea(gestaoArea)
      if (!savedNav?.selectedOrgCell) {
        setSelectedOrgCell(null)
        setSelectedOrgSubcell(null)
      }
      if (!isAdmin && orgAreas.length === 1) {
        setSelectedOrgAreaId(orgAreas[0].id)
        setOrgArea(orgAreas[0])
      }
    }
  }, [
    navReady,
    isGestorView,
    gestaoArea,
    selectedArea,
    isAdmin,
    orgAreas,
    savedNav?.selectedOrgCell,
  ])

  useEffect(() => {
    if (selectedArea?.title !== 'Gestão Operacional') return
    if (selectedOrgAreaId) return
    if (isAdmin || orgAreas.length !== 1) return
    setSelectedOrgAreaId(orgAreas[0].id)
    setOrgArea(orgAreas[0])
  }, [selectedArea?.title, selectedOrgAreaId, isAdmin, orgAreas])

  const returnToOrgCell = () => {
    if (!gestaoArea || !selectedOrgCell) {
      exitToHome()
      return
    }
    setSelectedArea(gestaoArea)
    setSelectedOrgSubcell(null)
    clearAreaSections()
  }

  const handleAreaBack = () => {
    if (selectedOrgCell) {
      returnToOrgCell()
      return
    }
    exitToHome()
  }

  const openOrgSubcell = (cellId: string, subcellPortal: string) => {
    const portal = allAreas.find((area) => area.title === subcellPortal)
    if (!portal) return
    setSelectedOrgCell(cellId)
    setSelectedOrgSubcell(subcellPortal)
    setSelectedArea(portal)
    clearAreaSections()
  }

  const canManageOrgCells =
    isAdmin || (!isAdmin && currentUser.jobTitle === 'Gestor')

  const applyOrgStructure = (
    payload: {
      areas?: Array<{
        id: string
        label: string
        description: string
        responsibleUserId: string | null
        responsibleName: string | null
        substituteUserId: string | null
        substituteName: string | null
        status: 'pendente' | 'ativa'
      }>
      area: {
        id?: string
        label: string
        description: string
        responsibleUserId: string | null
        responsibleName: string | null
        substituteUserId: string | null
        substituteName: string | null
        status: 'pendente' | 'ativa'
      } | null
      cells: Array<{
        id: string
        areaId?: string
        label: string
        description: string
        responsibleUserId: string | null
        responsibleName: string | null
        substituteUserId: string | null
        substituteName: string | null
        status: 'pendente' | 'ativa'
      }>
    },
    options?: { selectAreaId?: string | null },
  ) => {
    const mappedAreas = (
      payload.areas?.length
        ? payload.areas
        : payload.area
          ? [{ id: payload.area.id ?? payload.area.label, ...payload.area }]
          : []
    ).map((area) => ({
      id: area.id,
      label: area.label,
      description: area.description,
      responsibleUserId: area.responsibleUserId,
      responsibleName: area.responsibleName,
      substituteUserId: area.substituteUserId,
      substituteName: area.substituteName,
      status: area.status,
    }))

    const nextAreas = mappedAreas.length ? mappedAreas : [DEFAULT_ORG_AREA_LEADERSHIP]
    setOrgAreas(nextAreas)
    setOrgCells(
      buildOrgCellsFromRecords(
        payload.cells.map((cell) => ({
          id: cell.id,
          areaId: cell.areaId,
          label: cell.label,
          description: cell.description,
          responsibleUserId: cell.responsibleUserId,
          responsibleName: cell.responsibleName,
          substituteUserId: cell.substituteUserId,
          substituteName: cell.substituteName,
          status: cell.status,
        })),
      ),
    )

    const preferredId =
      options?.selectAreaId !== undefined
        ? options.selectAreaId
        : selectedOrgAreaId
    const selected =
      (preferredId ? nextAreas.find((area) => area.id === preferredId) : null) ??
      (!isAdmin && nextAreas.length === 1 ? nextAreas[0] : null)

    if (selected) {
      setSelectedOrgAreaId(selected.id)
      setOrgArea(selected)
    } else if (options?.selectAreaId === null) {
      setSelectedOrgAreaId(null)
      if (nextAreas[0]) setOrgArea(nextAreas[0])
    } else if (nextAreas[0]) {
      setOrgArea(nextAreas[0])
    }
  }

  const handleUpdateOrgArea = async (payload: {
    label: string
    responsibleUserId: string | null
    substituteUserId: string | null
  }) => {
    const areaId = selectedOrgAreaId ?? orgArea.id
    setOrgCellsBusy(true)
    setOrgCellsError(null)
    try {
      const response = await api.updateOrgArea(areaId, payload)
      applyOrgStructure(response, { selectAreaId: areaId })
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Não foi possível atualizar a liderança da gestão operacional.'
      setOrgCellsError(message)
      throw new Error(message)
    } finally {
      setOrgCellsBusy(false)
    }
  }

  const handleCreateOrgArea = async (payload: {
    label: string
    description: string
    responsibleUserId: string | null
    substituteUserId: string | null
  }) => {
    setOrgCellsBusy(true)
    setOrgCellsError(null)
    try {
      const response = await api.createOrgArea(payload)
      const createdId = response.createdArea?.id ?? payload.label
      applyOrgStructure(response, { selectAreaId: createdId })
      setGestaoHomeTab('dash')
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Não foi possível criar a gestão operacional.'
      setOrgCellsError(message)
      throw new Error(message)
    } finally {
      setOrgCellsBusy(false)
    }
  }

  const handleCreateOrgCell = async (payload: {
    label: string
    description: string
    responsibleUserId: string | null
    substituteUserId: string | null
  }) => {
    const areaId = selectedOrgAreaId ?? orgArea.id
    setOrgCellsBusy(true)
    setOrgCellsError(null)
    try {
      const response = await api.createOrgCell({ ...payload, areaId })
      applyOrgStructure(response, { selectAreaId: areaId })
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Não foi possível criar a célula.'
      setOrgCellsError(message)
      throw new Error(message)
    } finally {
      setOrgCellsBusy(false)
    }
  }

  const handleAssignOrgCellLeadership = async (
    cellId: string,
    payload: {
      responsibleUserId: string | null
      substituteUserId: string | null
    },
  ) => {
    setOrgCellsBusy(true)
    setOrgCellsError(null)
    try {
      const response = await api.updateOrgCell(cellId, payload)
      applyOrgStructure(response, { selectAreaId: selectedOrgAreaId })
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Não foi possível salvar a liderança da célula.'
      setOrgCellsError(message)
      throw new Error(message)
    } finally {
      setOrgCellsBusy(false)
    }
  }

  const handleDeleteOrgCell = async (cellId: string) => {
    setOrgCellsBusy(true)
    setOrgCellsError(null)
    try {
      const response = await api.deleteOrgCell(cellId)
      applyOrgStructure(response, { selectAreaId: selectedOrgAreaId })
      setSelectedOrgCell(null)
      setSelectedOrgSubcell(null)
      setGestaoHomeTab('celulas')
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Não foi possível excluir a célula.'
      setOrgCellsError(message)
      throw new Error(message)
    } finally {
      setOrgCellsBusy(false)
    }
  }

  const hasPortalAccess = (portalKey: string) =>
    (accessiblePortals as readonly string[]).includes(portalKey)

  const cellsForSelectedArea = orgCells.filter((cell) => {
    if (!selectedOrgAreaId) return true
    return !cell.areaId || cell.areaId === selectedOrgAreaId
  })

  const visibleOrgCells = cellsForSelectedArea.filter((cell) => {
    if (isGestorView || isAdmin || hasPortalAccess('Gestão Operacional')) {
      return true
    }
    if (cell.subcells.length === 0) {
      return hasPortalAccess(cell.id)
    }
    return cell.subcells.some((sub) => hasPortalAccess(sub.portalKey))
  })

  const visibleSubcellsForCell = (cellId: string) => {
    const cell = getOrgCell(cellId, orgCells)
    if (!cell) return []
    return cell.subcells.filter(
      (sub) => isAdmin || hasPortalAccess(sub.portalKey) || hasPortalAccess('Gestão Operacional'),
    )
  }

  const previewProfileUsers = previewProfile
    ? listUsersForCadastroProfile(registeredUsers, previewProfile.id)
    : []

  useEffect(() => {
    if (!previewProfile || !selectedArea) return
    const allowed =
      previewProfile.areas.includes(selectedArea.title as (typeof previewProfile.areas)[number]) ||
      selectedArea.title === 'Gestão Operacional' ||
      selectedArea.title === 'Agenda'
    if (!allowed) {
      setSelectedArea(null)
      setSelectedOrgCell(null)
      setSelectedOrgSubcell(null)
      setSelectedMeasurementSection(null)
      setSelectedLabMeasurementSection(null)
      setSelectedHomologationSection(null)
    }
  }, [previewProfile, selectedArea])

  const handleRatmFinish = async (
    forms: RatmFormData[],
    options?: { replacePending?: boolean; keepOpen?: boolean },
  ) => {
    const response = await api.createRatmLaudos(forms, Boolean(options?.replacePending))
    const laudos = response.laudos.map(mapRatmLaudoFromApi)
    const replacedMeters = new Set(
      laudos.map((laudo) => laudo.meter.replace(/\D/g, '').slice(-8).padStart(8, '0')),
    )
    setRatmLaudos((prev) => [
      ...laudos,
      ...prev
        .filter((item) => !laudos.some((created) => created.id === item.id))
        .map((item) => {
          const meterKey = item.meter.replace(/\D/g, '').slice(-8).padStart(8, '0')
          if (
            options?.replacePending &&
            item.status === 'Pendente' &&
            !item.revokedAt &&
            replacedMeters.has(meterKey)
          ) {
            return { ...item, revokedAt: new Date().toISOString() }
          }
          return item
        }),
    ])
    if (!options?.keepOpen) {
      setSelectedLabMeasurementSection('Aprovação de RATM')
    }
  }

  const beginRatmLaudosLoad = () => {
    ratmLaudosLoads.current += 1
    setRatmLaudosLoading(true)
  }

  const endRatmLaudosLoad = () => {
    ratmLaudosLoads.current = Math.max(0, ratmLaudosLoads.current - 1)
    if (ratmLaudosLoads.current === 0) setRatmLaudosLoading(false)
  }

  const loadRatmLaudos = async () => {
    beginRatmLaudosLoad()
    try {
      const response = await api.listRatmLaudos()
      setRatmLaudos(response.laudos.map(mapRatmLaudoFromApi))
    } catch {
      setPasswordFeedback({
        type: 'error',
        message: 'Não foi possível carregar os laudos de RATM.',
      })
    } finally {
      endRatmLaudosLoad()
    }
  }

  const refreshTrailStepCounts = useCallback(async () => {
    try {
      const response = await api.getMeterRegistryTrailCounts()
      setTrailStepCounts(response.counts)
    } catch {
      setTrailStepCounts({})
    }
  }, [])

  const pendingRatmApprovalCount = useMemo(
    () => ratmLaudos.filter((laudo) => laudo.status === 'Pendente' && !laudo.revokedAt).length,
    [ratmLaudos],
  )

  const labTrailStepCounts = useMemo(
    () => ({
      ...trailStepCounts,
      [APROVACAO_TRAIL_STEP]: pendingRatmApprovalCount,
    }),
    [trailStepCounts, pendingRatmApprovalCount],
  )

  const loadEntradaCount = useCallback(async () => {
    await refreshTrailStepCounts()
  }, [refreshTrailStepCounts])

  const resetGeneratePasswordForm = () => {
    setMeterNumbersInput('')
    setPasswordDigitsInput('')
    setPasswordType('')
    setSelectedManufacturer('')
    setSelectedMaterialType('')
    setOrderNumber('')
    setGeneratedPasswords([])
    setPasswordFeedback(null)
  }

  useEffect(() => {
    let cancelled = false

    async function loadOperationalData() {
      beginRatmLaudosLoad()
      try {
        const [passwordsResult, manufacturersResult, materialsResult, ratmLaudosResult] =
          await Promise.allSettled([
            api.listPasswordRecords(),
            api.listManufacturers(),
            api.listMaterials(),
            api.listRatmLaudos(),
          ])

        if (cancelled) {
          return
        }

        if (passwordsResult.status === 'fulfilled') {
          setPasswordRecords(passwordsResult.value.records)
        }

        if (manufacturersResult.status === 'fulfilled') {
          setManufacturers(manufacturersResult.value.manufacturers)
        }

        if (materialsResult.status === 'fulfilled') {
          setMaterialRows(materialsResult.value.materials)
        }

        if (ratmLaudosResult.status === 'fulfilled') {
          setRatmLaudos(ratmLaudosResult.value.laudos.map(mapRatmLaudoFromApi))
        } else {
          setPasswordFeedback({
            type: 'error',
            message: 'Não foi possível carregar os laudos de RATM.',
          })
        }

        if (
          passwordsResult.status === 'rejected' &&
          manufacturersResult.status === 'rejected' &&
          materialsResult.status === 'rejected'
        ) {
          setPasswordFeedback({
            type: 'error',
            message: 'Não foi possível carregar os dados do servidor.',
          })
        }
      } finally {
        endRatmLaudosLoad()
        if (!cancelled) {
          setDataLoading(false)
        }
      }
    }

    loadOperationalData()

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (
      selectedLabMeasurementSection === 'Aprovação de RATM' ||
      selectedLabMeasurementSection === 'Relatórios Aprovados'
    ) {
      void loadRatmLaudos()
    }
  }, [selectedLabMeasurementSection])

  useEffect(() => {
    if (selectedLabMeasurementSection !== ENSAIAR_TRAIL_STEP) {
      setEnsaiarPrefillMeter(null)
    }
  }, [selectedLabMeasurementSection])

  useEffect(() => {
    if (selectedArea?.title === 'Laboratório de Medição') {
      void loadEntradaCount()
    }
  }, [selectedArea?.title, selectedLabMeasurementSection, loadEntradaCount])

  const materialTypeOptions = useMemo(() => {
    const codes = materialRows
      .map((row) => row.material.trim())
      .filter(Boolean)
    return codes.length
      ? Array.from(new Set(codes)).sort((a, b) => a.localeCompare(b, 'pt-BR'))
      : defaultMaterialTypes
  }, [materialRows])

  useEffect(() => {
    if (selectedPasswordAction !== 'gerar') {
      resetGeneratePasswordForm()
    }
  }, [selectedPasswordAction])

  const filteredPasswordRecords = useMemo(() => {
    const normalizedMeterFilters = filterMetersInput
      .split(/[\n,;\t ]+/)
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean)

    if (!normalizedMeterFilters.length) {
      return []
    }

    return passwordRecords.filter((record) => {
      const normalizedRecordMeter = record.meter.trim().toLowerCase()
      const matchesMeter =
        normalizedMeterFilters.length === 1
          ? normalizedRecordMeter.includes(normalizedMeterFilters[0])
          : normalizedMeterFilters.includes(normalizedRecordMeter)

      if (isLeiturasFaturamentoProfile) {
        return matchesMeter
      }

      const matchesManufacturer =
        filterManufacturer === 'Todos' ? true : record.manufacturer === filterManufacturer
      const matchesMaterialType =
        filterMaterialType === 'Todos' ? true : record.materialType === filterMaterialType
      const recordDate = new Date(record.createdAt)
      const startDate = filterStartDate ? new Date(`${filterStartDate}T00:00:00`) : null
      const endDate = filterEndDate ? new Date(`${filterEndDate}T23:59:59.999`) : null
      const matchesStartDate = startDate ? recordDate >= startDate : true
      const matchesEndDate = endDate ? recordDate <= endDate : true

      return (
        matchesMeter &&
        matchesManufacturer &&
        matchesMaterialType &&
        matchesStartDate &&
        matchesEndDate
      )
    })
  }, [
    passwordRecords,
    filterMetersInput,
    filterManufacturer,
    filterMaterialType,
    filterStartDate,
    filterEndDate,
    isLeiturasFaturamentoProfile,
  ])

  const filteredMaterialRows = useMemo(() => {
    const normalizedMaterialCode = materialCodeFilter.trim().toLowerCase()
    const normalizedOldCode = materialOldCodeFilter.trim().toLowerCase()
    const normalizedDescription = materialDescriptionFilter.trim().toLowerCase()

    return materialRows.filter((row) => {
      const matchesMaterialCode = normalizedMaterialCode
        ? row.material.toLowerCase().includes(normalizedMaterialCode)
        : true
      const matchesOldCode = normalizedOldCode
        ? row.oldCode.toLowerCase().includes(normalizedOldCode)
        : true
      const matchesDescription = normalizedDescription
        ? row.description.toLowerCase().includes(normalizedDescription)
        : true
      const matchesEquipmentType =
        materialEquipmentTypeFilter === 'Todos'
          ? true
          : row.equipmentType === materialEquipmentTypeFilter

      return (
        matchesMaterialCode &&
        matchesOldCode &&
        matchesDescription &&
        matchesEquipmentType
      )
    })
  }, [
    materialRows,
    materialCodeFilter,
    materialOldCodeFilter,
    materialDescriptionFilter,
    materialEquipmentTypeFilter,
  ])

  const distinctMaterialCodeCount = useMemo(() => {
    const codes = new Set(
      filteredMaterialRows
        .map((row) => row.material.trim())
        .filter(Boolean),
    )
    return codes.size
  }, [filteredMaterialRows])

  const homologationMaterialCatalog = useMemo(() => {
    const codeDescriptionMap = new Map<string, MaterialCatalogItem>()

    for (const row of materialRows) {
      const code = row.material.trim()
      const equipmentType = row.equipmentType.trim()

      if (!code || !equipmentType) {
        continue
      }

      const mapKey = `${equipmentType}::${code}`

      if (!codeDescriptionMap.has(mapKey)) {
        codeDescriptionMap.set(mapKey, {
          equipmentType,
          code,
          description: row.description.trim(),
        })
      }
    }

    return Array.from(codeDescriptionMap.values()).sort((a, b) => {
      const typeCompare = a.equipmentType.localeCompare(b.equipmentType, 'pt-BR')

      if (typeCompare !== 0) {
        return typeCompare
      }

      return a.code.localeCompare(b.code, 'pt-BR')
    })
  }, [materialRows])

  const handleCopyFilteredPasswords = async () => {
    if (!filteredPasswordRecords.length) {
      setPasswordFeedback({
        type: 'error',
        message: 'Nenhum resultado encontrado para copiar.',
      })
      return
    }

    const content = filteredPasswordRecords
      .map((record) => {
        if (isLeiturasFaturamentoProfile) {
          return `${record.meter}\t${record.password}`
        }
        const origem =
          record.isPassive || record.source === 'passivo' ? 'Passivo' : 'Gerada'
        return [
          record.meter,
          record.passwordAk || record.password,
          record.passwordEk || '',
          record.passwordLls || '',
          record.passwordComplement || '',
          record.passwordHex || '',
          record.masterPassword || '',
          ...visiblePasswordExtras(record).map((item) => item.value),
          record.manufacturer,
          origem,
        ].join('\t')
      })
      .join('\n')

    try {
      await navigator.clipboard.writeText(content)
      setPasswordFeedback({
        type: 'success',
        message: 'Pesquisa copiada com sucesso.',
      })
    } catch {
      setPasswordFeedback({
        type: 'error',
        message: 'Não foi possível copiar a pesquisa automaticamente.',
      })
    }
  }

  const handleCopySinglePassword = async (
    meter: string,
    password: string,
    masterPassword = '',
    passwordAk = '',
    passwordEk = '',
    passwordLls = '',
    passwordComplement = '',
    passwordHex = '',
    passwordExtras: Array<{ label: string; value: string }> = [],
  ) => {
    const lines = [
      passwordAk && password && password !== passwordAk
        ? `${primaryPasswordLabel({ password, passwordExtras })}: ${password}`
        : '',
      passwordAk ? `Senha AK: ${passwordAk}` : `${primaryPasswordLabel({ password, passwordExtras })}: ${password}`,
      passwordEk ? `Senha EK: ${passwordEk}` : '',
      passwordLls ? `Senha LLS: ${passwordLls}` : '',
      passwordComplement ? `Senha de Produção: ${passwordComplement}` : '',
      passwordHex ? `Senha AK e EK: ${passwordHex}` : '',
      masterPassword ? `Senha mestra: ${masterPassword}` : '',
      ...visiblePasswordExtras({
        password,
        passwordAk,
        passwordEk,
        passwordLls,
        passwordComplement,
        passwordHex,
        masterPassword,
        passwordExtras,
      }).map((item) => `${item.label}: ${item.value}`),
    ].filter(Boolean)
    const text = lines.join('\n')
    try {
      await navigator.clipboard.writeText(text)
      setPasswordFeedback({
        type: 'success',
        message: masterPassword
          ? `Senha e senha mestra do medidor ${meter} copiadas.`
          : `Senha do medidor ${meter} copiada.`,
      })
    } catch {
      setPasswordFeedback({
        type: 'error',
        message: 'Não foi possível copiar a senha.',
      })
    }
  }

  const handleDeletePasswordRecords = async (records: PasswordRecord[]) => {
    if (!records.length) {
      setPasswordFeedback({
        type: 'error',
        message: 'Nenhuma senha encontrada para excluir.',
      })
      return
    }

    const confirmation =
      records.length === 1
        ? `Excluir a senha do medidor ${records[0]?.meter}?`
        : `Excluir ${records.length} senha(s) desta pesquisa?`
    if (!window.confirm(confirmation)) return

    setDeletingPasswordIds(records.map((record) => record.id))
    try {
      const response = await api.deletePasswordRecords(records.map((record) => record.id))
      const removed = new Set(response.deletedIds)
      setPasswordRecords((current) => current.filter((record) => !removed.has(record.id)))
      setPasswordFeedback({
        type: 'success',
        message:
          response.deletedIds.length === 1
            ? `Senha do medidor ${records[0]?.meter} excluída.`
            : `${response.deletedIds.length} senha(s) excluída(s).`,
      })
    } catch (error) {
      setPasswordFeedback({
        type: 'error',
        message:
          error instanceof ApiError ? error.message : 'Não foi possível excluir a senha.',
      })
    } finally {
      setDeletingPasswordIds(null)
    }
  }

  const handleGeneratePassword = async () => {
    const meters = meterNumbersInput
      .split(/[\n,;\t ]+/)
      .map((value) => value.trim())
      .filter(Boolean)

    if (!meters.length) {
      setPasswordFeedback({
        type: 'error',
        message: 'Cole um ou mais números de medidor para gerar as senhas.',
      })
      return
    }

    const invalidMeters = meters.filter((meter) => !/^\d+$/.test(meter))

    if (invalidMeters.length) {
      setPasswordFeedback({
        type: 'error',
        message: `Medidor invalido: ${invalidMeters[0]}. Informe somente numeros.`,
      })
      return
    }

    if (
      !passwordDigitsInput.trim() ||
      !passwordType ||
      !selectedManufacturer ||
      !selectedMaterialType ||
      !orderNumber.trim()
    ) {
      setPasswordFeedback({
        type: 'error',
        message: 'Preencha todos os campos antes de gerar as senhas.',
      })
      return
    }

    const passwordDigits = Number(passwordDigitsInput)

    if (!Number.isInteger(passwordDigits)) {
      setPasswordFeedback({
        type: 'error',
        message: 'Informe uma quantidade inteira de digitos.',
      })
      return
    }

    if (passwordDigits < 1 || passwordDigits > 100) {
      setPasswordFeedback({
        type: 'error',
        message: 'Defina entre 1 e 100 dígitos para a senha.',
      })
      return
    }

    try {
      const response = await api.generatePasswords({
        meters,
        passwordDigits,
        passwordType,
        manufacturer: selectedManufacturer,
        materialType: selectedMaterialType,
        orderNumber: orderNumber.trim(),
      })

      const duplicateCount = response.results.filter((item) => item.status === 'duplicate').length

      setGeneratedPasswords(response.results)
      if (response.records.length) {
        setPasswordRecords((prev) => [...response.records, ...prev])
      }

      setPasswordFeedback({
        type: duplicateCount > 0 ? 'error' : 'success',
        message:
          duplicateCount > 0
            ? `${response.records.length} senha(s) gerada(s) e ${duplicateCount} medidor(es) já possuíam senha.`
            : `${response.records.length} senha(s) gerada(s) com sucesso para ${selectedManufacturer}.`,
      })
    } catch (error) {
      setPasswordFeedback({
        type: 'error',
        message:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível gerar as senhas.',
      })
    }
  }

  const handleImportPasswordSheet = async (file: File) => {
    const extension = file.name.split('.').pop()?.toLowerCase()
    if (extension !== 'xlsx' && extension !== 'xlsm' && extension !== 'zip') {
      setPasswordFeedback({
        type: 'error',
        message: 'Envie a planilha no formato .xlsx ou um zip com as planilhas.',
      })
      return
    }

    setImportingPasswordSheet(true)
    setPasswordFeedback(null)
    try {
      const fileBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => {
          const result = String(reader.result ?? '')
          const encoded = result.includes(',') ? result.split(',')[1] : result
          resolve(encoded ?? '')
        }
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(file)
      })
      const response = await api.importPasswordSheet({ fileName: file.name, fileBase64 })
      if (response.fileBase64) {
        const bytes = Uint8Array.from(atob(response.fileBase64), (char) => char.charCodeAt(0))
        const url = URL.createObjectURL(
          new Blob([bytes], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          }),
        )
        const link = document.createElement('a')
        link.href = url
        link.download = response.fileName
        link.click()
        URL.revokeObjectURL(url)
      }
      if (extension === 'zip') {
        const listed = await api.listPasswordRecords()
        setPasswordRecords(listed.records)
      } else if (response.records.length) {
        setPasswordRecords((current) => {
          const incoming = new Map(response.records.map((record) => [record.id, record]))
          const kept = current.filter((record) => !incoming.has(record.id))
          return [...response.records, ...kept]
        })
      }
      const existingNote = response.existingCount
        ? ` ${response.existingCount} já tinham senha e foram completados só no que faltava.`
        : ''
      const skippedNote = response.skipped?.length
        ? ` ${response.skipped.length} planilha(s) sem senha ou sem número de série ficaram de fora.`
        : ''
      setPasswordFeedback({
        type: 'success',
        message: `Planilha ${response.model} preenchida: ${response.generatedCount} medidor(es) com ${response.passwordSummary}.${existingNote}${skippedNote}`,
      })
    } catch (error) {
      setPasswordFeedback({
        type: 'error',
        message:
          error instanceof ApiError ? error.message : 'Não foi possível importar a planilha.',
      })
    } finally {
      setImportingPasswordSheet(false)
    }
  }

  const handleCopyAllPasswords = async () => {
    if (!generatedPasswords.length) {
      setPasswordFeedback({
        type: 'error',
        message: 'Gere as senhas antes de copiar.',
      })
      return
    }

    const content = generatedPasswords
      .filter((item) => item.status === 'generated')
      .map((item) => `${item.meter}\t${item.password}`)
      .join('\n')

    if (!content) {
      setPasswordFeedback({
        type: 'error',
        message: 'Nenhuma senha nova foi gerada para copiar.',
      })
      return
    }

    try {
      await navigator.clipboard.writeText(content)
      setPasswordFeedback({
        type: 'success',
        message: 'Lista copiada em duas colunas: medidor e senha.',
      })
    } catch {
      setPasswordFeedback({
        type: 'error',
        message: 'Não foi possível copiar automaticamente. Copie manualmente.',
      })
    }
  }

  const handleAddManufacturer = async () => {
    const manufacturerName = newManufacturer.trim()

    if (!manufacturerName) {
      setPasswordFeedback({
        type: 'error',
        message: 'Digite o nome do fabricante para cadastrar.',
      })
      return false
    }

    try {
      const { name } = await api.addManufacturer(manufacturerName)
      setManufacturers((prev) => [...prev, name])
      setSelectedManufacturer(name)
      setNewManufacturer('')
      setPasswordFeedback({
        type: 'success',
        message: `Fabricante ${name} cadastrado com sucesso.`,
      })
      return true
    } catch (error) {
      setPasswordFeedback({
        type: 'error',
        message:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível cadastrar o fabricante.',
      })
      return false
    }
  }

  const resetMaterialForm = () => {
    setMaterialForm({
      id: undefined,
      material: '',
      oldCode: '',
      newCode: '',
      description: '',
      manufacturer: '',
      prefix: '',
      equipmentType: '',
    })
  }

  const openEditMaterial = (row: MaterialRecord) => {
    setMaterialForm({
      id: row.id,
      material: row.material,
      oldCode: row.oldCode,
      newCode: row.newCode,
      description: row.description,
      manufacturer: row.manufacturer,
      prefix: row.prefix,
      equipmentType: row.equipmentType,
    })
    setMaterialFeedback(null)
    setSelectedCodeMaterialsAction('edit')
  }

  const handleSaveMaterial = async () => {
    if (
      !materialForm.material.trim() ||
      !materialForm.oldCode.trim() ||
      !materialForm.description.trim() ||
      !materialForm.equipmentType.trim()
    ) {
      setMaterialFeedback({
        type: 'error',
        message: 'Preencha todos os campos do material antes de salvar.',
      })
      return
    }

    if (!/^\d{8}$/.test(materialForm.material.trim())) {
      setMaterialFeedback({
        type: 'error',
        message: 'O código do material deve ter exatamente 8 números.',
      })
      return
    }

    const editingId = selectedCodeMaterialsAction === 'edit' ? materialForm.id : undefined
    const materialCode = materialForm.material.trim()
    const oldCode = materialForm.oldCode.trim()
    const description = materialForm.description.trim()
    const duplicate = materialRows.find((row) => {
      if (editingId != null && row.id === editingId) return false
      return (
        row.material.trim() === materialCode ||
        row.oldCode.trim() === oldCode ||
        row.description.trim().toLowerCase() === description.toLowerCase()
      )
    })
    if (duplicate) {
      let message = 'Já existe um material com esses dados.'
      if (duplicate.material.trim() === materialCode) {
        message = 'Já existe um material com esse código do material.'
      } else if (duplicate.oldCode.trim() === oldCode) {
        message = 'Já existe um material com esse código antigo.'
      } else {
        message = 'Já existe um material com essa descrição.'
      }
      setMaterialFeedback({ type: 'error', message })
      return
    }

    const payload = {
      material: materialCode,
      oldCode,
      newCode: materialForm.newCode.trim(),
      description,
      manufacturer: materialForm.manufacturer.trim(),
      prefix: materialForm.prefix.trim(),
      equipmentType: materialForm.equipmentType.trim(),
    }

    try {
      if (selectedCodeMaterialsAction === 'edit' && materialForm.id != null) {
        const { material } = await api.updateMaterial(materialForm.id, payload)
        setMaterialRows((prev) =>
          prev.map((row) => (row.id === material.id ? material : row)),
        )
        setMaterialFeedback({
          type: 'success',
          message: `Material ${material.material} atualizado com sucesso.`,
        })
      } else {
        const { material } = await api.createMaterial(payload)
        setMaterialRows((prev) => [material, ...prev])
        setMaterialFeedback({
          type: 'success',
          message: `Material ${material.material} cadastrado com sucesso.`,
        })
      }
      resetMaterialForm()
      setSelectedCodeMaterialsAction(null)
    } catch (error) {
      setMaterialFeedback({
        type: 'error',
        message:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível salvar o material.',
      })
    }
  }

  const handleCopyFixedRequestLink = async () => {
    try {
      await navigator.clipboard.writeText(fixedRequestLink)
      setPasswordFeedback({
        type: 'success',
        message: 'Link fixo copiado com sucesso.',
      })
    } catch {
      setPasswordFeedback({
        type: 'error',
        message: 'Não foi possível copiar o link automaticamente.',
      })
    }
  }

  const restrictedToComprasForm = isPureComprasPortal(currentUser)

  // Link fixo (#/compras/pedidos-homologacao) e perfil Compras puro abrem o formulário.
  if (restrictedToComprasForm || activeRoute === 'compras-homologacao' || showPurchaseRequestForm) {
    const leaveFixedRequestForm = () => {
      setShowPurchaseRequestForm(false)
      if (window.location.hash) {
        window.location.hash = ''
      }
    }

    return (
      <HomologationRequestPortal
        currentUser={currentUser}
        activeRoute={activeRoute}
        manufacturers={manufacturers}
        materialCatalog={homologationMaterialCatalog}
        restrictedAccess={restrictedToComprasForm}
        onBack={restrictedToComprasForm ? undefined : leaveFixedRequestForm}
        onHome={restrictedToComprasForm ? undefined : leaveFixedRequestForm}
        onCreateHomologationRequest={onCreateHomologationRequest}
        onLogout={onLogout}
      />
    )
  }

  if (selectedArea) {
    if (selectedArea.title === 'Agenda') {
      return (
        <main className="shell">
          <section className="home-card area-screen-card">
            <TopActionBar
              onBack={
                agendaView === 'overview' ? exitToHome : () => setAgendaView('overview')
              }
              onHome={exitToHome}
              onLogout={onLogout}
            />
            <p className="section-tag">Área</p>
            <h2>
              {agendaViewTitle(agendaView, {
                hasRegisteredVacation: Boolean(
                  currentUser.nextVacationStart && currentUser.nextVacationEnd,
                ),
              })}
            </h2>
            <AgendaPanel
              view={agendaView}
              onViewChange={setAgendaView}
              vacationStatus={currentUser.vacationStatus}
              nextVacationStart={currentUser.nextVacationStart}
              nextVacationEnd={currentUser.nextVacationEnd}
              onSaved={refreshCurrentUser}
            />
          </section>
        </main>
      )
    }

    if (selectedArea.title === 'Gestão Operacional') {
      const activeOrgArea =
        (selectedOrgAreaId
          ? orgAreas.find((area) => area.id === selectedOrgAreaId)
          : null) ?? orgArea
      const activeCell = selectedOrgCell
        ? getOrgCell(selectedOrgCell, cellsForSelectedArea)
        : null
      const cellSubcells = selectedOrgCell ? visibleSubcellsForCell(selectedOrgCell) : []
      const showAreaPicker = !selectedOrgAreaId
      const canGoToAreaList = isAdmin || orgAreas.length > 1

      const leaveSelectedArea = () => {
        setSelectedOrgCell(null)
        setSelectedOrgSubcell(null)
        setGestaoHomeTab('dash')
        if (canGoToAreaList) {
          setSelectedOrgAreaId(null)
          return
        }
        if (isGestorView) return
        exitToHome()
      }

      return (
        <main className="shell">
          <section className="home-card area-screen-card">
            <TopActionBar
              onBack={
                selectedOrgCell
                  ? () => {
                      setSelectedOrgCell(null)
                      setSelectedOrgSubcell(null)
                      setGestaoHomeTab('celulas')
                    }
                  : selectedOrgAreaId
                    ? leaveSelectedArea
                    : isGestorView
                      ? undefined
                      : exitToHome
              }
              onHome={exitToHome}
              onLogout={onLogout}
            />
            <p className="section-tag">{isGestorView ? 'Home · Gestor' : 'Área'}</p>
            <h2>{showAreaPicker ? 'Gestão Operacional' : activeOrgArea.label}</h2>
                <p>
                  {showAreaPicker
                    ? 'Cada gestão operacional tem um nome. Selecione uma ou crie uma nova (administrador).'
                    : 'Painel gerencial da área. Acompanhe células, subcélulas e processos sob sua responsabilidade.'}
                </p>

            {showAreaPicker ? (
              <>
                {isAdmin ? (
                  <CreateOrgAreaForm
                    candidateUsers={registeredUsers}
                    busy={orgCellsBusy}
                    error={orgCellsError}
                    onCreate={handleCreateOrgArea}
                  />
                ) : null}
                <h3 className="lab-other-heading">Gestões operacionais</h3>
                <div className="home-areas" aria-label="Gestões operacionais">
                  {orgAreas.map((area) => (
                    <button
                      key={area.id}
                      className={`area-card ${getAreaCardClassName('Gestão Operacional')}`}
                      type="button"
                      onClick={() => {
                        setSelectedOrgAreaId(area.id)
                        setOrgArea(area)
                        setSelectedOrgCell(null)
                        setSelectedOrgSubcell(null)
                        setGestaoHomeTab('dash')
                        setOrgCellsError(null)
                      }}
                    >
                      <span className="area-card-title">
                        <ItemIcon title="Gestão Operacional" />
                        <span>{area.label}</span>
                      </span>
                      <span
                        className={`gestao-cell-status-badge ${
                          area.status === 'ativa' ? 'is-ativa' : 'is-pendente'
                        }`}
                      >
                        {area.status === 'ativa' ? 'Ativa' : 'Pendente'}
                      </span>
                      {area.responsibleName && area.substituteName ? (
                        <span className="gestao-cell-card-owner">
                          Resp.: {area.responsibleName}
                          {` · Subst.: ${area.substituteName}`}
                        </span>
                      ) : (
                        <span className="gestao-cell-card-owner is-empty">
                          {leadershipPendingReason(
                            area.responsibleUserId,
                            area.substituteUserId,
                          )}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
                {!orgAreas.length ? (
                  <p className="generated-password-empty">
                    Nenhuma gestão operacional cadastrada.
                  </p>
                ) : null}
              </>
            ) : !selectedOrgCell ? (
              <>
                {canManageOrgCells ? (
                  <AreaLeadershipEditor
                    key={`${activeOrgArea.id}:${activeOrgArea.label}:${activeOrgArea.responsibleUserId ?? 'none'}:${activeOrgArea.substituteUserId ?? 'none'}`}
                    title="Dados da gestão operacional"
                    hint="Você pode editar o nome a qualquer momento. A área também precisa de 1 responsável e 1 substituto; sem qualquer um dos dois, fica pendente."
                    area={activeOrgArea}
                    candidateUsers={registeredUsers}
                    canManage={canManageOrgCells}
                    busy={orgCellsBusy}
                    onSave={handleUpdateOrgArea}
                  />
                ) : null}

                <div
                  className="panel-switch gestao-home-switch"
                  role="tablist"
                  aria-label={`Home ${activeOrgArea.label}`}
                >
                  <button
                    className={gestaoHomeTab === 'dash' ? 'active' : ''}
                    type="button"
                    role="tab"
                    aria-selected={gestaoHomeTab === 'dash'}
                    onClick={() => setGestaoHomeTab('dash')}
                  >
                    Dash
                  </button>
                  <button
                    className={gestaoHomeTab === 'celulas' ? 'active' : ''}
                    type="button"
                    role="tab"
                    aria-selected={gestaoHomeTab === 'celulas'}
                    onClick={() => setGestaoHomeTab('celulas')}
                  >
                    Células
                  </button>
                  <button
                    className={gestaoHomeTab === 'pessoas' ? 'active' : ''}
                    type="button"
                    role="tab"
                    aria-selected={gestaoHomeTab === 'pessoas'}
                    onClick={() => setGestaoHomeTab('pessoas')}
                  >
                    Pessoas
                  </button>
                </div>

                {gestaoHomeTab === 'dash' ? (
                  <GestaoDashboard
                    view="dash"
                    area={activeOrgArea}
                    cells={cellsForSelectedArea}
                    candidateUsers={registeredUsers}
                    canManage={canManageOrgCells}
                    busy={orgCellsBusy}
                    error={orgCellsError}
                    onCreateCell={handleCreateOrgCell}
                  />
                ) : gestaoHomeTab === 'pessoas' ? (
                  <GestaoPessoasPanel
                    area={activeOrgArea}
                    cells={cellsForSelectedArea}
                    candidateUsers={registeredUsers}
                  />
                ) : (
                  <>
                    <GestaoDashboard
                      view="celulas"
                      area={activeOrgArea}
                      cells={cellsForSelectedArea}
                      candidateUsers={registeredUsers}
                      canManage={canManageOrgCells}
                      busy={orgCellsBusy}
                      error={orgCellsError}
                      onCreateCell={handleCreateOrgCell}
                    />
                    <h3 className="lab-other-heading">Células</h3>
                    <div
                      className="home-areas"
                      aria-label={`Células da área ${activeOrgArea.label}`}
                    >
                      {visibleOrgCells.map((cell) => (
                        <button
                          key={cell.id}
                          className={`area-card ${getAreaCardClassName(cell.id)}`}
                          type="button"
                          onClick={() => {
                            setSelectedOrgCell(cell.id)
                            setSelectedOrgSubcell(null)
                          }}
                        >
                          <span className="area-card-title">
                            <ItemIcon title={cell.id} />
                            <span>{cell.label}</span>
                          </span>
                          <span
                            className={`gestao-cell-status-badge ${
                              cell.status === 'ativa' ? 'is-ativa' : 'is-pendente'
                            }`}
                          >
                            {cell.status === 'ativa' ? 'Ativa' : 'Pendente'}
                          </span>
                          {cell.responsibleName && cell.substituteName ? (
                            <span className="gestao-cell-card-owner">
                              Resp.: {cell.responsibleName}
                              {` · Subst.: ${cell.substituteName}`}
                            </span>
                          ) : (
                            <span className="gestao-cell-card-owner is-empty">
                              {leadershipPendingReason(
                                cell.responsibleUserId,
                                cell.substituteUserId,
                              )}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                    {!visibleOrgCells.length ? (
                      <p className="generated-password-empty">
                        Nenhuma célula disponível para o seu perfil.
                      </p>
                    ) : null}
                  </>
                )}
              </>
            ) : (
              <>
                <p className="consultar-summary">
                  Célula <strong>{activeCell?.label}</strong> · {activeCell?.ownerRoleLabel}
                </p>
                <p>{activeCell?.description}</p>
                {activeCell ? (
                  <CellResponsibleEditor
                    key={`${activeCell.id}:${activeCell.responsibleUserId ?? 'none'}:${activeCell.substituteUserId ?? 'none'}`}
                    cell={activeCell}
                    candidateUsers={registeredUsers}
                    canManage={canManageOrgCells}
                    busy={orgCellsBusy}
                    onAssign={(payload) =>
                      handleAssignOrgCellLeadership(activeCell.id, payload)
                    }
                    onDelete={
                      canManageOrgCells
                        ? () => handleDeleteOrgCell(activeCell.id)
                        : undefined
                    }
                  />
                ) : null}
                <h3 className="lab-other-heading">Subcélulas</h3>
                {activeCell?.status !== 'ativa' ? (
                  <div className="agenda-alert agenda-alert-blocked" role="alert">
                    <strong>Subcélulas bloqueadas.</strong>{' '}
                    {leadershipPendingReason(
                      activeCell?.responsibleUserId,
                      activeCell?.substituteUserId,
                    ) ?? 'Liderança incompleta'}
                    . Defina responsável e substituto para liberar o acesso.
                  </div>
                ) : null}
                {activeCell?.status === 'ativa' && cellSubcells.length ? (
                  <div
                    className="home-areas"
                    aria-label={`Subcélulas de ${activeCell?.label}`}
                  >
                    {cellSubcells.map((sub) => (
                      <button
                        key={sub.id}
                        className={`area-card ${getAreaCardClassName(sub.portalKey)}`}
                        type="button"
                        onClick={() => openOrgSubcell(selectedOrgCell, sub.portalKey)}
                      >
                        <span className="area-card-title">
                          <ItemIcon title={sub.portalKey} />
                          <span>{sub.label}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                ) : activeCell?.status === 'ativa' ? (
                  <p className="generated-password-empty">
                    Esta célula ainda não possui subcélulas cadastradas.
                  </p>
                ) : null}
              </>
            )}
          </section>
        </main>
      )
    }

    if (selectedArea.title === 'Usuários') {
      const statusLabel = (status: AppUser['approvalStatus']) => {
        if (status === 'approved') return 'Aprovado'
        if (status === 'rejected') return 'Reprovado'
        return 'Pendente'
      }

      const leaveUsersArea = () => {
        clearAreaSections()
        handleAreaBack()
      }

      const handleDeleteRegisteredUser = async (user: AppUser, reason: string) => {
        if (deletingUserId) return

        setDeletingUserId(user.id)
        try {
          const { user: rejectedUser } = await api.deleteUser(user.id, { reason })
          onDeleteUser(rejectedUser)
          setSelectedUserDetail((current) =>
            current?.id === user.id ? null : current,
          )
          setUserPendingDelete(null)
          setDeleteReason('')
          setUsersView('reprovados')
          setPasswordFeedback({
            type: 'success',
            message: 'Cadastro movido para Reprovados.',
          })
        } catch (error) {
          setPasswordFeedback({
            type: 'error',
            message:
              error instanceof ApiError
                ? error.message
                : 'Não foi possível excluir o cadastro.',
          })
        } finally {
          setDeletingUserId(null)
        }
      }

      const handlePermanentlyDeleteUser = async (user: AppUser) => {
        if (permanentlyDeletingUserId) return

        setPermanentlyDeletingUserId(user.id)
        try {
          await api.permanentlyDeleteUser(user.id)
          onPermanentlyDeleteUser(user.id)
          setUserPendingPermanentDelete(null)
          setPasswordFeedback({
            type: 'success',
            message: 'Cadastro apagado definitivamente.',
          })
        } catch (error) {
          setPasswordFeedback({
            type: 'error',
            message:
              error instanceof ApiError
                ? error.message
                : 'Não foi possível apagar o cadastro definitivamente.',
          })
        } finally {
          setPermanentlyDeletingUserId(null)
        }
      }

      return (
        <main className="shell">
          <section className="home-card area-screen-card">
            <TopActionBar
              onBack={leaveUsersArea}
              onHome={exitToHome}
              onLogout={onLogout}
            />
            <p className="section-tag">Usuários</p>
            <h2>Gestão de usuários</h2>
            <p>
              {telemedicaoBackoffice
                ? 'Aprove ou reprove os cadastros da Telemedição. Cadastros de outras áreas, como Medição, ficam com o administrador.'
                : `Consulte os usuários com acesso ao portal, os cadastros pendentes e o dashboard de distribuição. Clique em um usuário para ver os dados${canManageUsers ? ' e editar as informações' : ''}.`}
              {canAccessUsers && !canManageUsers && !telemedicaoBackoffice
                ? ' Neste perfil a senha não é exibida e a gestão de cadastros permanece com o administrador.'
                : ''}
            </p>

            {passwordFeedback ? (
              <LoginFeedback
                type={passwordFeedback.type}
                message={passwordFeedback.message}
                onClose={() => setPasswordFeedback(null)}
              />
            ) : null}

            {!canAccessUsers ? (
              <p className="generated-password-empty">
                Somente o perfil administrador pode gerenciar usuários.
              </p>
            ) : (
              <>
                <div className="panel-switch users-view-switch" role="tablist" aria-label="Usuários">
                  <button
                    className={usersView === 'usuarios' ? 'active' : ''}
                    type="button"
                    role="tab"
                    aria-selected={usersView === 'usuarios'}
                    onClick={() => setUsersView('usuarios')}
                  >
                    Usuários
                    <span className="users-view-count">{registeredUsers.length}</span>
                  </button>
                  <button
                    className={usersView === 'pendentes' ? 'active' : ''}
                    type="button"
                    role="tab"
                    aria-selected={usersView === 'pendentes'}
                    onClick={() => setUsersView('pendentes')}
                  >
                    Cadastros pendentes
                    <span className="users-view-count">{pendingApprovalUsers.length}</span>
                  </button>
                  <button
                    className={usersView === 'reprovados' ? 'active' : ''}
                    type="button"
                    role="tab"
                    aria-selected={usersView === 'reprovados'}
                    onClick={() => setUsersView('reprovados')}
                  >
                    Reprovados
                    <span className="users-view-count">{rejectedUsers.length}</span>
                  </button>
                  <button
                    className={usersView === 'dashboard' ? 'active' : ''}
                    type="button"
                    role="tab"
                    aria-selected={usersView === 'dashboard'}
                    onClick={() => setUsersView('dashboard')}
                  >
                    Dashboard
                  </button>
                </div>

                {usersView === 'pendentes' ? (
                  <div className="approval-list" aria-label="Solicitações pendentes para aprovação">
                    {pendingApprovalUsers.length ? (
                      pendingApprovalUsers.map((user) => (
                        <PendingApprovalItem
                          key={user.id}
                          user={user}
                          approvedUsers={registeredUsers}
                          orgCells={orgCells}
                          terceiraOptions={terceiraOptions}
                          csdScopeOptions={csdScopeOptions}
                          showPassword={canViewUserPasswords}
                          allowManage={canManageUsers || telemedicaoBackoffice}
                          allowEdit={canManageUsers}
                          onApprove={onApproveUser}
                          onReject={async (userId, reason) => {
                            const result = await onRejectUser(userId, reason)
                            setSelectedUserDetail((current) =>
                              current?.id === userId ? null : current,
                            )
                            return result
                          }}
                          onEdit={(user) => {
                            setUserDetailStartEditing(true)
                            setSelectedUserDetail(user)
                          }}
                          onFeedback={setPasswordFeedback}
                          userProfilePhotos={userProfilePhotos}
                        />
                      ))
                    ) : (
                      <p className="generated-password-empty">
                        Nenhuma solicitação pendente no momento.
                      </p>
                    )}
                  </div>
                ) : usersView === 'reprovados' ? (
                  <div className="approval-list" aria-label="Cadastros reprovados">
                    {rejectedUsers.length ? (
                      rejectedUsers.map((user) => (
                        <RejectedUserItem
                          key={user.id}
                          user={user}
                          showPassword={canViewUserPasswords}
                          userProfilePhotos={userProfilePhotos}
                          allowManage={canManageUsers}
                          deleting={permanentlyDeletingUserId === user.id}
                          onPermanentDelete={setUserPendingPermanentDelete}
                        />
                      ))
                    ) : (
                      <p className="generated-password-empty">
                        Nenhum cadastro reprovado registrado.
                      </p>
                    )}
                  </div>
                ) : usersView === 'dashboard' ? (
                  <ErrorBoundary fallbackTitle="Não foi possível carregar o dashboard de usuários">
                    <UsersDashboard
                      users={directoryUsers.filter((user) => user.role !== 'admin')}
                      pendingCount={pendingApprovalUsers.length}
                      approvedCount={registeredUsers.length}
                    />
                  </ErrorBoundary>
                ) : (
                  <>
                    <div className="consultar-toolbar">
                      <label className="consultar-search">
                        <span className="sr-only">Pesquisar usuários</span>
                        <span className="consultar-search-icon" aria-hidden="true">
                          <svg viewBox="0 0 24 24">
                            <circle
                              cx="11"
                              cy="11"
                              r="7"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                            />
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
                          value={userSearchFilter}
                          onChange={(event) => setUserSearchFilter(event.target.value)}
                          placeholder="Pesquisar por nome ou matrícula"
                          autoComplete="off"
                          spellCheck={false}
                        />
                      </label>
                    </div>
                    <p className="consultar-summary">
                      {filteredRegisteredUsers.length} usuário(s) com acesso aprovado
                      {userSearchFilter.trim() ? ` (de ${registeredUsers.length})` : ''}
                    </p>
                    <div className="entrada-table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Foto</th>
                            <th>Nome</th>
                            <th>Matrícula</th>
                            {canViewUserPasswords ? <th>Senha</th> : null}
                            <th>E-mail</th>
                            <th>Cargo</th>
                            <th>Perfil</th>
                            <th>Status</th>
                            <th>Aprovado por</th>
                            <th>Solicitado em</th>
                            {canManageUsers ? <th>Ações</th> : null}
                          </tr>
                        </thead>
                        <tbody>
                          {filteredRegisteredUsers.map((user) => (
                            <tr
                              key={user.id}
                              className="users-table-row"
                              tabIndex={0}
                              role="button"
                              aria-label={`Ver detalhes de ${user.name}`}
                              onClick={() => {
                                setUserDetailStartEditing(false)
                                setSelectedUserDetail(user)
                              }}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault()
                                  setUserDetailStartEditing(false)
                                  setSelectedUserDetail(user)
                                }
                              }}
                            >
                              <td className="users-table-photo-cell">
                                <UserProfilePhoto
                                  name={user.name}
                                  photoSrc={userProfilePhotos[user.id] ?? user.profilePhoto}
                                  hasProfilePhoto={
                                    user.hasProfilePhoto ?? Boolean(user.profilePhoto)
                                  }
                                  className="users-table-photo"
                                />
                              </td>
                              <td className="users-table-cell-compact">{user.name}</td>
                              <td className="users-table-cell-nowrap">{user.registration}</td>
                              {canViewUserPasswords ? (
                                <td className="user-password-value users-table-cell-nowrap">
                                  {user.password?.trim() ? user.password : '—'}
                                </td>
                              ) : null}
                              <td className="users-table-cell-compact">{user.email}</td>
                              <td className="users-table-cell-nowrap">{user.jobTitle || '—'}</td>
                              <td className="users-table-cell-nowrap">
                                <button
                                  type="button"
                                  className="users-table-profile-button"
                                  aria-label={`Ver perfil de ${user.name}`}
                                  title="Ver perfil"
                                  onClick={(event) => {
                                    event.stopPropagation()
                                    setUserDetailStartEditing(false)
                                    setSelectedUserDetail(user)
                                  }}
                                >
                                  <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path
                                      d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="2"
                                      strokeLinecap="round"
                                    />
                                    <circle
                                      cx="9"
                                      cy="7"
                                      r="3"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="2"
                                    />
                                    <path
                                      d="M22 21v-2a4 4 0 00-3-3.87M16 3.13a3 3 0 010 5.74"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="2"
                                      strokeLinecap="round"
                                    />
                                  </svg>
                                </button>
                              </td>
                              <td className="users-table-cell-nowrap">
                                {statusLabel(user.approvalStatus)}
                              </td>
                              <td className="users-table-cell-compact">
                                {user.approvedByName || user.approvedByRegistration
                                  ? `${user.approvedByName || '—'}${
                                      user.approvedByRegistration
                                        ? ` (${user.approvedByRegistration})`
                                        : ''
                                    }`
                                  : '—'}
                              </td>
                              <td className="users-table-cell-nowrap">
                                {new Date(user.requestedAt).toLocaleString('pt-BR')}
                              </td>
                              {canManageUsers ? (
                              <td className="users-table-actions">
                                <button
                                  type="button"
                                  className="users-table-delete-button"
                                  disabled={deletingUserId === user.id}
                                  aria-label={
                                    deletingUserId === user.id
                                      ? `Excluindo cadastro de ${user.name}`
                                      : `Excluir cadastro de ${user.name}`
                                  }
                                  title={
                                    deletingUserId === user.id
                                      ? 'Excluindo…'
                                      : 'Excluir cadastro'
                                  }
                                  onClick={(event) => {
                                    event.stopPropagation()
                                    if (deletingUserId) return
                                    setDeleteReason('')
                                    setUserPendingDelete(user)
                                  }}
                                >
                                  <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path
                                      d="M4 7h16M9 7V4h6v3m-8 0l1 13h8l1-13"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="2"
                                      strokeLinecap="round"
                                    />
                                  </svg>
                                </button>
                              </td>
                              ) : null}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {!filteredRegisteredUsers.length ? (
                      <p className="generated-password-empty">
                        {registeredUsers.length
                          ? 'Nenhum usuário encontrado na pesquisa.'
                          : 'Nenhum usuário aprovado no momento.'}
                      </p>
                    ) : null}
                  </>
                )}
              </>
            )}

            {userPendingDelete && canManageUsers
              ? createPortal(
                  <div
                    className="ensaios-block-modal-overlay"
                    role="presentation"
                    onClick={() => {
                      if (deletingUserId) return
                      setUserPendingDelete(null)
                      setDeleteReason('')
                    }}
                  >
                    <div
                      className="ensaios-block-modal"
                      role="dialog"
                      aria-modal="true"
                      aria-labelledby="delete-user-title"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <h3 id="delete-user-title">Excluir cadastro</h3>
                      <p className="ensaios-unblock-message">
                        Excluir o cadastro de{' '}
                        <strong>{userPendingDelete.name}</strong> (
                        {userPendingDelete.registration})? O usuário perderá acesso ao
                        portal e o cadastro será movido para <strong>Reprovados</strong>.
                      </p>
                      <label className="approval-reject-form">
                        Motivo da exclusão
                        <textarea
                          rows={4}
                          value={deleteReason}
                          onChange={(event) => setDeleteReason(event.target.value)}
                          placeholder="Descreva o motivo da exclusão..."
                          maxLength={2000}
                          disabled={Boolean(deletingUserId)}
                        />
                      </label>
                      <div className="ensaios-block-modal-actions">
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={Boolean(deletingUserId)}
                          onClick={() => {
                            setUserPendingDelete(null)
                            setDeleteReason('')
                          }}
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          className="danger-button"
                          disabled={
                            Boolean(deletingUserId) || deleteReason.trim().length < 5
                          }
                          onClick={() =>
                            void handleDeleteRegisteredUser(
                              userPendingDelete,
                              deleteReason.trim(),
                            )
                          }
                        >
                          {deletingUserId === userPendingDelete.id
                            ? 'Excluindo...'
                            : 'Excluir'}
                        </button>
                      </div>
                    </div>
                  </div>,
                  document.body,
                )
              : null}

            {userPendingPermanentDelete && canManageUsers
              ? createPortal(
                  <div
                    className="ensaios-block-modal-overlay"
                    role="presentation"
                    onClick={() => {
                      if (permanentlyDeletingUserId) return
                      setUserPendingPermanentDelete(null)
                    }}
                  >
                    <div
                      className="ensaios-block-modal"
                      role="dialog"
                      aria-modal="true"
                      aria-labelledby="permanent-delete-user-title"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <h3 id="permanent-delete-user-title">Apagar definitivamente</h3>
                      <p className="ensaios-unblock-message">
                        Apagar definitivamente o cadastro de{' '}
                        <strong>{userPendingPermanentDelete.name}</strong> (
                        {userPendingPermanentDelete.registration})? Esta ação não pode ser
                        desfeita: o cadastro será removido por completo, e não apenas
                        movido para Reprovados.
                      </p>
                      <div className="ensaios-block-modal-actions">
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={Boolean(permanentlyDeletingUserId)}
                          onClick={() => setUserPendingPermanentDelete(null)}
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          className="danger-button"
                          disabled={Boolean(permanentlyDeletingUserId)}
                          onClick={() =>
                            void handlePermanentlyDeleteUser(userPendingPermanentDelete)
                          }
                        >
                          {permanentlyDeletingUserId === userPendingPermanentDelete.id
                            ? 'Apagando...'
                            : 'Apagar definitivamente'}
                        </button>
                      </div>
                    </div>
                  </div>,
                  document.body,
                )
              : null}

            {selectedUserDetail
              ? createPortal(
                  <ErrorBoundary fallbackTitle="Não foi possível abrir o cadastro deste usuário">
                    <UserDetailModal
                      user={selectedUserDetail}
                      profilePhotoSrc={userProfilePhotos[selectedUserDetail.id]}
                      approvedUsers={registeredUsers}
                      orgCells={orgCells}
                      terceiraOptions={terceiraOptions}
                      showPassword={canViewUserPasswords}
                      allowProfilePhotoEdit={canManageUsers}
                      allowEdit={canManageUsers}
                      startInEditMode={userDetailStartEditing && canManageUsers}
                      onClose={() => {
                        setSelectedUserDetail(null)
                        setUserDetailStartEditing(false)
                      }}
                      onSaved={(user) => {
                        onUpdateUser(user)
                        setSelectedUserDetail(user)
                        setUserDetailStartEditing(false)
                      }}
                      onDeleted={(rejectedUser) => {
                        onDeleteUser(rejectedUser)
                        setSelectedUserDetail(null)
                        setUserDetailStartEditing(false)
                        setUsersView('reprovados')
                      }}
                      onFeedback={setPasswordFeedback}
                    />
                  </ErrorBoundary>,
                  document.body,
                )
              : null}
          </section>
        </main>
      )
    }

    if (selectedArea.title === 'Cadastros') {
      return (
        <main className="shell">
          <section className="home-card area-screen-card">
            <TopActionBar
              onBack={handleAreaBack}
              onHome={exitToHome}
              onLogout={onLogout}
            />
            <p className="section-tag">Cadastros</p>
            <h2>Perfis e listas suspensas</h2>
            <CadastrosPanel isAdmin={isAdmin} />
          </section>
        </main>
      )
    }

    if (selectedArea.title === 'Medição' && selectedMeasurementSection) {
      if (
        selectedMeasurementSection === 'Faturamento de clientes cativos' &&
        selectedFaturamentoCativosAction === 'prefaturamento'
      ) {
        return (
          <main className="shell">
            <section className="home-card area-screen-card">
              <TopActionBar
                onBack={() => setSelectedFaturamentoCativosAction(null)}
                onHome={() => {
                  setSelectedFaturamentoCativosAction(null)
                  setSelectedMeasurementSection(null)
                  setSelectedArea(null)
                }}
                onLogout={onLogout}
              />
              <p className="section-tag">Faturamento de clientes cativos</p>
              <h2>Pré-faturamento</h2>
              <PreFaturamentoPanel />
            </section>
          </main>
        )
      }

      if (
        selectedMeasurementSection === 'Faturamento de clientes livres' &&
        selectedFaturamentoLivresAction === 'consolidacao'
      ) {
        const consolidacaoStepLabel =
          CONSOLIDACAO_CARGA_TRAIL_STEPS.find(
            (step) => step.key === selectedConsolidacaoCargaStep,
          )?.label ?? selectedConsolidacaoCargaStep

        return (
          <main className="shell">
            <section className="home-card area-screen-card">
              <TopActionBar
                onBack={() => {
                  setSelectedConsolidacaoCargaStep(
                    CONSOLIDACAO_CARGA_TRAIL_STEPS[0]?.key ?? 'Informações iniciais',
                  )
                  setSelectedFaturamentoLivresAction(null)
                }}
                onHome={() => {
                  setSelectedConsolidacaoCargaStep(
                    CONSOLIDACAO_CARGA_TRAIL_STEPS[0]?.key ?? 'Informações iniciais',
                  )
                  setSelectedFaturamentoLivresAction(null)
                  setSelectedMeasurementSection(null)
                  setSelectedArea(null)
                }}
                onLogout={onLogout}
              />
              <p className="section-tag">Faturamento de clientes livres</p>
              <h2>Consolidação da Carga</h2>
              <LabMeasurementTrail
                activeStep={selectedConsolidacaoCargaStep}
                onSelect={setSelectedConsolidacaoCargaStep}
                renderIcon={(title) => <ItemIcon title={title} />}
                steps={CONSOLIDACAO_CARGA_TRAIL_STEPS}
                ariaLabel="Trilha de Consolidação da Carga"
              />
              {selectedConsolidacaoCargaStep === 'Informações iniciais' ? (
                <ConsolidacaoCargaPanel />
              ) : (
                <div className="consolidacao-carga-step-placeholder">
                  <p>
                    A etapa <strong>{consolidacaoStepLabel}</strong> será
                    disponibilizada em breve.
                  </p>
                </div>
              )}
            </section>
          </main>
        )
      }

      if (selectedMeasurementSection === 'Geração de senha' && selectedPasswordAction) {
        if (selectedPasswordAction === 'fabricante') {
          return (
            <main className="shell">
              <section className="home-card area-screen-card">
                <TopActionBar
                  onBack={() => setSelectedPasswordAction('gerar')}
                  onHome={() => {
                    setSelectedPasswordAction(null)
                    setSelectedMeasurementSection(null)
                    setSelectedArea(null)
                  }}
                  onLogout={onLogout}
                />
                <p className="section-tag">Geração de Senha</p>
                <h2>Cadastrar fabricante</h2>
                <p>
                  Informe o nome do fabricante para adicionar na lista de geração
                  de senhas.
                </p>

                {passwordFeedback ? (
                  <LoginFeedback
                    type={passwordFeedback.type}
                    message={passwordFeedback.message}
                    onClose={() => setPasswordFeedback(null)}
                  />
                ) : null}

                <div className="manufacturer-page-form">
                  <label>
                    Nome do fabricante
                    <input
                      type="text"
                      placeholder="Digite o nome do fabricante"
                      value={newManufacturer}
                      onChange={(event) => setNewManufacturer(event.target.value)}
                    />
                  </label>

                  <button
                    className="primary-button"
                    type="button"
                    onClick={() => {
                      void handleAddManufacturer().then((added) => {
                        if (added) {
                          setSelectedPasswordAction('gerar')
                        }
                      })
                    }}
                  >
                    Salvar fabricante
                  </button>
                </div>
              </section>
            </main>
          )
        }

        if (selectedPasswordAction === 'gerar') {
          return (
            <main className="shell">
              <section className="home-card area-screen-card">
                <TopActionBar
                  onBack={() => setSelectedPasswordAction(null)}
                  onHome={() => {
                    setSelectedPasswordAction(null)
                    setSelectedMeasurementSection(null)
                    setSelectedArea(null)
                  }}
                  onLogout={onLogout}
                />
                <p className="section-tag">Geração de Senha</p>
                <h2>Gerar senha</h2>
                <p>
                  Cole vários números de medidor para gerar senhas em lote e copiar
                  toda a lista em duas colunas (medidor e senha).
                </p>
                {passwordFeedback ? (
                  <LoginFeedback
                    type={passwordFeedback.type}
                    message={passwordFeedback.message}
                    onClose={() => setPasswordFeedback(null)}
                  />
                ) : null}
                <div className="password-config-row">
                  <label>
                    Dígitos da senha
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={passwordDigitsInput}
                      onChange={(event) => setPasswordDigitsInput(event.target.value)}
                    />
                  </label>
                  <label>
                    Tipo da senha
                    <select
                      value={passwordType}
                      onChange={(event) =>
                        setPasswordType(
                          event.target.value as PasswordTypeSelection,
                        )
                      }
                    >
                      <option value="" disabled>
                        Selecione
                      </option>
                      <option value="alphanumeric">Alphanumérico</option>
                      <option value="letters">Só letras</option>
                      <option value="numbers">Só números</option>
                    </select>
                  </label>
                  <label>
                    Fabricante
                    <div className="manufacturer-select-row">
                      <select
                        value={selectedManufacturer}
                        onChange={(event) => setSelectedManufacturer(event.target.value)}
                      >
                        <option value="" disabled>
                          Selecione
                        </option>
                        {manufacturers.map((manufacturer) => (
                          <option key={manufacturer} value={manufacturer}>
                            {manufacturer}
                          </option>
                        ))}
                      </select>
                      <button
                        className="secondary-button manufacturer-add-button"
                        type="button"
                        onClick={() => setSelectedPasswordAction('fabricante')}
                        aria-label="Cadastrar novo fabricante"
                        title="Cadastrar novo fabricante"
                      >
                        +
                      </button>
                    </div>
                  </label>
                  <label>
                    Codigo de material
                    <input
                      type="text"
                      list="gerar-senha-material-codes"
                      value={selectedMaterialType}
                      onChange={(event) => setSelectedMaterialType(event.target.value)}
                      placeholder="Digite ou selecione o código"
                      autoComplete="off"
                    />
                    <datalist id="gerar-senha-material-codes">
                      {materialTypeOptions.map((material) => (
                        <option key={material} value={material} />
                      ))}
                    </datalist>
                  </label>
                  <label>
                    Numero de pedido
                    <input
                      type="text"
                      placeholder="Digite o numero do pedido"
                      value={orderNumber}
                      onChange={(event) => setOrderNumber(event.target.value)}
                    />
                  </label>
                </div>
                <div className="password-generator-grid">
                  <label>
                    Números dos medidores
                    <textarea
                      rows={7}
                      placeholder="Cole um número por linha ou separe por vírgula"
                      value={meterNumbersInput}
                      onChange={(event) => setMeterNumbersInput(event.target.value)}
                    />
                  </label>

                  <div>
                    <p className="generated-password-title">Senhas geradas</p>
                    <div className="generated-password-list" aria-label="Resultado das senhas geradas">
                      {generatedPasswords.length ? (
                        generatedPasswords.map((item) => (
                          <div
                            key={`${item.meter}-${item.password}`}
                            className={`generated-password-row ${item.status}`}
                          >
                            <span>{item.meter}</span>
                            <span>{item.password}</span>
                            <span>Data carimbo: {new Date(item.createdAt).toLocaleString('pt-BR')}</span>
                          </div>
                        ))
                      ) : (
                        <p className="generated-password-empty">
                          As senhas serão exibidas aqui após a geração.
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                <div className="area-actions">
                  <button className="primary-button" type="button" onClick={handleGeneratePassword}>
                    Gerar senhas
                  </button>
                  <button className="secondary-button" type="button" onClick={handleCopyAllPasswords}>
                    Copiar
                  </button>
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={importingPasswordSheet}
                    onClick={() => passwordSheetInputRef.current?.click()}
                  >
                    {importingPasswordSheet ? 'Importando...' : 'Importar planilha'}
                  </button>
                  <input
                    ref={passwordSheetInputRef}
                    type="file"
                    accept=".xlsx,.xlsm,.zip,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/zip"
                    hidden
                    onChange={(event) => {
                      const file = event.target.files?.[0]
                      event.target.value = ''
                      if (file) void handleImportPasswordSheet(file)
                    }}
                  />
                </div>
                <p>
                  ZEUS THS volta com senha de 32 dígitos. ZEUS volta com senha AK e EK de 16
                  e senha LLS de 8. Cronos NG+ e ARES voltam com a senha da planilha. NSX ABNT
                  guarda a senha de 10, a senha de produção e a senha AK e EK. Pantheon e DR NG
                  guardam as senhas coletivas de cada série. Um zip com várias planilhas cadastra
                  só o que já está preenchido. Quando o modelo tem senha mestra, ela fica salva
                  junto e o campo amarelo de senha única permanece vazio. No ZEUS, se o medidor
                  já estiver no banco, a senha salva é mantida e só entram senha EK, senha LLS e
                  senha mestra.
                </p>
              </section>
            </main>
          )
        }

        if (selectedPasswordAction === 'passivo' && isAdmin) {
          return (
            <main className="shell">
              <section className="home-card area-screen-card">
                <TopActionBar
                  onBack={() => setSelectedPasswordAction(null)}
                  onHome={() => {
                    setSelectedPasswordAction(null)
                    setSelectedMeasurementSection(null)
                    setSelectedArea(null)
                  }}
                  onLogout={onLogout}
                />
                <p className="section-tag">Geração de Senha</p>
                <h2>Adicionar passivo</h2>
                <PassivoPanel
                  manufacturers={manufacturers}
                  materialTypeOptions={materialTypeOptions}
                  onAddManufacturer={() => setSelectedPasswordAction('fabricante')}
                  onCreated={(records) => {
                    setPasswordRecords((current) => [...records, ...current])
                  }}
                />
              </section>
            </main>
          )
        }

        if (selectedPasswordAction === 'consultar') {
          return (
            <main className="shell">
              <section className="home-card area-screen-card">
                <TopActionBar
                  onBack={() => {
                    if (isLeiturasFaturamentoProfile) {
                      setSelectedPasswordAction(null)
                      setSelectedMeasurementSection(null)
                      setSelectedArea(null)
                      return
                    }
                    setSelectedPasswordAction(null)
                  }}
                  onHome={() => {
                    setSelectedPasswordAction(null)
                    setSelectedMeasurementSection(null)
                    setSelectedArea(null)
                  }}
                  onLogout={onLogout}
                />
                <p className="section-tag">
                  {isLeiturasFaturamentoProfile ? 'Senhas' : 'Geração de Senha'}
                </p>
                <h2>Consultar senhas</h2>
                <p>
                  {isLeiturasFaturamentoProfile
                    ? 'Digite o número do medidor para ver a senha e copiar.'
                    : 'Pesquise as senhas salvas no banco local por medidor, fabricante e codigo de material.'}
                </p>

                {isLeiturasFaturamentoProfile ? (
                  <div className="consult-leituras-notice" role="note">
                    <p>
                      O passivo de senhas ainda está sendo adicionado à base do
                      aplicativo, então nem todas as senhas estarão disponíveis.
                      Caso não localize a senha aqui, procure um ponto focal da
                      Medição.
                    </p>
                  </div>
                ) : null}

                {isLeiturasFaturamentoProfile ? null : (
                  <>
                    <div className="consult-filters-grid">
                      <label>
                        Fabricante
                        <select
                          value={filterManufacturer}
                          onChange={(event) => setFilterManufacturer(event.target.value)}
                        >
                          <option value="Todos">Todos</option>
                          {manufacturers.map((manufacturer) => (
                            <option key={manufacturer} value={manufacturer}>
                              {manufacturer}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label>
                        Codigo de material
                        <select
                          value={filterMaterialType}
                          onChange={(event) => setFilterMaterialType(event.target.value)}
                        >
                          <option value="Todos">Todos</option>
                          {materialTypeOptions.map((material) => (
                            <option key={material} value={material}>
                              {material}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label>
                        Data inicial
                        <input
                          type="date"
                          value={filterStartDate}
                          onChange={(event) => setFilterStartDate(event.target.value)}
                        />
                      </label>

                      <label>
                        Data final
                        <input
                          type="date"
                          value={filterEndDate}
                          onChange={(event) => setFilterEndDate(event.target.value)}
                        />
                      </label>
                    </div>

                    <div className="area-actions">
                      <button
                        className="secondary-button"
                        type="button"
                        onClick={handleCopyFilteredPasswords}
                      >
                        Copiar pesquisa
                      </button>
                    </div>
                  </>
                )}

                <label className="consult-meter-field">
                  {isLeiturasFaturamentoProfile ? 'Medidor' : 'Medidores'}
                  {isLeiturasFaturamentoProfile ? (
                    <input
                      type="text"
                      placeholder="Digite o número do medidor"
                      value={filterMetersInput}
                      onChange={(event) => setFilterMetersInput(event.target.value)}
                      autoComplete="off"
                    />
                  ) : (
                    <textarea
                      rows={4}
                      placeholder="Digite um ou mais medidores, um por linha ou separados por vírgula"
                      value={filterMetersInput}
                      onChange={(event) => setFilterMetersInput(event.target.value)}
                    />
                  )}
                </label>

                <div className="consult-results" aria-label="Resultados da consulta de senhas">
                  {filteredPasswordRecords.length ? (
                    filteredPasswordRecords.map((record) =>
                      isLeiturasFaturamentoProfile ? (
                        <article key={record.id} className="consult-item consult-item-simple">
                          <div className="consult-item-header">
                            <strong>{record.meter}</strong>
                          </div>
                          <div className="consult-simple-password-row">
                            <span className="consult-simple-password">{record.password}</span>
                            <button
                              className="secondary-button"
                              type="button"
                              onClick={() =>
                                void handleCopySinglePassword(
                                  record.meter,
                                  record.password,
                                  record.masterPassword,
                                  record.passwordAk,
                                  record.passwordEk,
                                  record.passwordLls,
                                  record.passwordComplement,
                                  record.passwordHex,
                                  record.passwordExtras,
                                )
                              }
                            >
                              Copiar
                            </button>
                          </div>
                          {record.passwordAk ? <span>Senha AK: {record.passwordAk}</span> : null}
                          {record.passwordEk ? <span>Senha EK: {record.passwordEk}</span> : null}
                          {record.passwordLls ? <span>Senha LLS: {record.passwordLls}</span> : null}
                          {record.passwordComplement ? (
                            <span>Senha de Produção: {record.passwordComplement}</span>
                          ) : null}
                          {record.passwordHex ? (
                            <span>Senha AK e EK: {record.passwordHex}</span>
                          ) : null}
                          {record.masterPassword ? (
                            <span>Senha mestra: {record.masterPassword}</span>
                          ) : null}
                          {visiblePasswordExtras(record).map((item) => (
                            <span key={item.label}>
                              {item.label}: {item.value}
                            </span>
                          ))}
                        </article>
                      ) : (
                        <article key={record.id} className="consult-item">
                          <div className="consult-item-header">
                            <strong>{record.meter}</strong>
                            {record.isPassive || record.source === 'passivo' ? (
                              <span className="consult-passivo-badge">Passivo</span>
                            ) : null}
                          </div>
                          {record.passwordAk && record.password !== record.passwordAk ? (
                            <span>{primaryPasswordLabel(record)}: {record.password}</span>
                          ) : null}
                          {record.passwordAk ? (
                            <span>Senha AK: {record.passwordAk}</span>
                          ) : (
                            <span>{primaryPasswordLabel(record)}: {record.password}</span>
                          )}
                          {record.passwordEk ? <span>Senha EK: {record.passwordEk}</span> : null}
                          {record.passwordLls ? <span>Senha LLS: {record.passwordLls}</span> : null}
                          {record.passwordComplement ? (
                            <span>Senha de Produção: {record.passwordComplement}</span>
                          ) : null}
                          {record.passwordHex ? (
                            <span>Senha AK e EK: {record.passwordHex}</span>
                          ) : null}
                          {record.masterPassword ? (
                            <span>Senha mestra: {record.masterPassword}</span>
                          ) : null}
                          {visiblePasswordExtras(record).map((item) => (
                            <span key={item.label}>
                              {item.label}: {item.value}
                            </span>
                          ))}
                          <span>Fabricante: {record.manufacturer}</span>
                          <span>Codigo de material: {record.materialType}</span>
                          <span>Numero de pedido: {record.orderNumber || '-'}</span>
                          <span>
                            Origem:{' '}
                            {record.isPassive || record.source === 'passivo'
                              ? 'Passivo'
                              : 'Gerada'}
                          </span>
                          <span>
                            Data carimbo:{' '}
                            {new Date(record.createdAt).toLocaleString('pt-BR')}
                          </span>
                        </article>
                      ),
                    )
                  ) : (
                    <p className="generated-password-empty">
                      {filterMetersInput.trim()
                        ? 'Nenhuma senha encontrada para este medidor.'
                        : isLeiturasFaturamentoProfile
                          ? 'Digite o número do medidor para consultar a senha.'
                          : 'Digite um ou mais medidores para consultar as senhas.'}
                    </p>
                  )}
                </div>

                {isLeiturasFaturamentoProfile && filteredPasswordRecords.length > 1 ? (
                  <div className="area-actions">
                    <button
                      className="secondary-button"
                      type="button"
                      onClick={() => void handleCopyFilteredPasswords()}
                    >
                      Copiar todas
                    </button>
                  </div>
                ) : null}

                {passwordFeedback ? (
                  <LoginFeedback
                    type={passwordFeedback.type}
                    message={passwordFeedback.message}
                    onClose={() => setPasswordFeedback(null)}
                  />
                ) : null}
              </section>
            </main>
          )
        }

        if (selectedPasswordAction === 'excluir' && isAdmin) {
          const deleting = Boolean(deletingPasswordIds)
          return (
            <main className="shell">
              <section className="home-card area-screen-card">
                <TopActionBar
                  onBack={() => setSelectedPasswordAction(null)}
                  onHome={() => {
                    setSelectedPasswordAction(null)
                    setSelectedMeasurementSection(null)
                    setSelectedArea(null)
                  }}
                  onLogout={onLogout}
                />
                <p className="section-tag">Geração de Senha</p>
                <h2>Excluir senha</h2>
                <p>
                  Pesquise as senhas salvas no banco local por medidor, fabricante e codigo de material.
                </p>

                <div className="consult-filters-grid">
                  <label>
                    Fabricante
                    <select
                      value={filterManufacturer}
                      onChange={(event) => setFilterManufacturer(event.target.value)}
                    >
                      <option value="Todos">Todos</option>
                      {manufacturers.map((manufacturer) => (
                        <option key={manufacturer} value={manufacturer}>
                          {manufacturer}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Codigo de material
                    <select
                      value={filterMaterialType}
                      onChange={(event) => setFilterMaterialType(event.target.value)}
                    >
                      <option value="Todos">Todos</option>
                      {materialTypeOptions.map((material) => (
                        <option key={material} value={material}>
                          {material}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Data inicial
                    <input
                      type="date"
                      value={filterStartDate}
                      onChange={(event) => setFilterStartDate(event.target.value)}
                    />
                  </label>

                  <label>
                    Data final
                    <input
                      type="date"
                      value={filterEndDate}
                      onChange={(event) => setFilterEndDate(event.target.value)}
                    />
                  </label>
                </div>

                <div className="area-actions">
                  <button
                    className="danger-button"
                    type="button"
                    disabled={deleting || filteredPasswordRecords.length === 0}
                    onClick={() => void handleDeletePasswordRecords(filteredPasswordRecords)}
                  >
                    {deleting ? 'Excluindo...' : 'Excluir pesquisa'}
                  </button>
                </div>

                <label className="consult-meter-field">
                  Medidores
                  <textarea
                    rows={4}
                    placeholder="Digite um ou mais medidores, um por linha ou separados por vírgula"
                    value={filterMetersInput}
                    onChange={(event) => setFilterMetersInput(event.target.value)}
                  />
                </label>

                <div className="consult-results" aria-label="Senhas para excluir">
                  {filteredPasswordRecords.length ? (
                    filteredPasswordRecords.map((record) => (
                      <article key={record.id} className="consult-item">
                        <div className="consult-item-header">
                          <strong>{record.meter}</strong>
                          {record.isPassive || record.source === 'passivo' ? (
                            <span className="consult-passivo-badge">Passivo</span>
                          ) : null}
                          <button
                            className="danger-button"
                            type="button"
                            disabled={deleting}
                            onClick={() => void handleDeletePasswordRecords([record])}
                          >
                            {deletingPasswordIds?.includes(record.id) ? 'Excluindo...' : 'Excluir'}
                          </button>
                        </div>
                        {record.passwordAk && record.password !== record.passwordAk ? (
                          <span>{primaryPasswordLabel(record)}: {record.password}</span>
                        ) : null}
                        {record.passwordAk ? (
                          <span>Senha AK: {record.passwordAk}</span>
                        ) : (
                          <span>{primaryPasswordLabel(record)}: {record.password}</span>
                        )}
                        {record.passwordEk ? <span>Senha EK: {record.passwordEk}</span> : null}
                        {record.passwordLls ? <span>Senha LLS: {record.passwordLls}</span> : null}
                        {record.passwordComplement ? (
                          <span>Senha de Produção: {record.passwordComplement}</span>
                        ) : null}
                        {record.passwordHex ? (
                          <span>Senha AK e EK: {record.passwordHex}</span>
                        ) : null}
                        {record.masterPassword ? (
                          <span>Senha mestra: {record.masterPassword}</span>
                        ) : null}
                        {visiblePasswordExtras(record).map((item) => (
                          <span key={item.label}>
                            {item.label}: {item.value}
                          </span>
                        ))}
                        <span>Fabricante: {record.manufacturer}</span>
                        <span>Codigo de material: {record.materialType}</span>
                        <span>Numero de pedido: {record.orderNumber || '-'}</span>
                        <span>
                          Origem:{' '}
                          {record.isPassive || record.source === 'passivo' ? 'Passivo' : 'Gerada'}
                        </span>
                        <span>
                          Data carimbo: {new Date(record.createdAt).toLocaleString('pt-BR')}
                        </span>
                      </article>
                    ))
                  ) : (
                    <p className="generated-password-empty">
                      {filterMetersInput.trim()
                        ? 'Nenhuma senha encontrada para este medidor.'
                        : 'Digite um ou mais medidores para excluir as senhas.'}
                    </p>
                  )}
                </div>

                {passwordFeedback ? (
                  <LoginFeedback
                    type={passwordFeedback.type}
                    message={passwordFeedback.message}
                    onClose={() => setPasswordFeedback(null)}
                  />
                ) : null}
              </section>
            </main>
          )
        }

        return (
          <main className="shell">
            <section className="home-card area-screen-card">
              <TopActionBar
                onBack={() => {
                  setSelectedPasswordAction(null)
                  setSelectedMeasurementSection(null)
                }}
                onHome={() => {
                  setSelectedPasswordAction(null)
                  setSelectedMeasurementSection(null)
                  setSelectedArea(null)
                }}
                onLogout={onLogout}
              />
              <p className="section-tag">Geração de Senha</p>
              <h2>
                {selectedPasswordAction === 'gerar'
                  ? 'Gerar senha'
                  : 'Consultar senhas'}
              </h2>
              <p>
                Página dedicada para {selectedPasswordAction === 'gerar' ? 'geração' : 'consulta'}
                {' '}de senhas, com regras e rastreabilidade de operação.
              </p>
            </section>
          </main>
        )
      }

      return (
        <main className="shell">
          <section className="home-card area-screen-card">
            <TopActionBar
              onBack={() => {
                setSelectedPasswordAction(null)
                setSelectedFaturamentoLivresAction(null)
                setSelectedFaturamentoCativosAction(null)
                setSelectedMeasurementSection(null)
              }}
              onHome={() => {
                setSelectedPasswordAction(null)
                setSelectedFaturamentoLivresAction(null)
                setSelectedFaturamentoCativosAction(null)
                setSelectedMeasurementSection(null)
                setSelectedArea(null)
              }}
              onLogout={onLogout}
            />
            <p className="section-tag">Subárea de Medição</p>
            <h2>
              {selectedMeasurementSection === 'Memória de massa'
                ? selectedMemoryMassStep
                : measurementSectionTitle(selectedMeasurementSection ?? '')}
            </h2>
            {selectedMeasurementSection === 'Retirada Grandes Clientes' ? (
              <GrandesClientesPanel
                readOnly
                signerName={gcSignerName}
                canReleaseSab
                initialTab="destinacao"
              />
            ) : selectedMeasurementSection === 'Memória de massa' &&
              selectedMemoryMassStep === 'Notas' ? null : (
              <p>
                {selectedMeasurementSection === 'Memória de massa'
                  ? `Etapa ${selectedMemoryMassStep} da subárea Memória de massa.`
                  : selectedMeasurementSection === 'Padronizar documentos'
                    ? 'Crie modelos de documento com o layout padrão da área, preencha as informações e gere o documento pronto para imprimir ou salvar em PDF.'
                    : selectedMeasurementSection === 'Faturamento de clientes cativos'
                      ? 'O pré-faturamento começa pela Escala de Faturamento, com as datas em que o Hemera captura as leituras.'
                      : `Página dedicada da subárea ${measurementSectionTitle(selectedMeasurementSection)}. Aqui você poderá concentrar funcionalidades, filtros e relatórios específicos.`}
              </p>
            )}
            {selectedMeasurementSection === 'Memória de massa' ? (
              <LabMeasurementTrail
                activeStep={selectedMemoryMassStep}
                onSelect={setSelectedMemoryMassStep}
                renderIcon={(title) => <ItemIcon title={title} />}
                steps={MEMORY_MASS_TRAIL_STEPS}
                ariaLabel="Trilha de Memória de massa"
              />
            ) : null}
            {selectedMeasurementSection === 'Memória de massa' &&
            selectedMemoryMassStep === 'Notas' ? (
              <NotasPanel />
            ) : null}
            {selectedMeasurementSection === 'Memória de massa' &&
            selectedMemoryMassStep === 'Executadas' ? (
              <ExecutadasPanel />
            ) : null}
            {selectedMeasurementSection === 'Padronizar documentos' ? (
              <PadronizarDocumentosPanel userName={currentUser.name} />
            ) : null}
            {selectedMeasurementSection === 'Faturamento de clientes cativos' ? (
              <div
                className="measurement-sections"
                aria-label="Opções de Faturamento de clientes cativos"
              >
                <button
                  className="measurement-item"
                  type="button"
                  onClick={() => setSelectedFaturamentoCativosAction('prefaturamento')}
                >
                  <span className="item-with-icon">
                    <ItemIcon title="Pré-faturamento" />
                    <span>Pré-faturamento</span>
                  </span>
                </button>
              </div>
            ) : null}
            {selectedMeasurementSection === 'Faturamento de clientes livres' ? (
              <div
                className="measurement-sections"
                aria-label="Opções de Faturamento de clientes livres"
              >
                <button
                  className="measurement-item"
                  type="button"
                  onClick={() => {
                    setSelectedConsolidacaoCargaStep(
                      CONSOLIDACAO_CARGA_TRAIL_STEPS[0]?.key ?? 'Informações iniciais',
                    )
                    setSelectedFaturamentoLivresAction('consolidacao')
                  }}
                >
                  <span className="item-with-icon">
                    <ItemIcon title="Consolidação da Carga" />
                    <span>Consolidação da Carga</span>
                  </span>
                </button>
              </div>
            ) : null}
            {selectedMeasurementSection === 'Geração de senha' ? (
              <div className="measurement-sections" aria-label="Opções de geração de senha">
                <button
                  className="measurement-item"
                  type="button"
                  onClick={() => setSelectedPasswordAction('gerar')}
                >
                  Gerar senha
                </button>
                <button
                  className="measurement-item"
                  type="button"
                  onClick={() => setSelectedPasswordAction('consultar')}
                >
                  Consultar senhas
                </button>
                {isAdmin ? (
                  <button
                    className="measurement-item"
                    type="button"
                    onClick={() => setSelectedPasswordAction('excluir')}
                  >
                    Excluir senha
                  </button>
                ) : null}
                {isAdmin ? (
                  <button
                    className="measurement-item"
                    type="button"
                    onClick={() => setSelectedPasswordAction('passivo')}
                  >
                    Adicionar passivo
                  </button>
                ) : null}
              </div>
            ) : null}
          </section>
        </main>
      )
    }

    if (
      selectedArea.title === 'Equipe de campo' &&
      selectedFieldTeamSection
    ) {
      return (
        <main className="shell">
          <section className="home-card area-screen-card">
            <TopActionBar
              onBack={
                flattenFieldTeamHome
                  ? exitToHome
                  : () => setSelectedFieldTeamSection(null)
              }
              onHome={() => {
                setSelectedFieldTeamSection(null)
                setSelectedArea(null)
              }}
              onLogout={onLogout}
            />
            <p className="section-tag">
              {flattenFieldTeamHome ? 'Portal' : 'Equipe de campo'}
            </p>
            {selectedFieldTeamSection !== 'Agendar' ? (
              <h2>{selectedFieldTeamSection}</h2>
            ) : null}
            {selectedFieldTeamSection === 'Agendar' ? (
              <FieldTeamCadastrarForm
                requireToiTeam={
                  isLavraturaBackofficeScope(activeFieldTeamSubtype) ||
                  isLavraturaPontoFocalScope(activeFieldTeamSubtype)
                }
              />
            ) : selectedFieldTeamSection === 'Meus TOIs' ? (
              <FieldTeamConsultarPanel
                mode="mine"
                allowDelayJustification={csdResponsible}
                hideInspectionImport={csdResponsible}
              />
            ) : selectedFieldTeamSection === 'Dashboard' ? (
              <PontoFocalDashboard
                fromToday
                forUserId={isAdmin && previewUser ? previewUser.id : undefined}
              />
            ) : selectedFieldTeamSection === 'Medidores atrasados' ? (
              <PontoFocalDashboard
                mode="late-meters"
                forUserId={isAdmin && previewUser ? previewUser.id : undefined}
              />
            ) : selectedFieldTeamSection === 'Apontamentos de desvio' ? (
              <ScheduleDateAdjustmentsPanel
                scope="mine"
                title="Apontamentos de desvio"
                includeFillingDeviations
                forUserId={isAdmin && previewUser ? previewUser.id : undefined}
                onPendingCountChange={setScheduleDateDeviationCount}
              />
            ) : selectedFieldTeamSection === 'Enviar documentos' ? (
              <EnviarDocumentosPanel scopeUserId={enviarDocumentosScopeUserId} />
            ) : (
              <FieldTeamConsultarPanel
                allTrailSteps={isLavraturaPontoFocalScope(activeFieldTeamSubtype)}
                hideInspectionImport={
                  isLavraturaPontoFocalScope(activeFieldTeamSubtype) || csdResponsible
                }
                allowDelayJustification={
                  isLavraturaPontoFocalScope(activeFieldTeamSubtype) || csdResponsible
                }
                scopeUserId={isAdmin && previewUser ? previewUser.id : undefined}
              />
            )}
          </section>
        </main>
      )
    }

    if (
      selectedArea.title === 'Laboratório de Medição' &&
      selectedLabMeasurementSection
    ) {
      return (
        <main className="shell">
          <section className="home-card area-screen-card">
            <TopActionBar
              onBack={() => {
                if (inventarioMonthTitle) {
                  setInventarioMonthTitle(null)
                  return
                }
                if (selectedLabMeasurementSection === 'Auditoria' && selectedAuditArea) {
                  setSelectedAuditArea(null)
                  return
                }
                if (placeSupportBesideApproved) {
                  exitToHome()
                  return
                }
                setSelectedLabMeasurementSection(null)
              }}
              onHome={() => {
                setInventarioMonthTitle(null)
                setSelectedAuditArea(null)
                setSelectedLabMeasurementSection(null)
                setSelectedArea(null)
              }}
              onLogout={onLogout}
            />
            <p className="section-tag">Laboratório de Medição</p>
            <h2>
              {inventarioMonthTitle
                ? `Inventário · ${inventarioMonthTitle}`
                : selectedLabMeasurementSection === 'Auditoria' && selectedAuditArea
                  ? selectedAuditArea
                  : LAB_TRAIL_KEYS.has(selectedLabMeasurementSection)
                    ? getLabTrailLabel(selectedLabMeasurementSection)
                    : labSectionTitle(selectedLabMeasurementSection)}
            </h2>
            {labMedicaoReadOnly ? (
              <div className="agenda-alert agenda-alert-ok" role="status">
                <strong>Modo visualização.</strong> Responsável por célula pode consultar os
                dados do laboratório, sem executar cadastros, ensaios ou aprovações.
              </div>
            ) : null}
            {showLabTrail &&
            !inventarioMonthTitle &&
            ((LAB_TRAIL_KEYS.has(selectedLabMeasurementSection) &&
              selectedLabMeasurementSection !== ENTRADA_TRAIL_STEP &&
              selectedLabMeasurementSection !== 'Agendar' &&
              selectedLabMeasurementSection !== APROVACAO_TRAIL_STEP) ||
              selectedLabMeasurementSection === ENSAIOS_CALENDAR_SECTION) ? (
              <LabTrailNav
                activeStep={
                  selectedLabMeasurementSection === ENSAIOS_CALENDAR_SECTION
                    ? null
                    : selectedLabMeasurementSection
                }
                onSelect={setSelectedLabMeasurementSection}
                renderIcon={(title) => <ItemIcon title={title} />}
                stepCounts={labTrailStepCounts}
                onOpenCalendar={() =>
                  setSelectedLabMeasurementSection(ENSAIOS_CALENDAR_SECTION)
                }
                calendarActive={
                  selectedLabMeasurementSection === ENSAIOS_CALENDAR_SECTION
                }
                hideTrail={
                  selectedLabMeasurementSection === ENSAIOS_CALENDAR_SECTION ||
                  selectedLabMeasurementSection === ENSAIAR_TRAIL_STEP
                }
                renderCalendarIcon={() => (
                  <ItemIcon title={ENSAIOS_CALENDAR_SECTION} />
                )}
                calendarAside={
                  selectedLabMeasurementSection === ENSAIAR_TRAIL_STEP && !labMedicaoReadOnly ? (
                    <button
                      className="secondary-button lab-trail-received-button"
                      type="button"
                      onClick={() => setEnsaiarReceivedRequest((current) => current + 1)}
                    >
                      Medidores recebidos
                    </button>
                  ) : null
                }
              />
            ) : null}
            {selectedLabMeasurementSection === ENSAIOS_CALENDAR_SECTION ? (
              <EnsaiosCalendar
                readOnly={labMedicaoReadOnly}
                onEnsaiar={(meter) => {
                  setEnsaiarPrefillMeter(meter.meter)
                  setSelectedLabMeasurementSection(ENSAIAR_TRAIL_STEP)
                }}
              />
            ) : selectedLabMeasurementSection === 'Reagendar' ? (
              <ReagendarPanel readOnly={labMedicaoReadOnly} />
            ) : selectedLabMeasurementSection === 'Alteração de data' ? (
              <ScheduleDateAdjustmentsPanel
                scope="all"
                title="Alteração de data"
                intro="Medidores com data de ensaio reagendada ou diferente do documento. Marque Ajustado fisicamente quando a correção estiver concluída."
                allowPhysicalAdjust
                readOnly={labMedicaoReadOnly}
                onPendingCountChange={setLabDateAdjustmentCount}
              />
            ) : selectedLabMeasurementSection === 'Desvios' ? (
              <DeviationsPanel
                readOnly={labMedicaoReadOnly}
                onPendingCountChange={setLabDeviationsCount}
              />
            ) : selectedLabMeasurementSection === 'Análise de desvios' ? (
              <DeviationAnalysisPanel />
            ) : selectedLabMeasurementSection === 'Minha produtividade' &&
              showMinhaProdutividade ? (
              <MinhaProdutividadePanel
                userId={previewUser?.id ?? currentUser.id}
                userName={
                  previewUser?.name ||
                  currentUser.name ||
                  currentUser.registration ||
                  'Usuário'
                }
                laudos={ratmLaudos}
                team={isAdminFullPreview}
              />
            ) : selectedLabMeasurementSection === 'CSDs' ? (
              <CsdsPanel readOnly={labMedicaoReadOnly} />
            ) : selectedLabMeasurementSection === 'Suporte' ? (
              <SupportPanel
                readOnly={labMedicaoReadOnly}
                onOpenCountChange={setOpenSupportCount}
              />
            ) : selectedLabMeasurementSection === 'Log do sistema' ? (
              <AuditPanel />
            ) : selectedLabMeasurementSection === 'Auditoria' ? (
              selectedAuditArea === 'Apresentação' ? (
                <ApresentacaoPanel readOnly={labMedicaoReadOnly} />
              ) : selectedAuditArea === 'Certificados' ? (
                <CertificadosPadroesPanel readOnly={labMedicaoReadOnly} isAdmin={isAdmin} />
              ) : selectedAuditArea ? (
                <p>
                  Página dedicada da área {selectedAuditArea}. Aqui você pode concentrar
                  funcionalidades e informações específicas do laboratório.
                </p>
              ) : (
                <div className="measurement-sections" aria-label="Áreas de auditoria">
                  {AUDITORIA_AREAS.map((area) => (
                    <button
                      key={area}
                      className="measurement-item"
                      type="button"
                      onClick={() => setSelectedAuditArea(area)}
                    >
                      <span className="item-with-icon">
                        <ItemIcon title={area} />
                        <span>{area}</span>
                      </span>
                    </button>
                  ))}
                </div>
              )
            ) : selectedLabMeasurementSection === 'Galeria' ? (
              <GalleryPanel />
            ) : selectedLabMeasurementSection === 'Consultar RATM' ? (
              <ConsultarRatmPanel isAdmin={isAdmin} />
            ) : selectedLabMeasurementSection === 'Relatórios Aprovados' ? (
              <RatmAprovacaoPanel
                approvedOnly
                readOnly
                loading={ratmLaudosLoading}
                laudos={ratmLaudos}
                onLaudoUpdated={() => undefined}
                onLaudoApproved={() => undefined}
              />
            ) : selectedLabMeasurementSection === 'Consultar Medidor' ? (
              <FieldTeamConsultarPanel
                allTrailSteps
                hideInspectionDocument={showConsumoIrregularLab}
                hideDemm={showConsumoIrregularLab}
                allowEdit={!labMedicaoReadOnly && !showConsumoIrregularLab}
                allowCancelSchedule={!labMedicaoReadOnly && !showConsumoIrregularLab}
                allowDeleteInspection={!labMedicaoReadOnly && !showConsumoIrregularLab}
              />
            ) : selectedLabMeasurementSection === 'Base de medidores recebidos' ? (
              <EntradaPanel
                initialView="receivedMetersBase"
                readOnly={labMedicaoReadOnly}
                allowUserProfilePhotoEdit={isAdmin && !labMedicaoReadOnly}
                onTrailCountsChange={refreshTrailStepCounts}
              />
            ) : selectedLabMeasurementSection === 'Adicionar passivo' ? (
              labMedicaoReadOnly ? (
                <>
                  <p>
                    Cadastro de agendamentos passivos (medidores que não foram
                    agendados em campo) — apenas visualização.
                  </p>
                  <FieldTeamConsultarPanel allowCancelSchedule={false} />
                </>
              ) : (
                <>
                  <p>
                    Cadastre o agendamento de medidores que chegaram ao laboratório
                    sem agendamento em campo (passivo de agendamento). Não se
                    confunde com o cadastro de senhas passivas em{' '}
                    <strong>Medição → Senhas</strong>.
                  </p>
                  <ScheduleAgendarForm showPassiveFields />
                </>
              )
            ) : selectedLabMeasurementSection === 'Criar Modelo' ? (
              <CriarModeloPanel
                readOnly={labMedicaoReadOnly}
                isAdmin={isAdmin}
              />
            ) : selectedLabMeasurementSection === 'Apresentação' ? (
              <ApresentacaoPanel readOnly={labMedicaoReadOnly} />
            ) : selectedLabMeasurementSection === 'Softwares' ? (
              <SoftwaresPanel readOnly={labMedicaoReadOnly} />
            ) : selectedLabMeasurementSection === 'Código de irregularidade' ? (
              <IrregularityCodesPanel readOnly={labMedicaoReadOnly} />
            ) : selectedLabMeasurementSection === 'Inventário' ? (
              <InventarioPanel
                openMonthTitle={inventarioMonthTitle}
                onMonthOpenChange={setInventarioMonthTitle}
                readOnly={labMedicaoReadOnly}
              />
            ) : selectedLabMeasurementSection === ENTRADA_TRAIL_STEP ? (
              <EntradaPanel
                readOnly={labMedicaoReadOnly}
                allowUserProfilePhotoEdit={isAdmin && !labMedicaoReadOnly}
                onTrailCountsChange={refreshTrailStepCounts}
              />
            ) : selectedLabMeasurementSection === 'Agendar' ? (
              <LabAgendarPanel
                readOnly={labMedicaoReadOnly}
                allowCancelSchedule={!labMedicaoReadOnly}
              />
            ) : selectedLabMeasurementSection === 'Ensaiar' ? (
              labMedicaoReadOnly ? (
                <p>
                  Modo visualização: a execução de ensaios não está disponível. Consulte laudos
                  em <strong>Consultar RATM</strong> e medidores nas demais etapas da trilha.
                </p>
              ) : (
                <EnsaiarForm
                  key={ensaiarPrefillMeter ?? 'ensaiar'}
                  initialMeter={ensaiarPrefillMeter ?? undefined}
                  receivedRequest={ensaiarReceivedRequest}
                  onFinish={async (forms, options) => {
                    if (!options?.keepOpen) setEnsaiarPrefillMeter(null)
                    await handleRatmFinish(forms, options)
                  }}
                />
              )
            ) : selectedLabMeasurementSection === 'Aprovação de RATM' ? (
              <RatmAprovacaoPanel
                readOnly={labMedicaoReadOnly}
                isAdmin={isAdmin}
                approverUserId={currentUser.id}
                approverIsLab={!isAdmin && isLabMedicaoOperator(currentUser)}
                loading={ratmLaudosLoading}
                laudos={ratmLaudos}
                onLaudoDeleted={(laudoId) => {
                  setRatmLaudos((prev) => prev.filter((item) => item.id !== laudoId))
                }}
                onLaudoUpdated={(laudo) => {
                  setRatmLaudos((prev) =>
                    prev.map((item) => (item.id === laudo.id ? laudo : item)),
                  )
                }}
                onLaudoApproved={(laudo) => {
                  setRatmLaudos((prev) =>
                    prev.map((item) => (item.id === laudo.id ? laudo : item)),
                  )
                  setPasswordFeedback({
                    type: 'success',
                    message: `Laudo ${formatRatmLaudoNumber(laudo.ratmNumber, laudo.createdAt)} aprovado com sucesso.`,
                  })
                }}
                onLaudoRedone={(laudo, revoked) => {
                  setRatmLaudos((prev) => [
                    laudo,
                    ...prev
                      .filter((item) => item.id !== laudo.id)
                      .map((item) =>
                        item.id === revoked.id
                          ? { ...item, revokedAt: revoked.revokedAt ?? new Date().toISOString() }
                          : item,
                      ),
                  ])
                }}
              />
            ) : selectedLabMeasurementSection === 'Dashboard' ? (
              <LabDashboardPanel />
            ) : selectedLabMeasurementSection === 'Analisadores de Tensão' ? (
              <AnalisadoresTensaoPanel
                readOnly={labMedicaoReadOnly}
                currentUserId={currentUser.id}
                isAdmin={isAdmin}
              />
            ) : selectedLabMeasurementSection === 'Alinhamento de Padrões' ? (
              <AlinhamentoPadroesPanel readOnly={labMedicaoReadOnly} />
            ) : selectedLabMeasurementSection === 'Grandes Clientes' ? (
              <GrandesClientesPanel
                readOnly={labMedicaoReadOnly}
                signerName={gcSignerName}
                canReleaseSab={isAdmin || showGcRetirada}
              />
            ) : (
              <p>
                Página dedicada da área {selectedLabMeasurementSection}. Aqui você
                pode concentrar funcionalidades e informações específicas do
                laboratório.
              </p>
            )}
          </section>
        </main>
      )
    }

    if (
      selectedArea.title === 'Laboratório de Homologação' &&
      selectedHomologationSection
    ) {
      if (selectedHomologationSection === 'Pedidos de Homologação') {
        return (
          <main className="shell">
            <section className="home-card area-screen-card">
              <TopActionBar
                onBack={() => setSelectedHomologationSection(null)}
                onHome={() => {
                  setSelectedHomologationSection(null)
                  setSelectedArea(null)
                }}
                onLogout={onLogout}
              />
              <p className="section-tag">Laboratório de Homologação</p>
              <h2>Pedidos de Homologação</h2>
              <p>
                Compartilhe o link com a área de Compras para que eles façam a
                solicitação. O acesso exige login, cadastro prévio e aprovação do
                ADM antes do preenchimento do formulário.
              </p>

              <div className="link-share-card">
                <label className="full-width">
                  Link do formulário
                  <input type="text" value={fixedRequestLink} readOnly />
                </label>
                <div className="area-actions">
                  <button
                    className="primary-button compact-button"
                    type="button"
                    onClick={handleCopyFixedRequestLink}
                  >
                    Copiar link
                  </button>
                  <button
                    className="secondary-button compact-button"
                    type="button"
                    onClick={() => {
                      setShowPurchaseRequestForm(true)
                      if (window.location.hash !== FIXED_PURCHASE_REQUEST_HASH) {
                        window.location.hash = FIXED_PURCHASE_REQUEST_HASH
                      }
                    }}
                  >
                    Abrir link
                  </button>
                </div>
              </div>

              {passwordFeedback ? (
                <LoginFeedback
                  type={passwordFeedback.type}
                  message={passwordFeedback.message}
                  onClose={() => setPasswordFeedback(null)}
                />
              ) : null}

              <div className="approval-list" aria-label="Pedidos recebidos de homologação">
                {homologationRequests.length ? (
                  homologationRequests.map((request) => (
                    <article key={request.id} className="approval-item">
                      <div>
                        <strong>{request.requesterName}</strong>
                        <span>Perfil: {request.requesterArea}</span>
                        <span>Matrícula: {request.requesterRegistration}</span>
                        <span>E-mail: {request.requesterEmail}</span>
                        <span>Número do pedido: {request.orderNumber}</span>
                        <span>Fabricante: {request.manufacturer}</span>
                        <div className="request-items-list" aria-label="Itens do pedido">
                          {request.items.map((item, index) => (
                            <div key={`${request.id}-${index}`} className="request-item-row">
                              <span>
                                Item {index + 1}: Tipo {item.equipmentType} | Código {item.materialCode} |
                                {' '}Quantidade {item.quantity} | Descrição {item.description}
                              </span>
                            </div>
                          ))}
                        </div>
                        <span>Observações sobre o pedido: {request.justification}</span>
                        <span>
                          Enviado em {new Date(request.requestedAt).toLocaleString('pt-BR')}
                        </span>
                      </div>
                      <span className="status-badge">{request.status}</span>
                    </article>
                  ))
                ) : (
                  <p className="generated-password-empty">
                    Nenhum pedido de homologação foi enviado ainda.
                  </p>
                )}
              </div>
            </section>
          </main>
        )
      }

      if (selectedHomologationSection === 'Código de materiais') {
        if (selectedCodeMaterialsAction === 'create' || selectedCodeMaterialsAction === 'edit') {
          const isEditingMaterial = selectedCodeMaterialsAction === 'edit'
          return (
            <main className="shell">
              <section className="home-card area-screen-card">
                <TopActionBar
                  onBack={() => {
                    resetMaterialForm()
                    setSelectedCodeMaterialsAction(null)
                  }}
                  onHome={() => {
                    resetMaterialForm()
                    setSelectedCodeMaterialsAction(null)
                    setSelectedHomologationSection(null)
                    setSelectedArea(null)
                  }}
                  onLogout={onLogout}
                />
                <p className="section-tag">Laboratório de Homologação</p>
                <h2>{isEditingMaterial ? 'Editar material' : 'Cadastrar novo material'}</h2>
                <p>
                  {isEditingMaterial
                    ? 'Atualize os dados do material. Código do material, código antigo e descrição devem ser únicos.'
                    : 'Informe os dados do material para adicionar um novo registro na tabela de código de materiais. Código do material, código antigo e descrição devem ser únicos.'}
                </p>

                {materialFeedback ? (
                  <LoginFeedback
                    type={materialFeedback.type}
                    message={materialFeedback.message}
                    onClose={() => setMaterialFeedback(null)}
                  />
                ) : null}

                <div className="material-form-grid">
                  <label>
                    Material
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={8}
                      placeholder="Digite 8 números"
                      value={materialForm.material}
                      onChange={(event) =>
                        setMaterialForm((prev) => ({
                          ...prev,
                          material: event.target.value.replace(/\D/g, '').slice(0, 8),
                        }))
                      }
                    />
                  </label>
                  <label>
                    Código antigo
                    <input
                      type="text"
                      value={materialForm.oldCode}
                      onChange={(event) =>
                        setMaterialForm((prev) => ({ ...prev, oldCode: event.target.value }))
                      }
                    />
                  </label>
                  <label className="full-width">
                    Tipo do equipamento
                    <select
                      value={materialForm.equipmentType}
                      onChange={(event) =>
                        setMaterialForm((prev) => ({
                          ...prev,
                          equipmentType: event.target.value,
                        }))
                      }
                    >
                      <option value="" disabled>
                        Selecione
                      </option>
                      <option value="Medidor">Medidor</option>
                      <option value="TC">TC</option>
                      <option value="TP">TP</option>
                      <option value="Remota">Remota</option>
                      <option value="Concentrador">Concentrador</option>
                      <option value="Conjunto de medição">Conjunto de medição</option>
                    </select>
                  </label>
                  <label className="full-width">
                    Texto breve do material
                    <textarea
                      rows={4}
                      value={materialForm.description}
                      onChange={(event) =>
                        setMaterialForm((prev) => ({
                          ...prev,
                          description: event.target.value,
                        }))
                      }
                    />
                  </label>
                </div>

                <div className="area-actions">
                  <button className="primary-button" type="button" onClick={() => void handleSaveMaterial()}>
                    {isEditingMaterial ? 'Salvar alterações' : 'Salvar material'}
                  </button>
                </div>
              </section>
            </main>
          )
        }

        return (
          <main className="shell">
            <section className="home-card area-screen-card">
              <TopActionBar
                onBack={() => setSelectedHomologationSection(null)}
                onHome={() => {
                  setSelectedHomologationSection(null)
                  setSelectedArea(null)
                }}
                onLogout={onLogout}
              />
              <p className="section-tag">Laboratório de Homologação</p>
              <h2>Código de materiais</h2>
              <p>
                Consulte a estrutura de materiais homologados com seus códigos antigo
                e novo, texto breve e identificação técnica.
              </p>

              {materialFeedback ? (
                <LoginFeedback
                  type={materialFeedback.type}
                  message={materialFeedback.message}
                  onClose={() => setMaterialFeedback(null)}
                />
              ) : null}

              <div className="area-actions right-aligned-actions">
                <button
                  className="primary-button"
                  type="button"
                  onClick={() => {
                    resetMaterialForm()
                    setMaterialFeedback(null)
                    setSelectedCodeMaterialsAction('create')
                  }}
                >
                  Cadastrar novo material
                </button>
              </div>

              <div className="materials-filters-grid">
                <label>
                  Código do material
                  <input
                    type="text"
                    value={materialCodeFilter}
                    onChange={(event) => setMaterialCodeFilter(event.target.value)}
                    placeholder="Filtrar por código"
                  />
                </label>
                <label>
                  Código antigo
                  <input
                    type="text"
                    value={materialOldCodeFilter}
                    onChange={(event) => setMaterialOldCodeFilter(event.target.value)}
                    placeholder="Filtrar por código antigo"
                  />
                </label>
                <label>
                  Texto breve do material
                  <input
                    type="text"
                    value={materialDescriptionFilter}
                    onChange={(event) => setMaterialDescriptionFilter(event.target.value)}
                    placeholder="Filtrar por texto breve"
                  />
                </label>
                <label>
                  Tipo do equipamento
                  <select
                    value={materialEquipmentTypeFilter}
                    onChange={(event) => setMaterialEquipmentTypeFilter(event.target.value)}
                  >
                    <option value="Todos">Todos</option>
                    <option value="Medidor">Medidor</option>
                    <option value="TC">TC</option>
                    <option value="TP">TP</option>
                    <option value="Remota">Remota</option>
                    <option value="Concentrador">Concentrador</option>
                    <option value="Conjunto de medição">Conjunto de medição</option>
                  </select>
                </label>
              </div>

              <p className="materials-count" aria-live="polite">
                {distinctMaterialCodeCount === 0
                  ? 'Nenhum código de material encontrado.'
                  : distinctMaterialCodeCount === 1
                    ? '1 código de material diferente'
                    : `${distinctMaterialCodeCount} códigos de material diferentes`}
                {filteredMaterialRows.length !== materialRows.length
                  ? ` · ${filteredMaterialRows.length} registro(s) na lista filtrada`
                  : null}
              </p>

              <div className="table-wrap" aria-label="Tabela de código de materiais">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Código do material</th>
                      <th>Código antigo</th>
                      <th>Texto breve do material</th>
                      <th>Tipo do equipamento</th>
                      {isAdmin ? <th>Ações</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMaterialRows.map((row) => (
                      <tr key={row.id ?? `${row.newCode}-${row.material}`}>
                        <td>{row.material}</td>
                        <td>{row.oldCode}</td>
                        <td>{row.description}</td>
                        <td>{row.equipmentType}</td>
                        {isAdmin ? (
                          <td>
                            <button
                              type="button"
                              className="secondary-button compact-button"
                              disabled={row.id == null}
                              onClick={() => openEditMaterial(row)}
                            >
                              Editar
                            </button>
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </main>
        )

      }

      if (selectedHomologationSection === 'Homologações') {
        return (
          <main className="shell">
            <section className="home-card area-screen-card">
              <TopActionBar
                onBack={() => setSelectedHomologationSection(null)}
                onHome={() => {
                  setSelectedHomologationSection(null)
                  setSelectedArea(null)
                }}
                onLogout={onLogout}
              />
              <p className="section-tag">Laboratório de Homologação</p>
              <h2>Homologações</h2>
              <p>
                Acompanhe os processos homologados e o histórico de conclusões
                nesta etapa final da trilha.
              </p>
              <p className="generated-password-empty">
                Nenhuma homologação registrada ainda.
              </p>
            </section>
          </main>
        )
      }

      return (
        <main className="shell">
          <section className="home-card area-screen-card">
            <TopActionBar
              onBack={() => setSelectedHomologationSection(null)}
              onHome={() => {
                setSelectedHomologationSection(null)
                setSelectedArea(null)
              }}
              onLogout={onLogout}
            />
            <p className="section-tag">Laboratório de Homologação</p>
            <h2>{selectedHomologationSection}</h2>
            <p>
              Página dedicada da área {selectedHomologationSection}. Aqui você
              pode concentrar funcionalidades e informações específicas da
              homologação.
            </p>
          </section>
        </main>
      )
    }

    if (selectedArea.title === 'Telemedição' && selectedTelemedicaoSection === 'Treinamento') {
      return (
        <main className="shell">
          <section className="home-card area-screen-card">
            <TopActionBar
              onBack={() => {
                if (fecharTreinamentoRef.current) {
                  fecharTreinamentoRef.current()
                  return
                }
                setSelectedTelemedicaoSection(null)
              }}
              onHome={exitToHome}
              onLogout={onLogout}
            />
            <p className="section-tag">Telemedição</p>
            <h2>Treinamento</h2>
            <TreinamentoPanel
              podeAplicar={currentUser.role === 'admin' || isTelemedicaoBackoffice(currentUser)}
              podeCancelar={currentUser.role === 'admin'}
              registrarVoltar={(fechar) => {
                fecharTreinamentoRef.current = fechar
              }}
            />
          </section>
        </main>
      )
    }

    if (selectedArea.title === 'Telemedição' && selectedTelemedicaoSection === 'Softwares') {
      return (
        <main className="shell">
          <section className="home-card area-screen-card">
            <TopActionBar
              onBack={() => setSelectedTelemedicaoSection(null)}
              onHome={exitToHome}
              onLogout={onLogout}
            />
            <p className="section-tag">Telemedição</p>
            <h2>Softwares</h2>
            <SoftwaresPanel />
          </section>
        </main>
      )
    }

    if (selectedArea.title === 'CISC') {
      return (
        <main className="shell">
          <section className="home-card area-screen-card">
            <TopActionBar
              onBack={handleAreaBack}
              onHome={exitToHome}
              onLogout={onLogout}
            />
            <p className="section-tag">CISC</p>
            <h2>Relatos de Experiência</h2>
            <CiscPanel />
          </section>
        </main>
      )
    }

    return (
      <main className="shell">
        <section className="home-card area-screen-card">
          <TopActionBar
            onBack={handleAreaBack}
            onHome={exitToHome}
            onLogout={onLogout}
          />
          <p className="section-tag">
            {selectedOrgCell ? `Subcélula · ${selectedOrgCell}` : 'Área'}
          </p>
          <h2>{selectedArea.title}</h2>
          {selectedArea.details ? <p>{selectedArea.details}</p> : null}
          {selectedArea.title === 'Medição' ? (
            <div className="measurement-sections" aria-label="Subáreas de medição">
              {measurementSections.map((section) => (
                <button
                  key={section}
                  className="measurement-item"
                  type="button"
                  onClick={() => {
                    setSelectedPasswordAction(null)
                    setSelectedFaturamentoLivresAction(null)
                    setSelectedMeasurementSection(section)
                    if (section === 'Memória de massa') {
                      setSelectedMemoryMassStep(MEMORY_MASS_TRAIL_STEPS[0]?.key ?? 'Notas')
                    }
                  }}
                >
                  <span className="item-with-icon">
                    <ItemIcon title={section} />
                    <span>{measurementSectionTitle(section)}</span>
                  </span>
                </button>
              ))}
              {showGcRetirada ? (
                <button
                  className="measurement-item"
                  type="button"
                  onClick={() => {
                    setSelectedPasswordAction(null)
                    setSelectedFaturamentoLivresAction(null)
                    setSelectedMeasurementSection('Retirada Grandes Clientes')
                  }}
                >
                  <span className="item-with-icon">
                    <ItemIcon title="Retirada Grandes Clientes" />
                    <span>Retirada Grandes Clientes</span>
                  </span>
                </button>
              ) : null}
            </div>
          ) : null}
          {selectedArea.title === 'Laboratório de Medição' ? (
            <>
              {showLabTrail ? (
                <LabTrailNav
                  activeStep={null}
                  onSelect={setSelectedLabMeasurementSection}
                  renderIcon={(title) => <ItemIcon title={title} />}
                  stepCounts={labTrailStepCounts}
                  onOpenCalendar={() =>
                    setSelectedLabMeasurementSection(ENSAIOS_CALENDAR_SECTION)
                  }
                  calendarActive={false}
                  renderCalendarIcon={() => (
                    <ItemIcon title={ENSAIOS_CALENDAR_SECTION} />
                  )}
                />
              ) : null}
              {visibleLabHighlightedSections.length > 0 ? (
                <div
                  className="measurement-sections lab-highlighted-sections"
                  aria-label="Processos em evidência do laboratório"
                >
                  {visibleLabHighlightedSections.map((section) => (
                    <button
                      key={section}
                      className="measurement-item measurement-item-highlighted"
                      type="button"
                      onClick={() => {
                        setSelectedAuditArea(null)
                        setSelectedLabMeasurementSection(section)
                      }}
                    >
                      <span className="item-with-icon">
                        <ItemIcon title={section} />
                        <span>{section}</span>
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
              {visibleLabOtherSections.length > 0 ? (
                <>
                  {showLabTrail ? (
                    <h3 className="lab-other-heading">Demais processos</h3>
                  ) : null}
                  <div
                    className="measurement-sections lab-other-sections"
                    aria-label={
                      showLabTrail
                        ? 'Demais processos do laboratório'
                        : 'Processos do laboratório'
                    }
                  >
                  {visibleLabOtherSections.map((section) => (
                    <button
                      key={section}
                      className="measurement-item"
                      type="button"
                      onClick={() => {
                        setSelectedAuditArea(null)
                        setSelectedLabMeasurementSection(section)
                      }}
                    >
                      <span className="item-with-icon measurement-item-row">
                        <ItemIcon title={labSectionTitle(section)} />
                        <span>{labSectionTitle(section)}</span>
                        {section === 'Suporte' ? (
                          <LateMetersCountBadge
                            count={openSupportCount}
                            label={`${openSupportCount} chamado(s) pendente(s) de resposta`}
                          />
                        ) : null}
                        {section === 'Alteração de data' ? (
                          <LateMetersCountBadge
                            count={labDateAdjustmentCount}
                            label={`${labDateAdjustmentCount} alteração(ões) de data`}
                          />
                        ) : null}
                        {section === 'Desvios' ? (
                          <LateMetersCountBadge
                            count={labDeviationsCount}
                            label={`${labDeviationsCount} apontamento(s) de desvio pendente(s)`}
                          />
                        ) : null}
                      </span>
                    </button>
                  ))}
                </div>
                </>
              ) : null}
            </>
          ) : null}
          {selectedArea.title === 'Laboratório de Homologação' ? (
            <LabMeasurementTrail
              activeStep={null}
              onSelect={setSelectedHomologationSection}
              renderIcon={(title) => <ItemIcon title={title} />}
              steps={HOMOLOGATION_TRAIL_STEPS}
              ariaLabel="Trilha operacional da homologação"
            />
          ) : null}
          {selectedArea.title === 'Telemedição' ? (
            <div className="measurement-sections" aria-label="Funções de telemedição">
              <button
                className="measurement-item"
                type="button"
                onClick={() => setSelectedTelemedicaoSection('Softwares')}
              >
                <span className="item-with-icon">
                  <ItemIcon title="Softwares" />
                  <span>Softwares</span>
                </span>
              </button>
              <button
                className="measurement-item"
                type="button"
                onClick={() => setSelectedTelemedicaoSection('Treinamento')}
              >
                <span className="item-with-icon">
                  <ItemIcon title="Treinamento" />
                  <span>Treinamento</span>
                </span>
              </button>
            </div>
          ) : null}
          {selectedArea.title === 'Equipe de campo' ? (
            flattenFieldTeamHome ? null : (
            <div className="measurement-sections" aria-label="Funções da equipe de campo">
              {fieldTeamSections.map((section) => (
                <button
                  key={section}
                  className="measurement-item"
                  type="button"
                  onClick={() => setSelectedFieldTeamSection(section)}
                >
                  <span className="item-with-icon measurement-item-row">
                    <ItemIcon title={section} />
                    <span>{section}</span>
                    {section === 'Medidores atrasados' ? (
                      <LateMetersCountBadge count={lateMetersCount} />
                    ) : null}
                    {section === 'Apontamentos de desvio' ? (
                      <LateMetersCountBadge count={scheduleDateDeviationCount} />
                    ) : null}
                  </span>
                </button>
              ))}
            </div>
            )
          ) : null}
        </section>
      </main>
    )
  }

  return (
    <main className="shell">
      <section className="home-card">
        <TopActionBar onLogout={onLogout} />
        <p className="section-tag">Home</p>
        <h2>
          Bem-vindo,{' '}
          {(previewUser?.name ?? currentUser.name ?? '').trim().split(/\s+/)[0] ||
            previewUser?.name ||
            currentUser.name}
          !
        </h2>

        {coveringFor.length && !coveringAlertDismissed ? (
          <div className="agenda-alert agenda-alert-ok has-dismiss" role="status">
            <span className="agenda-alert-message">
              <strong>Cobertura de ausência.</strong> Você está atuando como substituto de{' '}
              {coveringFor.map((item, index) => (
                <span key={item.userId}>
                  {index > 0 ? '; ' : null}
                  <strong>{item.name}</strong>
                  {item.absenceTypeLabel ? ` (${item.absenceTypeLabel})` : ''}
                  {` ${String(item.vacationStart ?? '').slice(8, 10)}/${String(item.vacationStart ?? '').slice(5, 7)} a ${String(item.vacationEnd ?? '').slice(8, 10)}/${String(item.vacationEnd ?? '').slice(5, 7)}`}
                </span>
              ))}
              . As atividades desses titulares estão atreladas a você neste período.
            </span>
            <button
              type="button"
              className="notice-dismiss"
              aria-label="Fechar aviso"
              onClick={() => setCoveringAlertDismissed(true)}
            >
              ×
            </button>
          </div>
        ) : null}

        {isAdmin ? (
          <div className="profile-preview-bar">
            <div className="profile-preview-mode" role="group" aria-label="Modo de pré-visualização">
              <button
                type="button"
                className={`profile-preview-mode-btn${previewMode === 'profile' ? ' is-active' : ''}`}
                aria-pressed={previewMode === 'profile'}
                onClick={() => {
                  setPreviewMode('profile')
                  setPreviewUserId('')
                  setSelectedArea(null)
                  setSelectedOrgAreaId(null)
                  setSelectedOrgCell(null)
                  setSelectedOrgSubcell(null)
                  clearAreaSections()
                }}
              >
                Por perfil
              </button>
              <button
                type="button"
                className={`profile-preview-mode-btn${previewMode === 'user' ? ' is-active' : ''}`}
                aria-pressed={previewMode === 'user'}
                onClick={() => {
                  setPreviewMode('user')
                  setPreviewProfileId(ADMIN_PREVIEW_PROFILE_ID)
                  setSelectedArea(null)
                  setSelectedOrgAreaId(null)
                  setSelectedOrgCell(null)
                  setSelectedOrgSubcell(null)
                  clearAreaSections()
                }}
              >
                Por usuário
              </button>
            </div>

            {previewMode === 'profile' ? (
              <label htmlFor="admin-preview-profile">
                Ver como o perfil ({previewProfileOptions.length} perfis)
                <select
                  id="admin-preview-profile"
                  value={resolvedPreviewProfileId}
                  onChange={(event) => {
                    setPreviewProfileId(event.target.value)
                    setSelectedArea(null)
                    setSelectedOrgAreaId(null)
                    setSelectedOrgCell(null)
                    setSelectedOrgSubcell(null)
                    clearAreaSections()
                  }}
                >
                  <option value={ADMIN_PREVIEW_PROFILE_ID}>
                    Administrador (visão completa)
                  </option>
                  {previewProfileOptions.map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {profile.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label htmlFor="admin-preview-user">
                Ver como o usuário ({previewUserOptions.length} aprovados)
                <select
                  id="admin-preview-user"
                  value={previewUserId}
                  onChange={(event) => {
                    setPreviewUserId(event.target.value)
                    setSelectedArea(null)
                    setSelectedOrgAreaId(null)
                    setSelectedOrgCell(null)
                    setSelectedOrgSubcell(null)
                    clearAreaSections()
                  }}
                >
                  <option value="">Selecione um usuário</option>
                  {previewUserOptions.map((user) => {
                    const profileLabel = buildRequestedProfile(
                      user.jobTitle ?? '',
                      user.workSubtype ?? '',
                      user.workArea ?? '',
                    )
                    return (
                      <option key={user.id} value={user.id}>
                        {user.name} ({user.registration})
                        {profileLabel ? ` — ${profileLabel}` : ''}
                      </option>
                    )
                  })}
                </select>
              </label>
            )}

            {previewProfile ? (
              <p className="profile-preview-note">
                Pré-visualização: <strong>{previewProfile.name}</strong>. Só as áreas desse
                perfil aparecem abaixo.
              </p>
            ) : null}
            {previewUser ? (
              <p className="profile-preview-note">
                Pré-visualização: <strong>{previewUser.name}</strong> (
                {previewUser.registration}
                ). Home e processos conforme o cadastro deste usuário.
              </p>
            ) : null}
            {previewMode === 'user' && !previewUser ? (
              <p className="profile-preview-note">
                Selecione um usuário aprovado para ver a home como ele vê.
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="home-areas" aria-label="Áreas do portal">
          {flattenFieldTeamHome
            ? fieldTeamSections.map((section) => (
                <button
                  key={section}
                  className={`area-card ${getAreaCardClassName(section)}`}
                  type="button"
                  onClick={() => {
                    if (!fieldTeamArea) return
                    setSelectedOrgCell(null)
                    setSelectedOrgSubcell(null)
                    setSelectedArea(fieldTeamArea)
                    setSelectedFieldTeamSection(section)
                  }}
                >
                  <span className="area-card-title">
                    <ItemIcon title={section} />
                    <span>{section}</span>
                    {section === 'Medidores atrasados' ? (
                      <LateMetersCountBadge count={lateMetersCount} />
                    ) : null}
                    {section === 'Apontamentos de desvio' ? (
                      <LateMetersCountBadge count={scheduleDateDeviationCount} />
                    ) : null}
                  </span>
                </button>
              ))
            : null}
          {isLeiturasFaturamentoProfile ? (
            <button
              className={`area-card ${getAreaCardClassName('Consultar senhas')}`}
              type="button"
              onClick={openConsultarSenhas}
            >
              <span className="area-card-title">
                <ItemIcon title="Consultar senhas" />
                <span>Consultar senhas</span>
              </span>
            </button>
          ) : null}
          {csdResponsible && !flattenFieldTeamHome ? (
            <>
              <button
                className={`area-card ${getAreaCardClassName('Enviar documentos')}`}
                type="button"
                onClick={() => {
                  if (!fieldTeamArea) return
                  setSelectedOrgCell(null)
                  setSelectedOrgSubcell(null)
                  setSelectedArea(fieldTeamArea)
                  setSelectedFieldTeamSection('Enviar documentos')
                }}
              >
                <span className="area-card-title">
                  <ItemIcon title="Enviar documentos" />
                  <span>Enviar documentos</span>
                </span>
              </button>
              <button
                className={`area-card ${getAreaCardClassName('Medidores atrasados')}`}
                type="button"
                onClick={() => {
                  if (!fieldTeamArea) return
                  setSelectedOrgCell(null)
                  setSelectedOrgSubcell(null)
                  setSelectedArea(fieldTeamArea)
                  setSelectedFieldTeamSection('Medidores atrasados')
                }}
              >
                <span className="area-card-title">
                  <ItemIcon title="Medidores atrasados" />
                  <span>Medidores atrasados</span>
                  <LateMetersCountBadge count={lateMetersCount} />
                </span>
              </button>
            </>
          ) : null}
          {placeSupportBesideApproved ? null : (
            <button
              className={`area-card ${getAreaCardClassName('Suporte')}`}
              type="button"
              onClick={() => setShowSupport(true)}
            >
              <span className="area-card-title">
                <ItemIcon title="Suporte" />
                <span>Suporte</span>
              </span>
            </button>
          )}
          {areas.map((area) => (
            <button
              key={area.title}
              className={`area-card ${getAreaCardClassName(area.title)}`}
              type="button"
              onClick={() => {
                setSelectedOrgCell(null)
                setSelectedOrgSubcell(null)
                setSelectedArea(area)
              }}
            >
              <span className="area-card-title">
                <ItemIcon title={area.title} />
                <span>{area.title}</span>
              </span>
            </button>
          ))}
        </div>

        {showAssignedProcesses &&
        (assignedProcessesLoading ||
          assignedProcesses.length > 0 ||
          showEstagiarioHome ||
          previewProfile?.id === 'estagiario-medicao') ? (
          <div className="home-assigned-processes" aria-label="Seus processos">
            <h3>Seus processos</h3>
            {assignedProcessesLoading ? (
              <p className="home-assigned-processes-empty">Carregando processos…</p>
            ) : assignedProcesses.length ? (
              <div
                className={`home-assigned-processes-grid${placeSupportBesideApproved ? ' is-support-beside' : ''}`}
                aria-label="Processos atribuídos para execução"
              >
                {assignedProcesses.map((item) => (
                  <button
                    key={item.processKey}
                    type="button"
                    className="area-card home-assigned-process-card"
                    onClick={() => openAssignedProcess(item.area, item.process)}
                  >
                    <span className="area-card-title">
                      <ItemIcon title={item.process} />
                      <span>{item.process}</span>
                    </span>
                    <span className="home-assigned-process-area">{item.area}</span>
                  </button>
                ))}
                {placeSupportBesideApproved ? (
                  <button
                    type="button"
                    className="area-card home-assigned-process-card"
                    onClick={() => setShowSupport(true)}
                  >
                    <span className="area-card-title">
                      <ItemIcon title="Suporte" />
                      <span>Suporte</span>
                    </span>
                  </button>
                ) : null}
              </div>
            ) : (
              <p className="home-assigned-processes-empty">
                Nenhum processo atribuído a você
              </p>
            )}
          </div>
        ) : null}

        {previewProfile ? (
          <div className="profile-preview-people" aria-label={`Pessoas com o perfil ${previewProfile.name}`}>
            <h3>Pessoas com este perfil</h3>
            <p className="profile-preview-note">
              {previewProfileUsers.length
                ? `${previewProfileUsers.length} usuário(s) aprovado(s) com o perfil ${previewProfile.name}.`
                : `Nenhum usuário aprovado cadastrado com o perfil ${previewProfile.name}.`}
            </p>
            {previewProfileUsers.length ? (
              <div className="entrada-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Nome</th>
                      <th>Matrícula</th>
                      <th>E-mail</th>
                      <th>Cidade</th>
                      <th>Tipo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewProfileUsers.map((user) => (
                      <tr key={user.id}>
                        <td>{user.name}</td>
                        <td>{user.registration}</td>
                        <td>{user.email}</td>
                        <td>{user.locality || '—'}</td>
                        <td>{user.employmentType || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>
      <SupportRequestModal open={showSupport} onClose={() => setShowSupport(false)} />
    </main>
  )
}

type HomologationRequestPortalProps = {
  currentUser: AppUser
  activeRoute: AppRoute
  manufacturers: string[]
  materialCatalog: MaterialCatalogItem[]
  restrictedAccess?: boolean
  onBack?: () => void
  onHome?: () => void
  onCreateHomologationRequest: (
    payload: Omit<
      HomologationRequest,
      | 'id'
      | 'requesterUserId'
      | 'requesterName'
      | 'requesterRegistration'
      | 'requesterEmail'
      | 'requesterArea'
      | 'requestedAt'
      | 'status'
    >,
  ) => Promise<void>
  onLogout: () => Promise<void>
}

type RequestGroupForm = {
  id: string
  equipmentType: string
  materialCode: string
  quantityInput: string
  description: string
}

function createEmptyRequestGroup(id: string): RequestGroupForm {
  return {
    id,
    equipmentType: '',
    materialCode: '',
    quantityInput: '',
    description: '',
  }
}

function HomologationRequestPortal({
  activeRoute,
  manufacturers,
  materialCatalog,
  restrictedAccess = false,
  onBack,
  onHome,
  onCreateHomologationRequest,
  onLogout,
}: HomologationRequestPortalProps) {
  const [orderNumber, setOrderNumber] = useState('')
  const [manufacturer, setManufacturer] = useState('')
  const [requestGroups, setRequestGroups] = useState<RequestGroupForm[]>([
    createEmptyRequestGroup('group-1'),
  ])
  const [justification, setJustification] = useState('')
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error'
    message: string
  } | null>(null)

  const handleGroupChange = (
    groupId: string,
    key: 'equipmentType' | 'materialCode' | 'quantityInput' | 'description',
    value: string,
  ) => {
    setRequestGroups((prev) =>
      prev.map((group) => {
        if (group.id !== groupId) {
          return group
        }

        if (key === 'equipmentType') {
          return {
            ...group,
            equipmentType: value,
            materialCode: '',
            description: '',
          }
        }

        if (key === 'materialCode') {
          const selectedMaterial = materialCatalog.find(
            (item) => item.equipmentType === group.equipmentType && item.code === value,
          )

          return {
            ...group,
            materialCode: value,
            description: selectedMaterial?.description ?? '',
          }
        }

        return {
          ...group,
          [key]: value,
        }
      }),
    )
  }

  const handleAddGroup = () => {
    setRequestGroups((prev) => [
      ...prev,
      createEmptyRequestGroup(`group-${Date.now()}-${prev.length + 1}`),
    ])
  }

  const handleRemoveGroup = (groupId: string) => {
    setRequestGroups((prev) => {
      if (prev.length <= 1) {
        return prev
      }

      return prev.filter((group) => group.id !== groupId)
    })
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const parsedItems = requestGroups.map((group) => ({
      equipmentType: group.equipmentType.trim(),
      materialCode: group.materialCode.trim(),
      description: group.description.trim(),
      quantity: Number(group.quantityInput),
    }))

    if (
      !orderNumber.trim() ||
      !manufacturer.trim() ||
      parsedItems.some(
        (item) =>
          !item.equipmentType ||
          !item.materialCode ||
          !item.description ||
          !Number.isInteger(item.quantity) ||
          item.quantity < 1,
      ) ||
      !justification.trim()
    ) {
      setFeedback({
        type: 'error',
        message:
          'Preencha todos os campos obrigatórios de cada material antes de enviar o pedido.',
      })
      return
    }

    try {
      await onCreateHomologationRequest({
        orderNumber: orderNumber.trim(),
        manufacturer: manufacturer.trim(),
        items: parsedItems,
        justification: justification.trim(),
      })

      setOrderNumber('')
      setManufacturer('')
      setRequestGroups([createEmptyRequestGroup(`group-${Date.now()}-1`)])
      setJustification('')
      setFeedback({
        type: 'success',
        message: 'Pedido enviado com sucesso para análise da homologação.',
      })
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível enviar o pedido.',
      })
    }
  }

  return (
    <main className="shell">
      <section className="home-card area-screen-card limited-portal-card">
        <TopActionBar onBack={onBack} onHome={onHome} onLogout={onLogout} />
        <p className="section-tag">
          {restrictedAccess ? 'Compras' : 'Laboratório de Homologação'}
        </p>
        <h2>Solicitação de Homologação</h2>
        <p>
          {restrictedAccess
            ? 'Seu perfil está restrito a este formulário. Outras áreas do portal não ficam visíveis para o perfil Compras neste momento.'
            : 'Preencha os dados abaixo para enviar um pedido de homologação à análise do laboratório.'}
        </p>

        {activeRoute === 'compras-homologacao' && restrictedAccess ? (
          <div className="privacy-note">
            Você entrou pelo link fixo da área de Compras. O acesso permanece
            disponível sempre no mesmo endereço após a aprovação do ADM.
          </div>
        ) : null}

        {feedback ? (
          <LoginFeedback
            type={feedback.type}
            message={feedback.message}
            onClose={() => setFeedback(null)}
          />
        ) : null}

        <form className="form-grid request-form-grid" onSubmit={handleSubmit}>
          <label>
            Número do pedido
            <input
              type="text"
              placeholder="Informe o número do pedido"
              value={orderNumber}
              onChange={(event) => setOrderNumber(event.target.value)}
            />
          </label>

          <label>
            Fabricante
            <select
              value={manufacturer}
              onChange={(event) => setManufacturer(event.target.value)}
            >
              <option value="" disabled>
                Selecione
              </option>
              {manufacturers.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>

          <div className="full-width request-groups-list" aria-label="Materiais do pedido">
            {requestGroups.map((group, index) => {
              const filteredMaterialCodes = materialCatalog.filter(
                (item) => item.equipmentType === group.equipmentType,
              )

              return (
              <div key={group.id} className="request-group-card">
                <p className="section-tag">Material {index + 1}</p>

                <div className="request-group-grid">
                  <label>
                    Tipo do equipamento
                    <select
                      value={group.equipmentType}
                      onChange={(event) =>
                        handleGroupChange(group.id, 'equipmentType', event.target.value)
                      }
                    >
                      <option value="" disabled>
                        Selecione
                      </option>
                      <option value="Medidor">Medidor</option>
                      <option value="TC">TC</option>
                      <option value="TP">TP</option>
                      <option value="Remota">Remota</option>
                      <option value="Concentrador">Concentrador</option>
                      <option value="Conjunto de medição">Conjunto de medição</option>
                    </select>
                  </label>

                  <label>
                    Código do material
                    <input
                      type="text"
                      list={`material-codes-${group.id}`}
                      placeholder={
                        group.equipmentType
                          ? 'Digite ou selecione o código'
                          : 'Selecione primeiro o tipo'
                      }
                      value={group.materialCode}
                      disabled={!group.equipmentType}
                      onChange={(event) =>
                        handleGroupChange(group.id, 'materialCode', event.target.value)
                      }
                    />
                    <datalist id={`material-codes-${group.id}`}>
                      {filteredMaterialCodes.map((item) => (
                          <option
                            key={`${item.equipmentType}-${item.code}`}
                            value={item.code}
                          >
                            {item.code}
                          </option>
                      ))}
                    </datalist>
                  </label>

                  <label>
                    Quantidade
                    <input
                      type="number"
                      min={1}
                      step={1}
                      placeholder="Informe a quantidade"
                      value={group.quantityInput}
                      onChange={(event) =>
                        handleGroupChange(group.id, 'quantityInput', event.target.value)
                      }
                    />
                  </label>

                  <label className="full-width">
                    Descrição
                    <textarea
                      className="auto-grow-readonly-field"
                      rows={Math.max(2, group.description.split('\n').length)}
                      placeholder="Preenchida automaticamente pelo código do material"
                      value={group.description}
                      readOnly
                    />
                  </label>
                </div>

                {requestGroups.length > 1 ? (
                  <div className="area-actions">
                    <button
                      className="secondary-button compact-button"
                      type="button"
                      onClick={() => handleRemoveGroup(group.id)}
                    >
                      Remover material
                    </button>
                  </div>
                ) : null}
              </div>
              )
            })}

            <div className="area-actions">
              <button
                className="secondary-button compact-button"
                type="button"
                onClick={handleAddGroup}
              >
                Adicionar material
              </button>
            </div>
          </div>

          <label className="full-width">
            Observações sobre o pedido
            <textarea
              rows={5}
              placeholder="Descreva a necessidade do pedido de homologação"
              value={justification}
              onChange={(event) => setJustification(event.target.value)}
            />
          </label>

          <button className="primary-button" type="submit">
            Enviar pedido de homologação
          </button>
        </form>
      </section>
    </main>
  )
}

function getAreaCardClassName(title: string) {
  if (title === 'Gestão Operacional') {
    return 'area-card-gestao'
  }

  if (title === 'Medição' || title === 'Consultar senhas') {
    return 'area-card-medicao'
  }

  if (title === 'Laboratório de Medição') {
    return 'area-card-lab-medicao'
  }

  if (title === 'Telemedição') {
    return 'area-card-telemedicao'
  }

  if (title === 'Laboratório de Homologação') {
    return 'area-card-lab-homologacao'
  }

  if (title === 'Equipe de campo') {
    return 'area-card-equipe-campo'
  }

  if (title === 'Agendar') {
    return 'area-card-equipe-campo'
  }

  if (
    title === 'Consultar' ||
    title === 'Meus TOIs' ||
    title === 'Dashboard' ||
    title === 'Enviar documentos' ||
    title === 'Medidores atrasados' ||
    title === 'Apontamentos de desvio'
  ) {
    return 'area-card-equipe-campo'
  }

  if (title === 'Suporte') {
    return 'area-card-suporte'
  }

  if (title === 'Usuários') {
    return 'area-card-usuarios'
  }

  if (title === 'Cadastros') {
    return 'area-card-cadastros'
  }

  if (title === 'CISC') {
    return 'area-card-cisc'
  }

  if (title === 'Agenda') {
    return 'area-card-agenda'
  }

  return ''
}

type RegisterPanelProps = {
  activeRoute: AppRoute
  onRegister: (payload: {
    name: string
    registration: string
    birthDate: string
    email: string
    jobTitle: string
    cpf: string
    password: string
    personalDescription: string
    hobby: string
    whatsapp: string
    employmentType: string
    thirdPartyCompany: string
    workArea: string
    workSubtype: string
    locality: string
    edpUnit: string
    profilePhoto: string
  }) => Promise<void>
  onRegistered: (message?: string) => void
}

function readImageAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Selecione um arquivo de imagem.'))
      return
    }
    if (file.size > 2_000_000) {
      reject(new Error('A foto de perfil deve ter no máximo 2 MB.'))
      return
    }

    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
        return
      }
      reject(new Error('Não foi possível ler a imagem selecionada.'))
    }
    reader.onerror = () => reject(new Error('Não foi possível ler a imagem selecionada.'))
    reader.readAsDataURL(file)
  })
}

function RegisterPanel({ activeRoute, onRegister, onRegistered }: RegisterPanelProps) {
  const [name, setName] = useState('')
  const [registration, setRegistration] = useState('')
  const [birthDate, setBirthDate] = useState('')
  const [email, setEmail] = useState('')
  const [jobTitle, setJobTitle] = useState('')
  const [workArea, setWorkArea] = useState('')
  const [employmentType, setEmploymentType] = useState('')
  const [edpUnit, setEdpUnit] = useState('')
  const [locality, setLocality] = useState('')
  const [cpf, setCpf] = useState('')
  const [whatsapp, setWhatsapp] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [profilePhoto, setProfilePhoto] = useState('')
  const [profilePhotoName, setProfilePhotoName] = useState('')
  const [observation, setObservation] = useState('')
  const [cargoOptions, setCargoOptions] = useState<string[]>([
    'Técnico',
    'Analista',
    'Engenheiro',
    'Gestor',
    'Estagiário',
    'Assistente Administrativo',
  ])
  const [areaOptions, setAreaOptions] = useState<string[]>([...AREA_OPTIONS])
  const [tipoOptions, setTipoOptions] = useState<string[]>(['Própria', 'Terceira'])
  const [localityOptions, setLocalityOptions] = useState<string[]>([...DEFAULT_LOCALITIES])
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error'
    message: string
  } | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    void api
      .listCatalogOptions()
      .then(({ catalogs }) => {
        const byKey = Object.fromEntries(
          catalogs.map((catalog) => [catalog.key, catalog.options.map((item) => item.value)]),
        ) as Partial<Record<'cargo' | 'area' | 'tipo' | 'localidade', string[]>>

        if (byKey.cargo?.length) setCargoOptions(byKey.cargo)
        if (byKey.area?.length) setAreaOptions(byKey.area)
        if (byKey.tipo?.length) setTipoOptions(byKey.tipo)
        if (byKey.localidade?.length) setLocalityOptions(byKey.localidade)
      })
      .catch(() => {
        // Mantém fallback local se a API estiver indisponível no cadastro público.
      })
  }, [])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (
      !name.trim() ||
      !registration.trim() ||
      !birthDate ||
      !email.trim() ||
      !jobTitle.trim() ||
      !workArea ||
      !employmentType ||
      !edpUnit ||
      !locality ||
      !cpf.trim() ||
      !whatsapp.trim() ||
      !password ||
      !confirmPassword ||
      !observation.trim() ||
      !profilePhoto.trim()
    ) {
      setFeedback({
        type: 'error',
        message: 'Preencha todos os campos obrigatórios antes de enviar o cadastro.',
      })
      return
    }

    if (password !== confirmPassword) {
      setFeedback({
        type: 'error',
        message: 'A confirmação de senha precisa ser igual à senha informada.',
      })
      return
    }

    setSubmitting(true)
    setFeedback(null)

    try {
      await onRegister({
        name: name.trim(),
        registration: registration.trim(),
        birthDate,
        email: email.trim(),
        jobTitle: jobTitle.trim(),
        cpf: cpf.trim(),
        password,
        personalDescription: observation.trim(),
        hobby: '',
        whatsapp: whatsapp.trim(),
        employmentType,
        thirdPartyCompany: '',
        workArea,
        workSubtype: '',
        locality,
        edpUnit,
        profilePhoto,
      })

      const successMessage =
        'Cadastro enviado para aprovação. Aguarde a liberação do ADM para entrar.'
      setName('')
      setRegistration('')
      setBirthDate('')
      setEmail('')
      setJobTitle('')
      setWorkArea('')
      setEmploymentType('')
      setEdpUnit('')
      setLocality('')
      setCpf('')
      setWhatsapp('')
      setPassword('')
      setConfirmPassword('')
      setObservation('')
      setProfilePhoto('')
      setProfilePhotoName('')
      onRegistered(successMessage)
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível concluir o cadastro.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="auth-panel register-panel">
      <header>
        <p className="section-tag">Cadastro</p>
        {activeRoute === 'compras-homologacao' ? (
          <p>
            Este cadastro cria um acesso com perfil Compras. Depois da aprovação
            do ADM, o usuário visualizará somente o formulário fixo de Pedidos de
            Homologação.
          </p>
        ) : null}
      </header>

      {feedback ? (
        <LoginFeedback
          fixed={false}
          type={feedback.type}
          message={feedback.message}
          onClose={() => setFeedback(null)}
        />
      ) : null}

      <form className="form-grid register-grid" onSubmit={handleSubmit} noValidate>
        <label className="register-name-field">
          <span className="required-label">
            <span className="required-mark" aria-hidden="true">
              *
            </span>
            Nome completo
          </span>
          <input
            type="text"
            placeholder="Seu nome completo"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
        </label>

        <label>
          <span className="required-label">
            <span className="required-mark" aria-hidden="true">
              *
            </span>
            Tipo
          </span>
          <select
            value={employmentType}
            onChange={(event) => setEmploymentType(event.target.value)}
            required
          >
            <option value="">Selecione</option>
            {tipoOptions.map((tipo) => (
              <option key={tipo} value={tipo}>
                {tipo}
              </option>
            ))}
          </select>
        </label>

        <label>
          <span className="required-label">
            <span className="required-mark" aria-hidden="true">
              *
            </span>
            Abrangência
          </span>
          <select
            value={edpUnit}
            onChange={(event) => setEdpUnit(event.target.value)}
            required
          >
            <option value="">Selecione</option>
            {EDP_SCOPE_OPTIONS.map((unit) => (
              <option key={unit} value={unit}>
                {unit}
              </option>
            ))}
          </select>
        </label>

        <label>
          <span className="required-label">
            <span className="required-mark" aria-hidden="true">
              *
            </span>
            Área
          </span>
          <select
            value={workArea}
            onChange={(event) => setWorkArea(event.target.value)}
            required
          >
            <option value="">Selecione</option>
            {areaOptions.map((area) => (
              <option key={area} value={area}>
                {area}
              </option>
            ))}
          </select>
        </label>

        <label>
          <span className="required-label">
            <span className="required-mark" aria-hidden="true">
              *
            </span>
            Cargo
          </span>
          <select
            value={jobTitle}
            onChange={(event) => setJobTitle(event.target.value)}
            required
          >
            <option value="">Selecione</option>
            {cargoOptions.map((cargo) => (
              <option key={cargo} value={cargo}>
                {cargo}
              </option>
            ))}
          </select>
        </label>

        <label>
          <span className="required-label">
            <span className="required-mark" aria-hidden="true">
              *
            </span>
            Localidade
          </span>
          <select
            value={locality}
            onChange={(event) => setLocality(event.target.value)}
            required
          >
            <option value="">Selecione</option>
            {localityOptions.map((city) => (
              <option key={city} value={city}>
                {city}
              </option>
            ))}
          </select>
        </label>

        <label>
          <span className="required-label">
            <span className="required-mark" aria-hidden="true">
              *
            </span>
            Matrícula
          </span>
          <input
            type="text"
            placeholder="Sua matrícula"
            value={registration}
            onChange={(event) => setRegistration(event.target.value)}
            required
          />
        </label>

        <label>
          <span className="required-label">
            <span className="required-mark" aria-hidden="true">
              *
            </span>
            Data de nascimento
          </span>
          <input
            type="date"
            value={birthDate}
            onChange={(event) => setBirthDate(event.target.value)}
            required
          />
        </label>

        <label>
          <span className="required-label">
            <span className="required-mark" aria-hidden="true">
              *
            </span>
            E-mail corporativo
          </span>
          <input
            type="email"
            placeholder="nome@edp.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
        </label>

        <label>
          <span className="required-label">
            <span className="required-mark" aria-hidden="true">
              *
            </span>
            CPF
          </span>
          <input
            type="text"
            placeholder="000.000.000-00"
            value={cpf}
            onChange={(event) => setCpf(event.target.value)}
            required
          />
        </label>

        <label>
          <span className="required-label">
            <span className="required-mark" aria-hidden="true">
              *
            </span>
            WhatsApp
          </span>
          <input
            type="tel"
            inputMode="tel"
            placeholder="(00) 00000-0000"
            value={whatsapp}
            onChange={(event) => setWhatsapp(event.target.value)}
            required
          />
        </label>

        <PasswordInput
          id="register-password"
          label="Senha"
          placeholder="Crie sua senha"
          autoComplete="new-password"
          value={password}
          onChange={setPassword}
          required
        />

        <PasswordInput
          id="register-confirm-password"
          label="Confirmar senha"
          placeholder="Repita a senha"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={setConfirmPassword}
          required
        />

        <label className="register-photo-field">
          <span className="required-label">
            <span className="required-mark" aria-hidden="true">
              *
            </span>
            Observação
          </span>
          <textarea
            rows={3}
            value={observation}
            onChange={(event) => setObservation(event.target.value)}
            placeholder="Informe uma observação"
            required
          />
        </label>

        <div className="register-photo-field">
          <span className="required-label">
            <span className="required-mark" aria-hidden="true">
              *
            </span>
            Foto de perfil
          </span>
          <div className="file-picker">
            <input
              id="register-profile-photo"
              className="file-picker-input"
              type="file"
              accept="image/*"
              required={!profilePhoto}
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (!file) {
                  setProfilePhoto('')
                  setProfilePhotoName('')
                  return
                }

                void readImageAsDataUrl(file)
                  .then((dataUrl) => {
                    setProfilePhoto(dataUrl)
                    setProfilePhotoName(file.name)
                    setFeedback(null)
                  })
                  .catch((error: unknown) => {
                    setProfilePhoto('')
                    setProfilePhotoName('')
                    event.target.value = ''
                    setFeedback({
                      type: 'error',
                      message:
                        error instanceof Error
                          ? error.message
                          : 'Não foi possível carregar a foto de perfil.',
                    })
                  })
              }}
            />
            <label htmlFor="register-profile-photo" className="file-picker-button">
              Escolher imagem
            </label>
            <span className="file-picker-name">
              {profilePhotoName || 'Nenhuma imagem selecionada'}
            </span>
          </div>
          {profilePhoto ? (
            <span className="register-photo-preview">
              <img src={profilePhoto} alt="Pré-visualização da foto de perfil" />
            </span>
          ) : null}
        </div>

        <button
          className="primary-button login-enter-button"
          type="submit"
          disabled={submitting}
        >
          {submitting ? 'Enviando cadastro...' : 'Enviar cadastro para aprovação'}
        </button>
      </form>
    </section>
  )
}
