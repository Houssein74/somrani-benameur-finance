import { describe, expect, it } from 'vitest'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { ouvrirBase } from '../db'
import { semerBase } from '../db/base'
import { semerDemo } from '../db/demo'
import * as s from '../db/schema'
import { valeurAu } from '../analyses'
import { construireBase } from './base'
import { lancer } from './moteur'
import { fluxMesure, pontBudget, prochainTerme } from './lecture'
import { preReglages } from './scenarios'

// La base du simulateur construite sur la démo (famille fictive, 14 mois) : les constats de la revue, de bout en bout.
const ouvrir = () => {
  const bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../../drizzle') })
  semerBase(bd)
  semerDemo(bd)
  return bd
}
const JOUR = '2026-12-06'

describe('base du simulateur sur la démo (revue, chantier C1)', () => {
  const bd = ouvrir()
  const b = construireBase(bd, JOUR)!
  const [mesures] = preReglages(b)

  it('compte 26 jours de paie, dont celle versée avec les unités d’actions, et un boni entier', () => {
    const paie = b.sources.find((x) => x.role === 'bn')!
    expect(paie.joursPaie).toBe(26)
    expect(paie.rythme).toBe(paie.paieHabituelle * 26)
    expect(paie.exceptionnels.find((e) => e.date === '2025-12-26')).toMatchObject({ contientPaie: true, cents: 400_000 })
    expect(b.base.revenus.boni).toBe(6000)
    expect(b.mesure.exceptionnels).toBe(4000)
  })

  it('part de la même valeur nette que l’écran Valeur nette', () => {
    const { S } = lancer(b.base, mesures.p)
    expect(Math.abs(S.init.valeurNette - valeurAu(bd, '2026-11-30').nette / 100)).toBeLessThan(1)
    expect(b.base.avoirs.reee).toBe(24500)
  })

  it('les études : la cadette coûte comme l’aînée, mesurée sur 12 mois', () => {
    expect(b.mesure.etudes).toBe(6800)
    expect(b.base.etudes).toEqual([
      { nom: 'Aînée', debut: 2025, annees: 4, coutAn: 6800, mesureAn: 6800 },
      { nom: 'Cadette', debut: 2027, annees: 4, coutAn: 6800, mesureAn: 0 },
    ])
  })

  it('les fins de terme : le chalet en a une, le Tout-En-Un non', () => {
    expect(prochainTerme(b.base)).toEqual({ nom: 'Hypothèque du chalet', mois: '2027-06' })
    expect(b.base.dettes.teuRenouvellementT).toBeUndefined()
    expect(b.base.dettes.teuVariable).toBe(true)
  })

  it('le pont de la démo tombe juste, avec ses lignes d’études et de paies', () => {
    const lignes = pontBudget(b, mesures.p)
    expect(lignes.reduce((a, l) => a + l.montant, 0)).toBeCloseTo(lancer(b.base, mesures.p).k.budgetAn1 * 12 - fluxMesure(b), 6)
    expect(lignes.find((l) => l.cle === 'etudes')!.montant).toBeGreaterThan(0)
    expect(lignes.find((l) => l.cle === 'exceptionnels')!.montant).toBe(-4000)
  })

  it('vendre le chalet ne retire jamais les frais Airbnb reconstitués : même gain avec et sans rapport', () => {
    const vente = { ...mesures.p, chaletVendu: true, venteAn: 2028 }
    const avec = lancer(b.base, vente)
    const autre = ouvrir()
    autre.delete(s.parametre).where(eq(s.parametre.cle, 'rapport-airbnb')).run()
    const sans = construireBase(autre, JOUR)!
    expect(sans.params.chaletFrais).toBe(b.params.chaletFrais)
    const r = lancer(sans.base, { ...preReglages(sans)[0].p, chaletVendu: true, venteAn: 2028 })
    expect(r.S.vente!.net).toBeCloseTo(avec.S.vente!.net, 6)
    expect(r.k.detteRetraite).toBeCloseTo(avec.k.detteRetraite, 6)
  })
})
