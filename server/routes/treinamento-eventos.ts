import crypto from 'node:crypto'
import type { Request, Response } from 'express'
import PDFDocument from 'pdfkit'
import { pool, query } from '../db.js'
import { requireAuth } from '../auth.js'
import { writeAuditLog } from '../audit.js'
import { podeVerMaterial } from './treinamentos.js'

const MAX_EVIDENCIAS = 12
const MAX_PRESENCAS = 6
const MAX_IMAGEM_CHARS = 8_000_000
const MAX_PDF_CHARS = 30_000_000
const IMAGEM_DATA_URL = /^data:image\/(jpeg|png|webp|gif)(?:;[^,]*)?;base64,/i
const PDF_DATA_URL = /^data:application\/pdf(?:;[^,]*)?;base64,/i
const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/
const HORARIO = /^([01]\d|2[0-3]):[0-5]\d$/
type Modalidade = 'presencial' | 'online' | 'hibrido'

function modalidadeInformada(valor: unknown): Modalidade | '' {
  return valor === 'online' || valor === 'presencial' || valor === 'hibrido' ? valor : ''
}

function rotuloModalidade(valor: string) {
  if (valor === 'online') return 'Online'
  if (valor === 'hibrido') return 'Híbrido'
  return 'Presencial'
}

type ArquivoMeta = { id: number; name: string }
type CheckinRow = {
  id: number
  evento_id: number
  nome: string
  matricula: string
  whatsapp: string
  created_at: Date
}
type EventoRow = {
  id: number
  treinamento_id: number
  data: string
  horario: string
  horario_fim: string
  modalidade: Modalidade
  aplicador_nome: string
  aplicador_matricula: string
  share_token: string
  revisao_id: number | null
  created_at: Date
  cancelled_at: Date | null
  cancel_justification: string
}

function inteiro(valor: unknown) {
  const id = Number(valor)
  return Number.isInteger(id) && id > 0 ? id : null
}

function dataValida(valor: string) {
  if (!DATA_ISO.test(valor)) return false
  const [ano, mes, dia] = valor.split('-').map(Number)
  const data = new Date(ano, mes - 1, dia)
  return data.getFullYear() === ano && data.getMonth() === mes - 1 && data.getDate() === dia
}

function arquivoDoDataUrl(dataUrl: string): { mime: string; buffer: Buffer } | null {
  if (!dataUrl.startsWith('data:')) return null
  const comma = dataUrl.indexOf(',')
  if (comma < 5) return null
  const header = dataUrl.slice(5, comma)
  const payload = dataUrl.slice(comma + 1)
  const mime = header.split(';')[0] || 'application/octet-stream'
  try {
    const buffer = header.includes(';base64')
      ? Buffer.from(payload, 'base64')
      : Buffer.from(decodeURIComponent(payload))
    if (!buffer.length) return null
    return { mime, buffer }
  } catch {
    return null
  }
}

function contentDisposition(filename: string, inline: boolean) {
  const cleaned = filename.replace(/[\r\n"]/g, '').trim() || 'arquivo'
  const ascii = cleaned.replace(/[^\x20-\x7E]/g, '_') || 'arquivo'
  const tipo = inline ? 'inline' : 'attachment'
  return `${tipo}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(cleaned)}`
}

function erroUnico(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code: string }).code === '23505'
}

function lerMateriais(
  files: unknown,
  aceitaPdf: boolean,
): { name: string; dataUrl: string }[] | string {
  if (!Array.isArray(files) || files.length === 0) {
    return 'Envie pelo menos um arquivo.'
  }
  const materiais: { name: string; dataUrl: string }[] = []
  for (const item of files) {
    const name = typeof item?.name === 'string' ? item.name.trim() : ''
    const dataUrl = typeof item?.dataUrl === 'string' ? item.dataUrl.trim() : ''
    const imagem = IMAGEM_DATA_URL.test(dataUrl) && dataUrl.length <= MAX_IMAGEM_CHARS
    const pdf = aceitaPdf && PDF_DATA_URL.test(dataUrl) && dataUrl.length <= MAX_PDF_CHARS
    if (!name || (!imagem && !pdf)) {
      return aceitaPdf
        ? 'A lista de presença aceita foto (JPG, PNG ou WebP) ou PDF.'
        : 'As evidências devem ser fotos em JPG, PNG ou WebP.'
    }
    materiais.push({ name, dataUrl })
  }
  return materiais
}

