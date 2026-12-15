import type { Request, Response } from 'express'
import type { PoolClient } from 'pg'
import * as XLSX from 'xlsx'
import { query, pool } from '../db.js'
import { writeAuditLog } from '../audit.js'
import { buildCertificado } from '../analisador-calibracao.js'
import {
  calibrationYear,
  identificacaoLaudoInicial,
  nextIdentificacaoLaudo,
  proximoNumeroCertificado,
} from '../analisador-laudo-id.js'
import { sendAnalisadorLaudoPdf, type AnalisadorLaudoPdfInput } from '../analisador-laudo-pdf.js'
import { sendAnalisadorEtiquetasPdf } from '../analisador-etiqueta-pdf.js'

const ENSAIO_EXCEL_VOLTAGES = ['127V', '220V'] as const
const ENSAIO_EXCEL_TESTES = [1, 2, 3, 4, 5] as const
const ENSAIO_EXCEL_FASES = [
  { key: 'FA', padrao: 'padrao_fase_a', equipamento: 'equipamento_fase_a' },
  { key: 'FB', padrao: 'padrao_fase_b', equipamento: 'equipamento_fase_b' },
  { key: 'FC', padrao: 'padrao_fase_c', equipamento: 'equipamento_fase_c' },
] as const

function toExcelNumber(value: unknown): number | '' {
  if (value == null || value === '') return ''
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : ''
}

export type AnalisadorModeloCatalogEntry = {
  modelo: string
  fabricante: string
  classe: string
  vn: string
  vmax: string
  instrumento: string
}

export const ANALISADOR_MODELO_CATALOG: AnalisadorModeloCatalogEntry[] = [
  { modelo: 'P300', fabricante: 'IMS', classe: '0,50%', vn: '70V', vmax: '300V', instrumento: 'MEDIDOR REGISTRADOR DE TENSÃO - MERT' },
  { modelo: 'P600', fabricante: 'IMS', classe: '0,50%', vn: '70V', vmax: '300V', instrumento: 'MEDIDOR REGISTRADOR DE TENSÃO - MERT' },
  { modelo: 'RE7000', fabricante: 'EMBRASUL', classe: '0,20%', vn: '70V', vmax: '500V', instrumento: 'MEDIDOR REGISTRADOR DE TENSÃO - MERT' },
  { modelo: 'RV4080', fabricante: 'EMBRASUL', classe: '0,20%', vn: '85V', vmax: '300V', instrumento: 'MEDIDOR REGISTRADOR DE TENSÃO - MERT' },
  { modelo: 'RV5', fabricante: 'EMBRASUL', classe: '0,50%', vn: '80V', vmax: '300V', instrumento: 'MEDIDOR REGISTRADOR DE TENSÃO - MERT' },
  { modelo: 'RE7080', fabricante: 'EMBRASUL', classe: '0,20%', vn: '70V', vmax: '300V', instrumento: 'MEDIDOR REGISTRADOR DE TENSÃO - MERT' },
  { modelo: 'P700', fabricante: 'IMS', classe: '0,20%', vn: '70V', vmax: '300V', instrumento: 'MEDIDOR REGISTRADOR DE TENSÃO - MERT' },
]

function findModeloCatalogEntry(modelo: string) {
  return ANALISADOR_MODELO_CATALOG.find(
    (entry) => entry.modelo.toLowerCase() === modelo.toLowerCase(),
  )
}

type AnalisadorTensaoRow = {
  id: string
  equipment_number: string
  numero_serie: string
  identificacao_laudo: string
  modelo: string
  fabricante: string
  classe: string
  vn: string
  vmax: string
  instrumento: string
  primeira_calibracao: boolean
  data_ultima_calibracao: string | null
  resultado_ultima_calibracao: 'Aprovado' | 'Reprovado' | null
  created_by_user_id: string | null
  created_by_name: string | null
  created_by_registration: string | null
  created_at: Date
}

function mapAnalisador(row: AnalisadorTensaoRow) {
  return {
    id: row.id,
    equipmentNumber: row.equipment_number,
    numeroSerie: row.numero_serie,
    identificacaoLaudo: row.identificacao_laudo,
    modelo: row.modelo,
    fabricante: row.fabricante,
    classe: row.classe,
    vn: row.vn,
    vmax: row.vmax,
    instrumento: row.instrumento,
    primeiraCalibracao: row.primeira_calibracao,
    dataUltimaCalibracao: row.data_ultima_calibracao,
    resultadoUltimaCalibracao: row.resultado_ultima_calibracao,
    createdByUserId: row.created_by_user_id,
    createdByName: row.created_by_name,
    createdByRegistration: row.created_by_registration,
    createdAt: row.created_at.toISOString(),
  }
}

type EnsaioIdentificacaoRow = {
  ensaio_id: string
  created_at: Date
  identificacao_laudo: string | null
}

async function assignIdentificacaoLaudos(client: PoolClient, analisadorId: string) {
  const locked = await client.query<{
    identificacao_laudo: string
    identificacao_laudo_base: string
  }>(
    `SELECT identificacao_laudo, identificacao_laudo_base
     FROM analisadores_tensao
     WHERE id = $1
     FOR UPDATE`,
    [analisadorId],
  )
  const analyzer = locked.rows[0]
  if (!analyzer) return

  const ensaios = await client.query<EnsaioIdentificacaoRow>(
    `SELECT ensaio_id,
            MIN(created_at) AS created_at,
            MAX(NULLIF(btrim(identificacao_laudo), '')) AS identificacao_laudo
     FROM analisador_tensao_ensaio_medicoes
     WHERE analisador_id = $1
     GROUP BY ensaio_id
     ORDER BY MIN(created_at) ASC, ensaio_id ASC`,
    [analisadorId],
  )
  if (!ensaios.rows.length) return

  const stored = analyzer.identificacao_laudo.trim()
  let base = analyzer.identificacao_laudo_base.trim()
  const numbered = ensaios.rows.some((ensaio) => ensaio.identificacao_laudo)
  if (!base && !numbered) base = stored

  let previous = base || stored
  let latest = stored

  for (const ensaio of ensaios.rows) {
    const existing = ensaio.identificacao_laudo?.trim() || ''
    if (existing) {
      previous = existing
      latest = existing
      continue
    }

    const issued = nextIdentificacaoLaudo(previous, calibrationYear(new Date(ensaio.created_at)))
    previous = issued
    latest = issued
    await client.query(
      `UPDATE analisador_tensao_ensaio_medicoes
       SET identificacao_laudo = $3
       WHERE analisador_id = $1 AND ensaio_id = $2 AND btrim(identificacao_laudo) = ''`,
      [analisadorId, ensaio.ensaio_id, issued],
    )
  }

  await client.query(
    `UPDATE analisadores_tensao
     SET identificacao_laudo = $2,
         identificacao_laudo_base = CASE
           WHEN btrim(identificacao_laudo_base) = '' THEN $3
           ELSE identificacao_laudo_base
         END
     WHERE id = $1`,
    [analisadorId, latest, base],
  )
}

