import * as XLSX from 'xlsx'

export type EscalaLinha = Record<string, string>

export type EscalaMes = {
  ano: number
  mes: number
  dataLeitura: string | null
  dataFaturamento: string | null
  colunas: string[]
  linhas: EscalaLinha[]
  observacao: string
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
  for (let indice = 0; indice < MESES.length; indice += 1) {
    const nome = MESES[indice]
    const cheio = chave.match(new RegExp(`${nome}\\s*[./-]?\\s*(20\\d{2})`))
    if (cheio) return { mes: indice + 1, ano: Number(cheio[1]) }
    const curto = chave.match(new RegExp(`${nome}\\s*[./-]?\\s*(\\d{2})(?!\\d)`))
    if (curto) return { mes: indice + 1, ano: 2000 + Number(curto[1]) }
  }
  return null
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

function normalizarCabecalho(texto: string) {
  return texto.replace(/\s+/g, ' ').trim()
}

function canonizarCabecalho(texto: string) {
  const normal = normalizarCabecalho(texto)
  const chave = semAcento(normal)
  if (chave.includes('geracao') && chave.includes('arquivo')) return 'DATA DA GERAÇÃO DO ARQUIVO'
  return normal
}

function montarMes(
  ano: number,
  mes: number,
  colunas: string[],
  linhas: EscalaLinha[],
  papeis: Map<string, string>,
  observacao = '',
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
  return { ano, mes, dataLeitura, dataFaturamento, colunas, linhas, observacao }
}

function pontuarCabecalho(linha: unknown[]) {
  const chaves = linha.map((celula) => semAcento(normalizarCabecalho(textoCelula(celula))))
  if (chaves.some((chave) => chave.includes('escala de faturamento'))) return 0
  const temLote = chaves.some((chave) => chave === 'lote' || chave.startsWith('lote '))
  const temData = chaves.some(
    (chave) =>
      chave.includes('leitura') ||
      chave.includes('vencimento') ||
      chave.includes('geracao') ||
      chave.includes('impressao'),
  )
  if (temLote && temData) return 3
  const papeis = chaves.map(papelDaColuna).filter(Boolean)
  return papeis.length >= 2 ? 2 : 0
}

function grupoDoTitulo(titulo: string, nomeAba: string) {
  const partes = titulo
    .split(/\s*-\s*/)
    .map((parte) => parte.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  const ultima = partes.length >= 2 ? partes[partes.length - 1] : ''
  if (
    ultima &&
    !competenciaDoTexto(ultima) &&
    !semAcento(ultima).startsWith('escala de faturamento')
  ) {
    return ultima
  }
  return nomeAba
}

function nomearColunas(cabecalhos: string[]) {
  const vistos = new Map<string, number>()
  return cabecalhos.map((nome) => {
    const vezes = vistos.get(nome) ?? 0
    vistos.set(nome, vezes + 1)
    return vezes === 0 ? nome : `${nome} ${vezes + 1}`
  })
}

function atribuirPapeis(colunas: string[]) {
  const papeis = new Map<string, string>()
  colunas.forEach((coluna) => {
    const papel = papelDaColuna(coluna)
    if (papel && ![...papeis.values()].includes(papel)) papeis.set(coluna, papel)
  })
  return papeis
}

type AbaEscala = {
  ano: number
  mes: number
  grupo: string
  colunas: string[]
  linhas: EscalaLinha[]
  feriados: string
}

function lerAba(
  planilha: XLSX.WorkSheet,
  nomeAba: string,
  contexto: string,
): AbaEscala | null {
  const grade = XLSX.utils.sheet_to_json<(string | number | null)[]>(planilha, {
    header: 1,
    raw: true,
    defval: '',
    blankrows: false,
  })
  const ocupadas = grade.filter((linha) => !linhaVazia(linha))
  if (ocupadas.length === 0) return null

  let melhor = -1
  let indiceCabecalho = -1
  ocupadas.forEach((linha, indice) => {
    const nota = pontuarCabecalho(linha)
    if (nota > melhor) {
      melhor = nota
      indiceCabecalho = indice
    }
  })
  if (indiceCabecalho < 0 || melhor < 2) return null

  const titulo = ocupadas
    .slice(0, indiceCabecalho)
    .map((linha) => normalizarCabecalho(linha.map(textoCelula).filter(Boolean).join(' ')))
    .find(Boolean) ?? ''
  const nomeadas = nomearColunas(
    ocupadas[indiceCabecalho].map((celula, indice) => {
      const texto = canonizarCabecalho(textoCelula(celula))
      return texto || `Coluna ${indice + 1}`
    }),
  )
  const usadas = nomeadas
    .map((nome, indice) => ({ nome, indice }))
    .filter((coluna) => !/^Coluna \d+$/.test(coluna.nome))
  const colunas = (usadas.length > 0 ? usadas : nomeadas.map((nome, indice) => ({ nome, indice }))).map(
    (coluna) => coluna.nome,
  )
  const posicao = new Map(
    (usadas.length > 0 ? usadas : nomeadas.map((nome, indice) => ({ nome, indice }))).map((coluna) => [
      coluna.nome,
      coluna.indice,
    ]),
  )
  const linhas: EscalaLinha[] = []
  const feriados: string[] = []

  for (const bruta of ocupadas.slice(indiceCabecalho + 1)) {
    const primeira = normalizarCabecalho(textoCelula(bruta[0]))
    if (semAcento(primeira).startsWith('feriado')) {
      const texto = bruta
        .slice(1)
        .map((celula) => normalizarCabecalho(textoCelula(celula)))
        .filter(Boolean)
        .join(' ')
      if (texto) feriados.push(texto)
      continue
    }
    const linha: EscalaLinha = {}
    colunas.forEach((coluna) => {
      linha[coluna] = textoCelula(bruta[posicao.get(coluna) ?? 0])
    })
    if (!Object.values(linha).some((valor) => valor !== '')) continue
    if (!primeira) continue
    linhas.push(linha)
  }
  if (linhas.length === 0) return null

  const papeis = atribuirPapeis(colunas)
  const colunaLeitura = [...papeis.entries()].find(([, papel]) => papel === 'leitura' || papel === 'inicio')?.[0]
  const datas = linhas
    .map((linha) => (colunaLeitura ? dataIso(linha[colunaLeitura]) : null))
    .filter((data): data is string => Boolean(data))
  const contagem = new Map<string, number>()
  for (const data of datas) {
    const chave = data.slice(0, 7)
    contagem.set(chave, (contagem.get(chave) ?? 0) + 1)
  }
  const moda = [...contagem.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  const referencia =
    competenciaDoTexto(titulo) ??
    competenciaDoTexto(`${contexto} ${nomeAba}`) ??
    (moda ? { ano: Number(moda.slice(0, 4)), mes: Number(moda.slice(5, 7)) } : null)
  if (!referencia) return null

  return {
    ano: referencia.ano,
    mes: referencia.mes,
    grupo: grupoDoTitulo(titulo, nomeAba),
    colunas,
    linhas,
    feriados: feriados.join(' '),
  }
}

export function parseEscalaPlanilha(
  buffer: Buffer,
  contexto = '',
): EscalaMes[] {
  const livro = XLSX.read(buffer, { type: 'buffer', cellDates: false })
  if (livro.SheetNames.length === 0) throw new Error('A planilha está vazia.')
  const abas = livro.SheetNames.flatMap((nomeAba) => {
    const aba = lerAba(livro.Sheets[nomeAba], nomeAba, contexto)
    return aba ? [aba] : []
  })
  if (abas.length === 0) throw new Error('A planilha não tem linhas de escala.')

  const mostrarGrupo = abas.length > 1
  const porMes = new Map<string, AbaEscala[]>()
  for (const aba of abas) {
    const chave = `${aba.ano}-${aba.mes}`
    const grupo = porMes.get(chave) ?? []
    grupo.push(aba)
    porMes.set(chave, grupo)
  }

  return [...porMes.entries()]
    .map(([chave, grupo]) => {
      const [ano, mes] = chave.split('-').map(Number)
      const colunas: string[] = []
      if (mostrarGrupo) colunas.push('Grupo')
      for (const aba of grupo) {
        for (const coluna of aba.colunas) {
          if (!colunas.includes(coluna)) colunas.push(coluna)
        }
      }
      const linhas = grupo.flatMap((aba) =>
        aba.linhas.map((linha) => {
          const completa: EscalaLinha = {}
          for (const coluna of colunas) {
            completa[coluna] = coluna === 'Grupo' ? aba.grupo : linha[coluna] ?? ''
          }
          return completa
        }),
      )
      const feriados = [...new Set(grupo.map((aba) => aba.feriados).filter(Boolean))]
      return montarMes(ano, mes, colunas, linhas, atribuirPapeis(colunas), feriados.join('\n'))
    })
    .sort((a, b) => a.ano - b.ano || a.mes - b.mes)
}
