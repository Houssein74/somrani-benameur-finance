import { describe, expect, it } from 'vitest'
import { lancer, REGLES_REVUE, type Base, type Params } from './moteur'
import { conseils, effetsParLevier, fourchetteBudget, pontBudget, serieMensuelle } from './lecture'
import type { BaseConstruite } from './base'
import type { Leviers } from './scenarios'

// Famille fictive, la même que moteur.test.ts, avec les règles revues (chantier C1).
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

const mesure = { debut: '2025-12', fin: '2026-11', flux: -6000, paies: 128000, boni: 9000, exceptionnels: 5000, autresRevenus: 24900, depenses: 77000, dettes: 52000, interetsMarge: 4000, epargne: 2500, autres: 0, etudes: 0, margeCompteId: 'marge' }
mesure.autres = mesure.flux - (mesure.paies + mesure.boni + mesure.exceptionnels + mesure.autresRevenus - mesure.depenses - mesure.dettes - mesure.interetsMarge - mesure.epargne)
const revue: Base = {
  ...base,
  regles: REGLES_REVUE,
  depenses: base.depenses.map((d, i) => ({ ...d, budget: i % 2 === 0, profil: Array.from({ length: 12 }, (_, m) => (m === 6 || m === 7 ? 2 : 1) / 14) })),
  etudes: [{ nom: 'Cadette', debut: 2027, annees: 3, coutAn: 7000, mesureAn: 0 }],
  avoirs: { ...base.avoirs, reee: 15000, courants: 2000 },
}
const bc = { base: revue, params: defaut, manques: [], sources: [], dettes: [], hypotheses: {}, mesure } as unknown as BaseConstruite

describe('lecture du simulateur (vraies versions, chantier C1)', () => {
  it('effetsParLevier : un effet par grand levier, nul quand la référence est la même', () => {
    const e = effetsParLevier(revue, defaut as Leviers, defaut as Leviers)
    expect(e.map((x) => x.levier)).toEqual(['cibles', 'hAge', 'chaletVendu', 'sansBoni', 'tauxApres'])
    for (const x of e) expect([x.detteRetraite, x.budgetAn1]).toEqual([0, 0])
    const plus = { ...defaut, cibles: { ...defaut.cibles, epicerie: 30000 } } as Leviers
    const vie = effetsParLevier(revue, plus, defaut as Leviers).find((x) => x.levier === 'cibles')!
    expect(vie.budgetAn1).toBeLessThan(0)
  })
  it('fourchetteBudget : contient le chiffre central, s’élargit, nomme ses trois causes', () => {
    const k = lancer(revue, defaut).k
    const f = fourchetteBudget(revue, defaut as Leviers)
    expect(f.bas).toBeLessThan(k.budgetAn1)
    expect(f.haut).toBeGreaterThan(k.budgetAn1)
    expect(f.causes).toHaveLength(3)
    expect(f.causes[0].effet).toBeGreaterThanOrEqual(f.causes[2].effet)
  })
  it('pontBudget : la somme des lignes égale l’écart au dollar près, les lignes mesurées mènent aux opérations', () => {
    for (const p of [defaut, { ...defaut, chaletVendu: true, venteAn: 2027 }, { ...defaut, surplus: 'placer' as const, infl: 3 }]) {
      const lignes = pontBudget(bc, p as Leviers)
      const k = lancer(revue, p).k
      expect(lignes.reduce((x, l) => x + l.montant, 0)).toBeCloseTo(k.budgetAn1 * 12 - mesure.flux, 6)
      expect(lignes.at(-1)!.cle).toBe('autres')
    }
    const lignes = pontBudget(bc, defaut as Leviers)
    expect(lignes.find((l) => l.cle === 'paies')?.lien).toBe('/transactions?categorie=paie')
    expect(lignes.find((l) => l.cle === 'interets-marge')?.lien).toBe('/transactions?categorie=interets&compte=marge')
    expect(lignes.find((l) => l.cle === 'inflation')!.montant).toBeLessThan(0)
  })
  it('serieMensuelle : 36 mois avec les saisons, chaque année retombe sur l’écart du moteur', () => {
    const serie = serieMensuelle(revue, defaut as Leviers)
    expect(serie).toHaveLength(36)
    expect(serie[0].mois).toBe(revue.debut)
    const { S } = lancer(revue, defaut)
    for (const an of [2027, 2028]) expect(serie.filter((m) => m.mois.startsWith(String(an))).reduce((x, m) => x + m.ecart, 0)).toBeCloseTo(S.years.find((x) => x.an === an)!.ecart, 6)
    const jan = serie.find((m) => m.mois === '2027-01')!.ecart
    const juil = serie.find((m) => m.mois === '2027-07')!.ecart
    expect(juil).toBeLessThan(serie.find((m) => m.mois === '2027-06')!.ecart) // l'été coûte plus cher (profil mesuré)
    expect(jan).toBeGreaterThan(serie.find((m) => m.mois === '2027-02')!.ecart) // le boni tombe en janvier
  })
  it('conseils : une liste de décisions chiffrées', () => {
    expect(conseils(revue, defaut as Leviers).length).toBeGreaterThanOrEqual(7)
  })
})
