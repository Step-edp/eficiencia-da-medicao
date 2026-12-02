import type * as XLSX from 'xlsx'

export type IntervaloHemera = {
  inicio: string
  fim: string
}

function dataIso(ano: number, mes: number, dia: number) {
  return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
}

/** Último dia do mês faturado até o dia 2 do mês seguinte. Abril → 30/04 a 02/05. */
export function intervaloIntegralizacaoHemera(ano: number, mes: number): IntervaloHemera {
  const ultimoDia = new Date(ano, mes, 0).getDate()
  const seguinte = new Date(ano, mes, 2)
  return {
    inicio: dataIso(ano, mes, ultimoDia),
    fim: dataIso(seguinte.getFullYear(), seguinte.getMonth() + 1, seguinte.getDate()),
  }
}

export function formatarDataHemera(iso: string) {
  const [ano, mes, dia] = iso.split('-')
  return `${dia}/${mes}/${ano}`
}

function semAcento(texto: string) {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

/** Abas que o passo a passo manda fechar antes de exportar. */
export function abaParaFechar(nome: string) {
  const chave = semAcento(nome)
  return /\bdia\s*29\b/.test(chave) || /\blote\s*41\b/.test(chave)
}

function excluirPrimeiraLinha(xlsx: typeof XLSX, planilha: XLSX.WorkSheet) {
  const referencia = planilha['!ref']
  if (!referencia) return planilha
  const faixa = xlsx.utils.decode_range(referencia)
  if (faixa.e.r <= faixa.s.r) return xlsx.utils.aoa_to_sheet([])

  const nova: XLSX.WorkSheet = {}
  for (let linha = faixa.s.r + 1; linha <= faixa.e.r; linha += 1) {
    for (let coluna = faixa.s.c; coluna <= faixa.e.c; coluna += 1) {
      const origem = planilha[xlsx.utils.encode_cell({ r: linha, c: coluna })]
      if (!origem) continue
      nova[xlsx.utils.encode_cell({ r: linha - faixa.s.r - 1, c: coluna })] = origem
    }
  }
  nova['!ref'] = xlsx.utils.encode_range({
    s: { r: 0, c: faixa.s.c },
    e: { r: faixa.e.r - faixa.s.r - 1, c: faixa.e.c },
  })
  if (planilha['!cols']) nova['!cols'] = planilha['!cols']
  return nova
}

export async function limparPlanilhaHemera(buffer: ArrayBuffer) {
  const xlsx = await import('xlsx')
  const livro = xlsx.read(buffer, { type: 'array', cellDates: false })
  if (livro.SheetNames.length === 0) throw new Error('A planilha do Hemera está vazia.')

  const mantidas = livro.SheetNames.filter((nome) => !abaParaFechar(nome))
  const nomes = mantidas.length > 0 ? mantidas : livro.SheetNames
  const novo = xlsx.utils.book_new()
  for (const nome of nomes) {
    xlsx.utils.book_append_sheet(novo, excluirPrimeiraLinha(xlsx, livro.Sheets[nome]), nome.slice(0, 31))
  }
  const saida = xlsx.write(novo, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer
  return new Blob([saida], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}
