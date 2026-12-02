import type { Request, Response } from 'express'
import ExcelJS from 'exceljs'
import { pool, query } from '../db.js'
import { requireAuth } from '../auth.js'
import { buildRatmPdfFileName, formatRatmLaudoNumber, generateRatmLaudoPdf } from '../ratm-laudo-pdf.js'
import { writeAuditLog } from '../audit.js'
import {
  APROVACAO_TRAIL_STEP,
  ENSAIAR_TRAIL_STEP,
  ENTRADA_TRAIL_STEP,
  SUCATA_TRAIL_STEP,
  normalizedMeterColumnSql,
} from '../lab-trail-status.js'
import { normalizeScheduleMeter } from '../numeric-field-validation.js'

type RatmLaudoRow = {
  id: string
  ratm_number: number
  meter: string
  client: string
  created_at: Date
  status: 'Pendente' | 'Aprovado' | 'Reprovado'
  form_data: Record<string, unknown>
  created_by_user_id?: string | null
  created_by_name?: string | null
  created_by_registration?: string | null
  installation?: string | null
  toi?: string | null
  note?: string | null
  meter_reading?: string | null
  revoked_at?: Date | null
  approved_at?: Date | null
  approved_by_user_id?: string | null
  approved_by_name?: string | null
  approved_by_registration?: string | null
}

function isoTimestamp(value: Date | string | null | undefined) {
  if (value instanceof Date) return value.toISOString()
  if (!value) return new Date(0).toISOString()
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? new Date(0).toISOString() : parsed.toISOString()
}

function mapRatmLaudo(row: RatmLaudoRow) {
  return {
    id: row.id,
    ratmNumber: row.ratm_number,
    meter: row.meter,
    client: row.client,
    createdAt: isoTimestamp(row.created_at),
    status: row.status,
    formData: row.form_data ?? {},
    createdByUserId: row.created_by_user_id,
    createdByName: row.created_by_name || '',
    createdByRegistration: row.created_by_registration || '',
    installation: row.installation || '',
    toi: row.toi || '',
    note: row.note || '',
    meterReading: row.meter_reading || '',
    revokedAt: row.revoked_at ? isoTimestamp(row.revoked_at) : null,
    approvedAt: row.approved_at ? isoTimestamp(row.approved_at) : null,
    approvedByUserId: row.approved_by_user_id ?? null,
    approvedByName: row.approved_by_name || '',
    approvedByRegistration: row.approved_by_registration || '',
  }
}

async function loadLaboratorioMedicaoUser(userId: string | null | undefined) {
  if (!userId) return null
  const result = await query<{
    id: string
    name: string
    registration: string
    work_area: string
    work_subtype: string
    approval_status: string
  }>(
    `SELECT id, name, registration, work_area, work_subtype, approval_status
     FROM users
     WHERE id = $1`,
    [userId],
  )
  const user = result.rows[0]
  if (!user || user.approval_status !== 'approved') return null
  const subtype = (user.work_subtype ?? '')
    .trim()
    .replace(/\u2013/g, '-')
    .replace(/\u2014/g, '-')
  if (user.work_area?.trim() !== 'Medição' || subtype !== 'Laboratório de Medição') return null
  return user
}

function formatPortalUser(user: { name: string; registration: string }) {
  return user.name.trim()
}

function irregularityNotesOf(form: { irregularityNotes?: unknown }) {
  return typeof form.irregularityNotes === 'string' ? form.irregularityNotes.trim() : ''
}

async function meterWasReceived(meterKey: string) {
  const registry = await query(
    `SELECT 1
     FROM meter_registry mr
     WHERE ${normalizedMeterColumnSql('mr')} = $1
       AND mr.received_at IS NOT NULL
     LIMIT 1`,
    [meterKey],
  )
  if (registry.rows[0]) return true

  const schedule = await query(
    `SELECT 1
     FROM meter_schedules ms
     WHERE ${normalizedMeterColumnSql('ms')} = $1
       AND ms.delay_dismissed_at IS NULL
       AND ms.received_at IS NOT NULL
     LIMIT 1`,
    [meterKey],
  )
  return Boolean(schedule.rows[0])
}

async function assayBeforeScheduleMessage(meter: string) {
  const meterKey = normalizeScheduleMeter(meter)
  if (!meterKey) return null
  const result = await query<{ label: string }>(
    `SELECT to_char((ms.scheduled_at AT TIME ZONE 'America/Sao_Paulo')::date, 'DD/MM/YYYY') AS label
     FROM meter_schedules ms
     WHERE ${normalizedMeterColumnSql('ms')} = $1
       AND ms.delay_dismissed_at IS NULL
       AND (ms.scheduled_at AT TIME ZONE 'America/Sao_Paulo')::date
         > (CURRENT_TIMESTAMP AT TIME ZONE 'America/Sao_Paulo')::date
       AND BTRIM(COALESCE(ms.trail_step, '')) NOT IN ($2, $3, 'Pesquisa de satisfação')
     ORDER BY ms.scheduled_at ASC
     LIMIT 1`,
    [meterKey, APROVACAO_TRAIL_STEP, SUCATA_TRAIL_STEP],
  )
  const label = result.rows[0]?.label
  if (!label) return null
  return `O medidor ${meter} está agendado para ${label}. O ensaio só pode ser realizado quando essa data chegar.`
}

