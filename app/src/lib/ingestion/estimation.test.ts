import { beforeEach, describe, expect, it } from 'vitest'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { and, eq } from 'drizzle-orm'
import { ouvrirBase, type BD } from '../db'
import { semerBase } from '../db/base'
import * as s from '../db/schema'
import { dettesAvant, estimerPaiements, tauxEffectif } from './estimation'

// Tout est fictif : un prêt auto de 10 000 $ à 6 %, payé 300 $ par mois depuis le compte chèques.
let bd: BD
beforeEach(() => {
  bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../../drizzle') })
  semerBase(bd)
  bd.insert(s.compte)
    .values([
      { id: 'cheques', institution: 'Banque Exemple', nom: 'Chèques', type: 'cheques', derniers4: '1111' },
      { id: 'auto', institution: 'Prêteur Exemple', nom: 'Prêt auto', type: 'pret', derniers4: '2222' },
    ])
    .run()
  bd.insert(s.solde).values({ compteId: 'auto', date: '2026-01-31', soldeCents: -1_000_000 }).run()
  for (const [i, d] of ['2026-02-15', '2026-03-15', '2026-04-15'].entries())
    bd.insert(s.operation).values({ id: `p${i}`, compteId: 'cheques', dateOperation: d, montantCents: -30_000, descriptionMasquee: 'PRET AUTO EXEMPLE PMT', nature: 'depense' }).run()
  bd.insert(s.operation).values({ id: 'cafe', compteId: 'cheques', dateOperation: '2026-02-16', montantCents: -500, descriptionMasquee: 'CAFE EXEMPLE', nature: 'depense' }).run()
})

const parts = (id: string) => bd.select().from(s.operation).where(eq(s.operation.parentId, id)).all()

describe('capital et intérêts estimés', () => {
  it('ne fait rien sans le taux et le texte des paiements', () => {
    bd.insert(s.dette).values({ compteId: 'auto', taux: 6 }).run()
    expect(estimerPaiements(bd)).toBe(0)
  })

  it('coupe chaque paiement au taux du prêt, depuis le solde connu', () => {
    bd.insert(s.dette).values({ compteId: 'auto', taux: 6, motifPaiement: 'pret auto exemple' }).run()
    expect(estimerPaiements(bd)).toBe(3)
    const p0 = parts('p0')
    const interets = p0.find((o) => o.categorieId === 'interets')!.montantCents
    const capital = p0.find((o) => o.categorieId === 'capital')!.montantCents
    expect(capital + interets).toBe(-30_000)
    // Environ 10 000 $ × 6 % / 12 = 50 $ par mois.
    expect(-interets).toBeGreaterThan(4_000)
    expect(-interets).toBeLessThan(5_500)
    // La dette baisse : sur le même nombre de jours (28), les intérêts aussi.
    const i1 = parts('p1').find((o) => o.categorieId === 'interets')!.montantCents
    expect(-i1).toBeLessThan(-interets)
    expect(p0[0].descriptionMasquee).toContain('estimé')
    expect(bd.select().from(s.operation).where(eq(s.operation.id, 'p0')).get()!.statut).toBe('ventile')
    expect(bd.select().from(s.operation).where(eq(s.operation.id, 'cafe')).get()!.statut).toBe('actif')
    // Refaire donne la même chose, sans doubler.
    expect(estimerPaiements(bd)).toBe(3)
    expect(bd.select().from(s.operation).where(and(eq(s.operation.regleId, 'estimation'))).all()).toHaveLength(6)
  })

  it('remet les paiements entiers quand le texte des paiements est effacé', () => {
    bd.insert(s.dette).values({ compteId: 'auto', taux: 6, motifPaiement: 'PRET AUTO' }).run()
    estimerPaiements(bd)
    bd.update(s.dette).set({ motifPaiement: null }).where(eq(s.dette.compteId, 'auto')).run()
    expect(estimerPaiements(bd)).toBe(0)
    expect(bd.select().from(s.operation).where(eq(s.operation.id, 'p1')).get()!.statut).toBe('actif')
    expect(parts('p1')).toEqual([])
  })

  it('laisse entiers les paiements d’avant le début du prêt (ancien prêt au même texte)', () => {
    bd.insert(s.dette).values({ compteId: 'auto', taux: 6, motifPaiement: 'PRET AUTO', debut: '2026-03-01' }).run()
    expect(estimerPaiements(bd)).toBe(2)
    expect(parts('p0')).toEqual([])
    expect(bd.select().from(s.operation).where(eq(s.operation.id, 'p0')).get()!.statut).toBe('actif')
    expect(parts('p1')).toHaveLength(2)
  })

  it('remonte le temps depuis un solde connu après les paiements', () => {
    const r = tauxEffectif('pret', 6)
    const paiements = [
      { id: 'a', date: '2026-02-15', cents: 30_000 },
      { id: 'b', date: '2026-03-15', cents: 30_000 },
    ]
    // Avancer depuis le 31 janvier puis reculer depuis le résultat redonne les mêmes dettes.
    const avant = dettesAvant(paiements, [{ date: '2026-01-31', dette: 1_000_000 }], r)
    const fin = (avant.get('b')! - 30_000) * (1 + r) ** (16 / 365)
    const arriere = dettesAvant(paiements, [{ date: '2026-03-31', dette: fin }], r)
    expect(arriere.get('a')).toBeCloseTo(avant.get('a')!, 6)
    expect(arriere.get('b')).toBeCloseTo(avant.get('b')!, 6)
    // Une hypothèque se compose deux fois l'an : son taux effectif est sous celui d'un prêt mensuel au même taux.
    expect(tauxEffectif('hypotheque', 6)).toBeLessThan(tauxEffectif('pret', 6))
  })
})
