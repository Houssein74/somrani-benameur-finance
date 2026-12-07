import { describe, expect, it } from 'vitest'
import { chiffresCles, lancer, rangRemboursement, REGLES_ORIGINE, REGLES_REVUE, simuler, type Base, type Params } from './moteur'
import { conseils, prochainTerme, variantesTaux } from './lecture'
import { analyserDepots } from './base'
import { minimumFerr, tauxFrv, tauxReer } from './frv'
import { impotAnnuel, tauxMarginal } from './impot'
import type { Leviers } from './scenarios'

// Revue du 6 déc. 2026 (chantier C1) : les règles revues, chacune contre l'ancien comportement. Famille fictive.
const base: Base = {
  debut: '2026-12',
  anFin: 2055,
  h: { nom: 'Personne 1', naissance: '1976-03', serviceA65: 25 },
  d: { nom: 'Personne 2', naissance: '1978-05' },
  regles: REGLES_REVUE,
  revenus: { bn: 70000, boni: 9000, mcgill: 4000, hec: 60000, chalet: 12000, loyer: 9600, alloc: 1200, impot: 1500, autres: 600 },
  moisBoni: 1,
  allocFinT: 3,
  depenses: (
    [['epicerie', 18000, 15000, true], ['restos', 9000, 9000, false], ['voyages', 15000, 10000, true], ['magasinage', 8000, 6000, true], ['loisirs', 5000, 4000, true], ['maison', 16000, 16000, false], ['auto', 6000, 6000, false]] as [string, number, number, boolean][]
  ).map(([id, b, cible, budget]) => ({ id, label: id, base: b, cible, budget })),
  reee: 2500,
  reeeFinAn: 2031,
  rsu: { 0: 5000, 12: 2000 },
  dettes: {
    teu: 300000, teuP: 1800, teuTaux: 4, marge: 80000, chalet: 200000, chaletP: 1200, chaletTaux: 4.5, chaletRenouvellementT: 30, courtage: 5000, courtageTaux: 6,
    prets: [
      { id: 'auto', nom: 'Prêt auto', solde: 30000, paiement: 500, taux: 3.1 },
      { id: 'toit', nom: 'Prêt toiture', solde: 8000, paiement: 250, taux: 13.99 },
    ],
    teuVariable: true,
    chaletVariable: false,
    termes: [{ compteId: 'chalet', nom: 'Hypothèque du chalet', mois: '2029-06' }, { compteId: 'toit', nom: 'Prêt toiture', mois: '2031-01' }],
  },
  avoirs: { regH: 250000, regD: 60000, titres: 20000, duplex: 700000, reee: 30000, courants: 4000 },
  hec: { pre: [[2030, 26000], [2035, 36000], [2040, 40000]], post: [[2030, 20000], [2035, 30000], [2040, 40000]] },
  etudes: [],
  horizon: 2073,
}
const p: Params = {
  cibles: Object.fromEntries(base.depenses.map((d) => [d.id, d.cible])),
  reeeStop: false, autresEco: 0, boni: 100,
  chaletVendu: false, venteAn: 2030, chaletPrix: 350000, venteFrais: 5, chaletCout: 280000, chaletFrais: 8000, chaletRev: 12000, venteDest: 'dettes',
  croiss: 2, infl: 2.1, loyerH: 3, immo: 3, rend: 5,
  tauxTeu: 4, tauxMarge: 5, tauxChalet: 4.5,
  fusion: false, fusAm: 20, bncdVente: false, surplus: 'dettes',
  hAge: 65, hRed: 4, hRrqAge: 65,
  dDep: 2040, d65: 2043, dRrqAge: 65,
  bn65: 40000, hecOv: 0, rrqH: 18000, psvH: 9000, dRrq: 15000, dPsv: 9000,
  renDuree: 5, renType: 'fixe', tauxApres: 4.5, pretsParMarge: [], achatAn: 0, achatMontant: 200000,
  impot: 25, retDep: 80, frv: 4,
}
const avec = (r: Partial<typeof REGLES_REVUE>): Base => ({ ...base, regles: { ...REGLES_REVUE, ...r } })
const an = (S: ReturnType<typeof simuler>, y: number) => S.years.find((x) => x.an === y)!

