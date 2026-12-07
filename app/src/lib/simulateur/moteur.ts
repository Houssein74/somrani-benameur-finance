import { FRV_AGE_LIBRE, tauxFrv, tauxReer } from './frv'
import { impotAnnuel, tauxMarginal } from './impot'

// Moteur du simulateur : celui du 29 nov. 2026 (ajouts v3.1 compris), porté en TypeScript ligne pour ligne.
// Aucun chiffre de la famille ici : tout ce que l'original avait d'écrit en dur (revenus, dettes, dates, rentes,
// taux des prêts) vient de la « Base », construite à partir de vos relevés et de vos hypothèses saisies dans l'app.
// Seules restent des règles publiques : RRQ (−7,2 %/an avant 65 ans, +8,4 %/an après), récupération de la PSV
// (15 % au-delà du seuil de 2025), taux marginal maximal du Québec pour le gain en capital.
// Équivalence vérifiée contre l'original (tests : moteur.test.ts), avec le bloc `regles` d'origine (REGLES_ORIGINE).
// Depuis la revue du 6 déc. 2026, construireBase met les règles revues (REGLES_REVUE) : inflation dès la première année,
// taux variables sans terme, prêts dans l'ordre de remboursement, études et REEE, rentes selon les règles des régimes.

export const VERSION_MOTEUR = '2026-12+revue'

/**
 * Les règles du moteur. Les valeurs d'origine reproduisent le moteur du 29 novembre ; celles de la revue sont mises par
 * construireBase. Une base sans `regles` (scénario ancien, test) suit les règles d'origine.
 */
export type Regles = {
  /** Postes sans budget indexés depuis le milieu des 12 mois mesurés ; postes à budget à leur cible la première année pleine. */
  inflationAn1: boolean
  /** Indexation annuelle (%) de la rente du régime de la personne 1 et de celle de la personne 2, une fois versée. */
  indexRegimeH: number
  indexRegimeD: number
  /** Réduction pour retraite anticipée de la personne 1 comptée au mois, jamais une majoration après 65 ans. */
  reductionAuMois: boolean
  /** Réduction de la rente de la personne 1 pour la forme réversible au conjoint (%). */
  reductionConjoint: number
  /** Les prêts personnels entrent dans l'ordre de remboursement du surplus (taux le plus élevé d'abord). */
  pretsDansOrdre: boolean
  /** Une hypothèque (duplex, fusion, chalet) ne passe devant la marge dans l'ordre de remboursement que si son taux
   *  dépasse celui de la marge d'au moins cet écart, en points (7 déc. 2026). Absent : le taux seul décide. */
  margeAvantHypotheques?: number
  /** Taux variables : une dette sans fin de terme n'a ni renouvellement ni pénalité ; le levier varEcart les fait bouger. */
  tauxVariables: boolean
  /** Études datées, REEE comme avoir retiré pendant les études, comptes courants et REEE dans la valeur nette. */
  etudes: boolean
  /** Dépenses réparties sur l'année selon leur profil mesuré (boni et dépôts exceptionnels sont déjà à leur mois). */
  saisons: boolean
  /** Gain en capital à la vente du chalet : part imposable et taux marginal (%). */
  gainPart: number
  gainTaux: number
  /** Rentes publiques, en % par mois : RRQ avant et après 65 ans, report de la PSV ; hausse de la PSV à 75 ans (%). */
  rrqMoinsMois: number
  rrqPlusMois: number
  psvPlusMois: number
  psvHausse75: number
  /** Retraits des CRI selon les règles du FRV du Québec (sans maximum dès 55 ans, plafond avant, minimum du FERR) ;
   *  minimum du FERR sur les REER dès 72 ans. Sinon (origine) : un seul taux sur CRI et REER, sans borne. */
  frvQuebec?: boolean
  /** Plafond annuel d'un FRV avant 55 ans (%), le taux prescrit de l'année (Paramètres annuels). */
  frvPlafondMoins55?: number
}

export const REGLES_ORIGINE: Regles = {
  inflationAn1: false,
  indexRegimeH: 1,
  indexRegimeD: 1,
  reductionAuMois: false,
  reductionConjoint: 0,
  pretsDansOrdre: false,
  tauxVariables: false,
  etudes: false,
  saisons: false,
  gainPart: 50,
  gainTaux: 53.31,
  rrqMoinsMois: 0.6,
  rrqPlusMois: 0.7,
  psvPlusMois: 0.6,
  psvHausse75: 0,
}

/** Les règles revues (6 déc. 2026). Les valeurs propres à la famille (indexations, gain) viennent des hypothèses. */
export const REGLES_REVUE: Regles = {
  ...REGLES_ORIGINE,
  inflationAn1: true,
  indexRegimeH: 0,
  indexRegimeD: 1.75,
  reductionAuMois: true,
  pretsDansOrdre: true,
  tauxVariables: true,
  etudes: true,
  saisons: true,
  psvHausse75: 10,
  frvQuebec: true,
  frvPlafondMoins55: 6.25,
  margeAvantHypotheques: 1,
}

/** Bornes légales des âges de début : RRQ de 60 à 72 ans, PSV de 65 à 70 ans. */
export const AGES_RRQ = [60, 72] as const
export const AGES_PSV = [65, 70] as const
const borne = (x: number, [a, b]: readonly [number, number]) => Math.min(b, Math.max(a, x))

export type Courbe = [number, number][]
export type Pret = { id: string; nom: string; solde: number; paiement: number; taux: number }

