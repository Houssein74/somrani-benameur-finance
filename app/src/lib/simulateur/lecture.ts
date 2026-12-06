// Lecture du simulateur pour les écrans : effets des leviers, fourchette du budget, pont des mesures au budget,
// série mois par mois, bande des taux, prochaine fin de terme et conseils (aide à la décision). Contrats figés par le
// socle de la revue (S0) ; vraies versions du chantier du moteur (C1). Appelé depuis des composants clients : aucun
// import serveur ici (pas de base de données) ; ce qui a été mesuré arrive déjà dans BaseConstruite.mesure.
import { montant } from '../format'
import { AGES_PSV, AGES_RRQ, calendrier, lancer, reglesDe, type Base, type Resultat } from './moteur'
import type { BaseConstruite } from './base'
import type { Leviers } from './scenarios'

/** Ce que change un grand levier quand on le remet à sa valeur de référence. Montants en dollars. */
export type Effet = { levier: string; libelle: string; detteRetraite: number; budgetAn1: number }

/** Leviers dits « grands » : ceux que l'écran du simulateur montre sans ouvrir « Tous les réglages ». */
const GRANDS: { levier: keyof Leviers; libelle: string }[] = [
  { levier: 'cibles', libelle: 'Dépenses de vie' },
  { levier: 'hAge', libelle: 'Âge de la retraite' },
  { levier: 'chaletVendu', libelle: 'Chalet' },
  { levier: 'sansBoni', libelle: 'Boni aux dettes' },
  { levier: 'tauxApres', libelle: 'Taux après le terme' },
]

/** Pour chaque grand levier : ce que change le fait de le remettre à sa valeur de référence. */
export function effetsParLevier(base: Base, p: Leviers, ref: Leviers): Effet[] {
  const ici = lancer(base, p).k
  return GRANDS.map(({ levier, libelle }) => {
    const remis = { ...p, [levier]: ref[levier] } as Leviers
    // Le chalet se joue à deux leviers : vendu et l'année de vente.
    if (levier === 'chaletVendu') remis.venteAn = ref.venteAn
    const la = lancer(base, remis).k
    return { levier: String(levier), libelle, detteRetraite: ici.detteRetraite - la.detteRetraite, budgetAn1: ici.budgetAn1 - la.budgetAn1 }
  })
}

/** Le budget par mois de la première année pleine, en fourchette, avec les causes qui l'élargissent. Dollars. */
export type Fourchette = { bas: number; haut: number; causes: { libelle: string; effet: number }[] }

/**
 * Le budget de la première année pleine relancé avec ce qui peut le faire bouger : l'inflation des postes sans budget
 * (±1 point), le taux de la marge (±1 point), les revenus variables (chalet et autres revenus, ±10 %). `bas` cumule les
 * effets défavorables, `haut` les favorables ; `causes` : les trois plus gros effets (en dollars par mois, positifs).
 */
export function fourchetteBudget(base: Base, p: Leviers): Fourchette {
  const centre = lancer(base, p).k.budgetAn1
  const revenus = (f: number): [Base, Leviers] => [{ ...base, revenus: { ...base.revenus, autres: base.revenus.autres * f } }, { ...p, chaletRev: p.chaletRev * f }]
  const essais: { libelle: string; moins: [Base, Leviers]; plus: [Base, Leviers] }[] = [
    { libelle: 'Inflation 1 point plus haute ou plus basse', moins: [base, { ...p, infl: p.infl - 1 }], plus: [base, { ...p, infl: p.infl + 1 }] },
    { libelle: 'Taux de la marge 1 point plus haut ou plus bas', moins: [base, { ...p, tauxMarge: Math.max(0, p.tauxMarge - 1) }], plus: [base, { ...p, tauxMarge: p.tauxMarge + 1 }] },
    { libelle: 'Revenus du chalet et autres revenus 10 % plus hauts ou plus bas', moins: revenus(0.9), plus: revenus(1.1) },
  ]
  let bas = centre
  let haut = centre
  const causes = essais.map(({ libelle, moins, plus }) => {
    const e = [lancer(...moins).k.budgetAn1 - centre, lancer(...plus).k.budgetAn1 - centre]
    bas += Math.min(0, ...e)
    haut += Math.max(0, ...e)
    return { libelle, effet: Math.max(...e.map(Math.abs)) }
  })
  return { bas, haut, causes: causes.filter((c) => c.effet >= 1).sort((a, b) => b.effet - a.effet).slice(0, 3) }
}

