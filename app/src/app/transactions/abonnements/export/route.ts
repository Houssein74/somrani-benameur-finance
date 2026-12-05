// Export des abonnements, avec « Payé ces 3 mois ? », à ouvrir dans Excel.
import { bd } from '@/lib/db'
import { abonnements, abonnementsCsv } from '@/lib/abonnements'
import { champ } from '@/lib/transactions'

export const dynamic = 'force-dynamic'

export function GET() {
  const jour = new Date().toISOString().slice(0, 10)
  return new Response(abonnementsCsv(abonnements(bd()), champ), {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="boussole-abonnements-${jour}.csv"`,
      'cache-control': 'private, no-store',
    },
  })
}