async function montarEventos(rows: EventoRow[]) {
  if (!rows.length) return []
  const ids = rows.map((row) => row.id)
  const [evidencias, presencas, checkins] = await Promise.all([
    query<{ id: number; evento_id: number; attachment_name: string }>(
      `SELECT id, evento_id, attachment_name
       FROM treinamento_evento_evidencias
       WHERE evento_id = ANY($1::int[])
       ORDER BY id`,
      [ids],
    ),
    query<{ id: number; evento_id: number; attachment_name: string }>(
      `SELECT id, evento_id, attachment_name
       FROM treinamento_evento_presencas
       WHERE evento_id = ANY($1::int[])
       ORDER BY id`,
      [ids],
    ),
    query<CheckinRow>(
      `SELECT id, evento_id, nome, matricula, whatsapp, created_at
       FROM treinamento_evento_checkins
       WHERE evento_id = ANY($1::int[])
       ORDER BY created_at, id`,
      [ids],
    ),
  ])

  const porEvento = (lista: { evento_id: number; id: number; attachment_name: string }[]) => {
    const mapa = new Map<number, ArquivoMeta[]>()
    for (const item of lista) {
      const atual = mapa.get(item.evento_id) ?? []
      atual.push({ id: item.id, name: item.attachment_name })
      mapa.set(item.evento_id, atual)
    }
    return mapa
  }
  const fotos = porEvento(evidencias.rows)
  const listas = porEvento(presencas.rows)
  const pessoas = new Map<number, CheckinRow[]>()
  for (const item of checkins.rows) {
    const atual = pessoas.get(item.evento_id) ?? []
    atual.push(item)
    pessoas.set(item.evento_id, atual)
  }

  return rows.map((row) => ({
    id: row.id,
    treinamentoId: row.treinamento_id,
    data: row.data,
    horario: row.horario,
    horarioFim: row.horario_fim || row.horario,
    modalidade: row.modalidade,
    aplicadorNome: row.aplicador_nome,
    aplicadorMatricula: row.aplicador_matricula,
    shareToken: row.share_token,
    revisaoId: row.revisao_id,
    createdAt: row.created_at.toISOString(),
    cancelado: Boolean(row.cancelled_at),
    canceladoEm: row.cancelled_at ? row.cancelled_at.toISOString() : null,
    justificativaCancelamento: (row.cancel_justification ?? '').trim(),
    evidencias: fotos.get(row.id) ?? [],
    presencas: listas.get(row.id) ?? [],
    checkins: (pessoas.get(row.id) ?? []).map((item) => ({
      id: item.id,
      nome: item.nome,
      matricula: item.matricula,
      whatsapp: item.whatsapp,
      createdAt: item.created_at.toISOString(),
    })),
  }))
}

const EVENTO_SQL = `SELECT id, treinamento_id,
            to_char(realizado_em, 'YYYY-MM-DD') AS data,
            horario, horario_fim, modalidade, aplicador_nome, aplicador_matricula,
            share_token, revisao_id, created_at, cancelled_at, cancel_justification
     FROM treinamento_eventos`

function matriculaIgual(inscrita: string, usuario: string) {
  const limpa = (valor: string) => valor.trim().replace(/\s+/g, '').toLowerCase()
  return limpa(inscrita) !== '' && limpa(inscrita) === limpa(usuario)
}

function agoraSaoPaulo() {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date())
  const ler = (tipo: Intl.DateTimeFormatPartTypes) => partes.find((parte) => parte.type === tipo)?.value ?? ''
  return `${ler('year')}-${ler('month')}-${ler('day')}T${ler('hour').padStart(2, '0')}:${ler('minute').padStart(2, '0')}`
}

function eventoIniciado(data: string, horario: string) {
  if (!HORARIO.test(horario)) return false
  return `${data}T${horario}` <= agoraSaoPaulo()
}

function eventoConcluido(data: string, horario: string, horarioFim?: string | null) {
  const fim = horarioFim && HORARIO.test(horarioFim) ? horarioFim : horario
  return `${data}T${fim}` <= agoraSaoPaulo()
}

