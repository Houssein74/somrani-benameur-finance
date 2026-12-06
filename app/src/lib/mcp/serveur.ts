// Le protocole MCP (HTTP « streamable », réponses JSON sans flux SSE), écrit à la main comme à l'étape 0 :
// quatre méthodes suffisent (initialize, ping, tools/list, tools/call) et on évite une dépendance de plus.
// Chaque appel d'outil est inscrit dans appel_mcp (qui, quel outil, combien de lignes), jamais les réponses.
import type { BD } from '@/lib/db'
import * as s from '@/lib/db/schema'
import { ErreurArguments, OUTILS, outil } from './outils'

export const VERSIONS_MCP = ['2025-11-25', '2025-06-18', '2025-03-26'] as const
const INSTRUCTIONS =
  'Boussole, les finances de la famille, en lecture seule. Les montants sont en cents de dollar canadien (123456 = 1 234,56 $) ; ' +
  'négatif = sortie du compte. Les règles comptables sont celles de l’outil « definitions » : le flux (chèques, cartes, marge) ' +
  'n’est pas le résultat (revenus moins dépenses). Répondez en français.'

type Message = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> }
type Reponse = { jsonrpc: '2.0'; id: string | number | null; result?: unknown; error?: { code: number; message: string } }

export type ContexteMcp = { bd: BD; membre: string; version: string; aujourdhui?: string }

function journaliser(c: ContexteMcp, outil: string, demande: unknown, resultat: 'ok' | 'erreur' | 'refus', lignes: number | null) {
  try {
    c.bd
      .insert(s.appelMcp)
      .values({ quand: new Date().toISOString(), qui: c.membre, outil, demande: demande ? JSON.stringify(demande).slice(0, 500) : null, lignes, resultat })
      .run()
  } catch (e) {
    console.error('[mcp] journal impossible :', e)
  }
}

function un(msg: Message, c: ContexteMcp): Reponse | null {
  const id = msg.id ?? null
  const r = (result: unknown): Reponse => ({ jsonrpc: '2.0', id, result })
  const e = (code: number, message: string): Reponse => ({ jsonrpc: '2.0', id, error: { code, message } })
  if (!msg || typeof msg !== 'object' || typeof msg.method !== 'string') return e(-32600, 'Requête invalide')
  switch (msg.method) {
    case 'initialize': {
      const demande = msg.params?.protocolVersion
      return r({
        protocolVersion: (VERSIONS_MCP as readonly unknown[]).includes(demande) ? demande : VERSIONS_MCP[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'boussole', version: c.version },
        instructions: INSTRUCTIONS,
      })
    }
    case 'ping':
      return r({})
    case 'tools/list':
      return r({ tools: OUTILS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema, annotations: { readOnlyHint: true, openWorldHint: false } })) })
    case 'tools/call': {
      const nom = typeof msg.params?.name === 'string' ? msg.params.name : ''
      const args = (msg.params?.arguments && typeof msg.params.arguments === 'object' ? msg.params.arguments : {}) as Record<string, unknown>
      const o = outil(nom)
      if (!o) {
        journaliser(c, nom || '?', args, 'refus', null)
        return e(-32602, `Outil inconnu : ${nom}`)
      }
      try {
        const res = o.executer(args, { bd: c.bd, membre: c.membre, aujourdhui: c.aujourdhui })
        journaliser(c, nom, args, 'ok', res.lignes ?? null)
        return r({ content: [{ type: 'text', text: JSON.stringify(res.donnees ?? null) }], isError: false })
      } catch (err) {
        const message = err instanceof ErreurArguments ? err.message : 'L’outil a échoué ; l’erreur est dans le journal de l’app.'
        if (!(err instanceof ErreurArguments)) console.error(`[mcp] ${nom} a échoué :`, err)
        journaliser(c, nom, args, 'erreur', null)
        return r({ content: [{ type: 'text', text: message }], isError: true })
      }
    }
    default:
      if (msg.id === undefined) return null // notification : pas de réponse
      return e(-32601, `Méthode inconnue : ${msg.method}`)
  }
}

/** Traite le corps JSON d'un POST /mcp. null = rien à répondre (202). */
export function traiter(corps: unknown, c: ContexteMcp): Reponse | Reponse[] | null {
  const lot = Array.isArray(corps) ? corps : [corps]
  const reponses = lot.map((m) => un(m as Message, c)).filter((x): x is Reponse => x !== null)
  if (!reponses.length) return null
  return Array.isArray(corps) ? reponses : reponses[0]
}
