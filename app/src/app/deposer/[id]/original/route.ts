// L'original archivé d'un document, tel qu'il a été déposé.
import fs from 'node:fs'
import path from 'node:path'
import { dossierDonnees } from '@/lib/db'
import { documentParId } from '@/lib/requetes'

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const d = documentParId((await params).id)
  if (!d) return new Response('Introuvable', { status: 404 })
  const racine = path.resolve(dossierDonnees())
  const chemin = path.resolve(racine, d.cheminArchive)
  if (!chemin.startsWith(racine + path.sep) || !fs.existsSync(chemin)) return new Response('Introuvable', { status: 404 })
  return new Response(new Uint8Array(fs.readFileSync(chemin)), {
    headers: {
      'content-type': d.mime || 'application/octet-stream',
      'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(d.nomOriginal)}`,
      'cache-control': 'private, no-store',
    },
  })
}
