import { describe, expect, it } from 'vitest'
import { chiffresCles, simuler, type Base, type Params } from './moteur'

// Une famille fictive. Les valeurs attendues viennent du moteur original du 29 nov. (spec.js), exécuté sur cette
// même base fictive : le port doit les retrouver à 1e-9 près. (L'équivalence a aussi été vérifiée sur 11 scénarios
// avec la vraie base, hors du dépôt.)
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

const ATTENDU = {
  defaut: { atRetDettes: 0, atRetVn: 3363651.72812298, libre: 81, interetsTotal: 94493.53555026132, vn2040: 3300873.3782247985, rentes2045: 134666.114732363, ecart2027: 53061.96387070392, vente: null },
  venteFusion: { atRetDettes: 0, atRetVn: 3349765.996485999, libre: 65, interetsTotal: 56193.1705033194, vn2040: 3285942.8192300065, rentes2045: 134666.114732363, ecart2027: 52681.93339195349, vente: 292520.80347533233 },
  retraite: { atRetDettes: 410995.36810285633, atRetVn: 2214205.0463268827, libre: null, interetsTotal: 385044.8170248548, vn2040: 2691293.944215191, rentes2045: 106854.75017832886, ecart2027: 51518.129026191375, vente: null },
}
const VARIANTES: Record<keyof typeof ATTENDU, Partial<Params>> = {
  defaut: {},
  venteFusion: { chaletVendu: true, venteAn: 2029, fusion: true, pretsParMarge: ['toit'] },
  retraite: { hAge: 60, dDep: 2036, surplus: 'placer', achatAn: 2032, bncdVente: true },
}

const proche = (a: number | null, b: number | null) => (a == null || b == null ? expect(a).toBe(b) : expect(Math.abs(a - b) / Math.max(1, Math.abs(b))).toBeLessThan(1e-9))

describe('moteur du simulateur', () => {
  for (const [nom, v] of Object.entries(VARIANTES) as [keyof typeof ATTENDU, Partial<Params>][]) {
    it(`retrouve l’original du 29 nov. : ${nom}`, () => {
      const r = simuler(base, { ...defaut, ...v })
      const a = ATTENDU[nom]
      expect(r.years).toHaveLength(30)
      proche(r.atRet!.dettes, a.atRetDettes)
      proche(r.atRet!.vn, a.atRetVn)
      expect(r.libre).toBe(a.libre)
      proche(r.interetsTotal, a.interetsTotal)
      proche(r.years.find((y) => y.an === 2040)!.valeurNette, a.vn2040)
      proche(r.years.find((y) => y.an === 2045)!.rentes, a.rentes2045)
      proche(r.years.find((y) => y.an === 2027)!.ecart, a.ecart2027)
      proche(r.vente?.net ?? null, a.vente)
    })
  }

  it('donne les chiffres clés', () => {
    const k = chiffresCles(simuler(base, defaut))
    expect(k.anPlein).toBe(2027)
    expect(k.budgetAn1).toBeCloseTo(53061.96387070392 / 12, 6)
    expect(k.tRetraite).toBe(171) // mars 2041, ses 65 ans
  })

  it('ne rend jamais NaN quand un paiement ou un taux manque', () => {
    const trou: Base = { ...base, dettes: { ...base.dettes, teuP: 0, teuTaux: 0, chaletP: 0 } }
    const r = simuler(trou, { ...defaut, tauxTeu: 0 })
    const k = chiffresCles(r)
    for (const v of [k.budgetAn1, r.interetsTotal, r.atRet!.dettes, r.atRet!.vn, ...r.years.map((y) => y.valeurNette)]) expect(Number.isFinite(v)).toBe(true)
  })
})