/** Une ligne du passage des mesures au budget. `lien` : vers les opérations qui la composent (Transactions filtré). */
export type LignePont = { cle: string; libelle: string; montant: number; lien?: string; detail?: string }

/** Le flux des 12 mois mesurés, en dollars : celui de l'écran Flux (BaseConstruite.mesure). */
export function fluxMesure(b: BaseConstruite): number {
  if (b.mesure) return b.mesure.flux
  const r = b.base.revenus
  return r.bn + r.boni + r.mcgill + r.hec + r.chalet + r.loyer + r.alloc + r.impot + r.autres - b.base.depenses.reduce((x, d) => x + d.base, 0)
}

/**
 * Des 12 derniers mois mesurés au budget de la première année pleine, ligne par ligne, en dollars par an. La somme des
 * lignes égale l'écart (budget de l'an 1 × 12 moins le flux mesuré) ; le flux lui-même se lit par fluxMesure(b).
 * Signe : ce que la ligne ajoute au budget (une dépense de plus est négative).
 */
export function pontBudget(b: BaseConstruite, p: Leviers): LignePont[] {
  const { S, k } = lancer(b.base, p)
  const ecart = k.budgetAn1 * 12 - fluxMesure(b)
  const m = b.mesure
  const Y = S.years.find((y) => y.an === k.anPlein) ?? S.years[0]
  if (!m || !Y) return [{ cle: 'autres', libelle: 'Écart total entre les 12 mois mesurés et la première année', montant: ecart }]
  const an = k.anPlein
  const inc = (c: string) => Y.inc[c] ?? 0
  const paiements = Object.entries(Y.pay).filter(([c]) => c !== 'marge').reduce((a, [, v]) => a + v, 0)
  const cibles = (budget: boolean) => b.base.depenses.filter((d) => Boolean(d.budget) === budget).reduce((a, d) => a + ((p.cibles[d.id] ?? d.cible) - d.base), 0)
  const vieSansEtudes = Y.vie - Y.etudes + Y.chaletEco + Y.autresEco
  const tx = (q: string) => `/transactions?${q}`
  const lignes: LignePont[] = [
    { cle: 'exceptionnels', libelle: 'Dépôts exceptionnels non répétés', montant: inc('rsu') - m.exceptionnels, lien: tx('categorie=paie'), detail: 'Unités d’actions et autres gros dépôts des 12 mois ; seuls ceux prévus dans les hypothèses reviennent.' },
    { cle: 'paies', libelle: 'Paies au rythme d’aujourd’hui', montant: inc('bn') + inc('mcgill') + inc('hec') - m.paies, lien: tx('categorie=paie'), detail: 'La paie habituelle fois le nombre de jours de paie ordinaire, avec la croissance des salaires.' },
    { cle: 'boni', libelle: 'Boni', montant: inc('boni') - m.boni, lien: tx('categorie=paie') },
    { cle: 'dettes', libelle: 'Paiements de dettes aux conditions actuelles', montant: -(paiements - m.dettes), lien: tx('nature=capital'), detail: 'Paiements prévus (capital et intérêts) moins ceux des 12 mois ; un surplus versé aux dettes réduit les suivants.' },
    { cle: 'interets-marge', libelle: 'Intérêts de la marge', montant: -((Y.pay.marge ?? 0) - m.interetsMarge), lien: m.margeCompteId ? tx(`categorie=interets&compte=${m.margeCompteId}`) : tx('categorie=interets') },
    { cle: 'budgets', libelle: 'Budgets', montant: -cibles(true), lien: '/analyses/budget', detail: 'Vos budgets contre ce qui a été dépensé dans leurs catégories.' },
    { cle: 'abonnements', libelle: 'Abonnements arrêtés et autres cibles', montant: -cibles(false) },
    { cle: 'etudes', libelle: 'Études', montant: -Y.etudes + Y.reeeRetraits, detail: `Études de ${an} au-delà de celles des 12 mois mesurés, moins ce que le REEE en paie.` },
    { cle: 'inflation', libelle: 'Inflation', montant: -(vieSansEtudes - Y.vieCible), detail: `${String(p.infl).replace('.', ',')} % par an sur les dépenses sans budget, depuis le milieu des 12 mois mesurés.` },
    { cle: 'reee', libelle: 'Cotisations REEE et épargne', montant: -(Y.reee - m.epargne), lien: tx('nature=epargne') },
    { cle: 'autres-revenus', libelle: 'Loyer, chalet, allocations et autres revenus', montant: inc('chalet') + inc('loyer') + inc('alloc') + inc('impot') + inc('autres') - m.autresRevenus, lien: tx('nature=revenu') },
  ]
  // Les lignes de moins d'un dollar rejoignent « Autres », qui ferme le pont au cent près.
  const gardees = lignes.filter((l) => Math.abs(l.montant) >= 1)
  const somme = gardees.reduce((a, l) => a + l.montant, 0)
  return [...gardees, { cle: 'autres', libelle: 'Autres (virements, mouvements non classés, autres économies)', montant: ecart - somme }]
}

