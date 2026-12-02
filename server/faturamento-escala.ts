import * as XLSX from 'xlsx'

export type EscalaLinha = Record<string, string>

export type EscalaMes = {
  ano: number
  mes: number
  dataLeitura: string | null
  dataFaturamento: string | null
  colunas: string[]
  linhas: EscalaLinha[]
}

const MESES = [
  'janeiro',
  'fevereiro',
  'marco',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
]

function semAcento(texto: string) {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function dataIsoDeNumero(serial: number) {
  if (serial < 20000 || serial > 80000) return null
  const utc = new Date(Math.round((serial - 25569) * 86400 * 1000))
  if (Number.isNaN(utc.getTime())) return null
  const ano = utc.getUTCFullYear()
  if (ano < 2000 || ano > 2100) return null
  const mes = String(utc.getUTCMonth() + 1).padStart(2, '0')
  const dia = String(utc.getUTCDate()).padStart(2, '0')
  return `${ano}-${mes}-${dia}`
}

export function dataIso(valor: unknown): string | null {
  if (valor instanceof Date && !Number.isNaN(valor.getTime())) {
    const ano = valor.getFullYear()
    const mes = String(valor.getMonth() + 1).padStart(2, '0')
    const dia = String(valor.getDate()).padStart(2, '0')
    return `${ano}-${mes}-${dia}`
  }
  if (typeof valor === 'number') return dataIsoDeNumero(valor)
  const texto = String(valor ?? '').trim()
  if (!texto) return null
  if (/^\d+(\.\d+)?$/.test(texto)) return dataIsoDeNumero(Number(texto))
  const completo = texto.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/)
  if (completo) {
    const ano = completo[3].length === 2 ? `20${completo[3]}` : completo[3]
    return `${ano}-${completo[2].padStart(2, '0')}-${completo[1].padStart(2, '0')}`
  }
  const invertido = texto.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (invertido) return `${invertido[1]}-${invertido[2]}-${invertido[3]}`
  return null
}

function textoCelula(valor: unknown) {
  if (valor instanceof Date) return dataIso(valor) ?? ''
  if (typeof valor === 'number') {
    const data = dataIsoDeNumero(valor)
    if (data) return data.split('-').reverse().join('/')
    return String(valor)
  }
  return String(valor ?? '').trim()
}

export function competenciaDoTexto(texto: string) {
  const chave = semAcento(texto)
  const numerica = chave.match(/(?:^|\D)(0?[1-9]|1[0-2])\s*[./-]\s*(20\d{2})(?:\D|$)/)
  if (numerica) return { mes: Number(numerica[1]), ano: Number(numerica[2]) }
  const ano = chave.match(/20\d{2}/)
  const mesNome = MESES.findIndex((nome) => chave.includes(nome))
  if (mesNome >= 0 && ano) return { mes: mesNome + 1, ano: Number(ano[0]) }
  return null
}

function mesDoTexto(texto: string) {
  const chave = semAcento(texto)
  const numero = chave.match(/^(0?[1-9]|1[0-2])$/)
  if (numero) return Number(numero[1])
  const nome = MESES.findIndex((item) => chave === item || chave.startsWith(`${item} `))
  return nome >= 0 ? nome + 1 : null
}

function papelDaColuna(cabecalho: string) {
  const chave = semAcento(cabecalho)
  if (!chave) return ''
  if (chave.includes('leitura')) return 'leitura'
  if (chave.includes('fatur')) return 'faturamento'
  if (
    chave.includes('competenc') ||
    chave === 'mes' ||
    chave.startsWith('mes ') ||
    chave.startsWith('mes/') ||
    chave.includes('referencia')
  ) {
    return 'mes'
  }
  if (chave.includes('inicio') || chave.includes('início')) return 'inicio'
  if (chave === 'fim' || chave.includes('data fim') || chave.includes('termino')) return 'fim'
  if (chave.includes('lote')) return 'lote'
  return ''
}

function linhaVazia(valores: unknown[]) {
  return valores.every((valor) => textoCelula(valor) === '')
}