function formatarCheckin(data: Date) {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(data)
}

async function anexarConteudo(req: Request, eventos: Awaited<ReturnType<typeof montarEventos>>) {
  const verMaterial = await podeVerMaterial(req)
  const ids = [...new Set(eventos.map((evento) => evento.revisaoId).filter((id): id is number => !!id))]
  if (!ids.length) return eventos.map((evento) => ({ ...evento, conteudo: null }))
  const revisoes = await query<{
    id: number
    name: string
    description: string
    audience: string
    arquivos: { id: number; name: string }[] | null
  }>(
    `SELECT r.id, r.name, r.description, r.audience,
            COALESCE(
              json_agg(
                json_build_object('id', a.id, 'name', a.attachment_name)
                ORDER BY a.id
              ) FILTER (WHERE a.id IS NOT NULL),
              '[]'
            ) AS arquivos
     FROM treinamento_revisoes r
     LEFT JOIN treinamento_revisao_arquivos ra ON ra.revisao_id = r.id
     LEFT JOIN treinamento_arquivos a ON a.id = ra.arquivo_id
     WHERE r.id = ANY($1::int[])
     GROUP BY r.id`,
    [ids],
  )
  const mapa = new Map(
    revisoes.rows.map((row) => [
      row.id,
      {
        revisaoId: row.id,
        name: row.name,
        description: row.description,
        audience: row.audience || '',
        arquivos: Array.isArray(row.arquivos) ? row.arquivos : [],
      },
    ]),
  )
  const matricula = req.user?.registration ?? ''
  return eventos.map((evento) => {
    const conteudo = evento.revisaoId ? (mapa.get(evento.revisaoId) ?? null) : null
    if (verMaterial) return { ...evento, conteudo }
    const inscrito = evento.checkins.some((pessoa) => matriculaIgual(pessoa.matricula, matricula))
    const liberado = Boolean(
      conteudo && inscrito && eventoConcluido(evento.data, evento.horario, evento.horarioFim),
    )
    return { ...evento, conteudo: liberado ? conteudo : null }
  })
}

export async function listTreinamentoEventos(req: Request, res: Response) {
  const treinamentoId = inteiro(req.params.treinamentoId)
  if (!treinamentoId) {
    res.status(400).json({ error: 'Identificador inválido.' })
    return
  }
  const result = await query<EventoRow>(
    `${EVENTO_SQL}
     WHERE treinamento_id = $1
     ORDER BY realizado_em DESC, horario DESC, id DESC`,
    [treinamentoId],
  )
  res.json({ eventos: await anexarConteudo(req, await montarEventos(result.rows)) })
}

