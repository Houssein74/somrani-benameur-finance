// Chantier C2 (constat A9) : sur la famille fictive, chaque chiffre vedette mesuré est le même dans le sommaire,
// sur son écran et dans Vue d'ensemble. Les écrans appellent les mêmes fonctions que ce test.
import { describe, expect, it } from 'vitest'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { ouvrirBase } from './db'
import { semerBase } from './db/base'
import { MOIS_SANS_RELEVE_CARTE, semerDemo } from './db/demo'
import { semerDemoDocuments } from './documents/demo'
import { ensemble, phraseFlux, totalDepenses } from './ensemble'
import { budgets, compteDeResultat, reconciliation, revenus } from './analyses'
import { reponseBien, reponsesAnalyses, reponsesPatrimoine } from './reponses'
import { chercher } from './transactions'
import { montant, nomMoisAnnee } from './format'

describe('un même chiffre mesuré partout (famille fictive)', () => {
  const bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../drizzle') })
  semerBase(bd)
  semerDemo(bd)
  semerDemoDocuments(bd)
  const e = ensemble(bd)!
  const analyses = reponsesAnalyses(bd)
  const patrimoine = reponsesPatrimoine(bd)

  it('entré moins sorti : la même phrase dans le sommaire, sur Flux et sur Vue d’ensemble', () => {
    expect(analyses['/analyses/flux']!.titre).toBe(phraseFlux(e.total.flux, e.mesure, montant))
    expect(analyses['/analyses/flux']!.courte).toContain(montant(e.total.flux, { signe: true }))
  })

  it('le total des dépenses : Vue d’ensemble, le calcul exposé à Insights et l’en-tête de Transactions', () => {
    const t = chercher(bd, { du: e.periode.debut, au: e.periode.fin }).totaux
    expect(totalDepenses(bd, e.periode)).toBe(e.total.depenses)
    expect(t.depenses).toBe(e.total.depenses)
    expect(t.revenus).toBe(e.total.revenus)
  })

  it('les revenus : le sommaire, l’écran Revenus et Vue d’ensemble', () => {
    const r = revenus(bd)!
    expect(r.total).toBe(e.total.revenus)
    expect(analyses['/analyses/revenus']!.titre).toContain(montant(r.total))
  })

  it('la valeur nette : le sommaire et Vue d’ensemble', () => {
    expect(patrimoine['/patrimoine/valeur-nette']!.titre).toContain(montant(e.valeurNette.nette))
  })

  it('le résultat de chaque immeuble : le sommaire et son écran', () => {
    for (const b of ['chalet', 'duplex'] as const) {
      const c = compteDeResultat(bd, b)!
      expect(reponseBien(bd, b)!.titre).toContain(montant(Math.abs(c.resultat)))
    }
  })

  it('la mention de fiabilité est la même partout et nomme le relevé manquant', () => {
    const phrase = e.mesure.resume!.phrase
    expect(phrase).toBe(`il manque Visa familiale ··0002 de ${nomMoisAnnee(MOIS_SANS_RELEVE_CARTE)}`)
    expect(revenus(bd)!.mesure.resume!.phrase).toBe(phrase)
    expect(budgets(bd)!.mesure.resume!.phrase).toBe(phrase)
    expect(reconciliation(bd)!.mesure.resume!.phrase).toBe(phrase)
    expect(e.mesure.incomplets).toEqual([MOIS_SANS_RELEVE_CARTE])
  })

  it('la vérification des chiffres : le verdict du sommaire suit les deux contrôles', () => {
    const r = reconciliation(bd)!
    expect(analyses['/analyses/reconciliation']!.attention ?? false).toBe(r.verification.tient !== true)
  })
})