function montarMes(
  ano: number,
  mes: number,
  colunas: string[],
  linhas: EscalaLinha[],
  papeis: Map<string, string>,
): EscalaMes {
  const datas = (papel: string) =>
    linhas
      .map((linha) => {
        const coluna = [...papeis.entries()].find(([, nome]) => nome === papel)?.[0]
        return coluna ? dataIso(linha[coluna]) : null
      })
      .filter((data): data is string => Boolean(data))
      .sort()
  const leituras = datas('leitura')
  const inicios = datas('inicio')
  const faturamentos = datas('faturamento')
  const dataLeitura = leituras[0] ?? inicios[0] ?? null
  const dataFaturamento =
    faturamentos[0] ?? `${ano}-${String(mes).padStart(2, '0')}-01`
  return { ano, mes, dataLeitura, dataFaturamento, colunas, linhas }
}

export function parseEscalaPlanilha(
  buffer: Buffer,
  contexto = '',
): EscalaMes[] {
  const livro = XLSX.read(buffer, { type: 'buffer', cellDates: false })
  const nomeAba = livro.SheetNames[0]
  if (!nomeAba) throw new Error('A planilha está vazia.')
  const grade = XLSX.utils.sheet_to_json<(string | number | null)[]>(livro.Sheets[nomeAba], {
    header: 1,
    raw: true,
    defval: '',
    blankrows: false,
  })
  const ocupadas = grade.filter((linha) => !linhaVazia(linha))
  if (ocupadas.length === 0) throw new Error('A planilha não tem dados.')

  let indiceCabecalho = ocupadas.findIndex((linha) => {
    const chaves = linha.map((celula) => semAcento(textoCelula(celula)))
    return chaves.some((chave) =>
      ['leitura', 'fatur', 'lote', 'mes', 'competenc', 'inicio', 'instal'].some((marca) =>
        chave.includes(marca),
      ),
    )
  })
  if (indiceCabecalho < 0) indiceCabecalho = 0

  const cabecalhosBrutos = ocupadas[indiceCabecalho].map((celula, indice) => {
    const texto = textoCelula(celula)
    return texto || `Coluna ${indice + 1}`
  })
  const vistos = new Map<string, number>()
  const colunas = cabecalhosBrutos.map((nome) => {
    const vezes = vistos.get(nome) ?? 0
    vistos.set(nome, vezes + 1)
    return vezes === 0 ? nome : `${nome} ${vezes + 1}`
  })
  const papeis = new Map<string, string>()
  colunas.forEach((coluna) => {
    const papel = papelDaColuna(coluna)
    if (papel && ![...papeis.values()].includes(papel)) papeis.set(coluna, papel)
  })

  const linhas: EscalaLinha[] = []
  for (const bruta of ocupadas.slice(indiceCabecalho + 1)) {
    if (linhaVazia(bruta)) continue
    const linha: EscalaLinha = {}
    colunas.forEach((coluna, indice) => {
      linha[coluna] = textoCelula(bruta[indice])
    })
    if (Object.values(linha).some((valor) => valor !== '')) linhas.push(linha)
  }
  if (linhas.length === 0) throw new Error('A planilha não tem linhas de escala.')

  const referencia = competenciaDoTexto(`${contexto} ${nomeAba}`)
  const grupos = new Map<string, EscalaLinha[]>()
  const colunaMes = [...papeis.entries()].find(([, papel]) => papel === 'mes')?.[0]
  const colunaLeitura = [...papeis.entries()].find(([, papel]) => papel === 'leitura' || papel === 'inicio')?.[0]
  const colunaFaturamento = [...papeis.entries()].find(([, papel]) => papel === 'faturamento')?.[0]

  for (const linha of linhas) {
    const leitura = colunaLeitura ? dataIso(linha[colunaLeitura]) : null
    const faturamento = colunaFaturamento ? dataIso(linha[colunaFaturamento]) : null
    const data = faturamento ?? leitura
    const mesNome = colunaMes ? mesDoTexto(linha[colunaMes]) : null
    const ano = data ? Number(data.slice(0, 4)) : referencia?.ano ?? new Date().getFullYear()
    const mes = mesNome ?? (data ? Number(data.slice(5, 7)) : referencia?.mes ?? new Date().getMonth() + 1)
    const chave = `${ano}-${mes}`
    const grupo = grupos.get(chave) ?? []
    grupo.push(linha)
    grupos.set(chave, grupo)
  }

  return [...grupos.entries()]
    .map(([chave, grupo]) => {
      const [ano, mes] = chave.split('-').map(Number)
      return montarMes(ano, mes, colunas, grupo, papeis)
    })
    .sort((a, b) => a.ano - b.ano || a.mes - b.mes)
}
