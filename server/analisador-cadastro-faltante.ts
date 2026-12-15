import { query } from './db.js'
import { ANALISADOR_MODELO_CATALOG } from './routes/analisadores-tensao.js'
import {
  CADASTRO_ANALISADORES_HISTORICO,
  TROCAS_LAUDO_DUPLICADO,
} from './analisador-cadastro-historico.js'

async function nextEquipmentNumber() {
  const result = await query<{ n: string }>(`SELECT nextval('analisador_tensao_seq')::text AS n`)
  return `AT-${String(result.rows[0].n).padStart(5, '0')}`
}

/** Tira o número repetido de quem não era o dono e cadastra a série que ainda não existe. */
export async function cadastrarAnalisadoresFaltantes() {
  for (const troca of TROCAS_LAUDO_DUPLICADO) {
    await query(
      `UPDATE analisadores_tensao
       SET identificacao_laudo = regexp_replace(identificacao_laudo, '/[0-9]+$', '/' || $3::text),
           identificacao_laudo_base = CASE
             WHEN split_part(identificacao_laudo_base, '/', 2) ~ '^[0-9]+$'
               AND split_part(identificacao_laudo_base, '/', 2)::int = $2
             THEN regexp_replace(identificacao_laudo_base, '/[0-9]+$', '/' || $3::text)
             ELSE identificacao_laudo_base
           END
       WHERE btrim(numero_serie) = $1
         AND split_part(identificacao_laudo, '/', 2) ~ '^[0-9]+$'
         AND split_part(identificacao_laudo, '/', 2)::int = $2`,
      [troca.serie, troca.de, troca.para],
    )
    await query(
      `UPDATE analisador_tensao_ensaio_medicoes m
       SET identificacao_laudo = regexp_replace(m.identificacao_laudo, '/[0-9]+$', '/' || $3::text)
       FROM analisadores_tensao a
       WHERE m.analisador_id = a.id
         AND btrim(a.numero_serie) = $1
         AND split_part(m.identificacao_laudo, '/', 2) ~ '^[0-9]+$'
         AND split_part(m.identificacao_laudo, '/', 2)::int = $2`,
      [troca.serie, troca.de, troca.para],
    )
  }

  const userResult = await query<{ id: string }>(
    `SELECT id FROM users WHERE email = $1`,
    ['stephanieps.amorim@gmail.com'],
  )
  const userId = userResult.rows[0]?.id ?? null
  let created = 0

  for (const row of CADASTRO_ANALISADORES_HISTORICO) {
    const catalogEntry = ANALISADOR_MODELO_CATALOG.find((entry) => entry.modelo === row.modelo)
    if (!catalogEntry || !row.laudo) continue

    const already = await query(
      `SELECT 1 FROM analisadores_tensao
       WHERE btrim(numero_serie) = $1 OR btrim(identificacao_laudo) = $2
       LIMIT 1`,
      [row.serie, row.laudo],
    )
    if (already.rows.length) continue

    const equipmentNumber = await nextEquipmentNumber()
    const inserted = await query(
      `INSERT INTO analisadores_tensao (
         id, equipment_number, numero_serie, identificacao_laudo, identificacao_laudo_base,
         modelo, fabricante, classe, vn, vmax, instrumento, primeira_calibracao,
         data_ultima_calibracao, resultado_ultima_calibracao, created_by_user_id
       )
       SELECT $1, $2, $3, $4, $4, $5, $6, $7, $8, $9, $10, FALSE, $11, $12, $13
       WHERE NOT EXISTS (
         SELECT 1 FROM analisadores_tensao WHERE btrim(numero_serie) = $3
       )
       AND NOT EXISTS (
         SELECT 1 FROM analisadores_tensao WHERE btrim(identificacao_laudo) = $4
       )`,
      [
        `at-hist-${row.serie}`,
        equipmentNumber,
        row.serie,
        row.laudo,
        catalogEntry.modelo,
        catalogEntry.fabricante,
        catalogEntry.classe,
        catalogEntry.vn,
        catalogEntry.vmax,
        catalogEntry.instrumento,
        row.data || null,
        row.resultado || null,
        userId,
      ],
    )
    if (inserted.rowCount) created += inserted.rowCount
  }

  if (created) {
    console.log(`Cadastro histórico de analisadores: ${created} equipamento(s) incluído(s).`)
  }
}
