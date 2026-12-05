// Serveur MCP de Boussole pour Claude Desktop (par mcp-remote, sur le tailnet). Lecture seule.
// Deux conditions : l'identité Tailscale d'un membre activé (vérifiée aussi par proxy.ts) et le jeton MCP en vigueur.
// Toujours 403 et jamais 401 : un 401 lancerait dans mcp-remote un parcours OAuth qui n'existe pas ici.
// Une requête qui échoue ne doit jamais arrêter l'app : tout est rattrapé et répond 500.
import { NextResponse } from 'next/server'
import { bd } from '@/lib/db'
import { identifier } from '@/lib/identite'
import { membre } from '@/lib/requetes'
import { jetonValide } from '@/lib/mcp/jeton'
import { traiter } from '@/lib/mcp/serveur'
import * as s from '@/lib/db/schema'

export const dynamic = 'force-dynamic'
const TAILLE_MAX = 1_000_000

const refus = (message: string) => NextResponse.json({ error: message }, { status: 403 })

export async function POST(req: Request) {
  try {
    const id = identifier(req.headers)
    if (!id.ok) return refus('accès refusé')
    const m = membre(id.membreId)
    if (!m?.actif) return refus('membre pas encore activé')
    if (!jetonValide(req.headers.get('authorization'))) {
      console.log(`[mcp] refusé pour ${id.membreId} : jeton absent ou invalide`)
      try {
        bd().insert(s.appelMcp).values({ quand: new Date().toISOString(), qui: id.membreId, outil: '(jeton)', resultat: 'refus' }).run()
      } catch {}
      return refus('jeton MCP absent ou invalide')
    }
    if (Number(req.headers.get('content-length') ?? 0) > TAILLE_MAX) return NextResponse.json({ error: 'requête trop grande' }, { status: 413 })
    let corps: unknown
    try {
      corps = JSON.parse(await req.text())
    } catch {
      return NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON invalide' } }, { status: 400 })
    }
    const reponse = traiter(corps, { bd: bd(), membre: id.membreId, version: process.env.BOUSSOLE_VERSION ?? 'dev' })
    if (reponse === null) return new NextResponse(null, { status: 202 })
    return NextResponse.json(reponse)
  } catch (e) {
    console.error('[mcp] erreur :', e)
    return NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: -32603, message: 'Erreur interne' } }, { status: 500 })
  }
}

// Pas de flux SSE ouvert par le serveur ni de session à fermer.
export function GET() {
  return new NextResponse(null, { status: 405, headers: { allow: 'POST' } })
}
export function DELETE() {
  return new NextResponse(null, { status: 405, headers: { allow: 'POST' } })
}