async function setMeterProcessStatus(meter: string, status: 'Ensaiado' | 'Aprovado' | 'Recebido') {
  const meterKey = normalizeScheduleMeter(meter)
  if (!meterKey) return
  const trailStep =
    status === 'Aprovado'
      ? SUCATA_TRAIL_STEP
      : status === 'Ensaiado'
        ? APROVACAO_TRAIL_STEP
        : ENSAIAR_TRAIL_STEP
  const scheduleSql =
    status === 'Ensaiado'
      ? `UPDATE meter_schedules
         SET trail_step = $1
         WHERE ${normalizedMeterColumnSql()} = $2
           AND BTRIM(trail_step) IS DISTINCT FROM $3`
      : `UPDATE meter_schedules
         SET trail_step = $1
         WHERE ${normalizedMeterColumnSql()} = $2`
  await query(
    scheduleSql,
    status === 'Ensaiado' ? [trailStep, meterKey, SUCATA_TRAIL_STEP] : [trailStep, meterKey],
  )
  const registrySql =
    status === 'Ensaiado'
      ? `UPDATE meter_registry
         SET status = $1, trail_step = $2
         WHERE ${normalizedMeterColumnSql()} = $3
           AND status IS DISTINCT FROM 'Aprovado'`
      : `UPDATE meter_registry
         SET status = $1, trail_step = $2
         WHERE ${normalizedMeterColumnSql()} = $3`
  await query(registrySql, [status, trailStep, meterKey])
}

async function refreshMeterProcessFromLaudos(meter: string) {
  const active = await findActiveLaudosForMeter(meter)
  if (active.some((row) => row.status === 'Aprovado')) {
    await setMeterProcessStatus(meter, 'Aprovado')
    return
  }
  if (active.some((row) => row.status === 'Pendente')) {
    await setMeterProcessStatus(meter, 'Ensaiado')
    return
  }
  const meterKey = normalizeScheduleMeter(meter)
  if (meterKey && (await meterWasReceived(meterKey))) {
    await setMeterProcessStatus(meter, 'Recebido')
    return
  }
  if (!meterKey) return
  await query(
    `UPDATE meter_schedules
     SET trail_step = $1
     WHERE ${normalizedMeterColumnSql()} = $2
       AND received_at IS NULL`,
    [ENTRADA_TRAIL_STEP, meterKey],
  )
  await query(
    `UPDATE meter_registry
     SET status = 'Agendado', trail_step = $1
     WHERE ${normalizedMeterColumnSql()} = $2
       AND received_at IS NULL`,
    [ENTRADA_TRAIL_STEP, meterKey],
  )
}

function normalizedMeterSql(column: string) {
  return `LPAD(RIGHT(REGEXP_REPLACE(${column}, '[^0-9]', '', 'g'), 8), 8, '0')`
}

async function revokeActiveLaudosForMeter(meter: string, exceptId?: string) {
  const normalized = normalizeScheduleMeter(meter)
  if (!normalized) return
  await query(
    `UPDATE ratm_laudos
     SET revoked_at = NOW()
     WHERE revoked_at IS NULL
       AND status = 'Pendente'
       AND ${normalizedMeterSql('meter')} = $1
       AND ($2::text IS NULL OR id <> $2)`,
    [normalized, exceptId ?? null],
  )
}

async function findActiveLaudosForMeter(meter: string) {
  const normalized = normalizeScheduleMeter(meter)
  if (!normalized) return [] as Array<{ id: string; status: string }>
  const result = await query<{ id: string; status: string }>(
    `SELECT id, status
     FROM ratm_laudos
     WHERE revoked_at IS NULL
       AND ${normalizedMeterSql('meter')} = $1`,
    [normalized],
  )
  return result.rows
}

function currentRatmYear() {
  return Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
    }).format(new Date()),
  )
}

async function nextRatmNumber() {
  const result = await query<{ last_number: string }>(
    `INSERT INTO ratm_laudo_year_counters (year, last_number)
     VALUES ($1, 1)
     ON CONFLICT (year) DO UPDATE
     SET last_number = ratm_laudo_year_counters.last_number + 1
     RETURNING last_number`,
    [currentRatmYear()],
  )
  return Number(result.rows[0]?.last_number ?? 1)
}