/** Un mois projeté : surplus (positif) ou déficit (négatif) du mois, en dollars. */
export type MoisProjete = { mois: string; ecart: number }

const moisPlus = (m: string, n: number) => {
  const [a, mm] = m.split('-').map(Number)
  return new Date(Date.UTC(a, mm - 1 + n, 1)).toISOString().slice(0, 7)
}

/**
 * Le surplus ou déficit de chaque mois, à partir de `base.debut`, tel que le moteur le calcule : boni à son mois,
 * unités d'actions et dépôts exceptionnels datés des hypothèses, dépenses de chaque catégorie selon leur profil mesuré
 * par mois de l'année. La somme de 12 mois d'une année égale l'écart de cette année.
 */
export function serieMensuelle(base: Base, p: Leviers, nbMois = 36): MoisProjete[] {
  const { S } = lancer(base, p)
  return S.mois.slice(0, nbMois).map((x) => ({ mois: moisPlus(base.debut, x.t), ecart: x.ecart }))
}

/**
 * Les jeux de leviers de la bande d'incertitude : ±1 point sur toutes les dettes à taux variable (Tout-En-Un, chalet
 * s'il est variable, marge comprise, par le levier « variation du taux directeur ») et sur les taux après un terme.
 */
export function variantesTaux(p: Leviers): { bas: Leviers; haut: Leviers } {
  const de = (d: number): Leviers => ({ ...p, varEcart: (p.varEcart ?? 0) + d, tauxApres: Math.max(0, p.tauxApres + d), tauxChalet: Math.max(0, p.tauxChalet + d) })
  return { bas: de(-1), haut: de(1) }
}

/** La prochaine vraie fin de terme, toutes dettes confondues (AAAA-MM) ; null s'il n'y en a aucune. */
export function prochainTerme(base: Base): { nom: string; mois: string } | null {
  const t = [...(base.dettes.termes ?? [])].filter((x) => x.mois >= base.debut).sort((a, b) => a.mois.localeCompare(b.mois))[0]
  return t ? { nom: t.nom, mois: t.mois } : null
}