describe('paies (A1)', () => {
  const paies = (debut: string, n: number, cents = 200_000) => Array.from({ length: n }, (_, i) => ({ date: new Date(Date.parse(`${debut}T12:00:00Z`) + i * 14 * 86_400_000).toISOString().slice(0, 10), cents }))
  it('26 paies et un boni déposé à part : 26 jours de paie, le boni entier', () => {
    const l = [...paies('2025-12-05', 26), { date: '2026-01-22', cents: 900_000 }]
    const a = analyserDepots(l, '2025-12-01', '2026-11-30')
    expect(a.joursPaie).toBe(26)
    expect(a.rythme).toBe(200_000 * 26)
    expect(a.exceptionnels).toEqual([{ date: '2026-01-22', cents: 900_000, contientPaie: false }])
  })
  it('25 paies et une paie versée avec le boni : 26 jours de paie, le boni diminué d’une paie', () => {
    const l = paies('2025-12-05', 26)
    l[3] = { date: l[3].date, cents: 200_000 + 900_000 }
    const a = analyserDepots(l, '2025-12-01', '2026-11-30')
    expect(a.joursPaie).toBe(26)
    expect(a.rythme).toBe(200_000 * 26)
    expect(a.exceptionnels).toEqual([{ date: l[3].date, cents: 900_000, contientPaie: true }])
  })
  it('une source qui commence en cours de période est annualisée', () => {
    const a = analyserDepots(paies('2026-06-05', 13), '2025-12-01', '2026-11-30')
    expect(a.moisCouverts).toBeGreaterThan(5)
    expect(a.rythme! / 200_000).toBeCloseTo(26.07, 1)
  })
})