export async function listRatmLaudos(req: Request, res: Response) {
  const meter =
    typeof req.query.meter === 'string' && req.query.meter.trim()
      ? req.query.meter.trim()
      : ''
  const includeForm = Boolean(meter) || req.query.includeForm === '1'
  const params: unknown[] = []
  let meterFilter = ''
  if (meter) {
    params.push(normalizeScheduleMeter(meter))
    meterFilter = `WHERE ${normalizedMeterSql('r.meter')} = $1`
  }

  const formSelect = includeForm ? 'r.form_data' : `'{}'::jsonb`
  const sql = `SELECT r.id, r.ratm_number, r.meter, r.client, r.created_at, r.status,
            r.created_by_user_id, r.revoked_at, r.approved_at, r.approved_by_user_id,
            ${formSelect} AS form_data,
            u.name AS created_by_name,
            u.registration AS created_by_registration,
            aprovador.name AS approved_by_name,
            aprovador.registration AS approved_by_registration,
            ms.installation,
            ms.toi,
            ms.note
     FROM ratm_laudos r
     LEFT JOIN users u ON u.id = r.created_by_user_id
     LEFT JOIN users aprovador ON aprovador.id = r.approved_by_user_id
     LEFT JOIN LATERAL (
       SELECT installation, toi, note
       FROM meter_schedules
       WHERE ${normalizedMeterSql('meter')} = ${normalizedMeterSql('r.meter')}
       ORDER BY created_at DESC
       LIMIT 1
     ) ms ON true
     ${meterFilter}
     ORDER BY r.created_at DESC`
  let result
  try {
    result = await query<RatmLaudoRow>(sql, params)
  } catch (error) {
    console.error('Falha ao listar laudos de RATM com o agendamento.', error)
    result = await query<RatmLaudoRow>(
      `SELECT r.id, r.ratm_number, r.meter, r.client, r.created_at, r.status,
              r.created_by_user_id, r.revoked_at, r.approved_at, r.approved_by_user_id,
              ${formSelect} AS form_data,
              u.name AS created_by_name,
              u.registration AS created_by_registration,
              aprovador.name AS approved_by_name,
              aprovador.registration AS approved_by_registration
       FROM ratm_laudos r
       LEFT JOIN users u ON u.id = r.created_by_user_id
       LEFT JOIN users aprovador ON aprovador.id = r.approved_by_user_id
       ${meterFilter}
       ORDER BY r.created_at DESC`,
      params,
    )
  }

  res.json({ laudos: result.rows.map(mapRatmLaudo) })
}