async function ensureIdentificacaoLaudos(analisadorIds: string[]) {
  const ids = [...new Set(analisadorIds.filter(Boolean))]
  if (!ids.length) return
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    for (const id of ids) {
      await assignIdentificacaoLaudos(client, id)
    }
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

async function analisadoresComLaudoPendente() {
  const pending = await query<{ analisador_id: string }>(
    `SELECT DISTINCT analisador_id
     FROM analisador_tensao_ensaio_medicoes
     WHERE btrim(identificacao_laudo) = ''`,
  )
  return pending.rows.map((row) => row.analisador_id)
}

export async function listAnalisadorModelos(_req: Request, res: Response) {
  res.json({ modelos: ANALISADOR_MODELO_CATALOG })
}

export async function listAnalisadoresTensao(_req: Request, res: Response) {
  await ensureIdentificacaoLaudos(await analisadoresComLaudoPendente())
  const result = await query<AnalisadorTensaoRow>(
    `SELECT a.id, a.equipment_number, a.numero_serie, a.identificacao_laudo, a.modelo,
            a.fabricante, a.classe, a.vn, a.vmax, a.instrumento, a.primeira_calibracao,
            a.data_ultima_calibracao::text AS data_ultima_calibracao,
            a.resultado_ultima_calibracao,
            a.created_by_user_id, a.created_at,
            u.name AS created_by_name,
            u.registration AS created_by_registration
     FROM analisadores_tensao a
     LEFT JOIN users u ON u.id = a.created_by_user_id
     ORDER BY a.created_at DESC`,
  )
  res.json({ analisadores: result.rows.map(mapAnalisador) })
}

export async function createAnalisadorTensao(req: Request, res: Response) {
  const user = req.user
  if (!user) {
    res.status(401).json({ error: 'Não autenticado.' })
    return
  }

  const numeroSerie =
    typeof req.body?.numeroSerie === 'string' ? req.body.numeroSerie.trim() : ''
  const modelo = typeof req.body?.modelo === 'string' ? req.body.modelo.trim() : ''

  if (!numeroSerie || !modelo) {
    res.status(400).json({ error: 'Informe número de série e modelo.' })
    return
  }

  const catalogEntry = findModeloCatalogEntry(modelo)
  if (!catalogEntry) {
    res.status(400).json({ error: 'Modelo não reconhecido.' })
    return
  }

  const existing = await query<{ id: string }>(
    `SELECT id FROM analisadores_tensao WHERE numero_serie = $1 LIMIT 1`,
    [numeroSerie],
  )
  if (existing.rows.length) {
    res.status(409).json({ error: 'Já existe um analisador cadastrado com esse número de série.' })
    return
  }

  const primeiraCalibracao = req.body?.primeiraCalibracao === true
  const dataUltimaCalibracaoRaw =
    typeof req.body?.dataUltimaCalibracao === 'string'
      ? req.body.dataUltimaCalibracao.trim()
      : ''

  const resultadoUltimaCalibracaoRaw =
    typeof req.body?.resultadoUltimaCalibracao === 'string'
      ? req.body.resultadoUltimaCalibracao.trim()
      : ''

  if (!primeiraCalibracao && !dataUltimaCalibracaoRaw) {
    res.status(400).json({
      error: 'Informe a data da última calibração ou marque primeira calibração.',
    })
    return
  }

  if (
    !primeiraCalibracao &&
    resultadoUltimaCalibracaoRaw !== 'Aprovado' &&
    resultadoUltimaCalibracaoRaw !== 'Reprovado'
  ) {
    res.status(400).json({
      error: 'Informe o resultado da última calibração (Aprovado ou Reprovado).',
    })
    return
  }

  const dataUltimaCalibracao = primeiraCalibracao ? null : dataUltimaCalibracaoRaw
  const resultadoUltimaCalibracao = primeiraCalibracao
    ? null
    : (resultadoUltimaCalibracaoRaw as 'Aprovado' | 'Reprovado')

  const anoCalibracao = primeiraCalibracao
    ? calibrationYear(new Date())
    : Number(dataUltimaCalibracaoRaw.slice(0, 4))
  if (!Number.isInteger(anoCalibracao) || anoCalibracao < 2000) {
    res.status(400).json({ error: 'Informe uma data de calibração válida.' })
    return
  }

  const id = `at-${Date.now()}`
  const client = await pool.connect()
  let insert
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(814202641)')
    const usados = await client.query<{ laudo: string }>(
      `SELECT identificacao_laudo AS laudo FROM analisadores_tensao
       UNION ALL
       SELECT identificacao_laudo_base FROM analisadores_tensao
       UNION ALL
       SELECT identificacao_laudo FROM analisador_tensao_ensaio_medicoes`,
    )
    const numeros = usados.rows.flatMap((row) => {
      const match = String(row.laudo ?? '').match(/\/(\d+)$/)
      return match ? [Number(match[1])] : []
    })
    const identificacaoLaudo = identificacaoLaudoInicial(
      primeiraCalibracao,
      anoCalibracao,
      proximoNumeroCertificado(numeros),
    )
    const equipmentNumber = await client.query<{ n: string }>(
      `SELECT nextval('analisador_tensao_seq')::text AS n`,
    )
    insert = await client.query<
      Omit<AnalisadorTensaoRow, 'created_by_name' | 'created_by_registration'>
    >(
      `INSERT INTO analisadores_tensao (
         id, equipment_number, numero_serie, identificacao_laudo, identificacao_laudo_base,
         modelo, fabricante, classe, vn, vmax, instrumento, primeira_calibracao,
         data_ultima_calibracao, resultado_ultima_calibracao, created_by_user_id
       )
       VALUES ($1, $2, $3, $4, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       RETURNING id, equipment_number, numero_serie, identificacao_laudo, modelo, fabricante,
         classe, vn, vmax, instrumento, primeira_calibracao,
         data_ultima_calibracao::text AS data_ultima_calibracao, resultado_ultima_calibracao,
         created_by_user_id, created_at`,
      [
        id,
        `AT-${String(equipmentNumber.rows[0].n).padStart(5, '0')}`,
        numeroSerie,
        identificacaoLaudo,
        catalogEntry.modelo,
        catalogEntry.fabricante,
        catalogEntry.classe,
        catalogEntry.vn,
        catalogEntry.vmax,
        catalogEntry.instrumento,
        primeiraCalibracao,
        dataUltimaCalibracao,
        resultadoUltimaCalibracao,
        user.id,
      ],
    )
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    if ((error as { code?: string }).code === '23505') {
      res
        .status(409)
        .json({ error: 'Já existe um analisador cadastrado com esse número de série.' })
      return
    }
    throw error
  } finally {
    client.release()
  }

  const analisador = mapAnalisador({
    ...insert.rows[0],
    created_by_name: null,
    created_by_registration: user.registration,
  })

  await writeAuditLog(req, {
    action: 'create',
    entityType: 'analisador_tensao',
    entityId: analisador.id,
    summary: `Analisador de tensão ${analisador.equipmentNumber} cadastrado`,
    newData: analisador,
  })

  res.status(201).json({ analisador })
}