describe('règles revues du moteur', () => {
  it('la première année pleine applique l’inflation aux postes sans budget, pas aux budgets', () => {
    const S = simuler(base, p)
    const y = an(S, 2027)
    const sansBudget = base.depenses.filter((d) => !d.budget).reduce((a, d) => a + d.cible, 0)
    const budgets = base.depenses.filter((d) => d.budget).reduce((a, d) => a + d.cible, 0)
    expect(y.vieCible).toBeCloseTo(sansBudget + budgets, 6)
    // Indexés depuis le milieu des 12 mois mesurés : entre 6 et 18 mois d'inflation en 2027.
    expect(y.vie - budgets).toBeGreaterThan(sansBudget * Math.pow(1.021, 0.5))
    expect(y.vie - budgets).toBeLessThan(sansBudget * Math.pow(1.021, 1.5))
    expect(an(simuler({ ...base, regles: REGLES_ORIGINE }, p), 2027).vie).toBeCloseTo(sansBudget + budgets, 6)
  })

  it('par défaut, la famille paie les études de sa poche : aucun retrait du REEE, qui reste de côté', () => {
    const b = { ...base, etudes: [{ nom: 'Aînée', debut: 2025, annees: 4, coutAn: 8000, mesureAn: 8000 }, { nom: 'Cadette', debut: 2027, annees: 4, coutAn: 8000, mesureAn: 0 }] }
    const S = simuler(b, { ...p, reeeEtudes: false })
    const avec = simuler(b, { ...p, reeeEtudes: true })
    expect(S.years.every((y) => y.reeeRetraits === 0)).toBe(true)
    expect(an(S, 2032).reeeV).toBeGreaterThan(an(avec, 2032).reeeV)
    expect(an(S, 2028).etudes).toBeCloseTo(an(avec, 2028).etudes, 6) // le coût est le même ; seul le payeur change
  })

  it('les études entrent et sortent du budget, le REEE les paie puis s’épuise (si on le choisit)', () => {
    const b = { ...base, etudes: [{ nom: 'Aînée', debut: 2025, annees: 4, coutAn: 8000, mesureAn: 8000 }, { nom: 'Cadette', debut: 2027, annees: 4, coutAn: 8000, mesureAn: 0 }] }
    const S = simuler(b, { ...p, reeeEtudes: true })
    const sans = simuler({ ...base, etudes: [] }, p)
    expect(an(S, 2026).etudes).toBeCloseTo(0, 6) // l'aînée est déjà dans les dépenses mesurées
    expect(an(S, 2027).etudes).toBeGreaterThan(4 * (8000 / 12)) // la cadette entre en septembre : 4 mois
    expect(an(S, 2028).etudes).toBeGreaterThan(7900) // la cadette, une année pleine
    expect(an(S, 2030).etudes).toBeLessThan(an(S, 2028).etudes) // l'aînée finit en août 2029
    expect(an(S, 2032).etudes).toBeLessThan(0) // plus personne aux études : ce qui était mesuré sort du budget
    expect(an(S, 2027).reeeRetraits).toBeGreaterThan(0)
    expect(an(S, 2032).reeeV).toBeLessThan(an(sans, 2032).reeeV)
    expect(S.years.some((y) => y.reeeV < 1)).toBe(true) // épuisé
  })

  it('vendre le chalet donne le même gain, et ne garde que les frais réellement payés', () => {
    const v = simuler(base, { ...p, chaletVendu: true }).vente!
    expect(v.impot).toBeCloseTo((350000 * 1.03 ** 3.5 * 0.95 - 280000) * 0.5 * 0.5331, -3)
  })

  it('un surplus rembourse d’abord la dette au taux le plus élevé, prêts compris', () => {
    const revue = simuler(base, p)
    const ancien = simuler(avec({ pretsDansOrdre: false }), p)
    expect(revue.fins.toit).toBeLessThan(ancien.fins.toit)
    expect(revue.fins.toit).toBeLessThan(revue.fins.marge ?? Infinity)
  })

  it('la marge passe avant les hypothèques qui ne coûtent pas au moins 1 point de plus (7 déc.)', () => {
    // Une fin de terme du duplex ce mois-ci : le taux supposé après (4,25 %) dépasse à peine celui de la marge (4,18 %).
    const terme: Base = { ...base, dettes: { ...base.dettes, teuRenouvellementT: 0 } }
    const q = { ...p, tauxTeu: 3.75, tauxMarge: 4.18, tauxApres: 4.25, chaletVendu: true, venteAn: 2029 }
    const S = simuler(terme, q)
    expect(S.fins.marge).toBeLessThan(S.fins.duplex ?? Infinity)
    expect(S.fins.toit).toBeLessThan(S.fins.marge!) // un prêt plus cher que la marge passe toujours devant
    // Le taux seul (avant le 7 déc.) remboursait d'abord le duplex.
    const ancien = simuler({ ...terme, regles: { ...REGLES_REVUE, margeAvantHypotheques: undefined } }, q)
    expect(ancien.fins.duplex).toBeLessThan(ancien.fins.marge ?? Infinity)
    // Une hypothèque nettement plus chère (1 point de plus ou davantage) passe devant la marge.
    const chere = simuler(terme, { ...q, tauxApres: 5.5 })
    expect(chere.fins.duplex).toBeLessThan(chere.fins.marge ?? Infinity)
  })

  it('rangRemboursement : le taux, sauf une hypothèque à moins de 1 point au-dessus de la marge', () => {
    expect(rangRemboursement(13.99, false, 4.18, 1)).toBe(13.99)
    expect(rangRemboursement(4.25, true, 4.18, 1)).toBeLessThan(4.18)
    expect(rangRemboursement(3.75, true, 4.18, 1)).toBeLessThan(rangRemboursement(4.25, true, 4.18, 1) + 1e-6)
    expect(rangRemboursement(5.18, true, 4.18, 1)).toBe(5.18)
    expect(rangRemboursement(4.25, true, 4.18, undefined)).toBe(4.25)
  })

  it('une dette sans fin de terme ne déclenche ni renouvellement ni pénalité', () => {
    const sansTerme: Base = { ...base, dettes: { ...base.dettes, chaletRenouvellementT: 10_000 } }
    const S = simuler(sansTerme, { ...p, chaletVendu: true, venteAn: 2028 })
    expect(S.vente!.penal).toBe(0)
    expect(S.years.flatMap((y) => y.ev).some((e) => e.includes('Fin du terme'))).toBe(false)
    expect(S.years.flatMap((y) => y.ev).some((e) => e.includes('Renouvellement'))).toBe(false)
    const ancien = simuler({ ...sansTerme, regles: { ...REGLES_REVUE, tauxVariables: false } }, { ...p, chaletVendu: true, venteAn: 2028 })
    expect(ancien.vente!.penal).toBeGreaterThan(0)
  })

  it('les taux variables suivent la variation du taux directeur, la marge comprise', () => {
    const k0 = lancer(base, p).k.budgetAn1
    const { bas, haut } = variantesTaux(p as Leviers)
    expect(lancer(base, haut).k.budgetAn1).toBeLessThan(k0)
    expect(lancer(base, bas).k.budgetAn1).toBeGreaterThan(k0)
    // Sans dette variable ni marge, la variation ne change rien avant les termes.
    const fixe: Base = { ...base, dettes: { ...base.dettes, teuVariable: false, marge: 0 } }
    expect(lancer(fixe, { ...p, varEcart: 1 }).k.budgetAn1).toBeCloseTo(lancer(fixe, p).k.budgetAn1, 6)
  })

  it('prochainTerme : la prochaine vraie fin de terme, null sans terme', () => {
    expect(prochainTerme(base)).toEqual({ nom: 'Hypothèque du chalet', mois: '2029-06' })
    expect(prochainTerme({ ...base, dettes: { ...base.dettes, termes: [] } })).toBeNull()
  })

  it('la rente de la Banque n’est plus indexée, celle du RRUM l’est à son taux, la réduction se compte au mois', () => {
    const S = simuler(base, { ...p, hAge: 62.5 })
    const r1 = an(S, 2045).src.bn
    const r2 = an(S, 2050).src.bn
    expect(r2).toBeCloseTo(r1, 6)
    const ancien = simuler({ ...base, regles: REGLES_ORIGINE }, { ...p, hAge: 62.5 })
    expect(an(ancien, 2050).src.bn / an(ancien, 2045).src.bn).toBeCloseTo(1.01 ** 5, 3)
    const D = simuler(avec({ indexRegimeD: 1.75 }), p)
    expect(an(D, 2050).src.hec / an(D, 2045).src.hec).toBeCloseTo(1.0175 ** 5, 3)
    // 2,5 ans avant 65 ans : 4 % × 30 mois / 12 = 10 % de réduction (l'ancien calcul donnait la même chose à l'année près).
    expect(S.R.bn / simuler(base, { ...p, hAge: 65 }).R.bn).toBeLessThan(1)
    const sansRed = simuler(base, { ...p, hAge: 62.5, hRed: 0 }).R.bn
    expect(S.R.bn / sansRed).toBeCloseTo(0.9, 6)
  })

  it('reporter la PSV ou le RRQ change les revenus de retraite selon les facteurs', () => {
    const a65 = simuler(base, p).R
    const a70 = simuler(base, { ...p, hPsvAge: 70, hRrqAge: 70 }).R
    const infl5 = Math.pow(1.021, 5)
    expect(a70.psvH / a65.psvH / infl5).toBeCloseTo(1.36, 6)
    expect(a70.rrqH / a65.rrqH / infl5).toBeCloseTo(1.42, 6)
    const a72 = simuler(base, { ...p, hRrqAge: 75 }).R // borné à 72 ans
    expect(a72.rrqH / a65.rrqH / Math.pow(1.021, 7)).toBeCloseTo(1.588, 6)
    const a60 = simuler(base, { ...p, hRrqAge: 60 }).R
    expect(a60.rrqH / a65.rrqH * Math.pow(1.021, 5)).toBeCloseTo(0.64, 6)
  })

  it('chiffresCles donne aussi la dette à la retraite de la personne 2', () => {
    const k = chiffresCles(simuler(base, p))
    expect(k.tRetraiteD).toBe(163) // juillet 2040
    expect(Number.isFinite(k.detteRetraiteD)).toBe(true)
  })

  it('ne rend jamais NaN avec des hypothèses incomplètes', () => {
    const trou: Base = { ...base, d: { nom: 'P2' }, etudes: [{ nom: 'X', debut: 2027, annees: 3, coutAn: 0, mesureAn: 0 }], avoirs: { regH: 0, regD: 0, titres: 0, duplex: 0 }, dettes: { ...base.dettes, teuP: 0, teuTaux: 0, chaletP: 0 }, depenses: base.depenses.map((d) => ({ ...d, profil: undefined })) }
    const { S, k } = lancer(trou, { ...p, tauxTeu: 0, hPsvAge: undefined, dPsvAge: undefined, varEcart: undefined })
    for (const v of [k.budgetAn1, k.detteRetraiteD, S.interetsTotal, ...S.years.map((y) => y.valeurNette), ...S.mois.map((m) => m.ecart)]) expect(Number.isFinite(v)).toBe(true)
    for (const c of conseils(trou, p as Leviers)) for (const o of c.options) for (const v of [o.detteRetraite, o.revenuRetraite, o.valeurNette85, o.valeurNette90, o.valeurNette95]) expect(Number.isFinite(v)).toBe(true)
  })
})