/** Une option d'une décision, chiffrée en dollars d'aujourd'hui. */
export type OptionConseil = { libelle: string; leviers: Partial<Leviers>; detteRetraite: number; revenuRetraite: number; valeurNette85: number; valeurNette90: number; valeurNette95: number }

/**
 * Une décision que le simulateur sait comparer. `recommandee` : indice dans `options`, ou −1 quand les options sont
 * à moins de 1 % l'une de l'autre (« peu de différence »). `ageCharniere` : l'âge au-delà duquel l'option recommandée
 * dépasse la suivante. `aSavoir` : les hypothèses qui pèsent, et « à valider avec un planificateur financier ».
 */
export type Conseil = { cle: string; question: string; options: OptionConseil[]; recommandee: number; pourquoi: string; ageCharniere?: number; aSavoir: string[] }

type Qui = 'h' | 'd' | 'deux'
type Decision = { cle: string; question: string; qui: Qui; options: { libelle: string; leviers: Partial<Leviers> }[]; phrase?: (meilleure: Evaluee, autre: Evaluee, charniere?: number) => string }
type Evaluee = OptionConseil & { S: Resultat; juge: number; possible: boolean; vnParAn: Map<number, number> }

const K = (dollars: number) => montant(Math.round(dollars) * 100)
const pctFr = (x: number) => `${String(Math.round(x * 10) / 10).replace('.', ',')} %`
const uniques = (xs: number[]) => [...new Set(xs)].sort((a, b) => a - b)
const SEUIL_DIFFERENCE = 0.01

/**
 * Les décisions que le simulateur sait comparer, avec l'option qu'il recommande et pourquoi, du conseil qui change le
 * plus la valeur nette au moins. Chaque conseil ne fait varier que sa décision ; tout le reste reste aux leviers `p`.
 * La projection va jusqu'aux 95 ans du plus jeune (base.horizon) ; les options sont jugées à base.ageJuge (90 ans) :
 * la plus grande valeur nette parmi celles où la marge ne dépasse jamais sa limite. Aucune IA : des gabarits.
 */
