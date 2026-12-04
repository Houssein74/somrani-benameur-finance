import { describe, expect, it } from 'vitest'
import { depensesParCategorieEtMois, flux, revenusDepenses, type OpComptable } from './definitions'

const op = (o: Partial<OpComptable>): OpComptable => ({ dateOperation: '2026-11-10', montantCents: 0, nature: 'depense', statut: 'actif', typeCompte: 'cheques', ...o })

describe('règles comptables', () => {
  it('le flux compte le capital et l’épargne, et un virement entre comptes du flux s’annule', () => {
    const ops = [
      op({ montantCents: 500_000, nature: 'revenu' }),
      op({ montantCents: -100_000, nature: 'capital' }), // vers l'hypothèque : sort du flux
      op({ montantCents: -20_000, nature: 'epargne' }),
      op({ montantCents: -250_000, nature: 'transfert' }), // paiement de carte depuis les chèques
      op({ montantCents: 250_000, nature: 'transfert', typeCompte: 'carte' }), // … reçu sur la carte
      op({ montantCents: 100_000, nature: 'capital', typeCompte: 'hypotheque' }), // hors flux
    ]
    expect(flux(ops)).toBe(380_000)
  })

  it('une avance de marge vers les chèques ne change pas le flux', () => {
    expect(flux([op({ montantCents: 100_000, nature: 'transfert' }), op({ montantCents: -100_000, nature: 'transfert', typeCompte: 'marge' })])).toBe(0)
  })

  it('le résultat exclut capital, épargne et transferts ; les intérêts sont une dépense', () => {
    const r = revenusDepenses([
      op({ montantCents: 500_000, nature: 'revenu' }),
      op({ montantCents: -100_000, nature: 'capital' }),
      op({ montantCents: -20_000, nature: 'epargne' }),
      op({ montantCents: -30_000, nature: 'interets' }),
      op({ montantCents: -12_345, nature: 'depense' }),
    ])
    expect(r).toEqual({ revenus: 500_000, depenses: 42_345, resultat: 457_655 })
  })

  it('un remboursement d’achat réduit la dépense, jamais un revenu', () => {
    const r = revenusDepenses([op({ montantCents: -10_000 }), op({ montantCents: 4_000, nature: 'remboursement' })])
    expect(r.revenus).toBe(0)
    expect(r.depenses).toBe(6_000)
  })

  it('les opérations en attente, remplacées ou exclues ne comptent jamais', () => {
    const ops = (['en_attente_decision', 'remplace', 'exclu'] as const).map((statut) => op({ montantCents: -9_999, statut }))
    expect(flux(ops)).toBe(0)
    expect(revenusDepenses(ops).depenses).toBe(0)
  })

  it('le remboursement réduit sa catégorie dans le mois où il arrive', () => {
    const r = depensesParCategorieEtMois([
      op({ montantCents: -10_000, categorieId: 'magasinage', dateOperation: '2026-10-28' }),
      op({ montantCents: 4_000, nature: 'remboursement', categorieId: 'magasinage', dateOperation: '2026-11-03' }),
    ])
    expect(r.get('magasinage')?.get('2026-10')).toBe(10_000)
    expect(r.get('magasinage')?.get('2026-11')).toBe(-4_000)
  })
})
