const CERTIFICADO_PATTERN = /^VM(\d+)_(\d{4})\/(\d+)$/i

export function calibrationYear(date: Date) {
  const year = Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
    }).format(date),
  )
  return Number.isInteger(year) ? year : date.getFullYear()
}

/** O próximo número é o maior já usado + 1. */
export function proximoNumeroCertificado(usados: number[]) {
  const ultimo = usados.reduce((max, numero) => {
    if (!Number.isInteger(numero) || numero <= 0) return max
    return Math.max(max, numero)
  }, 0)
  return ultimo + 1
}

/** 9 vira 009. 201 e 240 permanecem com três dígitos. */
export function formatarNumeroCertificado(numero: number | string) {
  const texto = String(numero)
  return texto.length >= 3 ? texto : texto.padStart(3, '0')
}

/** Primeira calibração gera VM1. As seguintes começam em VM2. O número depois da barra é o próximo livre. */
export function identificacaoLaudoInicial(primeiraCalibracao: boolean, year: number, numero: number) {
  return `VM${primeiraCalibracao ? 1 : 2}_${year}/${formatarNumeroCertificado(numero)}`
}

/** VM2_2024/075 no ano de 2026 vira VM3_2026/075. O ID depois da barra permanece. */
export function nextIdentificacaoLaudo(current: string, year: number) {
  const match = current.trim().match(CERTIFICADO_PATTERN)
  if (!match || !Number.isInteger(year)) return current.trim()
  return `VM${Number(match[1]) + 1}_${year}/${formatarNumeroCertificado(match[3])}`
}