export function conseils(base: Base, p: Leviers): Conseil[] {
  const cal = calendrier(base)
  const rg = reglesDe(base)
  const horizon = Math.max(base.anFin, base.horizon ?? base.anFin)
  const loin: Base = { ...base, anFin: horizon }
  const ageJuge = base.ageJuge ?? 90
  const naissH = cal.anNaissanceH
  const naissD = cal.anNaissanceD ?? p.d65 - 65
  const naissance: Record<Qui, number> = { h: naissH, d: naissD, deux: Math.max(naissH, naissD) }
  const nomH = base.h.nom
  const nomD = base.d.nom
  const defl = (t: number) => Math.pow(1 + p.infl / 100, t / 12)

  const evaluer = (qui: Qui, o: { libelle: string; leviers: Partial<Leviers> }): Evaluee => {
    const { S, k } = lancer(loin, { ...p, ...o.leviers } as Leviers)
    const vnParAn = new Map(S.years.map((y) => [y.an, y.valeurNette / defl(cal.tOf(y.an, 12))]))
    const derniere = S.years[S.years.length - 1]
    const vnA = (age: number) => vnParAn.get(naissance[qui] + age) ?? (derniere ? derniere.valeurNette / defl(cal.tOf(derniere.an, 12)) : 0)
    return {
      libelle: o.libelle,
      leviers: o.leviers,
      detteRetraite: Math.round(k.detteRetraiteAuj),
      revenuRetraite: Math.round(k.revRetraite),
      valeurNette85: Math.round(vnA(85)),
      valeurNette90: Math.round(vnA(90)),
      valeurNette95: Math.round(vnA(95)),
      S,
      juge: vnA(ageJuge),
      possible: S.limite == null,
      vnParAn,
    }
  }

  // Phrases propres aux rentes : le gain à vie d'un report et ce qu'il coûte d'ici là.
  const margeEnPlus = (a: Evaluee, b: Evaluee) => {
    let max = 0
    for (const ya of a.S.years) {
      const yb = b.S.years.find((y) => y.an === ya.an)
      if (yb) max = Math.max(max, ((ya.dettes.marge ?? 0) - (yb.dettes.marge ?? 0)) / defl(cal.tOf(ya.an, 12)))
    }
    return max
  }
  const phraseReport = (nom: string, rente: string, age: (l: Partial<Leviers>) => number, gain: (a: number) => number, ref: number) => (m: Evaluee, autre: Evaluee, ch?: number) => {
    const a = age(m.leviers)
    const b = age(autre.leviers)
    const tot = (x: number) => K(x)
    const base1 = a > b
      ? `Commencer ${rente} de ${nom} à ${a} ans plutôt qu’à ${b} ans la rend ${pctFr((gain(a) / gain(b) - 1) * 100)} plus élevée à vie.`
      : `Commencer ${rente} de ${nom} à ${a} ans plutôt qu’à ${b} ans la verse plus longtemps, ${pctFr((1 - gain(a) / gain(b)) * 100)} plus basse.`
    const ch1 = ch ? ` C’est gagnant si ${nom} vit au-delà de ${ch} ans.` : ''
    const attente = a > ref ? margeEnPlus(m, autre) : 0
    const ch2 = a > b && attente >= 1000 ? ` D’ici là, il faut vivre ${a - b} an${a - b > 1 ? 's' : ''} sans elle : la marge monte au plus de ${tot(attente)} (dollars d’aujourd’hui).` : ''
    return base1 + ch1 + ch2
  }
  const facteurRrq = (a: number) => (a < 65 ? 1 - (rg.rrqMoinsMois / 100) * 12 * (65 - a) : 1 + (rg.rrqPlusMois / 100) * 12 * (a - 65))
  const facteurPsv = (a: number) => 1 + (rg.psvPlusMois / 100) * 12 * (a - 65)
  const ages = (liste: number[], courant: number | undefined, [mn, mx]: readonly [number, number]) => uniques([...liste, Math.min(mx, Math.max(mn, Math.round(courant ?? 65)))])

  const decisions: Decision[] = []
  if (p.psvH > 0)
    decisions.push({
      cle: 'psv-h', qui: 'h', question: `À quel âge ${nomH} commence la pension de la Sécurité de la vieillesse ?`,
      options: ages([65, 67, 70], p.hPsvAge, AGES_PSV).map((a) => ({ libelle: `À ${a} ans`, leviers: { hPsvAge: a } })),
      phrase: phraseReport(nomH, 'la pension de vieillesse', (l) => l.hPsvAge ?? 65, facteurPsv, 65),
    })
  if (p.dPsv > 0)
    decisions.push({
      cle: 'psv-d', qui: 'd', question: `À quel âge ${nomD} commence la pension de la Sécurité de la vieillesse ?`,
      options: ages([65, 67, 70], p.dPsvAge, AGES_PSV).map((a) => ({ libelle: `À ${a} ans`, leviers: { dPsvAge: a } })),
      phrase: phraseReport(nomD, 'la pension de vieillesse', (l) => l.dPsvAge ?? 65, facteurPsv, 65),
    })
  if (p.rrqH > 0)
    decisions.push({
      cle: 'rrq-h', qui: 'h', question: `À quel âge ${nomH} commence la rente du RRQ ?`,
      options: ages([60, 65, 70, 72], p.hRrqAge, AGES_RRQ).map((a) => ({ libelle: `À ${a} ans`, leviers: { hRrqAge: a } })),
      phrase: phraseReport(nomH, 'la rente du RRQ', (l) => l.hRrqAge ?? 65, facteurRrq, 65),
    })
  if (p.dRrq > 0)
    decisions.push({
      cle: 'rrq-d', qui: 'd', question: `À quel âge ${nomD} commence la rente du RRQ ?`,
      options: ages([60, 65, 70, 72], p.dRrqAge, AGES_RRQ).map((a) => ({ libelle: `À ${a} ans`, leviers: { dRrqAge: a } })),
      phrase: phraseReport(nomD, 'la rente du RRQ', (l) => l.dRrqAge ?? 65, facteurRrq, 65),
    })
  decisions.push({
    cle: 'retraite-h', qui: 'h', question: `À quel âge ${nomH} prend sa retraite ?`,
    options: ages([60, 62, 65], p.hAge, [55, 70]).map((a) => ({ libelle: `À ${a} ans`, leviers: { hAge: a } })),
  })
  decisions.push({
    cle: 'depart-d', qui: 'd', question: `En quelle année ${nomD} prend sa retraite ?`,
    options: uniques([p.dDep - 2, p.dDep, p.dDep + 2]).map((a) => ({ libelle: `En ${a}`, leviers: { dDep: a } })),
  })
  if (base.dettes.chalet > 0 || p.chaletPrix > 0) {
    const an1 = cal.anDebut + 1
    const anRet = cal.yrOf(cal.tH65 - 12 * (65 - p.hAge))
    decisions.push({
      cle: 'chalet', qui: 'deux', question: 'Garder le chalet ou le vendre, et quand ?',
      options: [
        { libelle: 'Le garder', leviers: { chaletVendu: false } },
        ...uniques([an1, an1 + 4, anRet]).filter((a) => a <= horizon).map((a) => ({ libelle: `Le vendre en ${a}`, leviers: { chaletVendu: true, venteAn: a } })),
      ],
    })
  }
  decisions.push({
    cle: 'surplus', qui: 'deux', question: 'Un surplus va-t-il aux dettes ou aux placements ?',
    options: [
      { libelle: 'Aux dettes', leviers: { surplus: 'dettes' } },
      { libelle: 'Aux placements', leviers: { surplus: 'placer' } },
    ],
  })
  if (base.revenus.boni > 0)
    decisions.push({
      cle: 'boni', qui: 'deux', question: 'Le boni va-t-il aux dettes ou au budget ?',
      options: [
        { libelle: 'Aux dettes, en vivant sans lui', leviers: { sansBoni: true } },
        { libelle: 'Dépensé dans l’année', leviers: { sansBoni: false } },
      ],
    })

  const res = decisions.map((d) => {
    const ev = d.options.map((o) => evaluer(d.qui, o))
    const candidats = ev.some((x) => x.possible) ? ev.filter((x) => x.possible) : ev
    const tri = [...candidats].sort((a, b) => b.juge - a.juge)
    const meilleure = tri[0]
    const suivante = tri[1] ?? [...ev].filter((x) => x !== meilleure).sort((a, b) => b.juge - a.juge)[0]
    const peu = !suivante || Math.abs(meilleure.juge - suivante.juge) < SEUIL_DIFFERENCE * Math.max(1, Math.abs(meilleure.juge))
    const recommandee = peu ? -1 : ev.indexOf(meilleure)
    // L'âge charnière : après la dernière année où la suivante faisait mieux, jusqu'à l'âge où l'on juge.
    const charniere = (a: Evaluee, b: Evaluee | undefined) => {
      if (!b) return undefined
      const nais = naissance[d.qui]
      let derniere: number | null = null
      for (const [an, v] of a.vnParAn) if (an - nais <= ageJuge && v < (b.vnParAn.get(an) ?? -Infinity)) derniere = an
      return derniere != null ? derniere - nais + 1 : undefined
    }
    const ageCharniere = peu ? undefined : charniere(meilleure, suivante)
    const ecartees = ev.filter((x) => !x.possible).map((x) => `« ${x.libelle} »`)
    let pourquoi: string
    const tete = [...ev].sort((a, b) => b.juge - a.juge)
    if (peu) {
      const ch = charniere(tete[0], tete[1])
      pourquoi = tete.length > 1 && tete[0].juge - tete[1].juge >= 1
        ? `Peu de différence : « ${tete[0].libelle} » laisse ${K(tete[0].juge - tete[1].juge)} de plus en valeur nette à ${ageJuge} ans que « ${tete[1].libelle} », moins de 1 % d’écart${ch ? ` ; l’avantage apparaît à partir de ${ch} ans` : ''}. Choisissez selon votre confort.`
        : `Peu de différence : moins de 1 % d’écart sur la valeur nette à ${ageJuge} ans. Choisissez selon votre confort.`
    } else {
      const ecart = meilleure.juge - suivante.juge
      pourquoi = d.phrase
        ? `${d.phrase(meilleure, suivante, ageCharniere)} À ${ageJuge} ans, la valeur nette est plus haute de ${K(ecart)} (dollars d’aujourd’hui).`
        : `« ${meilleure.libelle} » laisse ${K(ecart)} de plus en valeur nette à ${ageJuge} ans que « ${suivante.libelle} » (dollars d’aujourd’hui).${ageCharniere ? ` L’avantage apparaît à partir de ${ageCharniere} ans.` : ''}`
    }
    // Pour un âge de retraite, travailler plus longtemps laisse presque toujours plus : dire aussi le départ le plus tôt possible.
    if (d.cle === 'retraite-h' || d.cle === 'depart-d') {
      const tot = ev.find((x) => x.possible)
      if (tot && tot !== meilleure) pourquoi += ` Partir ${tot.libelle.toLowerCase().replace(/^à /, 'à ').replace(/^en /, 'en ')} reste possible sans dépasser la limite de la marge : il resterait ${K(tot.juge)} de valeur nette à ${ageJuge} ans et ${K(tot.revenuRetraite)} de revenus nets par mois à la retraite.`
    }
    if (ecartees.length && ecartees.length < ev.length) pourquoi += ` ${ecartees.join(', ')} ferai${ecartees.length > 1 ? 'en' : ''}t dépasser la limite de la marge : écartée${ecartees.length > 1 ? 's' : ''}.`
    if (ecartees.length === ev.length) pourquoi += ' Toutes les options font dépasser la limite de la marge à un moment.'
    const aSavoir = [
      `Rendement des placements : ${pctFr(p.rend)} par an ; inflation : ${pctFr(p.infl)} par an.`,
      `Les options sont comparées à ${ageJuge} ans (espérance de vie retenue, modifiable) ; la projection va jusqu’en ${horizon}.`,
      ...(d.cle.startsWith('psv') ? [`La pension de vieillesse est récupérée à 15 % du revenu au-delà de ${K(base.psvSeuil?.montant ?? 93454)} par personne ; elle augmente de 10 % à 75 ans.`] : []),
      ...(d.cle.startsWith('rrq') ? ['La rente du RRQ baisse de 0,6 % par mois avant 65 ans et monte de 0,7 % par mois après, jusqu’à 72 ans.'] : []),
      ...(d.cle === 'retraite-h' ? [`La rente de la Banque baisse de ${pctFr(p.hRed)} par année avant 65 ans (au mois) et n’est pas indexée.`] : []),
      'À valider avec un planificateur financier.',
    ]
    const options: OptionConseil[] = ev.map(({ libelle, leviers, detteRetraite, revenuRetraite, valeurNette85, valeurNette90, valeurNette95 }) => ({ libelle, leviers, detteRetraite, revenuRetraite, valeurNette85, valeurNette90, valeurNette95 }))
    const impact = Math.max(...ev.map((x) => x.juge)) - Math.min(...ev.map((x) => x.juge))
    return { conseil: { cle: d.cle, question: d.question, options, recommandee, pourquoi, ...(ageCharniere ? { ageCharniere } : {}), aSavoir } as Conseil, impact }
  })
  return res.sort((a, b) => b.impact - a.impact).map((x) => x.conseil)
}