type EnsaioMedicaoRow = {
  analisadorId: string
  voltage: '127V' | '220V'
  testeNumero: number
  padraoFaseA: number
  padraoFaseB: number
  padraoFaseC: number
  equipamentoFaseA: number
  equipamentoFaseB: number
  equipamentoFaseC: number
}

function parseEnsaioRows(body: unknown): EnsaioMedicaoRow[] | null {
  if (!body || typeof body !== 'object' || !Array.isArray((body as { rows?: unknown }).rows)) {
    return null
  }
  const rawRows = (body as { rows: unknown[] }).rows
  const rows: EnsaioMedicaoRow[] = []

  for (const raw of rawRows) {
    if (!raw || typeof raw !== 'object') return null
    const r = raw as Record<string, unknown>

    const numericFields = [
      'padraoFaseA',
      'padraoFaseB',
      'padraoFaseC',
      'equipamentoFaseA',
      'equipamentoFaseB',
      'equipamentoFaseC',
    ] as const

    const parsedNumbers: Record<(typeof numericFields)[number], number> = {} as never
    for (const field of numericFields) {
      const value = typeof r[field] === 'number' ? r[field] : Number(r[field])
      if (typeof value !== 'number' || !Number.isFinite(value)) return null
      parsedNumbers[field] = value as number
    }

    if (typeof r.analisadorId !== 'string' || !r.analisadorId.trim()) return null
    if (r.voltage !== '127V' && r.voltage !== '220V') return null
    const testeNumero = Number(r.testeNumero)
    if (!Number.isInteger(testeNumero) || testeNumero < 1 || testeNumero > 5) return null

    rows.push({
      analisadorId: r.analisadorId,
      voltage: r.voltage,
      testeNumero,
      ...parsedNumbers,
    })
  }

  return rows
}