describe('conseils (aide à la décision)', () => {
  it('rend au moins les sept décisions, chiffrées, avec une recommandation ou « peu de différence »', () => {
    const c = conseils(base, p as Leviers)
    expect(c.map((x) => x.cle).sort()).toEqual(['boni', 'chalet', 'depart-d', 'psv-d', 'psv-h', 'retraite-h', 'rrq-d', 'rrq-h', 'surplus'])
    for (const x of c) {
      expect(x.options.length).toBeGreaterThanOrEqual(2)
      expect(x.recommandee).toBeGreaterThanOrEqual(-1)
      expect(x.recommandee).toBeLessThan(x.options.length)
      expect(x.pourquoi.length).toBeGreaterThan(20)
      expect(x.aSavoir.at(-1)).toBe('À valider avec un planificateur financier.')
      if (x.recommandee === -1) expect(x.pourquoi).toMatch(/^Peu de différence/)
    }
    // Rangés du plus grand effet au plus petit : la retraite et le boni pèsent plus que les rentes publiques.
    expect(c.findIndex((x) => x.cle === 'retraite-h')).toBeLessThan(c.findIndex((x) => x.cle === 'psv-h'))
  })

  // Une famille modeste, sans immobilier : la pension de vieillesse pèse dans sa valeur nette.
  const modeste: Base = { ...base, dettes: { ...base.dettes, teu: 0, teuP: 0, chalet: 0, chaletP: 0, marge: 0, courtage: 0, prets: [] }, avoirs: { regH: 20000, regD: 10000, titres: 0, duplex: 0 }, revenus: { ...base.revenus, chalet: 0, loyer: 0 } }
  const pm = { ...p, chaletPrix: 0, chaletRev: 0, chaletFrais: 0, rend: 2, cibles: Object.fromEntries(Object.entries(p.cibles).map(([k, v]) => [k, v * 1.2])) } as Leviers
  const psvH = (b: Base, l: Leviers) => conseils(b, l).find((x) => x.cle === 'psv-h')!

  it('la recommandation change avec l’espérance de vie, avec un âge charnière', () => {
    const loin = psvH({ ...modeste, ageJuge: 95 }, pm)
    expect(loin.options[loin.recommandee].libelle).toBe('À 70 ans')
    expect(loin.ageCharniere).toBeGreaterThan(80)
    expect(loin.ageCharniere).toBeLessThan(95)
    expect(loin.pourquoi).toContain(`C’est gagnant si Personne 1 vit au-delà de ${loin.ageCharniere} ans.`)
    expect(psvH({ ...modeste, ageJuge: 75 }, pm).recommandee).not.toBe(loin.recommandee)
  })

  it('la recommandation change avec le rendement', () => {
    expect(psvH({ ...modeste, ageJuge: 95 }, { ...pm, rend: 5 }).recommandee).not.toBe(psvH({ ...modeste, ageJuge: 95 }, pm).recommandee)
    const surplus = (rend: number) => conseils(base, { ...p, rend } as Leviers).find((x) => x.cle === 'surplus')!
    expect(surplus(2).options[surplus(2).recommandee]?.libelle).toBe('Aux dettes')
    expect(surplus(8).options[surplus(8).recommandee]?.libelle).toBe('Aux placements')
  })

  it('aucune recommandation quand l’écart est sous 1 %', () => {
    const c = conseils(base, p as Leviers).find((x) => x.cle === 'psv-h')!
    const vn = c.options.map((o) => o.valeurNette90)
    expect((Math.max(...vn) - Math.min(...vn)) / Math.max(...vn)).toBeLessThan(0.01)
    expect(c.recommandee).toBe(-1)
    expect(c.ageCharniere).toBeUndefined()
  })
})

