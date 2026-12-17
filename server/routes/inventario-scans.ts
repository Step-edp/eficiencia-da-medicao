import type { Request, Response } from 'express'
import { writeAuditLog } from '../audit.js'
import { query } from '../db.js'

const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2]|oficial)$/

type ScanRow = {
  id: string
  month_key: string
  serial: string
  material: string
  description: string
  matched: boolean
  registered_at: Date
}

type Iq09StoredRow = Record<string, string>

function normalizeSerial(value: string) {
  return value.trim().replace(/\s+/g, '')
}

function mapScan(row: ScanRow) {
  return {
    id: row.id,
    monthKey: row.month_key,
    serial: row.serial,
    material: row.material,
    description: row.description,
    matched: row.matched,
    registeredAt: row.registered_at.toISOString(),
  }
}

async function matchIq09(monthKey: string, serial: string) {
  const result = await query<{ rows_json: Iq09StoredRow[] }>(
    `SELECT rows_json FROM iq09_exports WHERE month_key = $1`,
    [monthKey],
  )
  const rows = result.rows[0]?.rows_json ?? []
  const target = serial.toLowerCase()
  const found = rows.find(
    (row) => normalizeSerial(row['Nº de série'] || '').toLowerCase() === target,
  )
  if (!found) {
    return { material: '', description: '', matched: false }
  }
  return {
    material: found.Material || '',
    description: found['Texto breve material'] || '',
    matched: true,
  }
}

export async function listInventarioScans(req: Request, res: Response) {
  const monthKey =
    typeof req.params.monthKey === 'string' ? req.params.monthKey.trim() : ''
  if (!MONTH_KEY_RE.test(monthKey)) {
    res.status(400).json({ error: 'Informe um mês válido no formato AAAA-MM.' })
    return
  }

  const result = await query<ScanRow>(
    `SELECT id, month_key, serial, material, description, matched, registered_at
     FROM inventario_scans
     WHERE month_key = $1
     ORDER BY registered_at DESC`,
    [monthKey],
  )

  res.json({ monthKey, items: result.rows.map(mapScan) })
}

export async function createInventarioScan(req: Request, res: Response) {
  const monthKey =
    typeof req.body?.monthKey === 'string' ? req.body.monthKey.trim() : ''
  const serial =
    typeof req.body?.serial === 'string' ? normalizeSerial(req.body.serial) : ''

  if (!MONTH_KEY_RE.test(monthKey)) {
    res.status(400).json({ error: 'Informe um mês válido no formato AAAA-MM.' })
    return
  }
  if (!serial) {
    res.status(400).json({ error: 'Informe o número de série.' })
    return
  }

  const existing = await query<ScanRow>(
    `SELECT id, month_key, serial, material, description, matched, registered_at
     FROM inventario_scans
     WHERE month_key = $1 AND lower(serial) = lower($2)`,
    [monthKey, serial],
  )
  if (existing.rows[0]) {
    res.status(409).json({ error: `Série ${serial} já foi registrada.` })
    return
  }

  const match = await matchIq09(monthKey, serial)
  const id = `inv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

  try {
    const inserted = await query<ScanRow>(
      `INSERT INTO inventario_scans (
         id, month_key, serial, material, description, matched, created_by_user_id
       ) VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, month_key, serial, material, description, matched, registered_at`,
      [
        id,
        monthKey,
        serial,
        match.material,
        match.description,
        match.matched,
        req.user?.id ?? null,
      ],
    )

    const item = mapScan(inserted.rows[0])
    await writeAuditLog(req, {
      action: 'create',
      entityType: 'inventario_scan',
      entityId: item.id,
      summary: `Série ${serial} registrada no inventário ${monthKey}.`,
      newData: item,
    })

    res.status(201).json({ item })
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? error.code : ''
    if (code === '23505') {
      res.status(409).json({ error: `Série ${serial} já foi registrada.` })
      return
    }
    throw error
  }
}

export async function deleteInventarioScan(req: Request, res: Response) {
  const id = typeof req.params.id === 'string' ? req.params.id.trim() : ''
  if (!id) {
    res.status(400).json({ error: 'Informe a série a remover.' })
    return
  }

  const removed = await query<ScanRow>(
    `DELETE FROM inventario_scans
     WHERE id = $1
     RETURNING id, month_key, serial, material, description, matched, registered_at`,
    [id],
  )
  const row = removed.rows[0]
  if (!row) {
    res.status(404).json({ error: 'Série não encontrada.' })
    return
  }

  await writeAuditLog(req, {
    action: 'delete',
    entityType: 'inventario_scan',
    entityId: row.id,
    summary: `Série ${row.serial} removida do inventário ${row.month_key}.`,
    oldData: mapScan(row),
  })

  res.json({ ok: true, id: row.id })
}
