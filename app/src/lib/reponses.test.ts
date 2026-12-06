import { describe, expect, it } from 'vitest'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { ouvrirBase, type BD } from './db'
import { semerBase } from './db/base'
import { semerDemo } from './db/demo'
import { semerDemoDocuments } from './documents/demo'
import { ensemble } from './ensemble'
import { montant } from './format'
import { reponseFlux, reponsesAnalyses, reponsesPatrimoine } from './reponses'

function base(demo: boolean): BD {
  const bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../drizzle') })
  semerBase(bd)
  if (demo) {
    semerDemo(bd)
    semerDemoDocuments(bd)
  }
  return bd
}

describe('réponses du jour des sommaires', () => {
  it('une base vide ne casse aucun sommaire', () => {
    const bd = base(false)
    expect(() => reponsesAnalyses(bd)).not.toThrow()
    expect(() => reponsesPatrimoine(bd)).not.toThrow()
    expect(reponseFlux(bd)).toBeNull()
  })

  it('sur la famille fictive, chaque écran mesuré a une conclusion, pas une question', () => {
    const bd = base(true)
    const toutes = { ...reponsesAnalyses(bd), ...reponsesPatrimoine(bd) }
    for (const cle of ['/analyses/flux', '/analyses/reconciliation', '/analyses/budget', '/analyses/revenus', '/patrimoine/valeur-nette', '/patrimoine/dettes']) {
      const r = toutes[cle]
      expect(r, cle).not.toBeNull()
      expect(r!.titre.endsWith('?'), cle).toBe(false)
      expect(r!.courte.length, cle).toBeGreaterThan(0)
    }
  })

  it('le sommaire et l’écran disent le même chiffre', () => {
    const bd = base(true)
    const flux = ensemble(bd)!.total.flux
    expect(reponseFlux(bd)!.courte).toContain(montant(flux, { signe: true }))
    expect(reponseFlux(bd)!.titre).toContain(montant(Math.abs(flux)))
  })
})
