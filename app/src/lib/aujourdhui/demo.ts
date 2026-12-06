// Mode démo : deux rappels fictifs, datés par rapport au jour où la démo est créée, pour qu'Aujourd'hui ait quelque
// chose à montrer (les relevés de démo, eux, ont des dates fixes).
import type { BD } from '../db'
import * as s from '../db/schema'
import { aujourdhuiLocal, plusJours } from './dates'

export function semerDemoAujourdhui(bd: BD, aujourdhui = aujourdhuiLocal()) {
  bd.insert(s.rappel)
    .values([
      { id: 'demo-rappel-reee', titre: 'Cotisation REEE (exemple)', date: plusJours(aujourdhui, 10), montantCents: 250_000, note: 'Dernière année de subvention : avant le 31 décembre.', source: 'systeme', creePar: 'systeme', creeLe: new Date().toISOString() },
      { id: 'demo-rappel-assurance', titre: 'Assurance auto à renouveler (exemple)', date: plusJours(aujourdhui, 24), montantCents: null, note: null, source: 'systeme', creePar: 'systeme', creeLe: new Date().toISOString() },
    ])
    .onConflictDoNothing()
    .run()
}
