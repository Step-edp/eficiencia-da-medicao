import tls from 'node:tls'
import { query } from './db.js'
import { parseEscalaPlanilha, type EscalaMes } from './faturamento-escala.js'

const ASSUNTO = 'escala de faturamento'
const INTERVALO_MS = 6 * 60 * 60 * 1000

export type EmailEscalaStatus = {
  configurado: boolean
  provedor: 'microsoft' | 'imap' | null
  caixa: string | null
  ultimaConsulta: string | null
  ultimoErro: string | null
  ultimaMensagem: string | null
}

const status: EmailEscalaStatus = {
  configurado: false,
  provedor: null,
  caixa: null,
  ultimaConsulta: null,
  ultimoErro: null,
  ultimaMensagem: null,
}

type Mensagem = {
  id: string
  assunto: string
  remetente: string
  recebidoEm: string | null
  anexos: { nome: string; conteudo: Buffer }[]
}

function semAcento(texto: string) {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

function caixaConfigurada() {
  const graph =
    process.env.GRAPH_TENANT_ID?.trim() &&
    process.env.GRAPH_CLIENT_ID?.trim() &&
    process.env.GRAPH_CLIENT_SECRET?.trim() &&
    process.env.GRAPH_MAIL_USER?.trim()
  if (graph) {
    return {
      provedor: 'microsoft' as const,
      caixa: process.env.GRAPH_MAIL_USER!.trim(),
    }
  }
  const usuario = process.env.IMAP_USER?.trim() || process.env.SMTP_USER?.trim()
  const senha = process.env.IMAP_PASS?.trim() || process.env.SMTP_PASS?.trim()
  if (usuario && senha) {
    return { provedor: 'imap' as const, caixa: usuario }
  }
  return null
}

export function statusEmailEscala(): EmailEscalaStatus {
  const caixa = caixaConfigurada()
  return {
    ...status,
    configurado: Boolean(caixa),
    provedor: caixa?.provedor ?? null,
    caixa: caixa?.caixa ?? null,
  }
}

export async function tabelaPronta() {
  await query(`
    CREATE TABLE IF NOT EXISTS faturamento_cativo_escalas (
      ano INTEGER NOT NULL,
      mes INTEGER NOT NULL,
      data_leitura DATE,
      data_faturamento DATE,
      origem TEXT NOT NULL,
      assunto TEXT NOT NULL DEFAULT '',
      remetente TEXT NOT NULL DEFAULT '',
      recebido_em TIMESTAMPTZ,
      arquivo_nome TEXT NOT NULL DEFAULT '',
      colunas JSONB NOT NULL DEFAULT '[]',
      linhas JSONB NOT NULL DEFAULT '[]',
      mensagem_id TEXT NOT NULL DEFAULT '',
      importado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      importado_por TEXT NOT NULL DEFAULT '',
      observacao TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (ano, mes)
    );

    ALTER TABLE faturamento_cativo_escalas
      ADD COLUMN IF NOT EXISTS observacao TEXT NOT NULL DEFAULT '';

    CREATE TABLE IF NOT EXISTS faturamento_cativo_email_vistos (
      mensagem_id TEXT PRIMARY KEY,
      visto_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `)
}

export async function gravarEscalas(
  meses: EscalaMes[],
  origem: {
    origem: 'email' | 'manual'
    assunto?: string
    remetente?: string
    recebidoEm?: string | null
    arquivoNome?: string
    mensagemId?: string
    importadoPor?: string
  },
) {
  await tabelaPronta()
  for (const mes of meses) {
    await query(
      `INSERT INTO faturamento_cativo_escalas
        (ano, mes, data_leitura, data_faturamento, origem, assunto, remetente, recebido_em,
         arquivo_nome, colunas, linhas, mensagem_id, importado_em, importado_por, observacao)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,NOW(),$13,$14)
       ON CONFLICT (ano, mes) DO UPDATE SET
         data_leitura = EXCLUDED.data_leitura,
         data_faturamento = EXCLUDED.data_faturamento,
         origem = EXCLUDED.origem,
         assunto = EXCLUDED.assunto,
         remetente = EXCLUDED.remetente,
         recebido_em = EXCLUDED.recebido_em,
         arquivo_nome = EXCLUDED.arquivo_nome,
         colunas = EXCLUDED.colunas,
         linhas = EXCLUDED.linhas,
         mensagem_id = EXCLUDED.mensagem_id,
         importado_em = NOW(),
         importado_por = EXCLUDED.importado_por,
         observacao = EXCLUDED.observacao`,
      [
        mes.ano,
        mes.mes,
        mes.dataLeitura,
        mes.dataFaturamento,
        origem.origem,
        origem.assunto ?? '',
        origem.remetente ?? '',
        origem.recebidoEm ?? null,
        origem.arquivoNome ?? '',
        JSON.stringify(mes.colunas),
        JSON.stringify(mes.linhas),
        origem.mensagemId ?? '',
        origem.importadoPor ?? '',
        mes.observacao ?? '',
      ],
    )
  }
}

async function jaVista(mensagemId: string) {
  const resultado = await query<{ mensagem_id: string }>(
    `SELECT mensagem_id FROM faturamento_cativo_email_vistos WHERE mensagem_id = $1`,
    [mensagemId],
  )
  return resultado.rows.length > 0
}

async function marcarVista(mensagemId: string) {
  await query(
    `INSERT INTO faturamento_cativo_email_vistos (mensagem_id) VALUES ($1)
     ON CONFLICT (mensagem_id) DO NOTHING`,
    [mensagemId],
  )
}

function anexoDePlanilha(nome: string) {
  return /\.(xlsx|xlsm|xls|csv)$/i.test(nome)
}

async function importarMensagem(mensagem: Mensagem) {
  if (await jaVista(mensagem.id)) return 0
  const anexos = mensagem.anexos.filter((anexo) => anexoDePlanilha(anexo.nome))
  if (anexos.length === 0) return 0
  let meses = 0
  for (const anexo of anexos) {
    const extraidos = parseEscalaPlanilha(anexo.conteudo, `${mensagem.assunto} ${anexo.nome}`)
    await gravarEscalas(extraidos, {
      origem: 'email',
      assunto: mensagem.assunto,
      remetente: mensagem.remetente,
      recebidoEm: mensagem.recebidoEm,
      arquivoNome: anexo.nome,
      mensagemId: mensagem.id,
      importadoPor: 'E-mail',
    })
    meses += extraidos.length
  }
  await marcarVista(mensagem.id)
  return meses
}

async function tokenMicrosoft() {
  const corpo = new URLSearchParams({
    client_id: process.env.GRAPH_CLIENT_ID!.trim(),
    client_secret: process.env.GRAPH_CLIENT_SECRET!.trim(),
    scope: 'https://graph.microsoft.com/.default',
    grant_type: 'client_credentials',
  })
  const resposta = await fetch(
    `https://login.microsoftonline.com/${process.env.GRAPH_TENANT_ID!.trim()}/oauth2/v2.0/token`,
    { method: 'POST', body: corpo },
  )
  const json = (await resposta.json()) as { access_token?: string; error_description?: string }
  if (!resposta.ok || !json.access_token) {
    throw new Error(json.error_description || 'O Microsoft 365 não autorizou a leitura da caixa.')
  }
  return json.access_token
}

async function mensagensMicrosoft(): Promise<Mensagem[]> {
  const token = await tokenMicrosoft()
  const caixa = process.env.GRAPH_MAIL_USER!.trim()
  const lista = await fetch(
    `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(caixa)}/mailFolders/inbox/messages?$top=40&$orderby=receivedDateTime desc&$select=id,subject,from,receivedDateTime,hasAttachments`,
    { headers: { Authorization: `Bearer ${token}` } },
  )
  const json = (await lista.json()) as {
    value?: {
      id: string
      subject?: string
      receivedDateTime?: string
      hasAttachments?: boolean
      from?: { emailAddress?: { address?: string } }
    }[]
    error?: { message?: string }
  }
  if (!lista.ok) throw new Error(json.error?.message || 'A caixa de e-mail não respondeu.')
  const candidatas = (json.value ?? []).filter(
    (item) => item.hasAttachments && semAcento(item.subject ?? '').includes(ASSUNTO),
  )
  const mensagens: Mensagem[] = []
  for (const item of candidatas) {
    const anexosResposta = await fetch(
      `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(caixa)}/messages/${item.id}/attachments`,
      { headers: { Authorization: `Bearer ${token}` } },
    )
    const anexosJson = (await anexosResposta.json()) as {
      value?: { name?: string; contentBytes?: string }[]
    }
    if (!anexosResposta.ok) continue
    mensagens.push({
      id: item.id,
      assunto: item.subject ?? '',
      remetente: item.from?.emailAddress?.address ?? '',
      recebidoEm: item.receivedDateTime ?? null,
      anexos: (anexosJson.value ?? [])
        .filter((anexo) => anexo.name && anexo.contentBytes)
        .map((anexo) => ({
          nome: anexo.name!,
          conteudo: Buffer.from(anexo.contentBytes!, 'base64'),
        })),
    })
  }
  return mensagens
}

function comandoImap(tag: string, linha: string) {
  return `${tag} ${linha}\r\n`
}

async function mensagensImap(): Promise<Mensagem[]> {
  const host = process.env.IMAP_HOST?.trim() || 'outlook.office365.com'
  const usuario = (process.env.IMAP_USER?.trim() || process.env.SMTP_USER!.trim())
  const senha = (process.env.IMAP_PASS?.trim() || process.env.SMTP_PASS!.trim())
  const bruto = await new Promise<string>((resolve, reject) => {
    const socket = tls.connect({ host, port: 993, servername: host })
    let texto = ''
    let etapa = 0
    const enviar = (tag: string, linha: string) => socket.write(comandoImap(tag, linha))
    const falhou = (erro: Error) => {
      socket.destroy()
      reject(erro)
    }
    socket.setTimeout(25000, () => falhou(new Error('A caixa de e-mail demorou para responder.')))
    socket.on('error', falhou)
    socket.on('data', (pedaco) => {
      texto += pedaco.toString('latin1')
      if (etapa === 0 && texto.includes('* OK')) {
        etapa = 1
        enviar('A1', `LOGIN ${JSON.stringify(usuario)} ${JSON.stringify(senha)}`)
      } else if (etapa === 1 && texto.includes('A1 OK')) {
        etapa = 2
        enviar('A2', 'SELECT INBOX')
      } else if (etapa === 1 && texto.includes('A1 NO')) {
        falhou(new Error('A caixa recusou o usuário ou a senha do e-mail.'))
      } else if (etapa === 2 && texto.includes('A2 OK')) {
        etapa = 3
        const desde = new Date(Date.now() - 62 * 24 * 60 * 60 * 1000)
        const meses = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
        const data = `${String(desde.getUTCDate()).padStart(2, '0')}-${meses[desde.getUTCMonth()]}-${desde.getUTCFullYear()}`
        enviar('A3', `SEARCH SINCE ${data} SUBJECT "Escala de Faturamento"`)
      } else if (etapa === 3 && texto.includes('A3 OK')) {
        const ids = texto
          .split('* SEARCH')
          .pop()
          ?.split('A3')[0]
          ?.trim()
          .split(/\s+/)
          .filter((id) => /^\d+$/.test(id))
        if (!ids?.length) {
          socket.end()
          resolve('')
          return
        }
        etapa = 4
        enviar('A4', `FETCH ${ids.slice(-8).join(',')} (BODY.PEEK[])`)
      } else if (etapa === 4 && texto.includes('A4 OK')) {
        socket.end()
        resolve(texto)
      }
    })
  })
  return extrairMensagensImap(bruto)
}

function extrairMensagensImap(bruto: string): Mensagem[] {
  if (!bruto) return []
  const blocos = bruto.split(/\r\n\* \d+ FETCH /).slice(1)
  const mensagens: Mensagem[] = []
  for (const bloco of blocos) {
    const inicio = bloco.indexOf('Subject:')
    const mime = inicio >= 0 ? bloco.slice(inicio) : bloco
    const assunto = mime.match(/Subject:\s*(.+)/i)?.[1]?.trim() ?? ''
    if (!semAcento(assunto).includes(ASSUNTO)) continue
    const remetente = mime.match(/From:.*<([^>]+)>/i)?.[1] ?? mime.match(/From:\s*(\S+)/i)?.[1] ?? ''
    const dataBruta = mime.match(/Date:\s*(.+)/i)?.[1]?.trim() ?? ''
    const instante = dataBruta ? new Date(dataBruta) : null
    const data = instante && !Number.isNaN(instante.getTime()) ? instante.toISOString() : null
    const anexos: Mensagem['anexos'] = []
    const partes = mime.split(/(?=--[^\r\n]+)/)
    for (const parte of partes) {
      const nome =
        parte.match(/filename\*?=(?:UTF-8'')?"?([^";\r\n]+)"?/i)?.[1] ??
        parte.match(/name="?([^";\r\n]+)"?/i)?.[1] ??
        ''
      if (!anexoDePlanilha(nome)) continue
      const corpo = parte.split(/\r\n\r\n/).slice(1).join('\r\n\r\n').replace(/\r\n/g, '')
      const base64 = corpo.replace(/[^A-Za-z0-9+/=]/g, '')
      if (base64.length < 32) continue
      anexos.push({ nome: decodeURIComponent(nome), conteudo: Buffer.from(base64, 'base64') })
    }
    const id = `${assunto}|${data ?? ''}|${anexos.map((anexo) => anexo.nome).join(',')}`
    mensagens.push({
      id,
      assunto,
      remetente,
      recebidoEm: data,
      anexos,
    })
  }
  return mensagens
}

