import { describe, expect, it } from 'vitest'
import { classer, impactDe, noter, nouveauteDe, urgenceEcheance } from './score'
import type { Candidat } from './types'

const base = (x: Partial<Candidat>): Candidat => ({ detecteur: 'echeance', cle: 'x', genre: 'observation', titre: 't', texte: 't', pourquoi: 'p', confiance: 1, actions: [], ...x })
const r2 = (x: number) => Math.round(x * 100) / 100

// Les exemples chiffrés de la spec (section Détecteurs), avec des montants d'exemple.
describe('score d’Aujourd’hui (formules de la spec)', () => {
  it('impact = min(1, √(effet ÷ 5 000 $))', () => {
    expect(r2(impactDe({ effetAnCents: 474_300 }))).toBe(0.97)
    expect(r2(impactDe({ effetAnCents: 230_100 }))).toBe(0.68)
    expect(r2(impactDe({ effetAnCents: 75_000 }))).toBe(0.39)
    expect(impactDe({ effetAnCents: 10_000_000 })).toBe(1)
    expect(impactDe({ impactFixe: 0.5 })).toBe(0.5)
  })

  it('urgence d’une échéance : 1,0 à 7 jours, 0,4 + 0,6 × (30 − j) ÷ 23 entre 8 et 30, 0,4 au-delà', () => {
    expect(urgenceEcheance(-3)).toBe(1)
    expect(urgenceEcheance(7)).toBe(1)
    expect(r2(urgenceEcheance(14))).toBe(0.82)
    expect(r2(urgenceEcheance(27))).toBe(0.48)
    expect(urgenceEcheance(30)).toBe(0.4)
    expect(urgenceEcheance(45)).toBe(0.4)
  })

  it('un renouvellement à 14 jours, vu cinq jours de suite, ne perd jamais de points', () => {
    const c = base({ genre: 'echeance', date: '2026-12-18', effetAnCents: 474_300 })
    const scores = ['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08'].map((d, i) => noter(c, { nbAffichages: i, vueLe: '2026-12-01', montantVuCents: null }, 1, d).score)
    // La spec arrondit l'impact (0,97) et l'urgence avant de multiplier : à un centième près.
    ;[0.79, 0.82, 0.84, 0.87, 0.89].forEach((v, i) => expect(Math.abs(scores[i] - v)).toBeLessThanOrEqual(0.011))
    expect([...scores].sort()).toEqual(scores)
    expect(r2(noter(c, { nbAffichages: 9, vueLe: null, montantVuCents: null }, 1, '2026-12-11').score)).toBe(0.97)
  })

  it('un budget dépassé de plus de 50 % sur un mois clos vaut au moins 0,30', () => {
    const c = base({ effetAnCents: 230_100, depuis: '2026-11-30', plancher: 0.3 })
    expect(noter(c, undefined, 1, '2026-12-04').score).toBeCloseTo(0.475, 2) // la spec arrondit d'abord : 0,68 × 0,7 = 0,48
    // Après 10 jours, l'urgence retombe à 0,4 ; après 3 affichages, la nouveauté à 0,2 : le plancher tient.
    expect(noter(c, { nbAffichages: 5, vueLe: '2026-12-12', montantVuCents: 230_100 }, 1, '2026-12-20').score).toBe(0.3)
  })

  it('nouveauté : 1,0, puis 0,5, puis 0,2 ; recharger la page le même jour ne la fait pas baisser ; un montant qui change de 20 % la remet à 1,0', () => {
    const c = base({ montantCents: 1000 })
    expect(nouveauteDe(c, undefined, '2026-12-05')).toBe(1)
    expect(nouveauteDe(c, { nbAffichages: 1, vueLe: '2026-12-05', montantVuCents: 1000 }, '2026-12-05')).toBe(1)
    expect(nouveauteDe(c, { nbAffichages: 1, vueLe: '2026-12-04', montantVuCents: 1000 }, '2026-12-05')).toBe(0.5)
    expect(nouveauteDe(c, { nbAffichages: 3, vueLe: '2026-12-04', montantVuCents: 1000 }, '2026-12-05')).toBe(0.2)
    expect(nouveauteDe({ ...c, montantCents: 1300 }, { nbAffichages: 3, vueLe: '2026-12-04', montantVuCents: 1000 }, '2026-12-05')).toBe(1)
    expect(nouveauteDe({ ...c, genre: 'echeance' }, { nbAffichages: 9, vueLe: '2026-12-04', montantVuCents: 1000 }, '2026-12-05')).toBe(1)
  })

  it('au plus 5 au-dessus de 0,15 ; à égalité, l’échéance la plus proche d’abord', () => {
    const el = (cle: string, score: number, date?: string) => ({ c: base({ cle, date }), note: { score, impact: 0, urgence: 0, confiance: 1, nouveaute: 1, poids: 1 } })
    const r = classer([el('a', 0.5), el('b', 0.2, '2026-12-31'), el('c', 0.2, '2026-12-10'), el('d', 0.9), el('e', 0.16), el('f', 0.3), el('g', 0.1)])
    expect(r.affiches.map((x) => x.c.cle)).toEqual(['d', 'a', 'f', 'c', 'b'])
    expect(r.horsDesCinq.map((x) => x.c.cle)).toEqual(['e'])
    expect(r.sousLeSeuil.map((x) => x.c.cle)).toEqual(['g'])
  })
})