export type Base = {
  /** Premier mois simulé (t = 0), AAAA-MM : le mois qui suit les derniers relevés. */
  debut: string
  /** Dernière année simulée (jusqu'en décembre). */
  anFin: number
  h: { nom: string; naissance: string; serviceA65: number }
  /** Naissance de la personne 2 (AAAA-MM), si connue : âges, horizon des conseils. */
  d: { nom: string; naissance?: string }
  regles?: Regles
  revenus: { bn: number; boni: number; mcgill: number; hec: number; chalet: number; loyer: number; alloc: number; impot: number; autres: number }
  /** Mois du boni (1 = janvier) ; dernier mois (t) des allocations familiales. */
  moisBoni: number
  allocFinT: number
  /** `budget` : un budget fixe la cible. `profil` : la part de chaque mois de l'année (janvier d'abord), somme 1. */
  depenses: { id: string; label: string; base: number; cible: number; note?: string; budget?: boolean; profil?: number[] }[]
  /** Cotisations d'épargne (REEE…) mesurées sur 12 mois, par an. */
  reee: number
  reeeFinAn: number
  /** Unités d'actions versées : mois (t) → montant net. */
  rsu: Record<number, number>
  dettes: {
    teu: number
    teuP: number
    teuTaux: number
    marge: number
    chalet: number
    chaletP: number
    chaletTaux: number
    /** Mois (t) de la fin du terme du chalet : nouveau taux ensuite. */
    chaletRenouvellementT: number
    courtage: number
    courtageTaux: number
    prets: Pret[]
    /** Taux variables (suivent le levier varEcart) : hypothèque du duplex, hypothèque du chalet. */
    teuVariable?: boolean
    chaletVariable?: boolean
    /** Mois (t) de la vraie fin de terme de l'hypothèque du duplex ; absent : pas de terme (règles revues). */
    teuRenouvellementT?: number
    /** Les vraies fins de terme connues, toutes dettes confondues (AAAA-MM). */
    termes?: { compteId: string; nom: string; mois: string }[]
  }
  /** `reee` : solde du REEE ; `courants` : comptes chèques, cartes et autres soldes de la valeur nette (règle `etudes`).
   *  `criH`, `criD` : la part immobilisée (CRI) de `regH`, `regD` (règle `frvQuebec`). */
  avoirs: { regH: number; regD: number; titres: number; duplex: number; reee?: number; courants?: number; criH?: number; criD?: number }
  /**
   * Les études de chaque enfant : première année (rentrée de septembre), nombre d'années, coût par an en dollars
   * d'aujourd'hui. `mesureAn` : ce que ses études ont coûté dans les 12 mois mesurés (déjà dans les dépenses ; 0 s'il
   * n'étudiait pas) : cette part sort du budget à la fin de ses études.
   */
  etudes?: { nom: string; debut: number; annees: number; coutAn: number; mesureAn: number }[]
  /** Subvention sur les cotisations REEE (%). */
  sceeTaux?: number
  /** Dernière année des conseils : les 95 ans du plus jeune (hypothèse « fin de la projection »). */
  horizon?: number
  /** L'âge auquel les conseils jugent les options (espérance de vie retenue), 90 par défaut. */
  ageJuge?: number
  /** Rente de la personne 2 selon l'année de départ : avant 65 ans et après 65 ans (dollars de la courbe). */
  hec: { pre: Courbe; post: Courbe }
  /** Seuil de récupération de la PSV d'une année (Réglages › Paramètres annuels) ; sinon celui de 2025 du moteur d'origine. */
  psvSeuil?: { montant: number; an: number }
}

export type Params = {
  cibles: Record<string, number>
  reeeStop: boolean
  /** Les études sont payées par des retraits du REEE (PAE) tant qu'il en reste ; sinon (absent) par le budget, et le
   *  REEE reste de côté dans la valeur nette (réponse de la famille, 6 déc. 2026 : « c'est nous qui payons »). */
  reeeEtudes?: boolean
  /** Le pont : au moins ce montant par an (dollars d'aujourd'hui, pour le couple) retiré des REER et CRI de la retraite
   *  de la personne 1 au début de sa RRQ ; 0 ou absent : aucun. */
  pont?: number
  /** Dépenses (% d'aujourd'hui) pendant les années actives de la retraite ; absent : `retDep`. */
  retDepActif?: number
  /** Âge de la personne 1 où les dépenses commencent à baisser, sur 10 ans, jusqu'à `retDep` ; absent : 70. */
  ageActifFin?: number
  /** Impôt sur les rentes et retraits : taux moyen fixe (`impot`) ou par tranches (estimation 2026). Absent : fixe. */
  impotMode?: 'fixe' | 'tranches'
  autresEco: number
  boni: number
  chaletVendu: boolean
  venteAn: number
  chaletPrix: number
  venteFrais: number
  chaletCout: number
  chaletFrais: number
  chaletRev: number
  venteDest: 'dettes' | 'placer'
  croiss: number
  infl: number
  loyerH: number
  immo: number
  rend: number
  tauxTeu: number
  tauxMarge: number
  tauxChalet: number
  fusion: boolean
  fusAm: number
  bncdVente: boolean
  surplus: 'dettes' | 'placer'
  hAge: number
  hRed: number
  hRrqAge: number
  dDep: number
  d65: number
  dRrqAge: number
  bn65: number
  /** Autre rente de la personne 1 dès 65 ans ($ par an, ancien employeur) ; absent : aucune. */
  autreH?: number
  /** Cotisation REER retenue sur la paie de la personne 1, part de l'employeur comprise ($ d'aujourd'hui par an),
   *  versée chaque mois jusqu'à sa retraite (régime d'actions de l'employeur, par exemple) ; absent : aucune. */
  cotRegH?: number
  hecOv: number
  rrqH: number
  psvH: number
  /** Âges de début de la PSV (65 à 70 ans) ; 65 si absents. */
  hPsvAge?: number
  dPsvAge?: number
  /** Variation du taux directeur, en points : s'ajoute aux taux variables (règles revues). 0 si absent. */
  varEcart?: number
  dRrq: number
  dPsv: number
  renDuree: number
  renType: 'fixe' | 'variable'
  tauxApres: number
  /** Prêts remboursés d'un coup par la marge (v3.1 : Financeit). */
  pretsParMarge: string[]
  achatAn: number
  achatMontant: number
  impot: number
  retDep: number
  frv: number
}

export const pmt = (B: number, rate: number, n: number) => {
  const r = rate / 1200
  if (n <= 0) return B
  return r === 0 ? B / n : (B * r) / (1 - Math.pow(1 + r, -n))
}
/** Nombre de mois pour rembourser B au paiement P. Un paiement absent ou qui ne couvre pas les intérêts ne rembourse
 *  jamais : on plafonne à 30 ans plutôt que de laisser un NaN traverser toute la projection. */