let consultando = false

export async function consultarEmailEscala() {
  if (consultando) return { importados: 0, status: statusEmailEscala() }
  consultando = true
  try {
    await tabelaPronta()
    const caixa = caixaConfigurada()
    status.ultimaConsulta = new Date().toISOString()
    if (!caixa) {
      status.ultimoErro = null
      status.ultimaMensagem = 'A caixa de e-mail ainda não está configurada.'
      return { importados: 0, status: statusEmailEscala() }
    }
    const mensagens = caixa.provedor === 'microsoft' ? await mensagensMicrosoft() : await mensagensImap()
    let importados = 0
    for (const mensagem of mensagens) importados += await importarMensagem(mensagem)
    status.ultimoErro = null
    status.ultimaMensagem =
      importados > 0
        ? `A escala chegou por e-mail e entrou na plataforma (${importados} mês${importados === 1 ? '' : 'es'}).`
        : 'Nenhum e-mail novo com o título Escala de Faturamento.'
    return { importados, status: statusEmailEscala() }
  } catch (erro) {
    status.ultimoErro = erro instanceof Error ? erro.message : 'Falha ao consultar o e-mail.'
    status.ultimaMensagem = status.ultimoErro
    return { importados: 0, status: statusEmailEscala() }
  } finally {
    consultando = false
  }
}

export function iniciarConsultaEscalaFaturamento() {
  const rodar = () => {
    void consultarEmailEscala().catch((erro) => {
      console.error('Consulta da escala de faturamento:', erro)
    })
  }
  setTimeout(rodar, 20000)
  setInterval(rodar, INTERVALO_MS)
}
