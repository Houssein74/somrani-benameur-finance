// Moteur du simulateur : celui du 29 nov. 2026 (ajouts v3.1 compris), porté en TypeScript ligne pour ligne.
// Aucun chiffre de la famille ici : tout ce que l'original avait d'écrit en dur (revenus, dettes, dates, rentes,
// taux des prêts) vient de la « Base », construite à partir de vos relevés et de vos hypothèses saisies dans l'app.
// Seules restent des règles publiques : RRQ (−7,2 %/an avant 65 ans, +8,4 %/an après), récupération de la PSV
// (15 % au-delà du seuil de 2025), taux marginal maximal du Québec pour le gain en capital.
// Équivalence vérifiée contre l'original (tests : moteur.test.ts).

export const VERSION_MOTEUR = '2026-11-29+v3.1'

export type Courbe = [number, number][]
export type Pret = { id: string; nom: string; solde: number; paiement: number; taux: number }

export type Base = {
  /** Premier mois simulé (t = 0), AAAA-MM : le mois qui suit les derniers relevés. */
  debut: string
  /** Dernière année simulée (jusqu'en décembre). */
  anFin: number
  h: { nom: string; naissance: string; serviceA65: number }
  d: { nom: string }
  revenus: { bn: number; boni: number; mcgill: number; hec: number; chalet: number; loyer: number; alloc: number; impot: number; autres: number }
  /** Mois du boni (1 = janvier) ; dernier mois (t) des allocations familiales. */
  moisBoni: number
  allocFinT: number
  depenses: { id: string; label: string; base: number; cible: number; note?: string }[]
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
  }
  avoirs: { regH: number; regD: number; titres: number; duplex: number }
  /** Rente de la personne 2 selon l'année de départ : avant 65 ans et après 65 ans (dollars de la courbe). */
  hec: { pre: Courbe; post: Courbe }
  /** Seuil de récupération de la PSV d'une année (Réglages › Paramètres annuels) ; sinon celui de 2025 du moteur d'origine. */
  psvSeuil?: { montant: number; an: number }
}

export type Params = {
  cibles: Record<string, number>
  reeeStop: boolean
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
  hecOv: number
  rrqH: number
  psvH: number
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
  return { yrOf, moOf, tOf, anDebut: a0, anNaissanceH: an, tH65: tOf(an + 65, mois), T: tOf(base.anFin, 12) }
}

export function rentes(base: Base, p: Params) {
  const { tOf, tH65 } = calendrier(base)
  const g = p.croiss / 100
  const infl = p.infl / 100
  const tH = tH65 - 12 * (65 - p.hAge)
  const service = base.h.serviceA65 - (65 - p.hAge)
  const salFH = Math.pow(1 + g, Math.max(0, tH / 12 - 2.5))
  const bn = (p.bn65 / base.h.serviceA65) * service * salFH * Math.max(0, 1 - (p.hRed / 100) * (65 - p.hAge))
  const adj = (a: number) => (a < 65 ? 1 - 0.072 * (65 - a) : 1 + 0.084 * (a - 65))
  const tHrrq = tH65 + 12 * (p.hRrqAge - 65)
  const toNom = (v: number, t: number) => v * Math.pow(1 + infl, t / 12)
  const rrqH = toNom(p.rrqH, tH65) * (1 - 0.02 * (65 - p.hAge)) * adj(p.hRrqAge) * Math.pow(1 + infl, (tHrrq - tH65) / 12)
  const psvH = toNom(p.psvH, tH65)
  const tD = tOf(p.dDep, 7)
  const tD65 = tOf(p.d65, 7)
  const salFD = Math.pow(1 + g, Math.max(0, tD / 12 - 2.5))
  const hecRelPost = lerp3(p.dDep, base.hec.post)
  const hecRelPre = lerp3(p.dDep, base.hec.pre)
  const hecK = p.hecOv > 0 && hecRelPost > 0 ? p.hecOv / hecRelPost : 1
  const hecPre = hecRelPre * hecK * salFD
  const hecPost = hecRelPost * hecK * salFD
  const tDrrq = tD65 + 12 * (p.dRrqAge - 65)
  const rrqD = toNom(p.dRrq, tD65) * (1 - 0.02 * Math.max(0, p.d65 - p.dDep)) * adj(p.dRrqAge) * Math.pow(1 + infl, (tDrrq - tD65) / 12)
  return { tH, service, bn, tHrrq, rrqH, psvH, tPsvH: tH65, tD, tD65, hecPre, hecPost, hecRelPost, tDrrq, rrqD, psvD: toNom(p.dPsv, tD65) }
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
  src: { bn: number; rrqH: number; psvH: number; hec: number; rrqD: number; psvD: number; frv: number; claw: number }
  chaletEco: number
  autresEco: number
  ev: string[]
  ageH: number
  dettes: Dettes
  totalDettes: number
  enreg: number
  libres: number
  immo: number
  valeurNette: number
  revenus: number
}
export type Resultat = ReturnType<typeof simuler>

const fmt = (v: number) => `${Math.round(v).toLocaleString('fr-CA').replace(/ | /g, ' ')} $`