export const NPER_MAX = 360
export const nper = (B: number, rate: number, P: number) => {
  const r = rate / 1200
  if (!(B > 0)) return 0
  if (!(P > 0)) return NPER_MAX
  if (r === 0) return Math.min(NPER_MAX, B / P)
  if (P <= r * B) return NPER_MAX
  return Math.min(NPER_MAX, -Math.log(1 - (r * B) / P) / Math.log(1 + r))
}
const lerp3 = (x: number, pts: Courbe) => {
  if (x <= pts[0][0]) return pts[0][1]
  for (let i = 1; i < pts.length; i++)
    if (x <= pts[i][0]) {
      const [a, ya] = pts[i - 1]
      const [b, yb] = pts[i]
      return ya + ((yb - ya) * (x - a)) / (b - a)
    }
  return pts[pts.length - 1][1]
}

/** Le calendrier d'une base : t = 0 est son premier mois. */
export function calendrier(base: Base) {
  const [a0, m0] = base.debut.split('-').map(Number)
  const abs0 = a0 * 12 + (m0 - 1)
  const yrOf = (t: number) => Math.floor((abs0 + t) / 12)
  const moOf = (t: number) => ((abs0 + t) % 12) + 1
  const tOf = (y: number, m: number) => y * 12 + (m - 1) - abs0
  const [an, mois] = base.h.naissance.split('-').map(Number)
  const [anD, moisD] = (base.d.naissance ?? '').split('-').map(Number)
  return { yrOf, moOf, tOf, anDebut: a0, anNaissanceH: an, anNaissanceD: anD || null, moisNaissanceD: moisD || null, tH65: tOf(an + 65, mois), T: tOf(base.anFin, 12) }
}

export const reglesDe = (base: Base): Regles => base.regles ?? REGLES_ORIGINE

export function rentes(base: Base, p: Params) {
  const rg = reglesDe(base)
  const { tOf, tH65, moisNaissanceD } = calendrier(base)
  const g = p.croiss / 100
  const infl = p.infl / 100
  const tH = tH65 - 12 * (65 - p.hAge)
  const service = base.h.serviceA65 - (65 - p.hAge)
  const salFH = Math.pow(1 + g, Math.max(0, tH / 12 - 2.5))
  // Régime de la personne 1 : réduction par année avant 65 ans (au mois selon les règles revues), forme réversible.
  const reduction = rg.reductionAuMois ? Math.max(0, 1 - (p.hRed / 100) * (Math.max(0, tH65 - tH) / 12)) : Math.max(0, 1 - (p.hRed / 100) * (65 - p.hAge))
  const bn = (p.bn65 / base.h.serviceA65) * service * salFH * reduction * (1 - rg.reductionConjoint / 100)
  // RRQ : −0,6 %/mois avant 65 ans, +0,7 %/mois après, de 60 à 72 ans (Paramètres annuels).
  const adj = (a: number) => {
    const x = borne(a, AGES_RRQ)
    return x < 65 ? 1 - (rg.rrqMoinsMois / 100) * 12 * (65 - x) : 1 + (rg.rrqPlusMois / 100) * 12 * (x - 65)
  }
  const tHrrq = tH65 + Math.round(12 * (borne(p.hRrqAge, AGES_RRQ) - 65))
  const toNom = (v: number, t: number) => v * Math.pow(1 + infl, t / 12)
  const rrqH = toNom(p.rrqH, tH65) * (1 - 0.02 * (65 - p.hAge)) * adj(p.hRrqAge) * Math.pow(1 + infl, (tHrrq - tH65) / 12)
  // PSV : +0,6 %/mois de report, de 65 à 70 ans ; montant indexé jusqu'au début.
  const report = (a: number | undefined) => Math.round(12 * (borne(a ?? 65, AGES_PSV) - 65))
  const tPsvH = tH65 + report(p.hPsvAge)
  const psvH = toNom(p.psvH, tPsvH) * (1 + (rg.psvPlusMois / 100) * (tPsvH - tH65))
  const tD = tOf(p.dDep, 7)
  const tD65 = tOf(p.d65, moisNaissanceD ?? 7)
  const salFD = Math.pow(1 + g, Math.max(0, tD / 12 - 2.5))
  const hecRelPost = lerp3(p.dDep, base.hec.post)
  const hecRelPre = lerp3(p.dDep, base.hec.pre)
  const hecK = p.hecOv > 0 && hecRelPost > 0 ? p.hecOv / hecRelPost : 1
  const hecPre = hecRelPre * hecK * salFD
  const hecPost = hecRelPost * hecK * salFD
  const tDrrq = tD65 + Math.round(12 * (borne(p.dRrqAge, AGES_RRQ) - 65))
  const rrqD = toNom(p.dRrq, tD65) * (1 - 0.02 * Math.max(0, p.d65 - p.dDep)) * adj(p.dRrqAge) * Math.pow(1 + infl, (tDrrq - tD65) / 12)
  const tPsvD = tD65 + report(p.dPsvAge)
  const psvD = toNom(p.dPsv, tPsvD) * (1 + (rg.psvPlusMois / 100) * (tPsvD - tD65))
  return { tH, tH65, service, bn, tHrrq, rrqH, psvH, tPsvH, tD, tD65, hecPre, hecPost, hecRelPost, tDrrq, rrqD, psvD, tPsvD, tH75: tH65 + 120, tD75: tD65 + 120 }
}

export type Dettes = Record<string, number>
export type Annee = {
  an: number
  revTravail: number
  revLoc: number
  revAutres: number
  rentes: number
  retraits: number
  vie: number
  reee: number
  dette: number
  interets: number
  ecart: number
  pay: Record<string, number>
  inc: Record<string, number>
  src: { bn: number; autreH: number; rrqH: number; psvH: number; hec: number; rrqD: number; psvD: number; frv: number; claw: number }
  chaletEco: number
  autresEco: number
  /** Études de l'année (ajout au budget mesuré, peut être négatif à la fin d'études déjà mesurées), retraits du REEE. */
  etudes: number
  reeeRetraits: number
  /** Impôt payé sur les rentes et les retraits des REER et CRI de l'année. */
  impot: number
  /** Dépenses de vie de l'année aux cibles d'aujourd'hui, sans inflation (pour le pont). */
  vieCible: number
  ev: string[]
  ageH: number
  dettes: Dettes
  totalDettes: number
  enreg: number
  libres: number
  immo: number
  /** REEE et comptes courants (règle `etudes`). */
  reeeV: number
  courants: number
  valeurNette: number
  revenus: number
}
export type Resultat = ReturnType<typeof simuler>