export async function registrarEnsaioAnalisadores(req: Request, res: Response) {
  const user = req.user
  if (!user) {
    res.status(401).json({ error: 'Não autenticado.' })
    return
  }

  const rows = parseEnsaioRows(req.body)
  if (!rows || !rows.length) {
    res.status(400).json({ error: 'Dados de ensaio inválidos.' })
    return
  }

  const analisadorIds = [...new Set(rows.map((row) => row.analisadorId))]

  const existing = await query<{ id: string }>(
    `SELECT id FROM analisadores_tensao WHERE id = ANY($1::text[])`,
    [analisadorIds],
  )
  const existingIds = new Set(existing.rows.map((row) => row.id))
  const missing = analisadorIds.filter((id) => !existingIds.has(id))
  if (missing.length) {
    res.status(404).json({ error: 'Um ou mais analisadores não foram encontrados.' })
    return
  }

  const ensaioId = `ens-${Date.now()}`

  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    for (const row of rows) {
      await client.query(
        `INSERT INTO analisador_tensao_ensaio_medicoes (
           ensaio_id, analisador_id, voltage, teste_numero,
           padrao_fase_a, padrao_fase_b, padrao_fase_c,
           equipamento_fase_a, equipamento_fase_b, equipamento_fase_c,
           created_by_user_id
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          ensaioId,
          row.analisadorId,
          row.voltage,
          row.testeNumero,
          row.padraoFaseA,
          row.padraoFaseB,
          row.padraoFaseC,
          row.equipamentoFaseA,
          row.equipamentoFaseB,
          row.equipamentoFaseC,
          user.id,
        ],
      )
    }

    for (const analisadorId of analisadorIds) {
      const certificado = buildCertificado(rows.filter((row) => row.analisadorId === analisadorId))
      await client.query(
        `UPDATE analisadores_tensao
         SET primeira_calibracao = FALSE,
             data_ultima_calibracao = CURRENT_DATE,
             resultado_ultima_calibracao = $2
         WHERE id = $1`,
        [analisadorId, certificado?.resultado ?? null],
      )
      await assignIdentificacaoLaudos(client, analisadorId)
    }

    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }

  const updated = await query<AnalisadorTensaoRow>(
    `SELECT a.id, a.equipment_number, a.numero_serie, a.identificacao_laudo, a.modelo,
            a.fabricante, a.classe, a.vn, a.vmax, a.instrumento, a.primeira_calibracao,
            a.data_ultima_calibracao::text AS data_ultima_calibracao,
            a.resultado_ultima_calibracao,
            a.created_by_user_id, a.created_at,
            u.name AS created_by_name,
            u.registration AS created_by_registration
     FROM analisadores_tensao a
     LEFT JOIN users u ON u.id = a.created_by_user_id
     WHERE a.id = ANY($1::text[])`,
    [analisadorIds],
  )

  const analisadores = updated.rows.map(mapAnalisador)

  await writeAuditLog(req, {
    action: 'update',
    entityType: 'analisador_tensao',
    entityId: ensaioId,
    summary: `Ensaio registrado para ${analisadorIds.length} analisador(es) de tensão, com laudo de calibração`,
    newData: { ensaioId, analisadorIds, rowCount: rows.length },
  })

  res.json({ analisadores })
}

type EnsaioMedicaoDbRow = {
  voltage: '127V' | '220V'
  teste_numero: number
  padrao_fase_a: string
  padrao_fase_b: string
  padrao_fase_c: string
  equipamento_fase_a: string
  equipamento_fase_b: string
  equipamento_fase_c: string
}

function formatRealizadoPor(name: string | null | undefined, registration: string | null | undefined) {
  const person = name?.trim()
  if (person) return person
  const matricula = registration?.trim()
  return matricula || '—'
}

export async function getAnalisadorEnsaioMedicoes(req: Request, res: Response) {
  const id = typeof req.params.id === 'string' ? req.params.id : ''

  const analisador = await query<{ id: string }>(
    `SELECT id FROM analisadores_tensao WHERE id = $1`,
    [id],
  )
  if (!analisador.rows[0]) {
    res.status(404).json({ error: 'Analisador não encontrado.' })
    return
  }

  const latest = await query<{ ensaio_id: string }>(
    `SELECT ensaio_id FROM analisador_tensao_ensaio_medicoes
     WHERE analisador_id = $1
     ORDER BY created_at DESC
     LIMIT 1`,
    [id],
  )

  if (!latest.rows[0]) {
    res.json({ ensaioId: null, realizadoPor: null, medicoes: [] })
    return
  }

  const ensaioId = latest.rows[0].ensaio_id

  const responsavel = await query<{ created_by_name: string | null; created_by_registration: string | null }>(
    `SELECT u.name AS created_by_name, u.registration AS created_by_registration
     FROM analisador_tensao_ensaio_medicoes m
     LEFT JOIN users u ON u.id = m.created_by_user_id
     WHERE m.analisador_id = $1 AND m.ensaio_id = $2
     LIMIT 1`,
    [id, ensaioId],
  )

  const result = await query<EnsaioMedicaoDbRow>(
    `SELECT voltage, teste_numero, padrao_fase_a, padrao_fase_b, padrao_fase_c,
            equipamento_fase_a, equipamento_fase_b, equipamento_fase_c
     FROM analisador_tensao_ensaio_medicoes
     WHERE analisador_id = $1 AND ensaio_id = $2
     ORDER BY voltage ASC, teste_numero ASC`,
    [id, ensaioId],
  )

  res.json({
    ensaioId,
    realizadoPor: formatRealizadoPor(
      responsavel.rows[0]?.created_by_name,
      responsavel.rows[0]?.created_by_registration,
    ),
    medicoes: result.rows.map((row) => ({
      voltage: row.voltage,
      testeNumero: row.teste_numero,
      padraoFaseA: row.padrao_fase_a,
      padraoFaseB: row.padrao_fase_b,
      padraoFaseC: row.padrao_fase_c,
      equipamentoFaseA: row.equipamento_fase_a,
      equipamentoFaseB: row.equipamento_fase_b,
      equipamentoFaseC: row.equipamento_fase_c,
    })),
  })
}

async function loadAnalisadorCertificado(
  id: string,
  ensaioId: string,
): Promise<{ ok: true; laudo: AnalisadorLaudoPdfInput } | { ok: false; status: number; error: string }> {
  await ensureIdentificacaoLaudos([id])

  const analisador = await query<AnalisadorTensaoRow>(
    `SELECT a.id, a.equipment_number, a.numero_serie, a.identificacao_laudo, a.modelo,
            a.fabricante, a.classe, a.vn, a.vmax, a.instrumento, a.primeira_calibracao,
            a.data_ultima_calibracao::text AS data_ultima_calibracao,
            a.resultado_ultima_calibracao,
            a.created_by_user_id, a.created_at,
            u.name AS created_by_name,
            u.registration AS created_by_registration
     FROM analisadores_tensao a
     LEFT JOIN users u ON u.id = a.created_by_user_id
     WHERE a.id = $1`,
    [id],
  )
  const row = analisador.rows[0]
  if (!row) return { ok: false, status: 404, error: 'Analisador não encontrado.' }

  const latest = ensaioId
    ? await query<{ ensaio_id: string; data_calibracao: string; identificacao_laudo: string | null }>(
        `SELECT ensaio_id,
                (MIN(created_at) AT TIME ZONE 'America/Sao_Paulo')::date::text AS data_calibracao,
                MAX(NULLIF(btrim(identificacao_laudo), '')) AS identificacao_laudo
         FROM analisador_tensao_ensaio_medicoes
         WHERE analisador_id = $1 AND ensaio_id = $2
         GROUP BY ensaio_id`,
        [id, ensaioId],
      )
    : await query<{ ensaio_id: string; data_calibracao: string | null; identificacao_laudo: string | null }>(
        `SELECT ensaio_id, NULL::text AS data_calibracao, identificacao_laudo
         FROM analisador_tensao_ensaio_medicoes
         WHERE analisador_id = $1
         ORDER BY created_at DESC
         LIMIT 1`,
        [id],
      )
  if (!latest.rows[0]) {
    return { ok: false, status: 404, error: 'Nenhum ensaio registrado para esse analisador.' }
  }

  const medicoes = await query<EnsaioMedicaoDbRow>(
    `SELECT voltage, teste_numero, padrao_fase_a, padrao_fase_b, padrao_fase_c,
            equipamento_fase_a, equipamento_fase_b, equipamento_fase_c
     FROM analisador_tensao_ensaio_medicoes
     WHERE analisador_id = $1 AND ensaio_id = $2
     ORDER BY voltage ASC, teste_numero ASC`,
    [id, latest.rows[0].ensaio_id],
  )
  const certificado = buildCertificado(
    medicoes.rows.map((medicao) => ({
      voltage: medicao.voltage,
      testeNumero: medicao.teste_numero,
      padraoFaseA: medicao.padrao_fase_a,
      padraoFaseB: medicao.padrao_fase_b,
      padraoFaseC: medicao.padrao_fase_c,
      equipamentoFaseA: medicao.equipamento_fase_a,
      equipamentoFaseB: medicao.equipamento_fase_b,
      equipamentoFaseC: medicao.equipamento_fase_c,
    })),
  )
  if (!certificado) {
    return { ok: false, status: 400, error: 'O ensaio não tem as cinco leituras de 127 V e 220 V.' }
  }

  const responsavel = await query<{ created_by_name: string | null; created_by_registration: string | null }>(
    `SELECT u.name AS created_by_name, u.registration AS created_by_registration
     FROM analisador_tensao_ensaio_medicoes m
     LEFT JOIN users u ON u.id = m.created_by_user_id
     WHERE m.analisador_id = $1 AND m.ensaio_id = $2
     LIMIT 1`,
    [id, latest.rows[0].ensaio_id],
  )
  const aprovador = await query<{ name: string | null }>(
    `SELECT u.name
     FROM analisador_tensao_ensaio_aprovacoes ap
     JOIN users u ON u.id = ap.decided_by_user_id
     WHERE ap.analisador_id = $1 AND ap.ensaio_id = $2 AND ap.status = 'Aprovado'
     LIMIT 1`,
    [id, latest.rows[0].ensaio_id],
  )

  return {
    ok: true,
    laudo: {
      numeroSerie: row.numero_serie,
      equipmentNumber: row.equipment_number,
      identificacaoLaudo: latest.rows[0].identificacao_laudo?.trim() || row.identificacao_laudo,
      modelo: row.modelo,
      fabricante: row.fabricante,
      classe: row.classe,
      vn: row.vn,
      vmax: row.vmax,
      instrumento: row.instrumento,
      dataCalibracao: latest.rows[0].data_calibracao || row.data_ultima_calibracao,
      realizadoPor: formatRealizadoPor(
        responsavel.rows[0]?.created_by_name,
        responsavel.rows[0]?.created_by_registration,
      ),
      aprovadoPor: aprovador.rows[0]?.name?.trim() || '—',
      certificado,
    },
  }
}

export async function downloadAnalisadorLaudo(req: Request, res: Response) {
  const id = typeof req.params.id === 'string' ? req.params.id : ''
  const ensaioId = typeof req.query.ensaioId === 'string' ? req.query.ensaioId.trim() : ''
  const loaded = await loadAnalisadorCertificado(id, ensaioId)
  if (!loaded.ok) {
    res.status(loaded.status).json({ error: loaded.error })
    return
  }
  res.setHeader('X-Identificacao-Laudo', loaded.laudo.identificacaoLaudo.replace(/[\r\n]/g, ''))
  sendAnalisadorLaudoPdf(res, loaded.laudo)
}

function publicOrigin(req: Request) {
  const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim()
  const forwardedHost = req.get('x-forwarded-host')?.split(',')[0]?.trim()
  const proto = forwardedProto || req.protocol || 'https'
  const host = forwardedHost || req.get('host') || ''
  return `${proto}://${host}`
}

export async function downloadPublicAnalisadorCertificado(req: Request, res: Response) {
  const id = typeof req.params.analisadorId === 'string' ? req.params.analisadorId.trim() : ''
  const ensaioId = typeof req.params.ensaioId === 'string' ? req.params.ensaioId.trim() : ''
  if (!id || !ensaioId) {
    res.status(400).json({ error: 'Certificado inválido.' })
    return
  }
  const loaded = await loadAnalisadorCertificado(id, ensaioId)
  if (!loaded.ok) {
    res.status(loaded.status).json({ error: loaded.error })
    return
  }
  sendAnalisadorLaudoPdf(res, loaded.laudo)
}

export async function downloadAnalisadorEtiquetas(req: Request, res: Response) {
  const raw = Array.isArray(req.body?.ensaios) ? req.body.ensaios : []
  const ensaios = raw
    .map((item: { analisadorId?: unknown; ensaioId?: unknown }) => ({
      analisadorId: typeof item?.analisadorId === 'string' ? item.analisadorId.trim() : '',
      ensaioId: typeof item?.ensaioId === 'string' ? item.ensaioId.trim() : '',
    }))
    .filter((item: { analisadorId: string; ensaioId: string }) => item.analisadorId && item.ensaioId)

  if (!ensaios.length) {
    res.status(400).json({ error: 'Selecione ao menos um ensaio.' })
    return
  }
  if (ensaios.length > 80) {
    res.status(400).json({ error: 'Selecione no máximo 80 ensaios por vez.' })
    return
  }

  const origin = publicOrigin(req)
  const etiquetas = []
  for (const item of ensaios) {
    const approval = await query<{ status: string }>(
      `SELECT status
       FROM analisador_tensao_ensaio_aprovacoes
       WHERE analisador_id = $1 AND ensaio_id = $2`,
      [item.analisadorId, item.ensaioId],
    )
    if (approval.rows[0]?.status !== 'Aprovado') {
      res.status(400).json({ error: 'Só é possível gerar etiqueta de laudo aprovado.' })
      return
    }
    const loaded = await loadAnalisadorCertificado(item.analisadorId, item.ensaioId)
    if (!loaded.ok) {
      res.status(loaded.status).json({ error: loaded.error })
      return
    }
    etiquetas.push({
      numeroSerie: loaded.laudo.numeroSerie,
      identificacaoLaudo: loaded.laudo.identificacaoLaudo,
      dataCalibracao: loaded.laudo.dataCalibracao,
      resultado: loaded.laudo.certificado.resultado,
      certificadoUrl: `${origin}/api/public/analisador-certificado/${encodeURIComponent(item.analisadorId)}/${encodeURIComponent(item.ensaioId)}`,
    })
  }

  await sendAnalisadorEtiquetasPdf(res, etiquetas)
}

type EnsaioSessaoDbRow = {
  ensaio_id: string
  analisador_id: string
  numero_serie: string
  created_at: Date
  created_by_user_id: string | null
  created_by_name: string | null
  created_by_registration: string | null
  identificacao_laudo: string | null
  approval_status: 'Aprovado' | 'Reprovado' | null
  approval_justification: string | null
  decided_at: Date | null
  decided_by_user_id: string | null
  decided_by_name: string | null
}

export async function listEnsaiosRealizados(_req: Request, res: Response) {
  await ensureIdentificacaoLaudos(await analisadoresComLaudoPendente())
  const result = await query<EnsaioSessaoDbRow>(
    `SELECT m.ensaio_id,
            a.id AS analisador_id,
            a.numero_serie,
            COALESCE(
              MAX(NULLIF(btrim(m.identificacao_laudo), '')),
              MAX(NULLIF(btrim(a.identificacao_laudo), ''))
            ) AS identificacao_laudo,
            MIN(m.created_at) AS created_at,
            m.created_by_user_id,
            u.name AS created_by_name,
            u.registration AS created_by_registration,
            ap.status AS approval_status,
            ap.justification AS approval_justification,
            ap.decided_at,
            ap.decided_by_user_id,
            decider.name AS decided_by_name
     FROM analisador_tensao_ensaio_medicoes m
     JOIN analisadores_tensao a ON a.id = m.analisador_id
     LEFT JOIN users u ON u.id = m.created_by_user_id
     LEFT JOIN analisador_tensao_ensaio_aprovacoes ap
       ON ap.ensaio_id = m.ensaio_id AND ap.analisador_id = a.id
     LEFT JOIN users decider ON decider.id = ap.decided_by_user_id
     GROUP BY m.ensaio_id, a.id, a.numero_serie, m.created_by_user_id, u.name, u.registration,
              ap.status, ap.justification, ap.decided_at, ap.decided_by_user_id, decider.name
     ORDER BY MIN(m.created_at) DESC, a.numero_serie ASC`,
  )

  const medicoes = await query<
    EnsaioMedicaoDbRow & { ensaio_id: string; analisador_id: string }
  >(
    `SELECT ensaio_id, analisador_id, voltage, teste_numero,
            padrao_fase_a, padrao_fase_b, padrao_fase_c,
            equipamento_fase_a, equipamento_fase_b, equipamento_fase_c
     FROM analisador_tensao_ensaio_medicoes`,
  )
  const medicoesPorEnsaio = new Map<string, EnsaioMedicaoDbRow[]>()
  for (const row of medicoes.rows) {
    const key = `${row.ensaio_id}:${row.analisador_id}`
    const list = medicoesPorEnsaio.get(key) ?? []
    list.push(row)
    medicoesPorEnsaio.set(key, list)
  }

  res.json({
    ensaios: result.rows.map((row) => {
      const certificado = buildCertificado(
        (medicoesPorEnsaio.get(`${row.ensaio_id}:${row.analisador_id}`) ?? []).map((medicao) => ({
          voltage: medicao.voltage,
          testeNumero: medicao.teste_numero,
          padraoFaseA: medicao.padrao_fase_a,
          padraoFaseB: medicao.padrao_fase_b,
          padraoFaseC: medicao.padrao_fase_c,
          equipamentoFaseA: medicao.equipamento_fase_a,
          equipamentoFaseB: medicao.equipamento_fase_b,
          equipamentoFaseC: medicao.equipamento_fase_c,
        })),
      )
      return {
        ensaioId: row.ensaio_id,
        analisadorId: row.analisador_id,
        numeroSerie: row.numero_serie,
        identificacaoLaudo: row.identificacao_laudo?.trim() || '',
        createdAt: row.created_at.toISOString(),
        createdByUserId: row.created_by_user_id,
        createdByName: row.created_by_name,
        createdByRegistration: row.created_by_registration,
        resultado: certificado?.resultado ?? null,
        approvalStatus: row.approval_status ?? 'Pendente',
        approvalJustification: row.approval_justification ?? '',
        decidedAt: row.decided_at?.toISOString() ?? null,
        decidedByUserId: row.decided_by_user_id,
        decidedByName: row.decided_by_name,
      }
    }),
  })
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
  const subtype = (user.work_subtype ?? '').trim().replace(/\u2013/g, '-').replace(/\u2014/g, '-')
  if (user.work_area?.trim() !== 'Medição' || subtype !== 'Laboratório de Medição') return null
  return user
}

export async function decidirEnsaioAnalisador(req: Request, res: Response) {
  const ensaioId = typeof req.params.ensaioId === 'string' ? req.params.ensaioId.trim() : ''
  const analisadorId =
    typeof req.body?.analisadorId === 'string' ? req.body.analisadorId.trim() : ''
  const decision = req.body?.decision
  const justification =
    typeof req.body?.justification === 'string' ? req.body.justification.trim() : ''

  if (!ensaioId || !analisadorId) {
    res.status(400).json({ error: 'Informe o ensaio e o analisador.' })
    return
  }
  if (decision !== 'Aprovado' && decision !== 'Reprovado') {
    res.status(400).json({ error: 'Informe se o laudo será aprovado ou reprovado.' })
    return
  }
  if (decision === 'Reprovado' && justification.length < 5) {
    res.status(400).json({ error: 'Informe a justificativa da reprovação (mínimo de 5 caracteres).' })
    return
  }
  if (req.user?.role === 'admin') {
    res.status(403).json({ error: 'O administrador não pode aprovar o laudo.' })
    return
  }

  const approver = await loadLaboratorioMedicaoUser(req.user?.id)
  if (!approver) {
    res.status(403).json({
      error: 'Somente usuários do Laboratório de Medição podem decidir o laudo.',
    })
    return
  }

  const sessao = await query<{ created_by_user_id: string | null; numero_serie: string }>(
    `SELECT m.created_by_user_id, a.numero_serie
     FROM analisador_tensao_ensaio_medicoes m
     JOIN analisadores_tensao a ON a.id = m.analisador_id
     WHERE m.ensaio_id = $1 AND m.analisador_id = $2
     LIMIT 1`,
    [ensaioId, analisadorId],
  )
  const row = sessao.rows[0]
  if (!row) {
    res.status(404).json({ error: 'Ensaio não encontrado para aprovação.' })
    return
  }
  if (row.created_by_user_id && row.created_by_user_id === approver.id) {
    res.status(403).json({
      error: 'Quem realizou o ensaio não pode aprovar o próprio laudo.',
    })
    return
  }

  const existing = await query<{ status: string }>(
    `SELECT status
     FROM analisador_tensao_ensaio_aprovacoes
     WHERE ensaio_id = $1 AND analisador_id = $2`,
    [ensaioId, analisadorId],
  )
  if (existing.rows[0]) {
    res.status(409).json({ error: 'Este laudo já foi decidido.' })
    return
  }

  const saved = await query<{
    status: 'Aprovado' | 'Reprovado'
    justification: string
    decided_at: Date
    decided_by_user_id: string | null
    decided_by_name: string | null
  }>(
    `INSERT INTO analisador_tensao_ensaio_aprovacoes (
       ensaio_id, analisador_id, status, justification, decided_by_user_id
     ) VALUES ($1, $2, $3, $4, $5)
     RETURNING status, justification, decided_at, decided_by_user_id,
       (SELECT name FROM users WHERE id = decided_by_user_id) AS decided_by_name`,
    [ensaioId, analisadorId, decision, decision === 'Reprovado' ? justification : '', approver.id],
  )
  const decisionRow = saved.rows[0]

  await writeAuditLog(req, {
    action: decision === 'Aprovado' ? 'approve' : 'reject',
    entityType: 'analisador_tensao',
    entityId: ensaioId,
    summary:
      decision === 'Aprovado'
        ? `Laudo do analisador ${row.numero_serie} aprovado`
        : `Laudo do analisador ${row.numero_serie} reprovado`,
    newData: {
      ensaioId,
      analisadorId,
      numeroSerie: row.numero_serie,
      status: decision,
      justification: decision === 'Reprovado' ? justification : '',
    },
  })

  res.json({
    ensaioId,
    analisadorId,
    approvalStatus: decisionRow.status,
    approvalJustification: decisionRow.justification,
    decidedAt: decisionRow.decided_at.toISOString(),
    decidedByUserId: decisionRow.decided_by_user_id,
    decidedByName: decisionRow.decided_by_name,
  })
}

type EnsaioSessaoMedicaoDbRow = EnsaioMedicaoDbRow & {
  id: number
  numero_serie: string
  created_by_name: string | null
  created_by_registration: string | null
}

export async function getEnsaioSessaoMedicoes(req: Request, res: Response) {
  const ensaioId = typeof req.params.ensaioId === 'string' ? req.params.ensaioId : ''

  const result = await query<EnsaioSessaoMedicaoDbRow>(
    `SELECT m.id, a.numero_serie, u.name AS created_by_name, u.registration AS created_by_registration,
            m.voltage, m.teste_numero,
            m.padrao_fase_a, m.padrao_fase_b, m.padrao_fase_c,
            m.equipamento_fase_a, m.equipamento_fase_b, m.equipamento_fase_c
     FROM analisador_tensao_ensaio_medicoes m
     JOIN analisadores_tensao a ON a.id = m.analisador_id
     LEFT JOIN users u ON u.id = m.created_by_user_id
     WHERE m.ensaio_id = $1
     ORDER BY a.numero_serie ASC, m.voltage ASC, m.teste_numero ASC`,
    [ensaioId],
  )

  if (!result.rows.length) {
    res.status(404).json({ error: 'Ensaio não encontrado.' })
    return
  }

  res.json({
    ensaioId,
    medicoes: result.rows.map((row) => ({
      id: row.id,
      numeroSerie: row.numero_serie,
      realizadoPor: formatRealizadoPor(row.created_by_name, row.created_by_registration),
      voltage: row.voltage,
      testeNumero: row.teste_numero,
      padraoFaseA: row.padrao_fase_a,
      padraoFaseB: row.padrao_fase_b,
      padraoFaseC: row.padrao_fase_c,
      equipamentoFaseA: row.equipamento_fase_a,
      equipamentoFaseB: row.equipamento_fase_b,
      equipamentoFaseC: row.equipamento_fase_c,
    })),
  })
}

const CAMPOS_MEDICAO = [
  ['padraoFaseA', 'padrao_fase_a'],
  ['padraoFaseB', 'padrao_fase_b'],
  ['padraoFaseC', 'padrao_fase_c'],
  ['equipamentoFaseA', 'equipamento_fase_a'],
  ['equipamentoFaseB', 'equipamento_fase_b'],
  ['equipamentoFaseC', 'equipamento_fase_c'],
] as const

function lerMedicao(valor: unknown) {
  const texto = typeof valor === 'number' ? String(valor) : typeof valor === 'string' ? valor.trim() : ''
  const normalizado = texto.replace(/\s/g, '').replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(normalizado)) return null
  const numero = Number(normalizado)
  if (!Number.isFinite(numero) || numero <= 0 || numero > 1000) return null
  return numero
}

export async function updateEnsaioSessaoMedicoes(req: Request, res: Response) {
  const ensaioId = typeof req.params.ensaioId === 'string' ? req.params.ensaioId.trim() : ''
  const itens = Array.isArray(req.body?.medicoes) ? req.body.medicoes : []
  if (!ensaioId) {
    res.status(400).json({ error: 'Informe o ensaio.' })
    return
  }
  if (!itens.length || itens.length > 40) {
    res.status(400).json({ error: 'Informe as medições para salvar.' })
    return
  }

  const atualizadas: Array<{ id: number; valores: number[] }> = []
  for (const item of itens) {
    const id = Number(item?.id)
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Uma das medições é inválida.' })
      return
    }
    const valores: number[] = []
    for (const [campo] of CAMPOS_MEDICAO) {
      const numero = lerMedicao(item?.[campo])
      if (numero == null) {
        res.status(400).json({ error: 'Informe cada leitura com um número maior que zero.' })
        return
      }
      valores.push(numero)
    }
    atualizadas.push({ id, valores })
  }

  const ids = atualizadas.map((item) => item.id)
  const existentes = await query<{ id: number }>(
    `SELECT id
     FROM analisador_tensao_ensaio_medicoes
     WHERE ensaio_id = $1 AND id = ANY($2::int[])`,
    [ensaioId, ids],
  )
  if (existentes.rows.length !== ids.length) {
    res.status(400).json({ error: 'Uma das medições não pertence a este ensaio.' })
    return
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    for (const item of atualizadas) {
      await client.query(
        `UPDATE analisador_tensao_ensaio_medicoes
         SET padrao_fase_a = $3,
             padrao_fase_b = $4,
             padrao_fase_c = $5,
             equipamento_fase_a = $6,
             equipamento_fase_b = $7,
             equipamento_fase_c = $8
         WHERE id = $1 AND ensaio_id = $2`,
        [item.id, ensaioId, ...item.valores],
      )
    }
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }

  await writeAuditLog(req, {
    action: 'update',
    entityType: 'analisador_tensao',
    entityId: ensaioId,
    summary: `Medições do ensaio ${ensaioId} editadas`,
    newData: { ensaioId, medicoes: atualizadas.length },
  })

  await getEnsaioSessaoMedicoes(req, res)
}