describe('retraits des REER et CRI selon les règles du FRV (Québec, 6 déc. 2026)', () => {
  it('le minimum du FERR : 1 ÷ (90 − âge) avant 71 ans, puis le tableau', () => {
    expect(minimumFerr(59)).toBeCloseTo(100 / 31, 6)
    expect(minimumFerr(65)).toBeCloseTo(4, 6)
    expect(minimumFerr(71)).toBe(5.28)
    expect(minimumFerr(80)).toBe(6.82)
    expect(minimumFerr(97)).toBe(20)
  })
  it('un CRI : aucun maximum dès 55 ans, le plafond avant, jamais sous le minimum', () => {
    expect(tauxFrv(10, 59.5, 59, 6.25)).toBe(10)
    expect(tauxFrv(15, 55, 54, 6.25)).toBe(15)
    expect(tauxFrv(10, 54.9, 54, 6.25)).toBe(6.25)
    expect(tauxFrv(2, 65, 65, 6.25)).toBeCloseTo(4, 6)
  })
  it('un REER : aucun maximum, le minimum du FERR dès 72 ans', () => {
    expect(tauxReer(12, 60)).toBe(12)
    expect(tauxReer(2, 71)).toBe(2)
    expect(tauxReer(2, 72)).toBe(5.4)
  })
  it('retraite à 59 ans : 10 % des REER et CRI sont retirés, sans plafond', () => {
    const b: Base = { ...base, avoirs: { ...base.avoirs, regD: 0, criH: 200000 } }
    const q = { ...p, hAge: 59, frv: 10 }
    const S = simuler(b, q)
    const origine = simuler({ ...b, regles: { ...REGLES_REVUE, frvQuebec: false } }, q)
    // 59 ans dès mars 2035 : en 2036, une année pleine de retraits au même taux qu'avant la règle.
    expect(an(S, 2036).src.frv).toBeCloseTo(an(origine, 2036).src.frv, 0)
    expect(an(S, 2036).src.frv).toBeGreaterThan(0.09 * an(S, 2035).enreg)
  })
  it('un départ avant 55 ans : le CRI verse au plus 6,25 % jusqu’à 55 ans, puis le taux choisi', () => {
    // Personne 2, née en mai 1978, part en juillet 2031 (53 ans) ; tout son régime est un CRI.
    const b: Base = { ...base, avoirs: { ...base.avoirs, regH: 0, criD: 60000 } }
    const q = { ...p, dDep: 2031, frv: 10 }
    const S = simuler(b, q)
    const sansRegle = simuler({ ...b, regles: { ...REGLES_REVUE, frvQuebec: false } }, q)
    expect(an(S, 2032).src.frv).toBeLessThan(0.07 * an(S, 2031).enreg)
    expect(an(sansRegle, 2032).src.frv).toBeGreaterThan(0.09 * an(sansRegle, 2031).enreg)
    expect(an(S, 2034).src.frv).toBeGreaterThan(0.09 * an(S, 2033).enreg)
  })
})