const fmt = (v: number) => `${Math.round(v).toLocaleString('fr-CA').replace(/ | /g, ' ')} $`

/**
 * Le rang d'une dette dans l'ordre de remboursement d'un surplus (le plus grand d'abord) : son taux, sauf pour une
 * hypothèque qui ne coûte pas au moins `ecart` points de plus que la marge : elle passe juste après la marge.
 */
export function rangRemboursement(taux: number, hypotheque: boolean, tauxMarge: number, ecart: number | undefined) {
  return ecart != null && hypotheque && taux < tauxMarge + ecart ? Math.min(taux, tauxMarge) - 1e-9 : taux
}

export function simuler(base: Base, p: Params) {
  const { yrOf, moOf, tOf, anDebut, anNaissanceH, T } = calendrier(base)
  const g = p.croiss / 100
  const infl = p.infl / 100
  const mr = Math.pow(1 + p.rend / 100, 1 / 12) - 1
  const mi = Math.pow(1 + p.immo / 100, 1 / 12) - 1
  const tax = p.impot / 100
  const rg = reglesDe(base)
  const ve = rg.tauxVariables ? (p.varEcart ?? 0) : 0
  const R = rentes(base, p)
  const tRetBoth = Math.max(R.tH, R.tD)
  const tSale = p.chaletVendu ? tOf(p.venteAn, 7) : Infinity
  const rev = { ...base.revenus, chalet: p.chaletRev }
  const vie0 = base.depenses.reduce((x, d) => x + (p.cibles[d.id] ?? d.cible), 0)
  // Règles revues : un poste dont la cible est la mesure est indexé depuis le milieu des 12 mois mesurés (6 mois avant
  // t = 0) ; un poste à budget reste à sa cible la première année pleine. Avec les saisons, chaque poste suit son profil.
  const plat = Array.from({ length: 12 }, () => 1 / 12)
  const vieFixe = Array.from({ length: 12 }, () => 0)
  const vieIndexee = Array.from({ length: 12 }, () => 0)
  for (const d of base.depenses) {
    const cible = p.cibles[d.id] ?? d.cible
    const profil = rg.saisons && d.profil?.length === 12 ? d.profil : plat
    const indexee = rg.inflationAn1 && (!d.budget || Math.abs(cible - d.base) < 1)
    for (let m = 0; m < 12; m++) (indexee ? vieIndexee : vieFixe)[m] += cible * profil[m]
  }
  const etudes = rg.etudes ? (base.etudes ?? []) : []
  const D = base.dettes
  const anPlein = yrOf(1) // la première année entière simulée : la croissance part de là
  const tRen = D.chaletRenouvellementT
  // Règles revues : sans vraie fin de terme, ni renouvellement ni pénalité.
  const aTerme = (x: number | undefined) => x != null && x < 10_000
  const tRenTeu = rg.tauxVariables ? (aTerme(D.teuRenouvellementT) ? D.teuRenouvellementT! : Infinity) : p.renDuree * 12
  const vTeu = D.teuVariable ? ve : 0
  const vCh = D.chaletVariable ? ve : 0
  const vApres = p.renType === 'variable' ? ve : 0
  const s: Record<string, number> = {
    teu: D.teu,
    teuR: p.tauxTeu + vTeu,
    teuP: D.teu > 0 ? pmt(D.teu, p.tauxTeu + vTeu, Math.round(nper(D.teu, D.teuTaux, D.teuP))) : 0,
    appart: 0,
    marge: D.marge,
    fus: 0,
    fusP: 0,
    chalet: D.chalet,
    chR: D.chaletTaux + vCh,
    chP: D.chaletP,
    bncd: D.courtage,
    regH: base.avoirs.regH,
    regD: base.avoirs.regD,
    criH: 0,
    criD: 0,
    titres: base.avoirs.titres,
    libre: 0,
    duplex: base.avoirs.duplex,
    chaletV: p.chaletPrix,
    reeeV: rg.etudes ? (base.avoirs.reee ?? 0) : 0,
  }
  // Règles du FRV : la part immobilisée (CRI) suit ses propres bornes ; le reste (REER, rentes) n'en a pas.
  if (rg.frvQuebec) {
    s.criH = Math.min(s.regH, Math.max(0, base.avoirs.criH ?? 0))
    s.criD = Math.min(s.regD, Math.max(0, base.avoirs.criD ?? 0))
    s.regH -= s.criH
    s.regD -= s.criD
  }
  const plafondFrv = rg.frvPlafondMoins55 ?? 6.25
  const cal0 = calendrier(base)
  const naissH = base.h.naissance.split('-').map(Number)
  const tNaissH = cal0.tOf(naissH[0], naissH[1] || 7)
  const tNaissD = cal0.tOf(cal0.anNaissanceD ?? p.d65 - 65, cal0.moisNaissanceD ?? 7)
  /** L'âge à un mois t, et l'âge au 1er janvier de son année. */
  const ages = (tN: number, t: number) => {
    const age = (t - tN) / 12
    const janv = Math.floor((cal0.tOf(cal0.yrOf(t), 1) - tN) / 12)
    return { age, janv }
  }
  const courants = rg.etudes ? (base.avoirs.courants ?? 0) : 0
  // Dépenses une fois les deux retraités : `retDepActif` % d'aujourd'hui pendant les années actives, jusqu'à
  // `ageActifFin` ans de la personne 1, puis une baisse graduelle sur 10 ans jusqu'à `retDep` %.
  const facteurVie = (t: number) => {
    if (t < tRetBoth) return 1
    const fin = p.retDep / 100
    const actif = (p.retDepActif ?? p.retDep) / 100
    const a0 = p.ageActifFin ?? 70
    const age = (t - tNaissH) / 12
    if (age <= a0) return actif
    if (age >= a0 + 10) return fin
    return actif + ((fin - actif) * (age - a0)) / 10
  }
  // Le taux d'impôt qui majore un retrait fait pour combler un manque (le taux moyen fixe, ou le taux marginal).
  let rDeficit = p.impot / 100
  const tauxMarge = p.tauxMarge + ve
  const tauxFus = p.tauxTeu + vTeu
  for (const x of D.prets) s[x.id] = x.solde
  const nChalet0 = D.chalet > 0 ? Math.round(nper(D.chalet, D.chaletTaux, D.chaletP)) : 0
  if (p.fusion) {
    s.fus = s.marge
    s.marge = 0
    s.fusP = pmt(s.fus, tauxFus, p.fusAm * 12)
  }
  if (p.bncdVente) {
    s.titres -= s.bncd
    s.bncd = 0
  }
  const nTeu0 = D.teu > 0 ? Math.round(nper(D.teu, D.teuTaux, D.teuP)) : 0
  for (const id of p.pretsParMarge) {
    if (s[id] == null) continue
    s.marge += s[id]
    s[id] = 0
  }
  const tAchat = p.achatAn ? tOf(p.achatAn, 7) : Infinity
  let achat: { an: number; prix: number; emprunt: number } | null = null
  const events: { t: number; txt: string }[] = []
  if (p.fusion) events.push({ t: 0, txt: `Marge fusionnée dans l’hypothèque (${fmt(s.fus)} sur ${p.fusAm} ans, ${fmt(s.fusP)}/mois)` })
  const years: Annee[] = []
  let Y: Annee | null = null
  const fins: Record<string, number> = {}
  let atRet: { dettes: number; vn: number; marge: number; t: number } | null = null
  let atRetD: { dettes: number; vn: number; marge: number; t: number } | null = null
  /** Surplus (positif) ou déficit de chaque mois simulé. */
  const mois: { t: number; ecart: number }[] = []
  let margeMax = 0
  let libre: number | null = null
  let limite: number | null = null
  let interetsRetraite = 0
  let interetsTotal = 0
  let vente: { an: number; prix: number; frais: number; hyp: number; penal: number; impot: number; net: number } | null = null
  const ids = D.prets.map((x) => x.id)
  const totDette = () => s.teu + s.fus + s.marge + s.chalet + ids.reduce((x, id) => x + s[id], 0) + s.bncd
  const lesDettes = (): Dettes => ({ marge: s.marge, duplex: s.teu + s.fus, chalet: s.chalet, ...Object.fromEntries(ids.map((id) => [id, s[id]])), courtage: s.bncd })
  // Ordre de remboursement d'un surplus : le taux le plus élevé d'abord. Règle du 7 déc. : la marge passe devant les
  // hypothèques, sauf une hypothèque nettement plus chère (`margeAvantHypotheques` points de plus). La marge
  // remboursée reste disponible ; un remboursement anticipé d'hypothèque est limité et ne se reprend pas.
  const HYPOTHEQUES = ['chalet', 'fus', 'teu']
  const payDebts = (x: number) => {
    const cle = ([k, r]: [string, number]) => rangRemboursement(r, HYPOTHEQUES.includes(k), tauxMarge, rg.margeAvantHypotheques)
    const order: [string, number][] = (
      [
        ['bncd', D.courtageTaux],
        ['marge', tauxMarge],
        ['chalet', s.chR],
        ['fus', tauxFus],
        ['teu', s.teuR],
        ...(rg.pretsDansOrdre ? D.prets.map((x) => [x.id, x.taux]) : []),
      ] as [string, number][]
    ).sort((a, b) => cle(b) - cle(a) || b[1] - a[1])
    for (const [k] of order) {
      const y = Math.min(x, s[k])
      s[k] -= y
      x -= y
      if (x <= 0) break
    }
    return x
  }
  const init = {
    an: anDebut,
    totalDettes: totDette(),
    enreg: s.regH + s.regD + s.criH + s.criD,
    libres: s.libre + s.titres,
    immo: s.duplex + s.chaletV,
    reeeV: s.reeeV,
    courants,
    dettes: lesDettes(),
    valeurNette: 0,
  }
  init.valeurNette = init.enreg + init.libres + init.immo + init.reeeV + init.courants - init.totalDettes
  for (let t = 0; t <= T; t++) {
    const y = yrOf(t)
    const m = moOf(t)
    if (!Y || Y.an !== y)
      Y = {
        an: y, revTravail: 0, revLoc: 0, revAutres: 0, rentes: 0, retraits: 0, vie: 0, reee: 0, dette: 0, interets: 0, ecart: 0,
        pay: { teu: 0, fus: 0, marge: 0, chalet: 0, ...Object.fromEntries(ids.map((id) => [id, 0])) },
        inc: {}, src: { bn: 0, autreH: 0, rrqH: 0, psvH: 0, hec: 0, rrqD: 0, psvD: 0, frv: 0, claw: 0 }, chaletEco: 0, autresEco: 0, etudes: 0, reeeRetraits: 0, impot: 0, vieCible: 0, ev: [],
        ageH: 0, dettes: {}, totalDettes: 0, enreg: 0, libres: 0, immo: 0, reeeV: 0, courants: 0, valeurNette: 0, revenus: 0,
      }
    const A = Y
    const addI = (k: string, v: number) => {
      A.inc[k] = (A.inc[k] || 0) + v
      return v
    }
    const fy = Math.max(0, y - anPlein)
    const salF = Math.pow(1 + g, fy)
    const inF = Math.pow(1 + infl, fy)
    const hW = t < R.tH
    const dW = t < R.tD
    const chaletHeld = t < tSale
    // v3.1 : fin du terme de l'hypothèque, nouveau taux sur l'amortissement restant
    if (t === tRenTeu && s.teu > 0) {
      s.teuR = p.tauxApres + vApres
      s.teuP = pmt(s.teu, s.teuR, nTeu0 - t)
      A.ev.push('Fin du terme de l’hypothèque')
    }
    // v3.1 : grand achat, payé par les placements libres, puis la marge
    if (t === tAchat) {
      let need = p.achatMontant * Math.pow(1 + infl, t / 12)
      const prix = need
      for (const k of ['libre', 'titres']) {
        const y2 = Math.min(need, s[k])
        s[k] -= y2
        need -= y2
      }
      s.marge += need
      s.appart = prix
      achat = { an: y, prix, emprunt: need }
      A.ev.push('Achat')
    }
    // Renouvellement de l'hypothèque du chalet
    if (t === tRen && s.chalet > 0) {
      s.chR = p.tauxChalet + vApres
      s.chP = pmt(s.chalet, s.chR, nChalet0 - tRen)
      A.ev.push('Renouvellement de l’hypothèque du chalet')
    }
    // Vente du chalet
    if (t === tSale) {
      const prix = s.chaletV
      const net0 = prix * (1 - p.venteFrais / 100)
      const penal = t < tRen && (!rg.tauxVariables || aTerme(tRen)) ? (3 * s.chalet * s.chR) / 1200 : 0
      const impot = Math.max(0, net0 - p.chaletCout) * (rg.gainPart / 100) * (rg.gainTaux / 100)
      const net = net0 - s.chalet - penal - impot
      vente = { an: y, prix, frais: prix - net0, hyp: s.chalet, penal, impot, net }
      s.chalet = 0
      s.chP = 0
      s.chaletV = 0
      if (net < 0) s.marge -= net
      else if (p.venteDest === 'dettes') s.libre += payDebts(net)
      else s.libre += net
      A.ev.push('Vente du chalet')
    }
    // Revenus
    let inc = 0
    if (hW) {
      const v = addI('bn', (rev.bn / 12) * salF) + addI('mcgill', (rev.mcgill / 12) * salF) + addI('boni', m === base.moisBoni && t > 0 ? ((rev.boni * p.boni) / 100) * salF : 0)
      inc += v
      A.revTravail += v
    }
    if (dW) {
      const v = addI('hec', (rev.hec / 12) * salF)
      inc += v
      A.revTravail += v
    }
    if (base.rsu[t] && hW) {
      inc += addI('rsu', base.rsu[t])
      A.revTravail += base.rsu[t]
    }
    const loc = addI('chalet', chaletHeld ? (rev.chalet / 12) * inF : 0) + addI('loyer', (rev.loyer / 12) * Math.pow(1 + (p.loyerH ?? p.infl) / 100, fy))
    inc += loc
    A.revLoc += loc
    const aut = addI('alloc', t <= base.allocFinT ? rev.alloc / 12 : 0) + addI('impot', hW || dW ? rev.impot / 12 : 0) + addI('autres', rev.autres / 12)
    inc += aut
    A.revAutres += aut
    // Rentes (brutes, puis impôt moyen)
    let pens = 0
    const addS = (k: keyof Annee['src'], v: number) => {
      A.src[k] += v / 12
      pens += v
      vS[k] += v
    }
    const vS = { bn: 0, autreH: 0, rrqH: 0, psvH: 0, hec: 0, rrqD: 0, psvD: 0 } as Record<string, number>
    // PSV versée ce mois (après report, indexée, +10 % à 75 ans selon les règles revues).
    const psvHt = t >= R.tPsvH ? R.psvH * Math.pow(1 + infl, (t - R.tPsvH) / 12) * (t >= R.tH75 ? 1 + rg.psvHausse75 / 100 : 1) : 0
    const psvDt = t >= R.tPsvD ? R.psvD * Math.pow(1 + infl, (t - R.tPsvD) / 12) * (t >= R.tD75 ? 1 + rg.psvHausse75 / 100 : 1) : 0
    if (t >= R.tH) addS('bn', R.bn * Math.pow(1 + rg.indexRegimeH / 100, (t - R.tH) / 12))
    // Autre rente de la personne 1 (ancien employeur, ex. RRUM) : dès 65 ans, indexée comme le RRUM une fois versée.
    if ((p.autreH ?? 0) > 0 && t >= cal0.tH65) addS('autreH', p.autreH! * Math.pow(1 + rg.indexRegimeD / 100, (t - cal0.tH65) / 12))
    if (t >= R.tHrrq) addS('rrqH', R.rrqH * Math.pow(1 + infl, (t - R.tHrrq) / 12))
    if (t >= R.tPsvH) addS('psvH', psvHt)
    if (t >= R.tD) addS('hec', (t < R.tD65 ? R.hecPre : R.hecPost) * Math.pow(1 + rg.indexRegimeD / 100, (t - R.tD) / 12))
    if (t >= R.tDrrq) addS('rrqD', R.rrqD * Math.pow(1 + infl, (t - R.tDrrq) / 12))
    if (t >= R.tPsvD) addS('psvD', psvDt)
    // Retraits des REER et CRI : `p.frv` % par an du solde. Règles du FRV : le CRI est ramené entre le minimum du FERR
    // et, avant 55 ans, le plafond ; le REER verse au moins le minimum du FERR dès 72 ans.
    // Le pont (`p.pont`, dollars d'aujourd'hui par an, pour le couple) : de la retraite de la personne 1 au début de sa
    // RRQ, au moins ce montant est retiré, partagé selon les soldes de chacun déjà retraité ; REER d'abord, puis CRI
    // (dans son plafond avant 55 ans). Il comble les années sans rentes publiques : une courbe haute, puis qui descend.
    const pontAn = (p.pont ?? 0) > 0 && t >= R.tH && t < R.tHrrq ? (p.pont as number) * Math.pow(1 + infl, t / 12) : 0
    const soldes = { H: t >= R.tH ? s.regH + s.criH : 0, D: t >= R.tD ? s.regD + s.criD : 0 }
    const retirer = (reg: 'regH' | 'regD', cri: 'criH' | 'criD', tN: number, part: number) => {
      if (!rg.frvQuebec) {
        const w = Math.min(s[reg] * 12, Math.max((s[reg] * p.frv) / 100, part))
        s[reg] -= w / 12
        return w
      }
      const a = ages(tN, t)
      let wR = (s[reg] * tauxReer(p.frv, a.janv)) / 100
      let wC = (s[cri] * tauxFrv(p.frv, a.age, a.janv, plafondFrv)) / 100
      let manque = part - wR - wC
      if (manque > 0) {
        const r = Math.min(manque, s[reg] * 12 - wR)
        wR += r
        manque -= r
        const plafondC = a.age >= FRV_AGE_LIBRE ? s[cri] * 12 : (s[cri] * plafondFrv) / 100
        wC += Math.max(0, Math.min(manque, plafondC - wC))
      }
      s[reg] -= wR / 12
      s[cri] -= wC / 12
      return wR + wC
    }
    const tot = soldes.H + soldes.D
    const wH = t >= R.tH ? retirer('regH', 'criH', tNaissH, tot > 0 ? (pontAn * soldes.H) / tot : 0) : 0
    const wD = t >= R.tD ? retirer('regD', 'criD', tNaissD, tot > 0 ? (pontAn * soldes.D) / tot : 0) : 0
    const wg = wH + wD
    A.src.frv += wg / 12
    // Récupération de la PSV : 15 % du revenu au-delà du seuil (Paramètres annuels ; 93 454 $ en 2025 par défaut,
    // indexé), revenu partagé moitié-moitié
    let claw = 0
    if (t >= R.tPsvH || t >= R.tPsvD) {
      const ps = base.psvSeuil ?? { montant: 93454, an: 2025 }
      const seuil = ps.montant * Math.pow(1 + infl, (t + 1) / 12 + (anDebut - ps.an))
      const parPers = (pens + wg) / 2
      claw = Math.min(psvHt + psvDt, 2 * 0.15 * Math.max(0, parPers - seuil))
    }
    A.src.claw += claw / 12
    // Impôt sur les rentes et les retraits : un taux moyen fixe, ou par tranches (estimation 2026, indexée) par
    // personne. Fractionnement : les rentes de régime une fois les deux retraités, les retraits de FERR et FRV dès
    // 65 ans de leur titulaire ; RRQ et PSV restent à chacun. Le salaire d'une personne encore au travail n'y est pas.
    const brut = pens - claw + wg
    let rImpot = tax
    if (p.impotMode === 'tranches' && brut > 0) {
      const d = Math.pow(1 + infl, t / 12)
      const deux = t >= tRetBoth
      const db = (v: number, autre: number) => (deux ? (v + autre) / 2 : v)
      const aH = ages(tNaissH, t).age >= 65
      const aD = ages(tNaissD, t).age >= 65
      const iH = vS.rrqH + vS.psvH + db(vS.bn + vS.autreH, vS.hec) + (aH ? wH / 2 : wH) + (aD ? wD / 2 : 0) - claw / 2
      const iD = vS.rrqD + vS.psvD + db(vS.hec, vS.bn + vS.autreH) + (aD ? wD / 2 : wD) + (aH ? wH / 2 : 0) - claw / 2
      const impotAn = (impotAnnuel(iH / d) + impotAnnuel(iD / d)) * d
      rImpot = Math.min(0.6, impotAn / brut)
      rDeficit = tauxMarginal(Math.max(iH, iD) / d) / 100
    } else rDeficit = tax
    A.impot += (brut / 12) * rImpot
    pens = ((pens - claw) / 12) * (1 - rImpot)
    inc += pens
    A.rentes += pens
    const wdn = (wg / 12) * (1 - rImpot)
    inc += wdn
    A.retraits += wdn
    if (t === R.tH) A.ev.push(`Retraite de ${base.h.nom}`)
    if (t === R.tD) A.ev.push(`Retraite de ${base.d.nom}`)
    // Dépenses de vie
    const inflMes = Math.pow(1 + infl, (t + 6) / 12)
    const vieMois = vieFixe[m - 1] * inF + vieIndexee[m - 1] * (rg.inflationAn1 ? inflMes : inF)
    A.vieCible += vieFixe[m - 1] + vieIndexee[m - 1]
    let vie = vieMois * facteurVie(t)
    if (!chaletHeld) {
      vie -= (p.chaletFrais / 12) * inF
      A.chaletEco += (p.chaletFrais / 12) * inF
    }
    vie -= p.autresEco * inF
    A.autresEco += p.autresEco * inF
    // Études (règles revues) : le coût de chaque enfant pendant ses études ; celui d'un enfant déjà aux études pendant
    // les 12 mois mesurés est déjà dans les dépenses, il en sort à la fin de ses études. Le REEE paie tant qu'il peut
    // seulement si `p.reeeEtudes` ; sinon le budget paie et le REEE reste de côté.
    let coutEtudes = 0
    let etu = 0
    for (const e of etudes) {
      const enCours = t >= tOf(e.debut, 9) && t < tOf(e.debut + e.annees, 9)
      if (enCours) coutEtudes += (e.coutAn / 12) * inflMes
      etu += ((enCours ? e.coutAn : 0) - e.mesureAn) / 12 * inflMes
    }
    vie = Math.max(0, vie + etu)
    A.etudes += etu
    const reee = (!p.reeeStop || y <= anDebut) && y <= base.reeeFinAn ? base.reee / 12 : 0
    A.vie += vie
    A.reee += reee
    if (rg.etudes) {
      s.reeeV += reee * (1 + (base.sceeTaux ?? 0) / 100)
      const retrait = p.reeeEtudes ? Math.min(s.reeeV, coutEtudes) : 0
      s.reeeV -= retrait
      inc += retrait
      A.reeeRetraits += retrait
      A.revAutres += retrait
    }
    // Service de la dette
    let out = 0
    let intM = 0
    const amort = (k: string, rate: number, P: number) => {
      if (s[k] <= 0) return 0
      const i = (s[k] * rate) / 1200
      const pay = Math.min(P, s[k] + i)
      s[k] += i - pay
      intM += i
      A.pay[k] += pay
      return pay
    }
    out += amort('teu', s.teuR, s.teuP)
    out += amort('fus', tauxFus, s.fusP)
    out += amort('chalet', s.chR, s.chP)
    for (const x of D.prets) out += amort(x.id, x.taux, x.paiement)
    const iMarge = (s.marge * tauxMarge) / 1200
    out += iMarge
    intM += iMarge
    A.pay.marge += iMarge
    if (s.bncd > 0) {
      const i = (s.bncd * D.courtageTaux) / 100 / 12
      s.bncd += i
      intM += i
    }
    A.dette += out
    A.interets += intM
    interetsTotal += intM
    if (t < R.tH) interetsRetraite += intM
    // Surplus ou déficit
    const cash = inc - vie - reee - out
    A.ecart += cash
    mois.push({ t, ecart: cash })
    if (cash < 0) {
      let need = -cash
      const retired = t >= R.tH || t >= R.tD
      for (const k of ['libre', 'titres']) {
        const y2 = Math.min(need, s[k])
        s[k] -= y2
        need -= y2
      }
      // Les CRI ne comblent un manque que sans maximum, dès 55 ans (règles du FRV).
      const criLibre = (tN: number) => ages(tN, t).age >= FRV_AGE_LIBRE
      const puiser = ['regH', 'regD', ...(t >= R.tH && criLibre(tNaissH) ? ['criH'] : []), ...(t >= R.tD && criLibre(tNaissD) ? ['criD'] : [])]
      if (retired && need > 0)
        for (const k of puiser) {
          const gross = Math.min(need / (1 - rDeficit), s[k])
          s[k] -= gross
          need -= gross * (1 - rDeficit)
          A.impot += gross * rDeficit
        }
      if (need > 0) s.marge += need
    } else if (p.surplus === 'dettes') s.libre += payDebts(cash)
    else s.libre += cash
    // Cotisation retenue sur la paie : la paie nette mesurée l'exclut déjà, elle n'entre que dans le REER.
    if ((p.cotRegH ?? 0) > 0 && t < R.tH) s.regH += ((p.cotRegH as number) * Math.pow(1 + infl, t / 12)) / 12
    // Croissance des avoirs
    s.regH *= 1 + mr
    s.regD *= 1 + mr
    s.criH *= 1 + mr
    s.criD *= 1 + mr
    s.libre *= 1 + mr
    s.titres *= 1 + mr
    s.reeeV *= 1 + mr
    s.duplex *= 1 + mi
    if (s.chaletV) s.chaletV *= 1 + mi
    if (s.appart) s.appart *= 1 + mi
    if (libre === null && totDette() < 1) libre = t
    for (const [k, v] of Object.entries(lesDettes())) if (fins[k] === undefined && v < 1) fins[k] = t
    const vnIci = () => s.regH + s.regD + s.criH + s.criD + s.libre + s.titres + s.duplex + s.chaletV + s.appart + s.reeeV + courants - totDette()
    if (t === R.tH) atRet = { dettes: totDette(), vn: vnIci(), marge: s.marge, t }
    if (t === R.tD) atRetD = { dettes: totDette(), vn: vnIci(), marge: s.marge, t }
    margeMax = Math.max(margeMax, s.marge / Math.pow(1 + infl, t / 12))
    if (limite === null && s.marge + s.teu + s.fus > 0.8 * s.duplex) limite = t
    if (m === 12) {
      A.ageH = y - anNaissanceH
      A.dettes = lesDettes()
      A.totalDettes = totDette()
      A.enreg = s.regH + s.regD + s.criH + s.criD
      A.libres = s.libre + s.titres
      A.immo = s.duplex + s.chaletV + s.appart
      A.reeeV = s.reeeV
      A.courants = courants
      A.valeurNette = A.enreg + A.libres + A.immo + A.reeeV + A.courants - A.totalDettes
      A.revenus = A.revTravail + A.revLoc + A.revAutres + A.rentes + A.retraits
      years.push(A)
    }
  }
  const at = (t: number) => years.find((x) => x.an === yrOf(t))
  return { p, R, fins, atRet, atRetD, years, mois, margeMax, init, libre, limite, interetsRetraite, interetsTotal, vente, events, tRetBoth, vie0, at, achat, cal: calendrier(base) }
}