export async function deleteEnsaioRealizado(req: Request, res: Response) {
  const ensaioId = typeof req.params.ensaioId === 'string' ? req.params.ensaioId.trim() : ''
  const numeroSerie =
    typeof req.query.numeroSerie === 'string' ? req.query.numeroSerie.trim() : ''

  if (!ensaioId || !numeroSerie) {
    res.status(400).json({ error: 'Informe o ensaio e o número de série.' })
    return
  }

  const existing = await query<{ id: string; numero_serie: string }>(
    `SELECT a.id, a.numero_serie
     FROM analisador_tensao_ensaio_medicoes m
     JOIN analisadores_tensao a ON a.id = m.analisador_id
     WHERE m.ensaio_id = $1 AND a.numero_serie = $2
     LIMIT 1`,
    [ensaioId, numeroSerie],
  )
  const analisador = existing.rows[0]
  if (!analisador) {
    res.status(404).json({ error: 'Ensaio não encontrado para esse número de série.' })
    return
  }

  await ensureIdentificacaoLaudos([analisador.id])

  await query(
    `DELETE FROM analisador_tensao_ensaio_aprovacoes
     WHERE ensaio_id = $1 AND analisador_id = $2`,
    [ensaioId, analisador.id],
  )
  await query(
    `DELETE FROM analisador_tensao_ensaio_medicoes
     WHERE ensaio_id = $1 AND analisador_id = $2`,
    [ensaioId, analisador.id],
  )

  const remaining = await query<{ last_at: Date | null }>(
    `SELECT MAX(created_at) AS last_at
     FROM analisador_tensao_ensaio_medicoes
     WHERE analisador_id = $1`,
    [analisador.id],
  )
  const lastAt = remaining.rows[0]?.last_at ?? null

  if (lastAt) {
    await query(
      `UPDATE analisadores_tensao
       SET primeira_calibracao = FALSE,
           data_ultima_calibracao = $2::date
       WHERE id = $1`,
      [analisador.id, lastAt.toISOString()],
    )
  } else {
    await query(
      `UPDATE analisadores_tensao
       SET primeira_calibracao = TRUE,
           data_ultima_calibracao = NULL
       WHERE id = $1`,
      [analisador.id],
    )
  }

  const latestLaudo = await query<{ identificacao_laudo: string }>(
    `SELECT identificacao_laudo
     FROM analisador_tensao_ensaio_medicoes
     WHERE analisador_id = $1 AND btrim(identificacao_laudo) <> ''
     ORDER BY created_at DESC
     LIMIT 1`,
    [analisador.id],
  )
  const issued = latestLaudo.rows[0]?.identificacao_laudo?.trim()
  if (issued) {
    await query(
      `UPDATE analisadores_tensao
       SET identificacao_laudo = $2
       WHERE id = $1`,
      [analisador.id, issued],
    )
  } else {
    await query(
      `UPDATE analisadores_tensao
       SET identificacao_laudo = identificacao_laudo_base
       WHERE id = $1 AND btrim(identificacao_laudo_base) <> ''`,
      [analisador.id],
    )
  }

  await writeAuditLog(req, {
    action: 'delete',
    entityType: 'analisador_tensao',
    entityId: ensaioId,
    summary: `Ensaio excluído do analisador de tensão ${analisador.numero_serie}`,
    oldData: { ensaioId, numeroSerie: analisador.numero_serie, analisadorId: analisador.id },
  })

  res.json({ ok: true, ensaioId, numeroSerie: analisador.numero_serie })
}

