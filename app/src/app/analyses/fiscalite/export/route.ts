// Export du dossier fiscal d'une année : classeur Excel, pièces justificatives et relevés, dans un ZIP.
import { bd } from '@/lib/db'
import { exporterDossier } from '@/lib/documents/fiscalite'

export const dynamic = 'force-dynamic'

export function GET(req: Request) {
  const a = Number(new URL(req.url).searchParams.get('annee'))
  const annee = Number.isInteger(a) && a > 2000 && a < 2100 ? a : new Date().getFullYear()
  const { nom, zip } = exporterDossier(bd(), annee)
  return new Response(new Uint8Array(zip), {
    headers: {
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="${encodeURIComponent(nom)}"; filename*=UTF-8''${encodeURIComponent(nom)}`,
      'cache-control': 'private, no-store',
    },
  })
}
