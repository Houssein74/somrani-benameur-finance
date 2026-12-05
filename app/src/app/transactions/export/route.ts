// Export du journal, avec les mêmes filtres que l'écran, à ouvrir dans Excel.
import { bd } from '@/lib/db'
import { exporterCsv, type Filtres } from '@/lib/transactions'

export const dynamic = 'force-dynamic'

export function GET(req: Request) {
  const p = new URL(req.url).searchParams
  const f: Filtres = Object.fromEntries(['q', 'mois', 'compte', 'nature', 'categorie', 'bien', 'marchand'].map((k) => [k, p.get(k) ?? undefined]))
  const jour = new Date().toISOString().slice(0, 10)
  return new Response(exporterCsv(bd(), f), {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="boussole-operations-${jour}.csv"`,
      'cache-control': 'private, no-store',
    },
  })
}
