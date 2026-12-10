import type { Request, Response } from 'express'
import { pool, query } from '../db.js'
import { requireAuth } from '../auth.js'
import { writeAuditLog } from '../audit.js'

const MAX_ARQUIVOS = 6
const MAX_ATTACHMENT_CHARS = 60_000_000
const MAX_COVER_CHARS = 8_000_000
const EXTENSOES = /\.(pdf|ppt|pptx|pps|ppsx|pot|potx|pptm|doc|docx|xls|xlsx)$/i
const CAPA_DATA_URL = /^data:image\/(jpeg|png|webp|gif);base64,/i

type TreinamentoArquivo = {
  id: number
  name: string
}

type TreinamentoRow = {
  id: number
  name: string
  description: string
  audience: string
  cover_photo: string
  created_at: Date
  created_by_name: string | null
  created_by_registration: string | null
  arquivos: TreinamentoArquivo[] | null
  proxima_turma: {
    data: string
    horario: string
    token: string
    inscritos: number
  } | null
}

function isAllowedAttachment(dataUrl: string) {
  if (!dataUrl.startsWith('data:')) return false
  const comma = dataUrl.indexOf(',')
  return comma > 5 && dataUrl.length > comma + 1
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

function contentDisposition(filename: string) {
  const cleaned = filename.replace(/[\r\n"]/g, '').trim() || 'arquivo'
  const ascii = cleaned.replace(/[^\x20-\x7E]/g, '_') || 'arquivo'
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(cleaned)}`
}

async function podeVerMaterial(req: Request) {
  if (req.user?.role === 'admin') return true
  if (!req.user?.id) return false
  const result = await query<{ work_area: string; work_subtype: string }>(
    `SELECT work_area, work_subtype FROM users WHERE id = $1`,
    [req.user.id],
  )
  const user = result.rows[0]
  const subtype = (user?.work_subtype ?? '')
    .trim()
    .replace(/\u2013/g, '-')
    .replace(/\u2014/g, '-')
  return user?.work_area?.trim() === 'Telemedição' && subtype === 'Backoffice'
}

function mapTreinamento(row: TreinamentoRow) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    audience: row.audience || '',
    coverPhoto: row.cover_photo || '',
    createdAt: row.created_at.toISOString(),
    createdByName: row.created_by_name || '',
    createdByRegistration: row.created_by_registration || '',
    arquivos: Array.isArray(row.arquivos) ? row.arquivos : [],
    proximaTurmaData: row.proxima_turma?.data ?? null,
    proximaTurmaHorario: row.proxima_turma?.horario ?? null,
    proximaTurmaToken: row.proxima_turma?.token ?? null,
    proximaTurmaInscritos: Number(row.proxima_turma?.inscritos ?? 0),
  }
}

export async function listTreinamentos(_req: Request, res: Response) {
  const result = await query<TreinamentoRow>(
    `SELECT t.id, t.name, t.description, t.audience, t.cover_photo, t.created_at,
            u.name AS created_by_name,
            u.registration AS created_by_registration,
            COALESCE(
              json_agg(
                json_build_object('id', a.id, 'name', a.attachment_name)
                ORDER BY a.id
              ) FILTER (WHERE a.id IS NOT NULL),
              '[]'
            ) AS arquivos,
            (
              SELECT json_build_object(
                'data', to_char(e.realizado_em, 'YYYY-MM-DD'),
                'horario', e.horario,
                'token', e.share_token,
                'inscritos', (
                  SELECT count(*)::int
                  FROM treinamento_evento_checkins c
                  WHERE c.evento_id = e.id
                )
              )
              FROM treinamento_eventos e
              WHERE e.treinamento_id = t.id
                AND e.horario ~ '^[0-2][0-9]:[0-5][0-9]$'
                AND (e.realizado_em + e.horario::time) > (NOW() AT TIME ZONE 'America/Sao_Paulo')
              ORDER BY e.realizado_em, e.horario
              LIMIT 1
            ) AS proxima_turma
     FROM treinamentos t
     LEFT JOIN users u ON u.id = t.created_by_user_id
     LEFT JOIN treinamento_arquivos a ON a.treinamento_id = t.id
     GROUP BY t.id, u.name, u.registration
     ORDER BY t.created_at DESC, t.id DESC`,
  )
  const verMaterial = await podeVerMaterial(_req)
  res.json({
    treinamentos: result.rows.map((row) => {
      const treinamento = mapTreinamento(row)
      if (!verMaterial) treinamento.arquivos = []
      return treinamento
    }),
  })
}

export async function createTreinamento(req: Request, res: Response) {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : ''
  const audience = typeof req.body?.audience === 'string' ? req.body.audience.trim() : ''
  const coverPhoto = typeof req.body?.coverPhoto === 'string' ? req.body.coverPhoto.trim() : ''
  const files = Array.isArray(req.body?.files) ? req.body.files : []

  if (!name) {
    res.status(400).json({ error: 'Informe o nome do treinamento.' })
    return
  }
  if (!description) {
    res.status(400).json({ error: 'Informe a descrição do treinamento.' })
    return
  }
  if (!audience || audience.length > 800) {
    res.status(400).json({ error: 'Escolha ao menos um público sugerido.' })
    return
  }
  if (!CAPA_DATA_URL.test(coverPhoto) || coverPhoto.length > MAX_COVER_CHARS) {
    res.status(400).json({ error: 'Envie uma foto de capa em JPG, PNG ou WebP.' })
    return
  }
  if (files.length === 0) {
    res.status(400).json({ error: 'Envie pelo menos um arquivo do material.' })
    return
  }
  if (files.length > MAX_ARQUIVOS) {
    res.status(400).json({ error: `Envie no máximo ${MAX_ARQUIVOS} arquivos.` })
    return
  }

  const materiais: { name: string; dataUrl: string }[] = []
  for (const item of files) {
    const fileName = typeof item?.name === 'string' ? item.name.trim() : ''
    const dataUrl = typeof item?.dataUrl === 'string' ? item.dataUrl.trim() : ''
    if (!fileName || !EXTENSOES.test(fileName)) {
      res.status(400).json({
        error: 'Use PDF, PowerPoint, Word ou Excel.',
      })
      return
    }
    if (!isAllowedAttachment(dataUrl) || dataUrl.length > MAX_ATTACHMENT_CHARS) {
      res.status(400).json({
        error: `O arquivo ${fileName} não pôde ser lido ou passa de 40 MB.`,
      })
      return
    }
    materiais.push({ name: fileName, dataUrl })
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const created = await client.query<{ id: number; created_at: Date }>(
      `INSERT INTO treinamentos (name, description, audience, cover_photo, created_by_user_id)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, created_at`,
      [name, description, audience, coverPhoto, req.user?.id ?? null],
    )
    const treinamentoId = created.rows[0].id
    const arquivos: TreinamentoArquivo[] = []
    for (const material of materiais) {
      const arquivo = await client.query<{ id: number }>(
        `INSERT INTO treinamento_arquivos (treinamento_id, attachment, attachment_name)
         VALUES ($1, $2, $3)
         RETURNING id`,
        [treinamentoId, material.dataUrl, material.name],
      )
      arquivos.push({ id: arquivo.rows[0].id, name: material.name })
    }
    await client.query('COMMIT')

    const treinamento = {
      id: treinamentoId,
      name,
      description,
      audience,
      coverPhoto,
      createdAt: created.rows[0].created_at.toISOString(),
      createdByName: '',
      createdByRegistration: req.user?.registration ?? '',
      arquivos,
    }

    await writeAuditLog(req, {
      action: 'create',
      entityType: 'treinamento',
      entityId: String(treinamentoId),
      summary: `Treinamento ${name}`,
      newData: {
        name,
        description,
        audience,
        arquivos: arquivos.map((arquivo) => arquivo.name),
      },
    })

    res.status(201).json({ treinamento })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export async function downloadTreinamentoArquivo(req: Request, res: Response) {
  if (!(await podeVerMaterial(req))) {
    res.status(403).json({
      error: 'O material do treinamento é visível só para o backoffice e o administrador.',
    })
    return
  }
  const id = Number(req.params.arquivoId)
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Identificador inválido.' })
    return
  }

  const result = await query<{ attachment: string; attachment_name: string }>(
    `SELECT attachment, attachment_name
     FROM treinamento_arquivos
     WHERE id = $1`,
    [id],
  )
  const row = result.rows[0]
  const arquivo = row?.attachment ? arquivoDoDataUrl(row.attachment) : null
  if (!arquivo) {
    res.status(404).json({ error: 'Arquivo não encontrado.' })
    return
  }

  res.setHeader('Content-Type', arquivo.mime)
  res.setHeader('Content-Length', String(arquivo.buffer.length))
  res.setHeader('Content-Disposition', contentDisposition(row.attachment_name || 'arquivo'))
  res.send(arquivo.buffer)
}

export async function listTreinamentoPublicos(_req: Request, res: Response) {
  const result = await query<{ id: number; name: string }>(
    `SELECT id, name
     FROM treinamento_publicos
     ORDER BY sort_order, name`,
  )
  res.json({ publicos: result.rows })
}

export async function createTreinamentoPublico(req: Request, res: Response) {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().replace(/\s+/g, ' ') : ''
  if (!name || name.length > 80 || /^outros?$/i.test(name)) {
    res.status(400).json({ error: 'Informe o nome do novo público.' })
    return
  }

  const ordem = await query<{ max: number | null }>(
    `SELECT MAX(sort_order) AS max FROM treinamento_publicos`,
  )
  const sortOrder = Number(ordem.rows[0]?.max ?? -1) + 1

  try {
    const created = await query<{ id: number; name: string }>(
      `INSERT INTO treinamento_publicos (name, sort_order)
       VALUES ($1, $2)
       RETURNING id, name`,
      [name, sortOrder],
    )
    res.status(201).json({ publico: created.rows[0] })
  } catch (error) {
    const pgError = error as { code?: string }
    if (pgError.code !== '23505') throw error
    const existing = await query<{ id: number; name: string }>(
      `SELECT id, name FROM treinamento_publicos WHERE lower(name) = lower($1)`,
      [name],
    )
    if (!existing.rows[0]) throw error
    res.json({ publico: existing.rows[0] })
  }
}

export const treinamentoRoutes = {
  list: [requireAuth, listTreinamentos],
  create: [requireAuth, createTreinamento],
  download: [requireAuth, downloadTreinamentoArquivo],
  listPublicos: [requireAuth, listTreinamentoPublicos],
}
