import { describe, expect, it } from 'vitest'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { sql } from 'drizzle-orm'
import { ouvrirBase } from '.'
import { semerBase } from './base'
import { MOIS_DEMO, MOIS_SANS_RELEVE_CARTE, semerDemo } from './demo'
import { semerDemoDocuments } from '../documents/demo'
import { ensemble } from '../ensemble'
import { construireBase } from '../simulateur/base'
import * as s from './schema'

describe('démo sur 14 mois', () => {
  const bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../../drizzle') })
  semerBase(bd)
  semerDemo(bd)
  semerDemoDocuments(bd)

  it('a 14 mois d’opérations, et un mois incomplet faute du relevé de la carte', () => {
    const r = bd.select({ de: sql<string>`min(${s.operation.dateOperation})`, a: sql<string>`max(${s.operation.dateOperation})` }).from(s.operation).get()!
    expect(r.de.slice(0, 7)).toBe(MOIS_DEMO[0])
    expect(r.a.slice(0, 7)).toBe(MOIS_DEMO[13])
    const e = ensemble(bd, '2026-12-06')!
    const incomplets = e.periode.couverture.filter((c) => c.etat === 'incomplet')
    expect(incomplets.map((c) => c.mois)).toEqual([MOIS_SANS_RELEVE_CARTE])
    expect(incomplets[0].manquants.map((m) => m.compteId)).toEqual(['demo-visa'])
    expect(e.periode.moisMesures).toBe(12)
  })

  it('montre les cas de la revue : paies aux deux semaines, boni à part, budget annuel en cours de route, rapport Airbnb', () => {
    const paies = bd.select().from(s.operation).where(sql`${s.operation.descriptionMasquee} = 'PAIE EMPLOYEUR EXEMPLE' and ${s.operation.dateOperation} >= '2025-12-01'`).all()
    expect(paies.length).toBe(27) // 26 jours de paie et un boni à part, dont une paie versée avec les unités d'actions
    expect(bd.select().from(s.budget).all().some((b) => b.periode === 'an' && b.depuis! > '2026-01-01')).toBe(true)
    expect(bd.select().from(s.parametre).where(sql`${s.parametre.cle} = 'rapport-airbnb'`).get()).toBeTruthy()
    const b = construireBase(bd, '2026-12-06')!
    expect(b.hypotheses.etudes.length).toBe(2)
    expect(b.dettes.some((d) => d.finTerme == null)).toBe(true)
    expect(b.dettes.some((d) => d.finTerme != null)).toBe(true)
  })
})