export async function createTreinamentoEvento(req: Request, res: Response) {
  const treinamentoId = inteiro(req.params.treinamentoId)
  const data = typeof req.body?.data === 'string' ? req.body.data.trim() : ''
  const horario = typeof req.body?.horario === 'string' ? req.body.horario.trim() : ''
  const horarioFim = typeof req.body?.horarioFim === 'string' ? req.body.horarioFim.trim() : ''
  const modalidade = modalidadeInformada(req.body?.modalidade)
  const aplicadorNome = typeof req.body?.aplicadorNome === 'string' ? req.body.aplicadorNome.trim() : ''
  const aplicadorMatricula = typeof req.body?.aplicadorMatricula === 'string' ? req.body.aplicadorMatricula.trim() : ''

  if (!treinamentoId) {
    res.status(400).json({ error: 'Identificador inválido.' })
    return
  }
  if (!dataValida(data)) {
    res.status(400).json({ error: 'Informe o dia do treinamento.' })
    return
  }
  if (!HORARIO.test(horario)) {
    res.status(400).json({ error: 'Informe o horário de início.' })
    return
  }
  if (!HORARIO.test(horarioFim)) {
    res.status(400).json({ error: 'Informe o horário de fim.' })
    return
  }
  if (horarioFim <= horario) {
    res.status(400).json({ error: 'O horário de fim precisa ser depois do início.' })
    return
  }
  if (!modalidade) {
    res.status(400).json({ error: 'Informe se o treinamento é presencial, online ou híbrido.' })
    return
  }
  if (aplicadorNome.length < 3) {
    res.status(400).json({ error: 'Informe o nome de quem aplica o treinamento.' })
    return
  }
  if (!aplicadorMatricula || aplicadorMatricula.length > 40) {
    res.status(400).json({ error: 'Informe a matrícula de quem aplica o treinamento.' })
    return
  }

  const existe = await query<{ id: number }>(`SELECT id FROM treinamentos WHERE id = $1`, [treinamentoId])
  if (!existe.rows[0]) {
    res.status(404).json({ error: 'Treinamento não encontrado.' })
    return
  }

  const token = crypto.randomBytes(18).toString('base64url')
  const created = await query<EventoRow>(
    `INSERT INTO treinamento_eventos (
       treinamento_id, revisao_id, realizado_em, horario, horario_fim, modalidade,
       aplicador_nome, aplicador_matricula, share_token, created_by_user_id
     )
     VALUES (
       $1,
       (SELECT id FROM treinamento_revisoes WHERE treinamento_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1),
       $2::date, $3, $4, $5, $6, $7, $8, $9
     )
     RETURNING id, treinamento_id,
               to_char(realizado_em, 'YYYY-MM-DD') AS data,
               horario, horario_fim, modalidade, aplicador_nome, aplicador_matricula,
               share_token, revisao_id, created_at, cancelled_at, cancel_justification`,
    [treinamentoId, data, horario, horarioFim, modalidade, aplicadorNome, aplicadorMatricula, token, req.user?.id ?? null],
  )
  const evento = (await anexarConteudo(req, await montarEventos(created.rows)))[0]

  await writeAuditLog(req, {
    action: 'create',
    entityType: 'treinamento',
    entityId: String(treinamentoId),
    summary: `Aplicação de treinamento em ${data} ${horario}–${horarioFim}`,
    newData: { data, horario, horarioFim, modalidade, aplicadorNome, aplicadorMatricula },
  })

  res.status(201).json({ evento })
}

async function anexar(
  req: Request,
  res: Response,
  tabela: 'treinamento_evento_evidencias' | 'treinamento_evento_presencas',
  limite: number,
  aceitaPdf: boolean,
) {
  const eventoId = inteiro(req.params.eventoId)
  if (!eventoId) {
    res.status(400).json({ error: 'Identificador inválido.' })
    return
  }
  const materiais = lerMateriais(req.body?.files, aceitaPdf)
  if (typeof materiais === 'string') {
    res.status(400).json({ error: materiais })
    return
  }
  if (materiais.length > limite) {
    res.status(400).json({ error: `Envie no máximo ${limite} arquivos por vez.` })
    return
  }

  const evento = await query<{ id: number; treinamento_id: number }>(
    `SELECT id, treinamento_id FROM treinamento_eventos WHERE id = $1`,
    [eventoId],
  )
  if (!evento.rows[0]) {
    res.status(404).json({ error: 'Aplicação de treinamento não encontrada.' })
    return
  }

  const atual = await query<{ total: number }>(
    `SELECT count(*)::int AS total FROM ${tabela} WHERE evento_id = $1`,
    [eventoId],
  )
  if (Number(atual.rows[0]?.total ?? 0) + materiais.length > limite) {
    res.status(400).json({ error: `Esse evento aceita no máximo ${limite} arquivos nesse campo.` })
    return
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    for (const material of materiais) {
      await client.query(
        `INSERT INTO ${tabela} (evento_id, attachment, attachment_name) VALUES ($1, $2, $3)`,
        [eventoId, material.dataUrl, material.name],
      )
    }
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }

  const completo = await query<EventoRow>(`${EVENTO_SQL} WHERE id = $1`, [eventoId])
  res.status(201).json({ evento: (await anexarConteudo(req, await montarEventos(completo.rows)))[0] })
}

export function addTreinamentoEvidencias(req: Request, res: Response) {
  return anexar(req, res, 'treinamento_evento_evidencias', MAX_EVIDENCIAS, false)
}

export function addTreinamentoPresenca(req: Request, res: Response) {
  return anexar(req, res, 'treinamento_evento_presencas', MAX_PRESENCAS, true)
}

