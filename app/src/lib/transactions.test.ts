import { beforeEach, describe, expect, it } from 'vitest'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { eq } from 'drizzle-orm'
import { ouvrirBase, type BD } from './db'
import { semerBase } from './db/base'
import * as s from './db/schema'
import { annuler } from './journal'
import { chercher, corriger, exporterCsv, marchandParMois, marquerTransfert, nbSemblables, separer } from './transactions'

// Tout est fictif.
let bd: BD
beforeEach(() => {
  bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../drizzle') })
  semerBase(bd)
  bd.insert(s.membre).values({ id: 'moi', nom: 'Moi' }).onConflictDoNothing().run()
  bd.insert(s.compte).values({ id: 'carte', institution: 'Banque Exemple', nom: 'Carte', type: 'carte', derniers4: '1111' }).run()
  bd.insert(s.marchand).values([
    { id: 'm-gar', nom: 'Garage Exemple', cleNormalisee: 'GARAGE EXEMPLE', categorieDefaut: 'auto', classePar: 'claude' },
    { id: 'm-epi', nom: 'Epicerie Exemple', cleNormalisee: 'EPICERIE EXEMPLE' },
  ]).run()
  const ops: (typeof s.operation.$inferInsert)[] = [
    { id: 'g1', compteId: 'carte', dateOperation: '2026-10-03', montantCents: -16_091, descriptionMasquee: 'GARAGE EXEMPLE', marchandId: 'm-gar', categorieId: 'auto', nature: 'depense', regleId: 'marchand' },
    { id: 'g2', compteId: 'carte', dateOperation: '2026-11-03', montantCents: -9_000, descriptionMasquee: 'GARAGE EXEMPLE', marchandId: 'm-gar', categorieId: 'auto', nature: 'depense', regleId: 'marchand' },
    { id: 'g3', compteId: 'carte', dateOperation: '2026-11-23', montantCents: -12_000, descriptionMasquee: 'GARAGE EXEMPLE', marchandId: 'm-gar', categorieId: 'auto', nature: 'depense', regleId: 'marchand' },
    { id: 'e1', compteId: 'carte', dateOperation: '2026-11-20', montantCents: -65_243, descriptionMasquee: 'EPICERIE EXEMPLE; QC', marchandId: 'm-epi', nature: 'depense' },
  ]
  bd.insert(s.operation).values(ops).run()
})
const op = (id: string) => bd.select().from(s.operation).where(eq(s.operation.id, id)).get()!

describe('journal des opérations', () => {
  it('cherche par texte, par montant et par mois', () => {
    expect(chercher(bd, { q: 'garage' }).n).toBe(3)
    expect(chercher(bd, { q: '652,43' }).rows.map((r) => r.o.id)).toEqual(['e1'])
    expect(chercher(bd, { q: '160' }).rows.map((r) => r.o.id)).toEqual(['g1'])
    expect(chercher(bd, { mois: '2026-11', categorie: 'aucune' }).rows.map((r) => r.o.id)).toEqual(['e1'])
    expect(chercher(bd, { mois: '2026-11' })).toMatchObject({ n: 3, sorties: -86_243 })
  })

  it('corrige une seule ligne, sans que la règle du marchand la reprenne', () => {
    corriger(bd, { id: 'g1', categorieId: 'maison', bienId: 'chalet', portee: 'une' }, 'moi')
    expect(op('g1')).toMatchObject({ categorieId: 'maison', regleId: 'vous', bienId: 'chalet' })
    expect(op('g2').categorieId).toBe('auto')
    // Une nouvelle catégorie pour le marchand ne touche pas la ligne corrigée à la main.
    corriger(bd, { id: 'g2', categorieId: 'loisirs', bienId: null, portee: 'regle' }, 'moi')
    expect(op('g1').categorieId).toBe('maison')
    expect(op('g3').categorieId).toBe('loisirs')
    expect(bd.select().from(s.marchand).where(eq(s.marchand.id, 'm-gar')).get()).toMatchObject({ categorieDefaut: 'loisirs', classePar: 'vous' })
  })

  it('corrige aussi les semblables, et chaque correction s’annule', () => {
    expect(nbSemblables(bd, op('g1'))).toBe(2)
    corriger(bd, { id: 'g1', categorieId: 'maison', bienId: null, portee: 'semblables' }, 'moi')
    expect(['g1', 'g2', 'g3'].map((id) => op(id).categorieId)).toEqual(['maison', 'maison', 'maison'])
    const dernier = bd.select().from(s.journal).all().at(-1)!
    annuler(bd, dernier.id, 'moi')
    expect(op('g1').categorieId).toBe('auto')
  })

  it('marque un transfert et sépare un achat au cent près', () => {
    marquerTransfert(bd, 'g3', 'moi')
    expect(op('g3')).toMatchObject({ nature: 'transfert', categorieId: 'virement' })
    expect(() => separer(bd, 'e1', [{ montantCents: 50_000, categorieId: 'epicerie' }, { montantCents: 15_000, categorieId: 'sante' }], 'moi')).toThrow(/au lieu de/)
    separer(bd, 'e1', [{ montantCents: 50_000, categorieId: 'epicerie' }, { montantCents: 15_243, categorieId: 'sante' }], 'moi')
    expect(op('e1').statut).toBe('ventile')
    expect(op('e1-part2')).toMatchObject({ montantCents: -15_243, categorieId: 'sante', nature: 'depense', parentId: 'e1' })
    // L'original ne compte plus ; ses parts, si.
    expect(chercher(bd, { mois: '2026-11' }).sorties).toBe(-86_243)
  })

  it('montre un marchand mois par mois et exporte pour Excel', () => {
    const m = marchandParMois(bd, 'm-gar')!
    expect(m.mois).toHaveLength(12)
    expect(m.mois.at(-1)).toEqual({ mois: '2026-11', cents: 21_000 })
    expect(m.total).toBe(37_091)
    const csv = exporterCsv(bd, { q: 'epicerie' })
    expect(csv.startsWith('﻿Date;Compte;')).toBe(true)
    expect(csv).toContain('"EPICERIE EXEMPLE; QC"')
    expect(csv).toContain('-652,43')
  })
})