type EnsaioExcelMedicaoRow = {
  ensaio_id: string
  numero_serie: string
  identificacao_laudo: string
  modelo: string
  voltage: '127V' | '220V'
  teste_numero: number
  padrao_fase_a: string
  padrao_fase_b: string
  padrao_fase_c: string
  equipamento_fase_a: string
  equipamento_fase_b: string
  equipamento_fase_c: string
  created_at: Date
}

export async function exportEnsaiosExcel(_req: Request, res: Response) {
  await ensureIdentificacaoLaudos(await analisadoresComLaudoPendente())
  const result = await query<EnsaioExcelMedicaoRow>(
    `SELECT m.ensaio_id,
            a.numero_serie,
            COALESCE(NULLIF(btrim(m.identificacao_laudo), ''), a.identificacao_laudo) AS identificacao_laudo,
            a.modelo,
            m.voltage,
            m.teste_numero,
            m.padrao_fase_a::text AS padrao_fase_a,
            m.padrao_fase_b::text AS padrao_fase_b,
            m.padrao_fase_c::text AS padrao_fase_c,
            m.equipamento_fase_a::text AS equipamento_fase_a,
            m.equipamento_fase_b::text AS equipamento_fase_b,
            m.equipamento_fase_c::text AS equipamento_fase_c,
            m.created_at
     FROM analisador_tensao_ensaio_medicoes m
     JOIN analisadores_tensao a ON a.id = m.analisador_id
     ORDER BY m.created_at DESC, a.numero_serie ASC, m.voltage ASC, m.teste_numero ASC`,
  )

  const measurementCols = ENSAIO_EXCEL_VOLTAGES.length * ENSAIO_EXCEL_TESTES.length * 6
  const modeloCol = 2 + measurementCols
  const totalCols = modeloCol + 1
  const emptyRow = () => Array<string | number>(totalCols).fill('')

  const titleRow = emptyRow()
  titleRow[0] = 'GERAR LAUDOS EM MASSA'

  const testeRow = emptyRow()
  const headerRow = emptyRow()
  headerRow[0] = 'N° CERTIFICADO DE CALIBRAÇÃO'
  headerRow[1] = 'PATRIMÔNIO/N°SÉRIE'
  headerRow[modeloCol] = 'Modelo'

  const merges: XLSX.Range[] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }]
  let col = 2
  for (const voltage of ENSAIO_EXCEL_VOLTAGES) {
    const prefix = voltage.replace('V', '')
    for (const testeNumero of ENSAIO_EXCEL_TESTES) {
      testeRow[col] = `TESTE ${testeNumero}`
      merges.push({ s: { r: 1, c: col }, e: { r: 1, c: col + 5 } })
      for (const fase of ENSAIO_EXCEL_FASES) {
        headerRow[col++] = `${prefix}.${fase.key}.P`
        headerRow[col++] = `${prefix}.${fase.key}.E`
      }
    }
  }

  type GroupedEnsaio = {
    identificacaoLaudo: string
    numeroSerie: string
    modelo: string
    createdAt: number
    values: Record<string, number | ''>
  }

  const groups = new Map<string, GroupedEnsaio>()
  for (const row of result.rows) {
    const key = `${row.ensaio_id}::${row.numero_serie}`
    let group = groups.get(key)
    if (!group) {
      group = {
        identificacaoLaudo: row.identificacao_laudo,
        numeroSerie: row.numero_serie,
        modelo: row.modelo,
        createdAt: row.created_at.getTime(),
        values: {},
      }
      groups.set(key, group)
    } else if (row.created_at.getTime() < group.createdAt) {
      group.createdAt = row.created_at.getTime()
    }

    const prefix = row.voltage.replace('V', '')
    for (const fase of ENSAIO_EXCEL_FASES) {
      group.values[`${prefix}|${row.teste_numero}|${fase.key}.P`] = toExcelNumber(row[fase.padrao])
      group.values[`${prefix}|${row.teste_numero}|${fase.key}.E`] = toExcelNumber(row[fase.equipamento])
    }
  }

  const dataRows = [...groups.values()]
    .sort((a, b) => b.createdAt - a.createdAt || a.numeroSerie.localeCompare(b.numeroSerie, 'pt-BR'))
    .map((group) => {
      const dataRow = emptyRow()
      dataRow[0] = group.identificacaoLaudo
      dataRow[1] = group.numeroSerie
      let dataCol = 2
      for (const voltage of ENSAIO_EXCEL_VOLTAGES) {
        const prefix = voltage.replace('V', '')
        for (const testeNumero of ENSAIO_EXCEL_TESTES) {
          for (const fase of ENSAIO_EXCEL_FASES) {
            dataRow[dataCol++] = group.values[`${prefix}|${testeNumero}|${fase.key}.P`] ?? ''
            dataRow[dataCol++] = group.values[`${prefix}|${testeNumero}|${fase.key}.E`] ?? ''
          }
        }
      }
      dataRow[modeloCol] = group.modelo
      return dataRow
    })

  const aoa = [titleRow, testeRow, headerRow, ...dataRows]
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!merges'] = merges
  ws['!cols'] = [
    { wch: 32 },
    { wch: 22 },
    ...Array.from({ length: measurementCols }, () => ({ wch: 12 })),
    { wch: 14 },
  ]

  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1')
  for (let r = 3; r <= range.e.r; r += 1) {
    for (let c = 2; c < modeloCol; c += 1) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })]
      if (cell && typeof cell.v === 'number') cell.z = '0.00'
    }
  }

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'GERAR LAUDOS EM MASSA')
  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer

  const dateStamp = new Date().toISOString().slice(0, 10)
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="ensaios-analisadores-tensao-${dateStamp}.xlsx"`,
  )
  res.send(buffer)
}
