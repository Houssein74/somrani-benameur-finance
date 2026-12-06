import { describe, expect, it } from 'vitest'
import { lancer, type Base, type Params } from './moteur'
import { conseils, effetsParLevier, fourchetteBudget, pontBudget, serieMensuelle } from './lecture'
import type { BaseConstruite } from './base'
import type { Leviers } from './scenarios'

// Famille fictive, la même que moteur.test.ts. Ces tests couvrent les versions PROVISOIRES des contrats (socle S0) :
// le chantier du moteur les remplace et resserre les tests.
const base: Base = {
  debut: '2026-12',
  anFin: 2055,
  h: { nom: 'Personne 1', naissance: '1976-03', serviceA65: 25 },
  d: { nom: 'Personne 2' },
  revenus: { bn: 70000, boni: 9000, mcgill: 4000, hec: 60000, chalet: 12000, loyer: 9600, alloc: 1200, impot: 1500, autres: 600 },
  moisBoni: 1,
  allocFinT: 3,
  depenses: (
    [['epicerie', 18000, 15000], ['restos', 9000, 9000], ['voyages', 15000, 10000], ['magasinage', 8000, 6000], ['loisirs', 5000, 4000], ['maison', 16000, 16000], ['auto', 6000, 6000]] as [string, number, number][]
  ).map(([id, b, cible]) => ({ id, label: id, base: b, cible })),
  reee: 2500,
  reeeFinAn: 2031,
  rsu: { 0: 5000, 12: 2000 },
  dettes: {
    teu: 300000, teuP: 1800, teuTaux: 4, marge: 80000, chalet: 200000, chaletP: 1200, chaletTaux: 4.5, chaletRenouvellementT: 30, courtage: 5000, courtageTaux: 6,
    prets: [
      { id: 'auto', nom: 'Prêt auto', solde: 30000, paiement: 500, taux: 3.1 },
      { id: 'toit', nom: 'Prêt toiture', solde: 8000, paiement: 250, taux: 9.5 },
    ],
  },
  avoirs: { regH: 250000, regD: 60000, titres: 20000, duplex: 700000 },
  hec: { pre: [[2030, 26000], [2035, 36000], [2040, 40000]], post: [[2030, 20000], [2035, 30000], [2040, 40000]] },
}
const defaut: Params = {
  cibles: Object.fromEntries(base.depenses.map((d) => [d.id, d.cible])),
  reeeStop: false, autresEco: 0, boni: 100,
  chaletVendu: false, venteAn: 2030, chaletPrix: 350000, venteFrais: 5, chaletCout: 280000, chaletFrais: 8000, chaletRev: 12000, venteDest: 'dettes',
  croiss: 2, infl: 2.1, loyerH: 3, immo: 3, rend: 5,
  tauxTeu: 4, tauxMarge: 5, tauxChalet: 4.5,
  fusion: false, fusAm: 20, bncdVente: false, surplus: 'dettes',
  hAge: 65, hRed: 4, hRrqAge: 65,
  dDep: 2040, d65: 2041, dRrqAge: 65,
  bn65: 40000, hecOv: 0, rrqH: 18000, psvH: 9000, dRrq: 15000, dPsv: 9000,
  renDuree: 5, renType: 'fixe', tauxApres: 4.5, pretsParMarge: [], achatAn: 0, achatMontant: 200000,
  impot: 25, retDep: 80, frv: 4,
}

const bc = { base, params: defaut, manques: [], sources: [], dettes: [], hypotheses: {} } as unknown as BaseConstruite

describe('lecture du simulateur (contrats du socle)', () => {
  it('effetsParLevier : un effet par grand levier, nul quand la référence est la même', () => {
    const e = effetsParLevier(base, defaut as Leviers, defaut as Leviers)
    expect(e.map((x) => x.levier)).toEqual(['cibles', 'hAge', 'chaletVendu', 'sansBoni', 'tauxApres'])
    for (const x of e) expect([x.detteRetraite, x.budgetAn1]).toEqual([0, 0])
    const plus = { ...defaut, cibles: { ...defaut.cibles, epicerie: 30000 } } as Leviers
    const vie = effetsParLevier(base, plus, defaut as Leviers).find((x) => x.levier === 'cibles')!
    expect(vie.budgetAn1).toBeLessThan(0)
  })
  it('fourchetteBudget : contient le chiffre central', () => {
    const k = lancer(base, defaut).k
    const f = fourchetteBudget(base, defaut as Leviers)
    expect(f.bas).toBeLessThanOrEqual(k.budgetAn1)
    expect(f.haut).toBeGreaterThanOrEqual(k.budgetAn1)
  })
  it('pontBudget : la somme des lignes égale l’écart', () => {
    const lignes = pontBudget(bc, defaut as Leviers)
    const k = lancer(base, defaut).k
    const r = base.revenus
    const flux = r.bn + r.boni + r.mcgill + r.hec + r.chalet + r.loyer + r.alloc + r.impot + r.autres - base.depenses.reduce((x, d) => x + d.base, 0)
    expect(lignes.reduce((x, l) => x + l.montant, 0)).toBeCloseTo(k.budgetAn1 * 12 - flux, 6)
  })
  it('serieMensuelle : 36 mois à partir du début, 12 mois de la première année pleine = son écart', () => {
    const serie = serieMensuelle(base, defaut as Leviers)
    expect(serie).toHaveLength(36)
    expect(serie[0].mois).toBe(base.debut)
    const { S } = lancer(base, defaut)
    const y = S.years.find((x) => x.an === 2027)!
    expect(serie.filter((m) => m.mois.startsWith('2027')).reduce((x, m) => x + m.ecart, 0)).toBeCloseTo(y.ecart, 6)
  })
  it('conseils : la liste existe (vide en version provisoire)', () => {
    expect(Array.isArray(conseils(base, defaut as Leviers))).toBe(true)
  })
})
