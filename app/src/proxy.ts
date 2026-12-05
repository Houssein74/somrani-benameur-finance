// Première barrière : toute requête sans membre reconnu reçoit 403, avant toute page.
// La seconde est dans la mise en page : un membre listé mais pas encore activé ne voit rien.
import { NextResponse, type NextRequest } from 'next/server'
import { identifier } from '@/lib/identite'

export function proxy(request: NextRequest) {
  const r = identifier(request.headers)
  if (r.ok) return NextResponse.next()
  // Le serveur MCP répond en JSON, toujours 403 (un 401 lancerait un parcours OAuth dans mcp-remote).
  if (request.nextUrl.pathname === '/mcp') return NextResponse.json({ error: 'accès refusé' }, { status: 403 })
  const page = `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Accès refusé</title><body style="font-family:system-ui,sans-serif;margin:0;padding:40px 20px;background:#f4f6f5;color:#0d1410"><h1 style="font-size:24px;margin:0 0 8px">Accès refusé</h1><p style="margin:0;color:#55615a">${r.raison} Boussole ne s’ouvre que pour les membres de la famille, par Tailscale.</p></body></html>`
  return new NextResponse(page, { status: 403, headers: { 'content-type': 'text/html; charset=utf-8' } })
}

export const config = {
  // Tout, sauf les fichiers statiques de Next et les polices.
  matcher: ['/((?!_next/static|_next/image|fonts/|favicon.ico).*)'],
}
