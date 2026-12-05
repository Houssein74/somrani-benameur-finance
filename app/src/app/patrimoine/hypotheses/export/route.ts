// Les hypothèses du simulateur en fichier JSON, pour les garder ou les reprendre ailleurs.
import { bd } from '@/lib/db'
import { lireHypotheses } from '@/lib/simulateur/base'

export const dynamic = 'force-dynamic'

export function GET() {
  return new Response(JSON.stringify(lireHypotheses(bd()), null, 2), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'content-disposition': 'attachment; filename="boussole-hypotheses.json"', 'cache-control': 'no-store' },
  })
}
