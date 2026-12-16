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
    horarioFim: string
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

export async function podeVerMaterial(req: Request) {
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
    proximaTurmaHorarioFim: row.proxima_turma?.horarioFim ?? null,
    proximaTurmaToken: row.proxima_turma?.token ?? null,
    proximaTurmaInscritos: Number(row.proxima_turma?.inscritos ?? 0),
  }
}

const FIM_DO_EVENTO_SQL = `e.realizado_em + (
  CASE
    WHEN e.horario_fim ~ '^[0-2][0-9]:[0-5][0-9]$' THEN e.horario_fim
    ELSE e.horario
  END
)::time`

const EVENTO_CONCLUIDO_SQL = `e.horario ~ '^[0-2][0-9]:[0-5][0-9]$'
  AND (${FIM_DO_EVENTO_SQL}) <= (NOW() AT TIME ZONE 'America/Sao_Paulo')`

const MATRICULA_INSCRITA_SQL = `lower(regexp_replace(trim(c.matricula), '\\s+', '', 'g'))
  = lower(regexp_replace(trim(u.registration), '\\s+', '', 'g'))`

async function arquivosLiberadosParaInscrito(userId: string) {
  const result = await query<{ treinamento_id: number; id: number; name: string }>(
    `SELECT DISTINCT e.treinamento_id, a.id, a.attachment_name AS name
     FROM treinamento_evento_checkins c
     JOIN treinamento_eventos e ON e.id = c.evento_id
     JOIN users u ON u.id = $1
     JOIN treinamento_revisao_arquivos ra ON ra.revisao_id = e.revisao_id
     JOIN treinamento_arquivos a ON a.id = ra.arquivo_id
     WHERE ${MATRICULA_INSCRITA_SQL}
       AND ${EVENTO_CONCLUIDO_SQL}
     ORDER BY a.id`,
    [userId],
  )
  const porTreinamento = new Map<number, TreinamentoArquivo[]>()
  for (const row of result.rows) {
    const lista = porTreinamento.get(row.treinamento_id) ?? []
    lista.push({ id: row.id, name: row.name })
    porTreinamento.set(row.treinamento_id, lista)
  }
  return porTreinamento
}

async function inscritoPodeBaixar(req: Request, arquivoId: number) {
  if (!req.user?.id) return false
  const result = await query<{ ok: number }>(
    `SELECT 1 AS ok
     FROM treinamento_arquivos a
     JOIN treinamento_revisao_arquivos ra ON ra.arquivo_id = a.id
     JOIN treinamento_eventos e ON e.revisao_id = ra.revisao_id
     JOIN treinamento_evento_checkins c ON c.evento_id = e.id
     JOIN users u ON u.id = $2
     WHERE a.id = $1
       AND ${MATRICULA_INSCRITA_SQL}
       AND ${EVENTO_CONCLUIDO_SQL}
     LIMIT 1`,
    [arquivoId, req.user.id],
  )
  return result.rows.length > 0
}