export async function downloadTreinamentoEventoMidia(req: Request, res: Response) {
  const id = inteiro(req.params.midiaId)
  const tipo = req.params.tipo
  if (!id || (tipo !== 'evidencias' && tipo !== 'presenca')) {
    res.status(400).json({ error: 'Identificador inválido.' })
    return
  }
  const tabela = tipo === 'evidencias' ? 'treinamento_evento_evidencias' : 'treinamento_evento_presencas'
  const result = await query<{ attachment: string; attachment_name: string }>(
    `SELECT attachment, attachment_name FROM ${tabela} WHERE id = $1`,
    [id],
  )
  const row = result.rows[0]
  const arquivo = row?.attachment ? arquivoDoDataUrl(row.attachment) : null
  if (!arquivo) {
    res.status(404).json({ error: 'Arquivo não encontrado.' })
    return
  }
  const inline = arquivo.mime.startsWith('image/')
  res.setHeader('Content-Type', arquivo.mime)
  res.setHeader('Content-Length', String(arquivo.buffer.length))
  res.setHeader('Content-Disposition', contentDisposition(row.attachment_name || 'arquivo', inline))
  res.send(arquivo.buffer)
}

export async function getPublicTreinamentoCheckin(req: Request, res: Response) {
  const token = typeof req.params.token === 'string' ? req.params.token.trim() : ''
  if (!token) {
    res.status(400).json({ error: 'Link inválido.' })
    return
  }
  const result = await query<{
    treinamento_nome: string
    data: string
    horario: string
    horario_fim: string
    modalidade: Modalidade
    aplicador_nome: string
    aplicador_matricula: string
    cancelled_at: Date | null
  }>(
    `SELECT t.name AS treinamento_nome,
            to_char(e.realizado_em, 'YYYY-MM-DD') AS data,
            e.horario, e.horario_fim, e.modalidade, e.aplicador_nome, e.aplicador_matricula,
            e.cancelled_at
     FROM treinamento_eventos e
     JOIN treinamentos t ON t.id = e.treinamento_id
     WHERE e.share_token = $1`,
    [token],
  )
  const row = result.rows[0]
  if (!row) {
    res.status(404).json({ error: 'Este link de treinamento não está mais disponível.' })
    return
  }
  res.json({
    treinamento: row.treinamento_nome,
    data: row.data,
    horario: row.horario,
    horarioFim: row.horario_fim || row.horario,
    modalidade: row.modalidade,
    aplicadorNome: row.aplicador_nome,
    aplicadorMatricula: row.aplicador_matricula,
    iniciado: eventoIniciado(row.data, row.horario),
    encerrado: eventoConcluido(row.data, row.horario, row.horario_fim),
    cancelado: Boolean(row.cancelled_at),
  })
}