function sheetText(value: unknown) {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

function formText(form: Record<string, unknown>, key: string) {
  return sheetText(form[key])
}

function personLabel(name: unknown, registration: unknown) {
  const person = sheetText(name)
  const id = sheetText(registration)
  if (person && id) return `${person} (${id})`
  return person || id
}

function formatSheetDate(value: Date | string | null | undefined) {
  if (!value) return ''
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(date)
}

const APPROVED_LAUDO_SQL = `SELECT r.id, r.ratm_number, r.meter, r.client, r.created_at, r.status,
            r.form_data, r.revoked_at, r.approved_at,
            u.name AS created_by_name,
            u.registration AS created_by_registration,
            aprovador.name AS approved_by_name,
            aprovador.registration AS approved_by_registration,
            ms.installation,
            ms.toi,
            ms.note
     FROM ratm_laudos r
     LEFT JOIN users u ON u.id = r.created_by_user_id
     LEFT JOIN users aprovador ON aprovador.id = r.approved_by_user_id
     LEFT JOIN LATERAL (
       SELECT installation, toi, note
       FROM meter_schedules
       WHERE ${normalizedMeterSql('meter')} = ${normalizedMeterSql('r.meter')}
       ORDER BY created_at DESC
       LIMIT 1
     ) ms ON true
     WHERE r.status = 'Aprovado' AND r.revoked_at IS NULL
     ORDER BY r.created_at DESC`

const APPROVED_LAUDO_SQL_FALLBACK = `SELECT r.id, r.ratm_number, r.meter, r.client, r.created_at, r.status,
            r.form_data, r.revoked_at, r.approved_at,
            u.name AS created_by_name,
            u.registration AS created_by_registration,
            aprovador.name AS approved_by_name,
            aprovador.registration AS approved_by_registration
     FROM ratm_laudos r
     LEFT JOIN users u ON u.id = r.created_by_user_id
     LEFT JOIN users aprovador ON aprovador.id = r.approved_by_user_id
     WHERE r.status = 'Aprovado' AND r.revoked_at IS NULL
     ORDER BY r.created_at DESC`

function approvedLaudoRow(row: RatmLaudoRow) {
  const form = row.form_data ?? {}
  const first = (...values: unknown[]) => values.map(sheetText).find(Boolean) ?? ''
  return {
    Laudo: formatRatmLaudoNumber(row.ratm_number, isoTimestamp(row.created_at)),
    Medidor: row.meter,
    Cliente: first(form.client, row.client),
    Instalação: first(form.installation, row.installation),
    TOI: first(form.toi, row.toi),
    Nota: first(form.note, row.note),
    CSD: formText(form, 'csd'),
    Modelo: formText(form, 'meterModelName'),
    Fabricante: formText(form, 'meterModelManufacturer'),
    Tipo: formText(form, 'meterModelMeterType'),
    Tensão: formText(form, 'meterModelVoltage'),
    Corrente: formText(form, 'meterModelCurrent'),
    'Fios / elementos': formText(form, 'meterModelWiresElements'),
    'Classe de exatidão': formText(form, 'meterModelAccuracyClass'),
    Constante: formText(form, 'meterModelConstant'),
    'Data do ensaio': formText(form, 'scheduleLabel') || formText(form, 'scheduleDate'),
    'Ensaio realizado por': personLabel(row.created_by_name, row.created_by_registration),
    'Colaborador 1': personLabel(form.fieldCollaborator1Name, form.fieldCollaborator1Registration),
    'Colaborador 2': personLabel(form.fieldCollaborator2Name, form.fieldCollaborator2Registration),
    'Cliente acompanhou': formText(form, 'clientAccompanied'),
    'Pedido de análise': formText(form, 'analysisRequest'),
    'Teste visual': formText(form, 'visualTest'),
    Dielétrico: formText(form, 'dielectric'),
    'Lacre do invólucro': formText(form, 'enclosureSeal'),
    'Lacre confere com TOI': formText(form, 'sealMatchesToi'),
    'Lacre 1': formText(form, 'seal1'),
    'Status lacre 1': formText(form, 'seal1Status'),
    'Lacre 2': formText(form, 'seal2'),
    'Status lacre 2': formText(form, 'seal2Status'),
    Leitura: formText(form, 'meterReading'),
    'Banco de ensaio': formText(form, 'testBench'),
    'Carga nominal ativa': formText(form, 'cn'),
    'Carga indutiva ativa': formText(form, 'ci'),
    'Carga pequena ativa': formText(form, 'cp'),
    'Carga nominal reativa indutiva': formText(form, 'cnRi'),
    'Carga nominal reativa capacitiva': formText(form, 'cnRc'),
    Marcha: formText(form, 'march'),
    Registrador: formText(form, 'recorder'),
    'Fase interrompida': formText(form, 'interruptedPhase') || formText(form, 'interruptedPhaseOption'),
    'Medidor quebrado': formText(form, 'brokenMeter'),
    'Display apagado': formText(form, 'displayOff'),
    'Acesso ao interior': formText(form, 'meterInteriorAccess'),
    'Bobina danificada': formText(form, 'damagedCoil'),
    'Visualmente em ordem': formText(form, 'apparentlyInOrder'),
    'Reprovado dielétrico': formText(form, 'dielectricFailed'),
    'Corpo estranho': formText(form, 'foreignBodyInMeter'),
    Irregularidade: formText(form, 'irregularityCode'),
    'Observações da irregularidade': formText(form, 'irregularityNotes'),
    'Observações de laboratório': formText(form, 'laboratoryNotes'),
    'Gerado em': formatSheetDate(row.created_at),
    'Aprovado em': formatSheetDate(row.approved_at),
    'Aprovado por': personLabel(row.approved_by_name, row.approved_by_registration),
  }
}

export async function downloadApprovedRatmLaudosExcel(_req: Request, res: Response) {
  let result
  try {
    result = await query<RatmLaudoRow>(APPROVED_LAUDO_SQL)
  } catch (error) {
    console.error('Falha ao exportar laudos aprovados com o agendamento.', error)
    result = await query<RatmLaudoRow>(APPROVED_LAUDO_SQL_FALLBACK)
  }

  const rows = result.rows.map(approvedLaudoRow)
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Relatórios aprovados')
  const headers = Object.keys(rows[0] ?? approvedLaudoRow({
    id: '',
    ratm_number: 0,
    meter: '',
    client: '',
    created_at: new Date(0),
    status: 'Aprovado',
    form_data: {},
  }))
  sheet.columns = headers.map((header) => ({
    header,
    key: header,
    width: Math.min(42, Math.max(header.length + 2, 16)),
  }))
  for (const row of rows) sheet.addRow(row)
  sheet.getRow(1).font = { bold: true }
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: Math.max(rows.length + 1, 1), column: headers.length },
  }
  sheet.views = [{ state: 'frozen', ySplit: 1 }]

  const buffer = await workbook.xlsx.writeBuffer()
  const stamp = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="relatorios-aprovados-${stamp}.xlsx"`,
  )
  res.send(Buffer.from(buffer))
}

export async function getRatmLaudo(req: Request, res: Response) {
  const id = typeof req.params.id === 'string' ? req.params.id : ''
  const result = await query<RatmLaudoRow>(
    `SELECT r.id, r.ratm_number, r.meter, r.client, r.created_at, r.status, r.form_data,
            r.created_by_user_id, r.revoked_at, r.approved_at, r.approved_by_user_id,
            u.name AS created_by_name,
            u.registration AS created_by_registration,
            aprovador.name AS approved_by_name,
            aprovador.registration AS approved_by_registration,
            ms.installation,
            ms.toi,
            ms.note
     FROM ratm_laudos r
     LEFT JOIN users u ON u.id = r.created_by_user_id
     LEFT JOIN users aprovador ON aprovador.id = r.approved_by_user_id
     LEFT JOIN LATERAL (
       SELECT installation, toi, note
       FROM meter_schedules
       WHERE ${normalizedMeterSql('meter')} = ${normalizedMeterSql('r.meter')}
       ORDER BY created_at DESC
       LIMIT 1
     ) ms ON true
     WHERE r.id = $1`,
    [id],
  )
  const row = result.rows[0]
  if (!row) {
    res.status(404).json({ error: 'Laudo não encontrado.' })
    return
  }
  res.json({ laudo: mapRatmLaudo(row) })
}

export async function createRatmLaudos(req: Request, res: Response) {
  const forms = req.body?.forms

  if (!Array.isArray(forms) || forms.length === 0) {
    res.status(400).json({ error: 'Informe os formulários RATM para gerar os laudos.' })
    return
  }

  const assayUser = await loadLaboratorioMedicaoUser(req.user?.id)
  if (!assayUser) {
    res.status(403).json({
      error: 'Somente usuários do Laboratório de Medição podem realizar o ensaio.',
    })
    return
  }

  const batchId = Date.now()
  const createdLaudos = []

  for (let index = 0; index < forms.length; index += 1) {
    const form = forms[index] as { meter?: string; client?: string; irregularityNotes?: unknown }

    if (!form.meter?.trim()) {
      res.status(400).json({ error: `Informe o medidor no RATM ${index + 1}.` })
      return
    }

    if (!irregularityNotesOf(form)) {
      res.status(400).json({
        error: `Preencha as observações da irregularidade no RATM ${index + 1}.`,
      })
      return
    }

    const id = `laudo-${batchId}-${index + 1}`
    const meter = form.meter.trim()
    const clientName =
      typeof form.client === 'string' ? form.client.trim().toLocaleUpperCase('pt-BR') : ''
    form.client = clientName
    const client = clientName || 'Não informado'

    const meterKey = normalizeScheduleMeter(meter)
    const received = meterKey ? await meterWasReceived(meterKey) : false

    if (!received) {
      res.status(409).json({
        error: `O medidor ${meter} ainda não foi recebido pela entrada em massa da DEMM.`,
      })
      return
    }

    const earlyAssay = await assayBeforeScheduleMessage(meter)
    if (earlyAssay) {
      res.status(409).json({ error: earlyAssay })
      return
    }

    const activeLaudos = await findActiveLaudosForMeter(meter)
    if (activeLaudos.some((row) => row.status === 'Aprovado')) {
      res.status(409).json({
        error: `O medidor ${meter} já possui laudo aprovado e não pode ser substituído.`,
      })
      return
    }

    const hasPendingLaudo = activeLaudos.some((row) => row.status === 'Pendente')
    if (hasPendingLaudo && req.body?.replacePending !== true) {
      res.status(409).json({
        error: 'Esse medidor já foi ensaiado, deseja substituir o relatório?',
        code: 'replace_pending_laudo',
      })
      return
    }

    await revokeActiveLaudosForMeter(meter)

    const ratmNumber = await nextRatmNumber()
    const result = await query<RatmLaudoRow>(
      `INSERT INTO ratm_laudos (
        id, ratm_number, meter, client, status, form_data, created_by_user_id
      ) VALUES ($1, $2, $3, $4, 'Pendente', $5::jsonb, $6)
      RETURNING *`,
      [id, ratmNumber, meter, client, JSON.stringify(forms[index]), assayUser.id],
    )

    createdLaudos.push(mapRatmLaudo(result.rows[0]))
    await setMeterProcessStatus(meter, 'Ensaiado')
    const draftKey = normalizeScheduleMeter(meter)
    if (draftKey) {
      await query(`DELETE FROM ratm_assay_drafts WHERE meter_key = $1`, [draftKey])
    }
  }

  await writeAuditLog(req, {
    action: 'create',
    entityType: 'ratm_laudo',
    summary: `${createdLaudos.length} laudo(s) RATM criado(s)`,
    newData: {
      laudos: createdLaudos.map((laudo) => ({
        id: laudo.id,
        ratmNumber: laudo.ratmNumber,
        meter: laudo.meter,
        client: laudo.client,
      })),
    },
  })

  res.status(201).json({ laudos: createdLaudos })
}

export async function updateRatmLaudo(req: Request, res: Response) {
  const id = typeof req.params.id === 'string' ? req.params.id : ''
  const form = req.body?.formData as
    | { meter?: string; client?: string; irregularityNotes?: unknown }
    | undefined

  if (!form || typeof form !== 'object') {
    res.status(400).json({ error: 'Informe os dados do laudo para edição.' })
    return
  }

  if (!form.meter?.trim()) {
    res.status(400).json({ error: 'Informe o medidor antes de salvar.' })
    return
  }

  if (!irregularityNotesOf(form)) {
    res.status(400).json({ error: 'Preencha as observações da irregularidade antes de seguir.' })
    return
  }

  const previous = await query<RatmLaudoRow>(
    'SELECT * FROM ratm_laudos WHERE id = $1 AND status = $2',
    [id, 'Pendente'],
  )

  if (!previous.rows[0]) {
    res.status(404).json({ error: 'Laudo pendente não encontrado para edição.' })
    return
  }

  if (previous.rows[0].revoked_at) {
    res.status(400).json({ error: 'Laudo revogado não pode ser alterado.' })
    return
  }

  await revokeActiveLaudosForMeter(form.meter.trim(), id)

  if (typeof form.client === 'string') {
    form.client = form.client.trim().toLocaleUpperCase('pt-BR')
  }

  const result = await query<RatmLaudoRow>(
    `UPDATE ratm_laudos
     SET form_data = $1::jsonb,
         meter = $2,
         client = $3
     WHERE id = $4 AND status = 'Pendente'
     RETURNING *`,
    [
      JSON.stringify(form),
      form.meter.trim(),
      form.client?.trim().toLocaleUpperCase('pt-BR') || 'Não informado',
      id,
    ],
  )

  if (!result.rows[0]) {
    res.status(404).json({ error: 'Laudo pendente não encontrado para edição.' })
    return
  }

  const laudo = mapRatmLaudo(result.rows[0])

  await writeAuditLog(req, {
    action: 'update',
    entityType: 'ratm_laudo',
    entityId: laudo.id,
    summary: `Laudo RATM ${laudo.ratmNumber} editado (medidor ${laudo.meter})`,
    oldData: mapRatmLaudo(previous.rows[0]),
    newData: laudo,
  })

  res.json({ laudo })
}

export async function redoRatmLaudo(req: Request, res: Response) {
  const id = typeof req.params.id === 'string' ? req.params.id : ''
  const assayUser = await loadLaboratorioMedicaoUser(req.user?.id)
  if (!assayUser) {
    res.status(403).json({
      error: 'Somente usuários do Laboratório de Medição podem refazer o RATM.',
    })
    return
  }

  const previous = await query<RatmLaudoRow>('SELECT * FROM ratm_laudos WHERE id = $1', [id])
  const source = previous.rows[0]
  if (!source) {
    res.status(404).json({ error: 'Laudo não encontrado.' })
    return
  }
  if (source.revoked_at) {
    res.status(409).json({ error: 'Esse laudo já está revogado.' })
    return
  }
  if (source.status !== 'Aprovado') {
    res.status(409).json({ error: 'Só é possível refazer um laudo aprovado.' })
    return
  }

  const incoming = req.body?.formData
  const form = (
    incoming && typeof incoming === 'object' ? { ...incoming } : { ...source.form_data }
  ) as { meter?: string; client?: string; irregularityNotes?: unknown }

  if (!form.meter?.trim()) {
    res.status(400).json({ error: 'Informe o medidor antes de gerar o novo RATM.' })
    return
  }

  if (!irregularityNotesOf(form)) {
    res.status(400).json({ error: 'Preencha as observações da irregularidade antes de seguir.' })
    return
  }

  const meter = form.meter.trim()
  if (typeof form.client === 'string') {
    form.client = form.client.trim().toLocaleUpperCase('pt-BR')
  }
  const client = (typeof form.client === 'string' ? form.client.trim() : '') || 'Não informado'
  form.meter = meter
  form.client = client

  const active = await findActiveLaudosForMeter(meter)
  if (active.some((row) => row.status === 'Aprovado' && row.id !== source.id)) {
    res.status(409).json({
      error: `O medidor ${meter} já possui outro laudo aprovado.`,
    })
    return
  }

  const normalized = normalizeScheduleMeter(meter)
  if (!normalized) {
    res.status(400).json({ error: 'Informe o medidor antes de gerar o novo RATM.' })
    return
  }

  const earlyAssay = await assayBeforeScheduleMessage(meter)
  if (earlyAssay) {
    res.status(409).json({ error: earlyAssay })
    return
  }

  const clientDb = await pool.connect()
  let revokedRow: RatmLaudoRow | undefined
  let createdRow: RatmLaudoRow | undefined
  try {
    await clientDb.query('BEGIN')
    const revoked = await clientDb.query<RatmLaudoRow>(
      `UPDATE ratm_laudos
       SET revoked_at = NOW()
       WHERE id = $1 AND status = 'Aprovado' AND revoked_at IS NULL
       RETURNING *`,
      [source.id],
    )
    revokedRow = revoked.rows[0]
    if (!revokedRow) {
      await clientDb.query('ROLLBACK')
      res.status(409).json({ error: 'Não foi possível revogar o laudo aprovado.' })
      return
    }

    await clientDb.query(
      `UPDATE ratm_laudos
       SET revoked_at = NOW()
       WHERE revoked_at IS NULL
         AND status = 'Pendente'
         AND ${normalizedMeterSql('meter')} = $1`,
      [normalized],
    )

    const numberResult = await clientDb.query<{ last_number: string }>(
      `INSERT INTO ratm_laudo_year_counters (year, last_number)
       VALUES ($1, 1)
       ON CONFLICT (year) DO UPDATE
       SET last_number = ratm_laudo_year_counters.last_number + 1
       RETURNING last_number`,
      [currentRatmYear()],
    )
    const ratmNumber = Number(numberResult.rows[0]?.last_number ?? 1)
    const created = await clientDb.query<RatmLaudoRow>(
      `INSERT INTO ratm_laudos (
        id, ratm_number, meter, client, status, form_data, created_by_user_id
      ) VALUES ($1, $2, $3, $4, 'Pendente', $5::jsonb, $6)
      RETURNING *`,
      [
        `laudo-${Date.now()}-redo`,
        ratmNumber,
        meter,
        client,
        JSON.stringify(form),
        assayUser.id,
      ],
    )
    createdRow = created.rows[0]
    await clientDb.query('COMMIT')
  } catch (error) {
    await clientDb.query('ROLLBACK')
    throw error
  } finally {
    clientDb.release()
  }

  if (!revokedRow || !createdRow) {
    res.status(500).json({ error: 'Não foi possível refazer o RATM.' })
    return
  }

  await refreshMeterProcessFromLaudos(meter)
  if (normalizeScheduleMeter(source.meter) !== normalized) {
    await refreshMeterProcessFromLaudos(source.meter)
  }
  await query(`DELETE FROM ratm_assay_drafts WHERE meter_key = $1`, [normalized])

  const laudo = mapRatmLaudo({
    ...createdRow,
    created_by_name: assayUser.name,
    created_by_registration: assayUser.registration,
  })
  const revokedLaudo = mapRatmLaudo(revokedRow)

  await writeAuditLog(req, {
    action: 'create',
    entityType: 'ratm_laudo',
    entityId: laudo.id,
    summary: `Laudo RATM ${laudo.ratmNumber} refeito a partir do laudo ${source.ratm_number} (medidor ${laudo.meter}). O laudo anterior foi revogado.`,
    oldData: mapRatmLaudo(source),
    newData: { laudo, revokedLaudo },
  })

  res.status(201).json({ laudo, revokedLaudo })
}

function isValidCpf(value: string) {
  if (!/^\d{11}$/.test(value) || /^(\d)\1{10}$/.test(value)) return false
  const check = (length: number) => {
    let sum = 0
    for (let index = 0; index < length; index += 1) {
      sum += Number(value[index]) * (length + 1 - index)
    }
    const result = (sum * 10) % 11
    return (result === 10 ? 0 : result) === Number(value[length])
  }
  return check(9) && check(10)
}

function imageDataUrlError(value: string, label: string, maxChars: number) {
  if (!value || value.length > maxChars) return `${label} inválida.`
  if (!/^data:image\/(png|jpeg|jpg);base64,[a-z0-9+/=\r\n]+$/i.test(value)) {
    return `${label} inválida.`
  }
  return ''
}

export async function approveRatmLaudo(req: Request, res: Response) {
  const { id } = req.params
  const clientPresent = req.body?.clientPresent
  const satisfactionWhatsapp =
    typeof req.body?.satisfactionWhatsapp === 'string'
      ? req.body.satisfactionWhatsapp.replace(/\D/g, '')
      : ''
  const clientDocumentPhoto =
    typeof req.body?.clientDocumentPhoto === 'string' ? req.body.clientDocumentPhoto.trim() : ''
  const clientSignature =
    typeof req.body?.clientSignature === 'string' ? req.body.clientSignature.trim() : ''
  const clientCpf = typeof req.body?.clientCpf === 'string' ? req.body.clientCpf.replace(/\D/g, '') : ''

  if (clientPresent !== 'Sim' && clientPresent !== 'Não') {
    res.status(400).json({ error: 'Informe se o cliente acompanhou (Sim ou Não).' })
    return
  }

  if (clientPresent === 'Sim') {
    const normalizedWhatsapp =
      satisfactionWhatsapp.length === 10 || satisfactionWhatsapp.length === 11
        ? `55${satisfactionWhatsapp}`
        : satisfactionWhatsapp

    if (normalizedWhatsapp.length < 12 || normalizedWhatsapp.length > 13) {
      res.status(400).json({ error: 'Informe um número de WhatsApp válido para enviar a pesquisa.' })
      return
    }

    const photoError = imageDataUrlError(clientDocumentPhoto, 'A foto do documento', 2_500_000)
    if (photoError) {
      res.status(400).json({ error: photoError })
      return
    }
    const signatureError = imageDataUrlError(clientSignature, 'A assinatura', 1_500_000)
    if (signatureError) {
      res.status(400).json({ error: signatureError })
      return
    }
    if (!isValidCpf(clientCpf)) {
      res.status(400).json({ error: 'Informe um CPF válido.' })
      return
    }
  }

  const existing = await query<RatmLaudoRow>(
    'SELECT * FROM ratm_laudos WHERE id = $1 AND status = $2',
    [id, 'Pendente'],
  )

  if (!existing.rows[0]) {
    res.status(404).json({ error: 'Laudo pendente não encontrado para aprovação.' })
    return
  }

  if (existing.rows[0].revoked_at) {
    res.status(400).json({ error: 'Laudo revogado não pode ser aprovado.' })
    return
  }

  if (req.user?.role === 'admin') {
    res.status(403).json({ error: 'O administrador não pode aprovar o laudo.' })
    return
  }

  const approver = await loadLaboratorioMedicaoUser(req.user?.id)
  if (!approver) {
    res.status(403).json({
      error: 'Somente usuários do Laboratório de Medição podem aprovar o laudo.',
    })
    return
  }

  const assayUser = await loadLaboratorioMedicaoUser(existing.rows[0].created_by_user_id)
  if (!assayUser) {
    res.status(403).json({
      error: 'O ensaio precisa ter sido realizado por um usuário do Laboratório de Medição.',
    })
    return
  }

  if (approver.id === assayUser.id) {
    res.status(403).json({
      error: 'Quem realizou o ensaio não pode aprovar o próprio laudo.',
    })
    return
  }

  const storedForm = existing.rows[0].form_data
  const formRecord =
    storedForm && typeof storedForm === 'object' && !Array.isArray(storedForm)
      ? storedForm
      : {}
  const formData = {
    ...formRecord,
    clientAccompanied: clientPresent,
    ratmApprovedBy: formatPortalUser(approver),
    clientDocumentPhoto: clientPresent === 'Sim' ? clientDocumentPhoto : '',
    clientCpf: clientPresent === 'Sim' ? clientCpf : '',
    clientSignature: clientPresent === 'Sim' ? clientSignature : '',
    satisfactionWhatsapp:
      clientPresent === 'Sim'
        ? satisfactionWhatsapp.length === 10 || satisfactionWhatsapp.length === 11
          ? `55${satisfactionWhatsapp}`
          : satisfactionWhatsapp
        : '',
  }

  const result = await query<RatmLaudoRow>(
    `UPDATE ratm_laudos
     SET status = 'Aprovado',
         form_data = $1::jsonb,
         approved_by_user_id = $2,
         approved_at = NOW()
     WHERE id = $3 AND status = 'Pendente'
     RETURNING *`,
    [JSON.stringify(formData), approver.id, id],
  )

  const laudo = mapRatmLaudo(result.rows[0])
  await setMeterProcessStatus(laudo.meter, 'Aprovado')
  const auditLaudo = {
    ...laudo,
    formData: {
      ...laudo.formData,
      clientDocumentPhoto: laudo.formData.clientDocumentPhoto ? '[foto]' : '',
      clientSignature: laudo.formData.clientSignature ? '[assinatura]' : '',
    },
  }

  await writeAuditLog(req, {
    action: 'approve',
    entityType: 'ratm_laudo',
    entityId: laudo.id,
    summary: `Laudo RATM ${laudo.ratmNumber} aprovado`,
    oldData: mapRatmLaudo(existing.rows[0]),
    newData: auditLaudo,
    metadata: { clientPresent },
  })

  res.json({ laudo })
}

export async function downloadRatmLaudoPdf(req: Request, res: Response) {
  const { id } = req.params

  try {
    const result = await query<RatmLaudoRow>(
      `SELECT r.*,
              u.name AS created_by_name,
              u.registration AS created_by_registration,
              ms.installation,
              ms.toi,
              ms.note
       FROM ratm_laudos r
       LEFT JOIN users u ON u.id = r.created_by_user_id
       LEFT JOIN LATERAL (
         SELECT installation, toi, note
         FROM meter_schedules
         WHERE ${normalizedMeterSql('meter')} = ${normalizedMeterSql('r.meter')}
         ORDER BY created_at DESC
         LIMIT 1
       ) ms ON true
       WHERE r.id = $1`,
      [id],
    )

    if (!result.rows[0]) {
      res.status(404).json({ error: 'Laudo não encontrado.' })
      return
    }

    const laudo = mapRatmLaudo(result.rows[0])
    const filename = buildRatmPdfFileName(laudo)
    const laudoId = typeof id === 'string' ? id : id[0]
    const requestedName = typeof req.params.filename === 'string' ? req.params.filename : ''
    if (requestedName !== filename) {
      res.redirect(302, `/api/ratm-laudos/${encodeURIComponent(laudoId)}/pdf/${encodeURIComponent(filename)}`)
      return
    }

    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    )
    await generateRatmLaudoPdf(laudo, res)
  } catch (error) {
    console.error('Erro ao gerar PDF do laudo:', error)

    if (!res.headersSent) {
      res.status(500).json({ error: 'Não foi possível gerar o laudo em PDF.' })
    }
  }
}

export async function getRatmAssayDraft(req: Request, res: Response) {
  const meter = typeof req.query.meter === 'string' ? req.query.meter.trim() : ''
  const meterKey = normalizeScheduleMeter(meter)
  if (!meterKey) {
    res.json({ draft: null })
    return
  }

  const result = await query<{
    form_data: Record<string, unknown>
    updated_at: Date
  }>(
    `SELECT form_data, updated_at FROM ratm_assay_drafts WHERE meter_key = $1`,
    [meterKey],
  )
  const row = result.rows[0]
  res.json({
    draft: row
      ? {
          meter: meterKey,
          formData: row.form_data,
          updatedAt: row.updated_at.toISOString(),
        }
      : null,
  })
}

export async function saveRatmAssayDraft(req: Request, res: Response) {
  const meter = typeof req.body?.meter === 'string' ? req.body.meter.trim() : ''
  const formData = req.body?.formData
  const meterKey = normalizeScheduleMeter(meter)
  if (!meterKey || !formData || typeof formData !== 'object') {
    res.status(400).json({ error: 'Informe o medidor e o preenchimento do ensaio.' })
    return
  }

  await query(
    `INSERT INTO ratm_assay_drafts (meter_key, form_data, updated_by_user_id, updated_at)
     VALUES ($1, $2::jsonb, $3, NOW())
     ON CONFLICT (meter_key) DO UPDATE
     SET form_data = EXCLUDED.form_data,
         updated_by_user_id = EXCLUDED.updated_by_user_id,
         updated_at = NOW()`,
    [meterKey, JSON.stringify(formData), req.user?.id ?? null],
  )
  res.json({ ok: true })
}

export async function deleteRatmLaudo(req: Request, res: Response) {
  const { id } = req.params

  const existing = await query<RatmLaudoRow>(
    `SELECT id, ratm_number, meter, client, status, created_at
     FROM ratm_laudos
     WHERE id = $1`,
    [id],
  )
  const row = existing.rows[0]
  if (!row) {
    res.status(404).json({ error: 'Laudo não encontrado.' })
    return
  }

  await query(`DELETE FROM ratm_laudos WHERE id = $1`, [id])
  await refreshMeterProcessFromLaudos(row.meter)

  const number = formatRatmLaudoNumber(row.ratm_number, row.created_at.toISOString())
  await writeAuditLog(req, {
    action: 'delete',
    entityType: 'ratm_laudo',
    entityId: row.id,
    summary: `Excluiu o laudo ${number} do medidor ${row.meter}.`,
    oldData: {
      id: row.id,
      ratmNumber: row.ratm_number,
      meter: row.meter,
      client: row.client,
      status: row.status,
    },
  })

  res.json({ ok: true, id: row.id })
}

export async function deleteRatmAssayDraft(req: Request, res: Response) {
  const meter = typeof req.query.meter === 'string' ? req.query.meter.trim() : ''
  const meterKey = normalizeScheduleMeter(meter)
  if (meterKey) {
    await query(`DELETE FROM ratm_assay_drafts WHERE meter_key = $1`, [meterKey])
  }
  res.json({ ok: true })
}

export const ratmLaudoRoutes = {
  list: [requireAuth, listRatmLaudos],
  excel: [requireAuth, downloadApprovedRatmLaudosExcel],
  create: [requireAuth, createRatmLaudos],
  update: [requireAuth, updateRatmLaudo],
  approve: [requireAuth, approveRatmLaudo],
  pdf: [requireAuth, downloadRatmLaudoPdf],
}