export async function listTreinamentos(req: Request, res: Response) {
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
                'horarioFim', CASE
                  WHEN e.horario_fim ~ '^[0-2][0-9]:[0-5][0-9]$' THEN e.horario_fim
                  ELSE e.horario
                END,
                'token', e.share_token,
                'inscritos', (
                  SELECT count(*)::int
                  FROM treinamento_evento_checkins c
                  WHERE c.evento_id = e.id
                )
              )
              FROM treinamento_eventos e
              WHERE e.treinamento_id = t.id
                AND e.cancelled_at IS NULL
                AND e.horario ~ '^[0-2][0-9]:[0-5][0-9]$'
                AND (${FIM_DO_EVENTO_SQL}) > (NOW() AT TIME ZONE 'America/Sao_Paulo')
              ORDER BY e.realizado_em, e.horario
              LIMIT 1
            ) AS proxima_turma
     FROM treinamentos t
     LEFT JOIN users u ON u.id = t.created_by_user_id
     LEFT JOIN treinamento_revisao_arquivos ra ON ra.revisao_id = (
       SELECT r.id
       FROM treinamento_revisoes r
       WHERE r.treinamento_id = t.id
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT 1
     )
     LEFT JOIN treinamento_arquivos a ON a.id = ra.arquivo_id
     GROUP BY t.id, u.name, u.registration
     ORDER BY t.created_at DESC, t.id DESC`,
  )
  const verMaterial = await podeVerMaterial(req)
  const liberados = !verMaterial && req.user?.id ? await arquivosLiberadosParaInscrito(req.user.id) : null
  res.json({
    treinamentos: result.rows.map((row) => {
      const treinamento = mapTreinamento(row)
      if (!verMaterial) {
        treinamento.arquivos = liberados?.get(row.id) ?? []
        treinamento.createdByName = ''
        treinamento.createdByRegistration = ''
        treinamento.createdAt = ''
      }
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
    const revisao = await client.query<{ id: number }>(
      `INSERT INTO treinamento_revisoes (
         treinamento_id, name, description, audience, cover_photo, created_by_user_id
       )
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [treinamentoId, name, description, audience, coverPhoto, req.user?.id ?? null],
    )
    const arquivos: TreinamentoArquivo[] = []
    for (const material of materiais) {
      const arquivo = await client.query<{ id: number }>(
        `INSERT INTO treinamento_arquivos (treinamento_id, attachment, attachment_name)
         VALUES ($1, $2, $3)
         RETURNING id`,
        [treinamentoId, material.dataUrl, material.name],
      )
      const arquivoId = arquivo.rows[0].id
      await client.query(
        `INSERT INTO treinamento_revisao_arquivos (revisao_id, arquivo_id) VALUES ($1, $2)`,
        [revisao.rows[0].id, arquivoId],
      )
      arquivos.push({ id: arquivoId, name: material.name })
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

function mesmosIds(esquerda: number[], direita: number[]) {
  if (esquerda.length !== direita.length) return false
  const a = [...esquerda].sort((x, y) => x - y)
  const b = [...direita].sort((x, y) => x - y)
  return a.every((id, indice) => id === b[indice])
}

function idsDosArquivos(arquivos: TreinamentoArquivo[] | null) {
  return (arquivos ?? []).map((arquivo) => arquivo.id).sort((a, b) => a - b)
}

export async function updateTreinamento(req: Request, res: Response) {
  if (!(await podeVerMaterial(req))) {
    res.status(403).json({ error: 'Só o backoffice e o administrador podem editar o treinamento.' })
    return
  }
  const treinamentoId = Number(req.params.treinamentoId)
  if (!Number.isInteger(treinamentoId) || treinamentoId <= 0) {
    res.status(400).json({ error: 'Identificador inválido.' })
    return
  }

  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : ''
  const audience = typeof req.body?.audience === 'string' ? req.body.audience.trim() : ''
  const coverPhoto = typeof req.body?.coverPhoto === 'string' ? req.body.coverPhoto.trim() : ''
  const files = Array.isArray(req.body?.files) ? req.body.files : []
  const manterInformados: unknown[] = Array.isArray(req.body?.manterArquivoIds) ? req.body.manterArquivoIds : []
  const manterArquivoIds: number[] = []
  for (const item of manterInformados) {
    const id = Number(item)
    if (Number.isInteger(id) && id > 0 && !manterArquivoIds.includes(id)) manterArquivoIds.push(id)
  }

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
  if (coverPhoto && (!CAPA_DATA_URL.test(coverPhoto) || coverPhoto.length > MAX_COVER_CHARS)) {
    res.status(400).json({ error: 'Envie uma foto de capa em JPG, PNG ou WebP.' })
    return
  }
  if (files.length + manterArquivoIds.length === 0) {
    res.status(400).json({ error: 'Mantenha ou envie pelo menos um arquivo do material.' })
    return
  }
  if (files.length + manterArquivoIds.length > MAX_ARQUIVOS) {
    res.status(400).json({ error: `A versão atual aceita no máximo ${MAX_ARQUIVOS} arquivos.` })
    return
  }

  const materiais: { name: string; dataUrl: string }[] = []
  for (const item of files) {
    const fileName = typeof item?.name === 'string' ? item.name.trim() : ''
    const dataUrl = typeof item?.dataUrl === 'string' ? item.dataUrl.trim() : ''
    if (!fileName || !EXTENSOES.test(fileName)) {
      res.status(400).json({ error: 'Use PDF, PowerPoint, Word ou Excel.' })
      return
    }
    if (!isAllowedAttachment(dataUrl) || dataUrl.length > MAX_ATTACHMENT_CHARS) {
      res.status(400).json({ error: `O arquivo ${fileName} não pôde ser lido ou passa de 40 MB.` })
      return
    }
    materiais.push({ name: fileName, dataUrl })
  }

  const atual = await query<{
    name: string
    description: string
    audience: string
    cover_photo: string
    created_at: Date
    created_by_name: string | null
    created_by_registration: string | null
  }>(
    `SELECT t.name, t.description, t.audience, t.cover_photo, t.created_at,
            u.name AS created_by_name, u.registration AS created_by_registration
     FROM treinamentos t
     LEFT JOIN users u ON u.id = t.created_by_user_id
     WHERE t.id = $1`,
    [treinamentoId],
  )
  const registro = atual.rows[0]
  if (!registro) {
    res.status(404).json({ error: 'Treinamento não encontrado.' })
    return
  }

  const versaoAtual = await query<{ id: number }>(
    `SELECT id
     FROM treinamento_revisoes
     WHERE treinamento_id = $1
     ORDER BY created_at DESC, id DESC
     LIMIT 1`,
    [treinamentoId],
  )
  const revisaoAtualId = versaoAtual.rows[0]?.id
  if (!revisaoAtualId) {
    res.status(409).json({ error: 'Este treinamento ainda não tem uma versão para editar.' })
    return
  }

  const arquivosAtuais = await query<{ id: number }>(
    `SELECT arquivo_id AS id
     FROM treinamento_revisao_arquivos
     WHERE revisao_id = $1`,
    [revisaoAtualId],
  )
  const idsAtuais = arquivosAtuais.rows.map((arquivo) => arquivo.id)
  if (!manterArquivoIds.every((id) => idsAtuais.includes(id))) {
    res.status(400).json({ error: 'Um dos arquivos selecionados não faz parte da versão atual.' })
    return
  }

  const capaNova = coverPhoto || registro.cover_photo
  const semMudanca =
    name === registro.name &&
    description === registro.description &&
    audience === registro.audience &&
    capaNova === registro.cover_photo &&
    materiais.length === 0 &&
    mesmosIds(manterArquivoIds, idsAtuais)
  if (semMudanca) {
    res.status(400).json({ error: 'Nada foi alterado.' })
    return
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const novos: TreinamentoArquivo[] = []
    for (const material of materiais) {
      const arquivo = await client.query<{ id: number }>(
        `INSERT INTO treinamento_arquivos (treinamento_id, attachment, attachment_name)
         VALUES ($1, $2, $3)
         RETURNING id`,
        [treinamentoId, material.dataUrl, material.name],
      )
      novos.push({ id: arquivo.rows[0].id, name: material.name })
    }
    const revisao = await client.query<{ id: number }>(
      `INSERT INTO treinamento_revisoes (
         treinamento_id, name, description, audience, cover_photo, created_by_user_id
       )
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [treinamentoId, name, description, audience, capaNova, req.user?.id ?? null],
    )
    const ligados = [...manterArquivoIds, ...novos.map((arquivo) => arquivo.id)]
    for (const arquivoId of ligados) {
      await client.query(
        `INSERT INTO treinamento_revisao_arquivos (revisao_id, arquivo_id) VALUES ($1, $2)`,
        [revisao.rows[0].id, arquivoId],
      )
    }
    await client.query(
      `UPDATE treinamentos
       SET name = $2, description = $3, audience = $4, cover_photo = $5
       WHERE id = $1`,
      [treinamentoId, name, description, audience, capaNova],
    )
    const nomesMantidos = await client.query<{ id: number; attachment_name: string }>(
      `SELECT id, attachment_name
       FROM treinamento_arquivos
       WHERE id = ANY($1::int[])
       ORDER BY id`,
      [manterArquivoIds],
    )
    await client.query('COMMIT')

    const arquivos = [
      ...nomesMantidos.rows.map((arquivo) => ({ id: arquivo.id, name: arquivo.attachment_name })),
      ...novos,
    ].sort((a, b) => a.id - b.id)

    await writeAuditLog(req, {
      action: 'update',
      entityType: 'treinamento',
      entityId: String(treinamentoId),
      summary: `Edição do treinamento ${name}`,
      oldData: {
        name: registro.name,
        description: registro.description,
        audience: registro.audience,
        arquivos: idsAtuais,
      },
      newData: {
        name,
        description,
        audience,
        arquivos: arquivos.map((arquivo) => arquivo.name),
      },
    })

    res.json({
      treinamento: {
        id: treinamentoId,
        name,
        description,
        audience,
        coverPhoto: capaNova,
        createdAt: registro.created_at.toISOString(),
        createdByName: registro.created_by_name || '',
        createdByRegistration: registro.created_by_registration || '',
        arquivos,
      },
    })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export async function listTreinamentoHistorico(req: Request, res: Response) {
  if (!(await podeVerMaterial(req))) {
    res.status(403).json({ error: 'O histórico do treinamento é visível só para o backoffice e o administrador.' })
    return
  }
  const treinamentoId = Number(req.params.treinamentoId)
  if (!Number.isInteger(treinamentoId) || treinamentoId <= 0) {
    res.status(400).json({ error: 'Identificador inválido.' })
    return
  }

  const result = await query<{
    id: number
    name: string
    description: string
    audience: string
    cover_photo: string
    created_at: Date
    created_by_name: string | null
    created_by_registration: string | null
    arquivos: TreinamentoArquivo[] | null
  }>(
    `SELECT r.id, r.name, r.description, r.audience, r.cover_photo, r.created_at,
            u.name AS created_by_name,
            u.registration AS created_by_registration,
            COALESCE(
              json_agg(
                json_build_object('id', a.id, 'name', a.attachment_name)
                ORDER BY a.id
              ) FILTER (WHERE a.id IS NOT NULL),
              '[]'
            ) AS arquivos
     FROM treinamento_revisoes r
     LEFT JOIN users u ON u.id = r.created_by_user_id
     LEFT JOIN treinamento_revisao_arquivos ra ON ra.revisao_id = r.id
     LEFT JOIN treinamento_arquivos a ON a.id = ra.arquivo_id
     WHERE r.treinamento_id = $1
     GROUP BY r.id, u.name, u.registration
     ORDER BY r.created_at ASC, r.id ASC`,
    [treinamentoId],
  )

  const revisoes = result.rows.map((row, indice) => {
    const anterior = result.rows[indice - 1]
    const mudancas = !anterior
      ? ['Versão inicial']
      : [
          row.name !== anterior.name ? 'Nome' : '',
          row.description !== anterior.description ? 'Descrição' : '',
          row.audience !== anterior.audience ? 'Público sugerido' : '',
          row.cover_photo !== anterior.cover_photo ? 'Capa' : '',
          idsDosArquivos(row.arquivos).join(',') !== idsDosArquivos(anterior.arquivos).join(',')
            ? 'Material'
            : '',
        ].filter(Boolean)
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      audience: row.audience || '',
      createdAt: row.created_at.toISOString(),
      createdByName: row.created_by_name || '',
      createdByRegistration: row.created_by_registration || '',
      arquivos: Array.isArray(row.arquivos) ? row.arquivos : [],
      mudancas,
    }
  })

  res.json({ revisoes: revisoes.reverse() })
}

export async function downloadTreinamentoArquivo(req: Request, res: Response) {
  const id = Number(req.params.arquivoId)
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Identificador inválido.' })
    return
  }
  if (!(await podeVerMaterial(req)) && !(await inscritoPodeBaixar(req, id))) {
    res.status(403).json({
      error: 'O material fica disponível para quem se inscreveu, depois que o evento termina.',
    })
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
  update: [requireAuth, updateTreinamento],
  historico: [requireAuth, listTreinamentoHistorico],
  download: [requireAuth, downloadTreinamentoArquivo],
  listPublicos: [requireAuth, listTreinamentoPublicos],
}
