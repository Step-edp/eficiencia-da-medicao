import type { Request, Response } from 'express'
import { query } from '../db.js'
import { parseEscalaPlanilha } from '../faturamento-escala.js'
import {
  consultarEmailEscala,
  gravarEscalas,
  statusEmailEscala,
  tabelaPronta,
} from '../faturamento-escala-mail.js'

type Linha = {
  ano: number
  mes: number
  data_leitura: string | null
  data_faturamento: string | null
  origem: string
  assunto: string
  remetente: string
  recebido_em: string | null
  arquivo_nome: string
  colunas: string[]
  linhas: Record<string, string>[]
  importado_em: string
  importado_por: string
  observacao: string
}

function apresentar(linha: Linha) {
  return {
    ano: linha.ano,
    mes: linha.mes,
    dataLeitura: linha.data_leitura,
    dataFaturamento: linha.data_faturamento,
    origem: linha.origem,
    assunto: linha.assunto,
    remetente: linha.remetente,
    recebidoEm: linha.recebido_em,
    arquivoNome: linha.arquivo_nome,
    colunas: linha.colunas ?? [],
    linhas: linha.linhas ?? [],
    importadoEm: linha.importado_em,
    importadoPor: linha.importado_por,
    observacao: linha.observacao || '',
  }
}

export async function listarEscalas(req: Request, res: Response) {
  await tabelaPronta()
  const ano = Number(req.query.ano)
  const filtro = Number.isInteger(ano) && ano >= 2000 ? ano : new Date().getFullYear()
  const resultado = await query<Linha>(
    `SELECT ano, mes, data_leitura::text, data_faturamento::text, origem, assunto, remetente,
            recebido_em, arquivo_nome, colunas, linhas, importado_em, importado_por, observacao
     FROM faturamento_cativo_escalas
     WHERE ano = $1
     ORDER BY mes`,
    [filtro],
  )
  res.json({ ano: filtro, meses: resultado.rows.map(apresentar), email: statusEmailEscala() })
}

export async function importarEscala(req: Request, res: Response) {
  const arquivo = typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64 : ''
  const nome = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : 'escala.xlsx'
  if (!arquivo) {
    res.status(400).json({ error: 'Envie a planilha da Escala de Faturamento.' })
    return
  }
  if (!/\.(xlsx|xlsm|xls|csv)$/i.test(nome)) {
    res.status(400).json({ error: 'A escala precisa ser uma planilha .xlsx, .xlsm, .xls ou .csv.' })
    return
  }
  try {
    const meses = parseEscalaPlanilha(Buffer.from(arquivo, 'base64'), nome)
    await gravarEscalas(meses, {
      origem: 'manual',
      arquivoNome: nome,
      importadoPor: req.user?.registration || '',
    })
    res.json({ meses: meses.length, anos: [...new Set(meses.map((mes) => mes.ano))] })
  } catch (erro) {
    res.status(400).json({
      error: erro instanceof Error ? erro.message : 'Não foi possível ler a planilha.',
    })
  }
}

export async function consultarEscalaEmail(_req: Request, res: Response) {
  const resultado = await consultarEmailEscala()
  res.json(resultado)
}