export async function postPublicTreinamentoCheckin(req: Request, res: Response) {
  const token = typeof req.params.token === 'string' ? req.params.token.trim() : ''
  const nome = typeof req.body?.nome === 'string' ? req.body.nome.trim().replace(/\s+/g, ' ') : ''
  const matricula = typeof req.body?.matricula === 'string' ? req.body.matricula.trim() : ''
  const whatsapp = typeof req.body?.whatsapp === 'string' ? req.body.whatsapp.trim() : ''
  const termoAceito = req.body?.termoAceito === true

  if (!token) {
    res.status(400).json({ error: 'Link inválido.' })
    return
  }
  if (nome.length < 5) {
    res.status(400).json({ error: 'Informe o nome completo.' })
    return
  }
  if (!matricula || matricula.length > 40) {
    res.status(400).json({ error: 'Informe a matrícula.' })
    return
  }
  if (whatsapp.length < 8 || whatsapp.length > 30) {
    res.status(400).json({ error: 'Informe o WhatsApp com DDD.' })
    return
  }
  if (!termoAceito) {
    res.status(400).json({ error: 'Marque o termo de ciência para confirmar o check-in.' })
    return
  }

  const evento = await query<{
    id: number
    treinamento_id: number
    data: string
    horario: string
    horario_fim: string
    cancelled_at: Date | null
  }>(
    `SELECT id, treinamento_id, to_char(realizado_em, 'YYYY-MM-DD') AS data, horario, horario_fim, cancelled_at
     FROM treinamento_eventos
     WHERE share_token = $1`,
    [token],
  )
  if (!evento.rows[0]) {
    res.status(404).json({ error: 'Este link de treinamento não está mais disponível.' })
    return
  }
  if (evento.rows[0].cancelled_at) {
    res.status(403).json({ error: 'Este evento foi cancelado.' })
    return
  }
  if (!eventoIniciado(evento.rows[0].data, evento.rows[0].horario)) {
    res.status(403).json({ error: 'Esse evento ainda não iniciou' })
    return
  }
  if (eventoConcluido(evento.rows[0].data, evento.rows[0].horario, evento.rows[0].horario_fim)) {
    res.status(403).json({ error: 'O check-in deste evento já encerrou.' })
    return
  }

  let registradoEm: Date
  try {
    const inserted = await query<{ created_at: Date }>(
      `INSERT INTO treinamento_evento_checkins (evento_id, nome, matricula, whatsapp, termo_aceito)
       VALUES ($1, $2, $3, $4, TRUE)
       RETURNING created_at`,
      [evento.rows[0].id, nome, matricula, whatsapp],
    )
    registradoEm = inserted.rows[0].created_at
  } catch (error) {
    if (erroUnico(error)) {
      res.status(409).json({ error: 'Esta matrícula já fez check-in neste treinamento.' })
      return
    }
    throw error
  }

  await writeAuditLog(req, {
    action: 'register',
    entityType: 'treinamento',
    entityId: String(evento.rows[0].treinamento_id),
    summary: `Check-in de ${nome}`,
    newData: { nome, matricula, checkinEm: formatarCheckin(registradoEm) },
  })

  res.status(201).json({
    ok: true,
    checkinEm: formatarCheckin(registradoEm),
    message: `Check-in confirmado às ${formatarCheckin(registradoEm)}. Sua presença foi registrada.`,
  })
}

export async function getPublicTreinamentoComprovante(req: Request, res: Response) {
  const token = typeof req.params.token === 'string' ? req.params.token.trim() : ''
  const matricula = typeof req.query.matricula === 'string' ? req.query.matricula.trim() : ''
  if (!token || !matricula) {
    res.status(400).json({ error: 'Informe a matrícula para baixar o comprovante.' })
    return
  }

  const result = await query<{
    nome: string
    matricula: string
    created_at: Date
    treinamento_nome: string
    data: string
    horario: string
    horario_fim: string
    modalidade: Modalidade
    aplicador_nome: string
    aplicador_matricula: string
  }>(
    `SELECT c.nome, c.matricula, c.created_at,
            t.name AS treinamento_nome,
            to_char(e.realizado_em, 'YYYY-MM-DD') AS data,
            e.horario, e.horario_fim, e.modalidade, e.aplicador_nome, e.aplicador_matricula
     FROM treinamento_evento_checkins c
     JOIN treinamento_eventos e ON e.id = c.evento_id
     JOIN treinamentos t ON t.id = e.treinamento_id
     WHERE e.share_token = $1
       AND lower(c.matricula) = lower($2)`,
    [token, matricula],
  )
  const row = result.rows[0]
  if (!row) {
    res.status(404).json({ error: 'Check-in não encontrado para esta matrícula.' })
    return
  }

  const data = row.data.split('-').reverse().join('/')
  const horario =
    row.horario_fim && row.horario_fim !== row.horario
      ? `${row.horario} às ${row.horario_fim}`
      : row.horario
  const modalidade = rotuloModalidade(row.modalidade)
  const arquivo = `comprovante-check-in-${row.matricula.replace(/[^\w.-]+/g, '') || 'participante'}.pdf`

  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', `attachment; filename="${arquivo}"`)

  const doc = new PDFDocument({ size: 'A4', margin: 56 })
  doc.pipe(res)
  doc.fillColor('#0b2540').font('Helvetica-Bold').fontSize(22).text('EDP', { align: 'left' })
  doc.moveDown(0.2)
  doc.fontSize(11).fillColor('#5b6b7c').font('Helvetica').text('Telemedição')
  doc.moveDown(1.2)
  doc.fillColor('#0b2540').font('Helvetica-Bold').fontSize(18).text('Comprovante de check-in')
  doc.moveDown(0.4)
  doc
    .font('Helvetica')
    .fontSize(11)
    .fillColor('#243447')
    .text('Este documento confirma a presença registrada no treinamento abaixo.')
  doc.moveDown(1)

  const linhas: Array<[string, string]> = [
    ['Treinamento', row.treinamento_nome],
    ['Data', data],
    ['Horário', horario],
    ['Modalidade', modalidade],
    ['Aplicado por', `${row.aplicador_nome} (${row.aplicador_matricula})`],
    ['Participante', row.nome],
    ['Matrícula', row.matricula],
    ['Check-in', formatarCheckin(row.created_at)],
  ]
  for (const [rotulo, valor] of linhas) {
    doc.font('Helvetica').fontSize(9).fillColor('#5b6b7c').text(rotulo)
    doc.font('Helvetica-Bold').fontSize(12).fillColor('#0b2540').text(valor)
    doc.moveDown(0.45)
  }

  doc.moveDown(0.8)
  doc
    .font('Helvetica')
    .fontSize(10)
    .fillColor('#243447')
    .text(
      'O participante declarou ciência da sua participação neste treinamento e do conteúdo apresentado.',
    )
  doc.end()
}

