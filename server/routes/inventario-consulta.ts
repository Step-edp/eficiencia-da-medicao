import type { Request, Response } from 'express'
import { query } from '../db.js'

const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2]|oficial)$/

type Iq09StoredRow = Record<string, string>

function normalizeSerial(value: string) {
  return value.trim().replace(/\s+/g, '')
}

function serialKey(value: string) {
  return normalizeSerial(value).toLowerCase()
}

function sortRank(monthKey: string) {
  const year = Number(monthKey.slice(0, 4))
  if (monthKey.endsWith('-oficial')) return year * 100 + 99
  return year * 100 + Number(monthKey.slice(5, 7))
}

export async function listInventarioPeriods(_req: Request, res: Response) {
  const result = await query<{ month_key: string }>(
    `SELECT month_key
     FROM iq09_exports
     WHERE jsonb_typeof(rows_json) = 'array' AND jsonb_array_length(rows_json) > 0
     UNION
     SELECT DISTINCT month_key
     FROM inventario_scans`,
  )

  const monthKeys = result.rows
    .map((row) => row.month_key)
    .filter((monthKey) => MONTH_KEY_RE.test(monthKey))

  res.json({ monthKeys })
}

export async function searchInventarioMedidor(req: Request, res: Response) {
  const serial =
    typeof req.query.serial === 'string' ? normalizeSerial(req.query.serial) : ''
  if (!serial) {
    res.status(400).json({ error: 'Informe o número de série do medidor.' })
    return
  }

  const target = serial.toLowerCase()
  const [exportsResult, scansResult] = await Promise.all([
    query<{ month_key: string; material: string; description: string }>(
      `SELECT e.month_key,
              COALESCE(elem->>'Material', '') AS material,
              COALESCE(elem->>'Texto breve material', '') AS description
       FROM iq09_exports e
       CROSS JOIN LATERAL jsonb_array_elements(
         CASE WHEN jsonb_typeof(e.rows_json) = 'array' THEN e.rows_json ELSE '[]'::jsonb END
       ) elem
       WHERE lower(regexp_replace(COALESCE(elem->>'Nº de série', ''), '\\s+', '', 'g')) = $1`,
      [target],
    ),
    query<{
      month_key: string
      serial: string
      material: string
      description: string
      registered_at: Date
    }>(
      `SELECT month_key, serial, material, description, registered_at
       FROM inventario_scans
       WHERE lower(serial) = $1
       ORDER BY registered_at DESC`,
      [target],
    ),
  ])

  const byMonth = new Map<
    string,
    {
      monthKey: string
      inIq09: boolean
      serialized: boolean
      material: string
      description: string
      registeredAt: string | null
    }
  >()

  for (const row of exportsResult.rows) {
    if (!MONTH_KEY_RE.test(row.month_key)) continue
    const current = byMonth.get(row.month_key) ?? {
      monthKey: row.month_key,
      inIq09: false,
      serialized: false,
      material: '',
      description: '',
      registeredAt: null,
    }
    current.inIq09 = true
    if (!current.material) current.material = row.material
    if (!current.description) current.description = row.description
    byMonth.set(row.month_key, current)
  }

  for (const row of scansResult.rows) {
    if (!MONTH_KEY_RE.test(row.month_key)) continue
    const current = byMonth.get(row.month_key) ?? {
      monthKey: row.month_key,
      inIq09: false,
      serialized: false,
      material: '',
      description: '',
      registeredAt: null,
    }
    current.serialized = true
    if (!current.material) current.material = row.material
    if (!current.description) current.description = row.description
    const registeredAt = row.registered_at.toISOString()
    if (!current.registeredAt || registeredAt > current.registeredAt) {
      current.registeredAt = registeredAt
    }
    byMonth.set(row.month_key, current)
  }

  const items = [...byMonth.values()].sort(
    (left, right) => sortRank(right.monthKey) - sortRank(left.monthKey),
  )

  res.json({ serial, items })
}

export async function getInventarioDashboard(_req: Request, res: Response) {
  const [exportsResult, scansResult] = await Promise.all([
    query<{ month_key: string; rows_json: Iq09StoredRow[] }>(
      `SELECT month_key, rows_json FROM iq09_exports`,
    ),
    query<{ month_key: string; serial: string }>(
      `SELECT month_key, serial FROM inventario_scans`,
    ),
  ])

  const iq09ByMonth = new Map<string, Set<string>>()
  for (const row of exportsResult.rows) {
    if (!MONTH_KEY_RE.test(row.month_key)) continue
    const serials = iq09ByMonth.get(row.month_key) ?? new Set<string>()
    const rows = Array.isArray(row.rows_json) ? row.rows_json : []
    for (const item of rows) {
      const key = serialKey(item['Nº de série'] || '')
      if (key) serials.add(key)
    }
    iq09ByMonth.set(row.month_key, serials)
  }

  const scansByMonth = new Map<string, Set<string>>()
  for (const row of scansResult.rows) {
    if (!MONTH_KEY_RE.test(row.month_key)) continue
    const serials = scansByMonth.get(row.month_key) ?? new Set<string>()
    const key = serialKey(row.serial)
    if (key) serials.add(key)
    scansByMonth.set(row.month_key, serials)
  }

  const keys = new Set<string>([...iq09ByMonth.keys(), ...scansByMonth.keys()])
  const months: DashboardItem[] = []
  const official: DashboardItem[] = []

  for (const monthKey of keys) {
    const iq09 = iq09ByMonth.get(monthKey) ?? new Set<string>()
    const scanned = scansByMonth.get(monthKey) ?? new Set<string>()
    let found = 0
    for (const serial of iq09) {
      if (scanned.has(serial)) found += 1
    }
    let fora = 0
    for (const serial of scanned) {
      if (!iq09.has(serial)) fora += 1
    }
    const total = iq09.size
    const item: DashboardItem = {
      monthKey,
      total,
      found,
      fora,
      percent: total === 0 ? null : Math.round((found / total) * 100),
    }
    if (monthKey.endsWith('-oficial')) official.push(item)
    else months.push(item)
  }

  months.sort((left, right) => sortRank(right.monthKey) - sortRank(left.monthKey))
  official.sort((left, right) => sortRank(right.monthKey) - sortRank(left.monthKey))

  res.json({ months, official })
}

type DashboardItem = {
  monthKey: string
  total: number
  found: number
  fora: number
  percent: number | null
}