/** Les chiffres clés d'une simulation, comme le tableau « côte à côte » de l'original. */
export function chiffresCles(S: Resultat) {
  const { p, cal } = S
  const defl = (t: number) => Math.pow(1 + p.infl / 100, t / 12)
  const anPlein = cal.yrOf(1)
  const y1 = S.years.find((y) => y.an === anPlein) ?? S.years[0]
  const tR = S.atRet?.t ?? S.R.tH
  const yr = cal.yrOf(S.tRetBoth) + 1
  const Y = S.years.find((y) => y.an === yr) ?? S.years[S.years.length - 1]
  const tY = cal.tOf(yr, 7)
  const rev = (Y.rentes + Y.retraits + Y.revLoc + Y.revAutres) / 12 / defl(tY)
  const dep = (Y.vie + Y.dette) / 12 / defl(tY)
  const depVie = Y.vie / 12 / defl(tY)
  let cash: number | null = null
  for (const y of S.years)
    if (y.libres / defl(cal.tOf(y.an, 12)) >= p.achatMontant) {
      cash = y.an
      break
    }
  return {
    anPlein,
    budgetAn1: y1.ecart / 12,
    detteRetraite: S.atRet?.dettes ?? 0,
    detteRetraiteAuj: (S.atRet?.dettes ?? 0) / defl(tR),
    tRetraite: tR,
    /** La même chose à la retraite de la personne 2. */
    detteRetraiteD: S.atRetD?.dettes ?? 0,
    tRetraiteD: S.atRetD?.t ?? S.R.tD,
    libre: S.libre,
    vnRetraite: (S.atRet?.vn ?? 0) / defl(tR),
    revRetraite: rev,
    depRetraite: dep,
    depVieRetraite: depVie,
    anRetraite: yr,
    interetsRetraite: S.interetsRetraite,
    cash,
  }
}

/** Les leviers que le moteur lit : « vivre sans le boni » devient des économies égales au boni, versées aux dettes. */
export function pourMoteur(base: Base, p: Params & { sansBoni?: boolean }): Params {
  const { sansBoni, ...reste } = p
  return sansBoni ? { ...reste, autresEco: reste.autresEco + (base.revenus.boni * reste.boni) / 100 / 12 } : reste
}

/** Simule des leviers et rend la simulation et ses chiffres clés. */
export function lancer(base: Base, p: Params & { sansBoni?: boolean }) {
  const S = simuler(base, pourMoteur(base, p))
  return { S, k: chiffresCles(S) }
}