export async function downloadPresencaDigital(req: Request, res: Response) {
  const eventoId = inteiro(req.params.eventoId)
  if (!eventoId) {
    res.status(400).json({ error: 'Identificador inválido.' })
    return
  }

  const evento = await query<{
    treinamento_nome: string
    data: string
    horario: string
    horario_fim: string
    modalidade: Modalidade
    aplicador_nome: string
    aplicador_matricula: string
  }>(
    `SELECT t.name AS treinamento_nome,
            to_char(e.realizado_em, 'YYYY-MM-DD') AS data,
            e.horario, e.horario_fim, e.modalidade, e.aplicador_nome, e.aplicador_matricula
     FROM treinamento_eventos e
     JOIN treinamentos t ON t.id = e.treinamento_id
     WHERE e.id = $1`,
    [eventoId],
  )
  const row = evento.rows[0]
  if (!row) {
    res.status(404).json({ error: 'Turma não encontrada.' })
    return
  }

  const pessoas = await query<{
    nome: string
    matricula: string
    whatsapp: string
    created_at: Date
  }>(
    `SELECT nome, matricula, whatsapp, created_at
     FROM treinamento_evento_checkins
     WHERE evento_id = $1
     ORDER BY created_at, id`,
    [eventoId],
  )

  const data = row.data.split('-').reverse().join('/')
  const horario =
    row.horario_fim && row.horario_fim !== row.horario
      ? `${row.horario} às ${row.horario_fim}`
      : row.horario
  const arquivo = `lista-presenca-digital-${row.data}.pdf`

  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', `attachment; filename="${arquivo}"`)

  const doc = new PDFDocument({ size: 'A4', margin: 48 })
  doc.pipe(res)
  doc.fillColor('#0b2540').font('Helvetica-Bold').fontSize(22).text('EDP')
  doc.moveDown(0.15)
  doc.font('Helvetica').fontSize(11).fillColor('#5b6b7c').text('Telemedição')
  doc.moveDown(1)
  doc.fillColor('#0b2540').font('Helvetica-Bold').fontSize(18).text('Lista de presença digital')
  doc.moveDown(0.6)

  const cabecalho: Array<[string, string]> = [
    ['Treinamento', row.treinamento_nome],
    ['Data', data],
    ['Horário', horario],
    ['Modalidade', rotuloModalidade(row.modalidade)],
    ['Aplicado por', `${row.aplicador_nome} (${row.aplicador_matricula})`],
    ['Presenças', String(pessoas.rows.length)],
  ]
  for (const [rotulo, valor] of cabecalho) {
    doc.font('Helvetica').fontSize(9).fillColor('#5b6b7c').text(rotulo, { continued: false })
    doc.font('Helvetica-Bold').fontSize(12).fillColor('#0b2540').text(valor)
    doc.moveDown(0.25)
  }

  doc.moveDown(0.6)
  const esquerda = doc.page.margins.left
  const largura = doc.page.width - doc.page.margins.left - doc.page.margins.right
  const colunas = [28, 190, 95, 105, largura - 28 - 190 - 95 - 105]

  const desenharCabecalho = () => {
    const y = doc.y
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#0b2540')
    const titulos = ['#', 'Nome', 'Matrícula', 'WhatsApp', 'Check-in']
    let x = esquerda
    titulos.forEach((titulo, indice) => {
      doc.text(titulo, x, y, { width: colunas[indice], lineBreak: false })
      x += colunas[indice]
    })
    doc.moveTo(esquerda, y + 14).lineTo(esquerda + largura, y + 14).strokeColor('#c5d0da').stroke()
    doc.y = y + 20
  }

  desenharCabecalho()

  if (!pessoas.rows.length) {
    doc.font('Helvetica').fontSize(11).fillColor('#243447').text('Nenhum check-in registrado.')
    doc.end()
    return
  }

  pessoas.rows.forEach((pessoa, indice) => {
    if (doc.y > doc.page.height - doc.page.margins.bottom - 36) {
      doc.addPage()
      desenharCabecalho()
    }
    const y = doc.y
    const valores = [
      String(indice + 1),
      pessoa.nome,
      pessoa.matricula,
      pessoa.whatsapp,
      formatarCheckin(pessoa.created_at),
    ]
    doc.font('Helvetica').fontSize(10).fillColor('#243447')
    let x = esquerda
    valores.forEach((valor, coluna) => {
      doc.text(valor, x, y, { width: colunas[coluna] - 8, lineBreak: false, ellipsis: true })
      x += colunas[coluna]
    })
    doc.y = y + 18
  })

  doc.end()
}