export function simuler(base: Base, p: Params) {
  const { yrOf, moOf, tOf, anDebut, anNaissanceH, T } = calendrier(base)
  const g = p.croiss / 100
  const infl = p.infl / 100
  const mr = Math.pow(1 + p.rend / 100, 1 / 12) - 1
  const mi = Math.pow(1 + p.immo / 100, 1 / 12) - 1
  const tax = p.impot / 100
  const R = rentes(base, p)
  const tRetBoth = Math.max(R.tH, R.tD)
  const tSale = p.chaletVendu ? tOf(p.venteAn, 7) : Infinity
  const rev = { ...base.revenus, chalet: p.chaletRev }
  const vie0 = base.depenses.reduce((x, d) => x + (p.cibles[d.id] ?? d.cible), 0)
  const D = base.dettes
  const anPlein = yrOf(1) // la première année entière simulée : la croissance part de là
  const tRen = D.chaletRenouvellementT
  const s: Record<string, number> = {
    teu: D.teu,
    teuR: p.tauxTeu,
    teuP: D.teu > 0 ? pmt(D.teu, p.tauxTeu, Math.round(nper(D.teu, D.teuTaux, D.teuP))) : 0,
    appart: 0,
    marge: D.marge,
    fus: 0,
    fusP: 0,
    chalet: D.chalet,
    chR: D.chaletTaux,
    chP: D.chaletP,
    bncd: D.courtage,
    regH: base.avoirs.regH,
    regD: base.avoirs.regD,
    titres: base.avoirs.titres,
    libre: 0,
    duplex: base.avoirs.duplex,
    chaletV: p.chaletPrix,
  }
  for (const x of D.prets) s[x.id] = x.solde
  const nChalet0 = D.chalet > 0 ? Math.round(nper(D.chalet, D.chaletTaux, D.chaletP)) : 0
  if (p.fusion) {
    s.fus = s.marge
    s.marge = 0
    s.fusP = pmt(s.fus, p.tauxTeu, p.fusAm * 12)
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
  let libre: number | null = null
  let limite: number | null = null
  let interetsRetraite = 0
  let interetsTotal = 0
  let vente: { an: number; prix: number; frais: number; hyp: number; penal: number; impot: number; net: number } | null = null
  const ids = D.prets.map((x) => x.id)
  const totDette = () => s.teu + s.fus + s.marge + s.chalet + ids.reduce((x, id) => x + s[id], 0) + s.bncd
  const lesDettes = (): Dettes => ({ marge: s.marge, duplex: s.teu + s.fus, chalet: s.chalet, ...Object.fromEntries(ids.map((id) => [id, s[id]])), courtage: s.bncd })
  const payDebts = (x: number) => {
    const order: [string, number][] = (
      [
        ['bncd', D.courtageTaux],
        ['marge', p.tauxMarge],
        ['chalet', s.chR],
        ['fus', p.tauxTeu],
        ['teu', s.teuR],
      ] as [string, number][]
    ).sort((a, b) => b[1] - a[1])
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
    enreg: s.regH + s.regD,
    libres: s.libre + s.titres,
    immo: s.duplex + s.chaletV,
    dettes: lesDettes(),
    valeurNette: 0,
  }
  init.valeurNette = init.enreg + init.libres + init.immo - init.totalDettes
  for (let t = 0; t <= T; t++) {
    const y = yrOf(t)
    const m = moOf(t)
    if (!Y || Y.an !== y)
      Y = {
        an: y, revTravail: 0, revLoc: 0, revAutres: 0, rentes: 0, retraits: 0, vie: 0, reee: 0, dette: 0, interets: 0, ecart: 0,
        pay: { teu: 0, fus: 0, marge: 0, chalet: 0, ...Object.fromEntries(ids.map((id) => [id, 0])) },
        inc: {}, src: { bn: 0, rrqH: 0, psvH: 0, hec: 0, rrqD: 0, psvD: 0, frv: 0, claw: 0 }, chaletEco: 0, autresEco: 0, ev: [],
        ageH: 0, dettes: {}, totalDettes: 0, enreg: 0, libres: 0, immo: 0, valeurNette: 0, revenus: 0,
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
    if (t === p.renDuree * 12 && s.teu > 0) {
      s.teuR = p.tauxApres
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
      s.chR = p.tauxChalet
      s.chP = pmt(s.chalet, s.chR, nChalet0 - tRen)
      A.ev.push('Renouvellement de l’hypothèque du chalet')
    }
    // Vente du chalet
    if (t === tSale) {
      const prix = s.chaletV
      const net0 = prix * (1 - p.venteFrais / 100)
      const penal = t < tRen ? (3 * s.chalet * s.chR) / 1200 : 0
      const impot = Math.max(0, net0 - p.chaletCout) * 0.5 * 0.5331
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
    }
    if (t >= R.tH) addS('bn', R.bn * Math.pow(1.01, (t - R.tH) / 12))
    if (t >= R.tHrrq) addS('rrqH', R.rrqH * Math.pow(1 + infl, (t - R.tHrrq) / 12))
    if (t >= R.tPsvH) addS('psvH', R.psvH * Math.pow(1 + infl, (t - R.tPsvH) / 12))
    if (t >= R.tD) addS('hec', (t < R.tD65 ? R.hecPre : R.hecPost) * Math.pow(1.01, (t - R.tD) / 12))
    if (t >= R.tDrrq) addS('rrqD', R.rrqD * Math.pow(1 + infl, (t - R.tDrrq) / 12))
    if (t >= R.tD65) addS('psvD', R.psvD * Math.pow(1 + infl, (t - R.tD65) / 12))
    let wg = 0
    if (t >= R.tH) {
      const w = (s.regH * p.frv) / 100
      s.regH -= w / 12
      wg += w
    }
    if (t >= R.tD) {
      const w = (s.regD * p.frv) / 100
      s.regD -= w / 12
      wg += w
    }
    A.src.frv += wg / 12
    // Récupération de la PSV : 15 % du revenu au-delà du seuil (Paramètres annuels ; 93 454 $ en 2025 par défaut,
    // indexé), revenu partagé moitié-moitié
    let claw = 0
    if (t >= R.tPsvH || t >= R.tD65) {
      const ps = base.psvSeuil ?? { montant: 93454, an: 2025 }
      const seuil = ps.montant * Math.pow(1 + infl, (t + 1) / 12 + (anDebut - ps.an))
      const parPers = (pens + wg) / 2
      const psv = (t >= R.tPsvH ? R.psvH * Math.pow(1 + infl, (t - R.tPsvH) / 12) : 0) + (t >= R.tD65 ? R.psvD * Math.pow(1 + infl, (t - R.tD65) / 12) : 0)
      claw = Math.min(psv, 2 * 0.15 * Math.max(0, parPers - seuil))
    }
    A.src.claw += claw / 12
    pens = ((pens - claw) / 12) * (1 - tax)
    inc += pens
    A.rentes += pens
    const wdn = (wg / 12) * (1 - tax)
    inc += wdn
    A.retraits += wdn
    if (t === R.tH) A.ev.push(`Retraite de ${base.h.nom}`)
    if (t === R.tD) A.ev.push(`Retraite de ${base.d.nom}`)
    // Dépenses de vie
    let vie = (vie0 / 12) * inF * (t >= tRetBoth ? p.retDep / 100 : 1)
    if (!chaletHeld) {
      vie -= (p.chaletFrais / 12) * inF
      A.chaletEco += (p.chaletFrais / 12) * inF
    }
    vie -= p.autresEco * inF
    A.autresEco += p.autresEco * inF
    vie = Math.max(0, vie)
    const reee = (!p.reeeStop || y <= anDebut) && y <= base.reeeFinAn ? base.reee / 12 : 0
    A.vie += vie
    A.reee += reee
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
    out += amort('fus', p.tauxTeu, s.fusP)
    out += amort('chalet', s.chR, s.chP)
    for (const x of D.prets) out += amort(x.id, x.taux, x.paiement)
    const iMarge = (s.marge * p.tauxMarge) / 1200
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
    if (cash < 0) {
      let need = -cash
      const retired = t >= R.tH || t >= R.tD
      for (const k of ['libre', 'titres']) {
        const y2 = Math.min(need, s[k])
        s[k] -= y2
        need -= y2
      }
      if (retired && need > 0)
        for (const k of ['regH', 'regD']) {
          const gross = Math.min(need / (1 - tax), s[k])
          s[k] -= gross
          need -= gross * (1 - tax)
        }
      if (need > 0) s.marge += need
    } else if (p.surplus === 'dettes') s.libre += payDebts(cash)
    else s.libre += cash
    // Croissance des avoirs
    s.regH *= 1 + mr
    s.regD *= 1 + mr
    s.libre *= 1 + mr
    s.titres *= 1 + mr
    s.duplex *= 1 + mi
    if (s.chaletV) s.chaletV *= 1 + mi
    if (s.appart) s.appart *= 1 + mi
    if (libre === null && totDette() < 1) libre = t
    for (const [k, v] of Object.entries(lesDettes())) if (fins[k] === undefined && v < 1) fins[k] = t
    if (t === R.tH) atRet = { dettes: totDette(), vn: s.regH + s.regD + s.libre + s.titres + s.duplex + s.chaletV + s.appart - totDette(), marge: s.marge, t }
    if (limite === null && s.marge + s.teu + s.fus > 0.8 * s.duplex) limite = t
    if (m === 12) {
      A.ageH = y - anNaissanceH
      A.dettes = lesDettes()
      A.totalDettes = totDette()
      A.enreg = s.regH + s.regD
      A.libres = s.libre + s.titres
      A.immo = s.duplex + s.chaletV + s.appart
      A.valeurNette = A.enreg + A.libres + A.immo - A.totalDettes
      A.revenus = A.revTravail + A.revLoc + A.revAutres + A.rentes + A.retraits
      years.push(A)
    }
  }
  const at = (t: number) => years.find((x) => x.an === yrOf(t))
  return { p, R, fins, atRet, years, init, libre, limite, interetsRetraite, interetsTotal, vente, events, tRetBoth, vie0, at, achat, cal: calendrier(base) }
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