describe('retraite active : retraits plus forts au début, dépenses qui baissent, impôt par tranches (6 déc. 2026)', () => {
  it('l’impôt par tranches : nul sous les montants de base, progressif ensuite', () => {
    expect(impotAnnuel(15000)).toBe(0)
    expect(impotAnnuel(50000)).toBeCloseTo((50000 - 16452) * 0.14 * 0.835 + (50000 - 18952) * 0.14, 6)
    expect(impotAnnuel(120000) / 120000).toBeGreaterThan(impotAnnuel(60000) / 60000)
    expect(tauxMarginal(100000)).toBeGreaterThan(tauxMarginal(40000))
  })
  it('le pont : au moins ce montant jusqu’à la RRQ, puis le taux ordinaire', () => {
    const q = { ...p, hAge: 59, hRrqAge: 65, dDep: 2037, frv: 4, pont: 30000 }
    const S = simuler(base, q)
    const sans = simuler(base, { ...q, pont: 0 })
    const infl = (y: number) => Math.pow(1.021, (y - 2026) + 0.5)
    expect(an(S, 2036).src.frv).toBeGreaterThan(30000 * infl(2036) * 0.97) // 60 ans : le pont, indexé
    expect(an(sans, 2036).src.frv).toBeLessThan(0.6 * an(S, 2036).src.frv)
    expect(an(S, 2043).src.frv).toBeLessThan(an(sans, 2043).src.frv) // 67 ans : moins de capital, même taux
  })
  it('les dépenses des années actives, puis une baisse graduelle sur 10 ans', () => {
    const q = { ...p, hAge: 59, dDep: 2035, retDep: 70, retDepActif: 100, ageActifFin: 65 }
    const S = simuler(base, q)
    const plat = simuler(base, { ...q, retDepActif: 70 })
    expect(an(S, 2040).vie).toBeGreaterThan(1.3 * an(plat, 2040).vie) // 64 ans : 100 % contre 70 %
    expect(an(S, 2046).vie).toBeGreaterThan(an(plat, 2046).vie) // 70 ans : à mi-chemin
    expect(an(S, 2046).vie).toBeLessThan(1.3 * an(plat, 2046).vie)
    expect(an(S, 2053).vie).toBeCloseTo(an(plat, 2053).vie, 0) // 77 ans : même niveau
  })
  it('l’impôt par tranches pèse plus sur un gros retrait que sur un petit', () => {
    const q = { ...p, hAge: 59, dDep: 2035, impotMode: 'tranches' as const }
    const petit = an(simuler(base, { ...q, frv: 3 }), 2037)
    const gros = an(simuler(base, { ...q, frv: 12 }), 2037)
    expect(gros.impot / (gros.src.frv + gros.src.bn + gros.src.hec)).toBeGreaterThan(petit.impot / (petit.src.frv + petit.src.bn + petit.src.hec))
    expect(an(simuler(base, { ...q, impotMode: 'fixe' }), 2037).impot).toBeGreaterThan(0)
  })
  it('une autre rente de la personne 1 dès ses 65 ans', () => {
    const S = simuler(base, { ...p, autreH: 1920 })
    expect(an(S, 2040).src.autreH).toBe(0)
    expect(an(S, 2042).src.autreH).toBeGreaterThan(1920) // indexée une fois versée
    expect(an(S, 2042).src.autreH).toBeLessThan(2000)
  })
  it('une cotisation REER retenue sur la paie grossit le REER jusqu’à la retraite, sans toucher au budget', () => {
    const q = { ...p, hAge: 59 }
    const sans = simuler(base, q)
    const avec = simuler(base, { ...q, cotRegH: 8000 })
    expect(an(avec, 2030).ecart).toBeCloseTo(an(sans, 2030).ecart, 0) // la paie nette l'exclut déjà
    const ecart = (y: number) => an(avec, y).enreg - an(sans, y).enreg
    expect(ecart(2027)).toBeGreaterThan(7000)
    expect(ecart(2030) - ecart(2029)).toBeGreaterThan(8000) // cotisation plus rendement
    // Retraite en 2035 : plus de cotisation ensuite, l'écart ne grossit que du rendement (et fond avec les retraits).
    expect(ecart(2040) / ecart(2036)).toBeLessThan(1.5)
  })
})