export async function cancelTreinamentoEvento(req: Request, res: Response) {
  if (req.user?.role !== 'admin') {
    res.status(403).json({ error: 'Apenas o administrador pode cancelar o evento.' })
    return
  }
  const eventoId = inteiro(req.params.eventoId)
  if (!eventoId) {
    res.status(400).json({ error: 'Identificador inválido.' })
    return
  }
  const justificativa =
    typeof req.body?.justificativa === 'string' ? req.body.justificativa.trim() : ''
  if (justificativa.length < 5) {
    res.status(400).json({ error: 'Informe a justificativa do cancelamento (mínimo 5 caracteres).' })
    return
  }

  const updated = await query<EventoRow>(
    `UPDATE treinamento_eventos
     SET cancelled_at = NOW(),
         cancelled_by = $2,
         cancel_justification = $3
     WHERE id = $1
       AND cancelled_at IS NULL
     RETURNING id, treinamento_id,
               to_char(realizado_em, 'YYYY-MM-DD') AS data,
               horario, horario_fim, modalidade, aplicador_nome, aplicador_matricula,
               share_token, revisao_id, created_at, cancelled_at, cancel_justification`,
    [eventoId, req.user.id, justificativa],
  )
  const row = updated.rows[0]
  if (!row) {
    const existe = await query<{ cancelled_at: Date | null }>(
      `SELECT cancelled_at FROM treinamento_eventos WHERE id = $1`,
      [eventoId],
    )
    if (!existe.rows[0]) {
      res.status(404).json({ error: 'Evento não encontrado.' })
      return
    }
    res.status(400).json({ error: 'Este evento já foi cancelado.' })
    return
  }

  const evento = (await anexarConteudo(req, await montarEventos([row])))[0]
  await writeAuditLog(req, {
    action: 'update',
    entityType: 'treinamento',
    entityId: String(row.treinamento_id),
    summary: `Evento de ${row.data} ${row.horario}–${row.horario_fim} cancelado`,
    newData: { justificativa, canceladoEm: row.cancelled_at },
  })
  res.json({ evento })
}

export const treinamentoEventoRoutes = {
  list: [requireAuth, listTreinamentoEventos],
  midia: [requireAuth, downloadTreinamentoEventoMidia],
  listaDigital: [requireAuth, downloadPresencaDigital],
  publicGet: [getPublicTreinamentoCheckin],
  publicPost: [postPublicTreinamentoCheckin],
  publicComprovante: [getPublicTreinamentoComprovante],
  cancel: [requireAuth, cancelTreinamentoEvento],
}
