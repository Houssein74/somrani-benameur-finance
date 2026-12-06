// La réponse du jour de chaque écran d'Analyses et de Patrimoine (option A de la navigation) :
// une phrase-conclusion pour le titre de l'écran, et une réponse courte pour sa ligne dans le sommaire.
// Les deux viennent du même calcul que l'écran, pour que le sommaire et l'écran disent toujours la même chose.
import type { BD } from '@/lib/db'
import { budgets, compteDeResultat, dettes, historiqueValeurNette, reconciliation, revenus } from '@/lib/analyses'
import { ensemble, enNMois, phraseFlux } from '@/lib/ensemble'
import { tresorerie } from '@/lib/tresorerie'
import { ecranPlacements } from '@/lib/documents/placements'
import { construireBase } from '@/lib/simulateur/base'
import { lancer } from '@/lib/simulateur/moteur'
import { preReglages } from '@/lib/simulateur/scenarios'
import { dateCourte, montant } from '@/lib/format'
import { conseils } from '@/lib/simulateur/lecture'
import type { Leviers } from '@/lib/simulateur/scenarios'

export type Reponse = {
  /** Le titre de l'écran : la conclusion, pas la question. */
  titre: string
  /** La réponse courte, sous la question dans le sommaire. */
  courte: string
  /** Étiquette fixe quand le chiffre est une projection ou une estimation. */
  etiquette?: 'provisoire' | 'estime'
  /** La réponse demande attention (budget dépassé, écart, déficit). */
  attention?: boolean
}

const NB = ' '
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
const moisLong = (m: string) => MOIS[Number(m.slice(5, 7)) - 1]
const k$ = (cents: number) => `${Math.round(cents / 100_000)}${NB}k$`
const pct = (x: number) => `${Math.round(x * 100)}${NB}%`
const virgule = (n: number) => String(n).replace('.', ',')
const majuscule = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Un calcul qui échoue ne casse jamais le sommaire : la ligne garde sa question seule. */
function sur(f: () => Reponse | null): Reponse | null {
  try {
    return f()
  } catch {
    return null
  }
}

export function reponseFlux(t: BD): Reponse | null {
  return sur(() => {
    const e = ensemble(t)
    if (!e) return null
    const f = e.total.flux
    // Un mois sans relevé n'est jamais « sous zéro ».
    const sousZero = e.parMois.filter((m) => m.etat !== 'vide' && m.flux < 0).length
    const titre = phraseFlux(f, e.mesure, montant)
    return { titre, courte: `${montant(f, { signe: true })} ${enNMois(e.mesure)}${sousZero ? ` · ${sousZero} mois sous zéro` : ''}`, attention: f < 0 }
  })
}

export function reponseReconciliation(t: BD): Reponse | null {
  return sur(() => {
    const r = reconciliation(t)
    if (!r) return null
    const v = r.verification
    if (v.tient == null) return { titre: 'Il manque des soldes pour tout vérifier', courte: 'Soldes manquants', attention: true }
    const pire = Math.max(Math.abs(v.flux.ecart ?? 0), Math.abs(v.vn.ecart))
    if (v.tient) return { titre: `Vos relevés confirment les chiffres, à ${montant(pire)} près`, courte: `Confirmés · à ${montant(pire)} près` }
    return { titre: `Un écart de ${montant(pire)} reste à expliquer`, courte: `Écart de ${montant(pire)} à expliquer`, attention: true }
  })
}

/** Une ligne de budget dépassée : au mois, le dernier mois clos ; à l'an, la dépense depuis le début de l'enveloppe. */
const budgetDepasse = (l: { periode: 'mois' | 'an'; depense: number; montant: number; depasse?: boolean }) => (l.periode === 'an' ? !!l.depasse : l.depense > l.montant)
const budgetRatio = (l: { periode: 'mois' | 'an'; depense: number; montant: number; enveloppePeriode?: number }) => l.depense / Math.max(1, l.periode === 'an' ? l.enveloppePeriode ?? l.montant : l.montant)

export function reponseBudget(t: BD): Reponse | null {
  return sur(() => {
    const b = budgets(t)
    if (!b) return null
    if (!b.lignes.length) return { titre: 'Aucun budget fixé pour l’instant', courte: 'Aucun budget fixé' }
    const depasses = b.lignes.filter(budgetDepasse).sort((x, y) => budgetRatio(y) - budgetRatio(x))
    const mois = moisLong(b.periode.fin)
    if (!depasses.length) return { titre: `${majuscule(mois)} : tous vos budgets sont tenus`, courte: `Tous tenus en ${mois}` }
    const pire = depasses[0]
    const quand = pire.periode === 'mois' ? `en ${mois}` : `depuis le ${dateCourte(pire.debutPeriode!)}`
    const enveloppe = pire.periode === 'an' ? pire.enveloppePeriode ?? pire.montant : pire.montant
    const titre =
      depasses.length === 1
        ? `${pire.nom} dépasse son budget de ${montant(pire.depense - enveloppe)} ${quand}`
        : `${depasses.length} budgets dépassés ; ${pire.nom.toLowerCase()} le plus (${pct(budgetRatio(pire))})`
    return { titre, courte: `${pire.nom} : ${pct(budgetRatio(pire))} ${quand}`, attention: true }
  })
}

/** Le simulateur avec vos mesures, la base des réponses de Plan, Simulateur et Retraite. */
function simulation(t: BD) {
  const b = construireBase(t)
  if (!b) return null
  const [mesures, rien] = preReglages(b)
  return { avec: lancer(b.base, mesures.p).k, sans: lancer(b.base, rien.p).k }
}

export function reponsePlan(t: BD): Reponse | null {
  return sur(() => {
    const sim = simulation(t)
    if (!sim) return null
    const { avec } = sim
    const parMois = Math.round(avec.budgetAn1 * 100)
    const titre = parMois >= 0 ? `En ${avec.anPlein}, vos mesures dégagent ${montant(parMois)} par mois` : `En ${avec.anPlein}, il manque encore ${montant(-parMois)} par mois avec vos mesures`
    return { titre, courte: `${montant(parMois, { signe: true })} / mois en ${avec.anPlein}`, etiquette: 'estime', attention: parMois < 0 }
  })
}

export function reponseRevenus(t: BD): Reponse | null {
  return sur(() => {
    const r = revenus(t)
    if (!r) return null
    const retard = r.attendus.filter((a) => a.statut === 'en_retard').length
    const quand = enNMois(r.mesure)
    const titre = `${montant(r.total)} sont entrés ${quand}${retard ? ` ; ${retard} revenu${retard > 1 ? 's' : ''} en retard` : ', rien en retard'}`
    return { titre, courte: retard ? `${retard} en retard · ${montant(r.total)} ${quand}` : `${montant(r.total)} ${quand} · rien en retard`, attention: retard > 0 }
  })
}

export function reponseTresorerie(t: BD): Reponse | null {
  return sur(() => {
    const tr = tresorerie(t)
    if (!tr || !tr.semaines.length) return null
    // Une dette qui passerait sous zéro se dit comme un solde disponible.
    const fin = tr.semaines.at(-1)!.marge
    const le = dateCourte(tr.fin)
    if (fin >= 0) {
      const titre = tr.margeDepart < 0 ? `La marge devrait être remboursée d’ici le ${le}, avec ${montant(fin)} disponibles` : `La marge devrait rester libre : ${montant(fin)} disponibles le ${le}`
      return { titre, courte: `${montant(fin)} disponibles le ${le}`, etiquette: 'estime', attention: false }
    }
    const ecart = -fin - Math.max(0, -tr.margeDepart)
    const titre =
      Math.abs(ecart) < 100_00
        ? `La marge devrait rester stable : ${montant(-fin)} dus le ${le}`
        : ecart > 0
          ? `La marge devrait monter de ${montant(ecart)} d’ici le ${le}`
          : `La marge devrait baisser de ${montant(-ecart)} d’ici le ${le}`
    return { titre, courte: `${montant(-fin)} dus le ${le}`, etiquette: 'estime', attention: ecart >= 100_00 }
  })
}

export function reponseBien(t: BD, bienId: 'chalet' | 'duplex'): Reponse | null {
  return sur(() => {
    const c = compteDeResultat(t, bienId)
    if (!c) return null
    const qui = bienId === 'chalet' ? 'Le chalet' : 'Le logement loué'
    const quand = enNMois(c.mesure)
    const titre = c.resultat >= 0 ? `${qui} a rapporté ${montant(c.resultat)} ${quand}, avant impôt` : `${qui} a coûté ${montant(-c.resultat)} ${quand}, avant impôt`
    return { titre, courte: `${montant(c.resultat, { signe: true })} ${quand}, avant impôt`, attention: c.resultat < 0 }
  })
}

export function reponseValeurNette(t: BD): Reponse | null {
  return sur(() => {
    const e = ensemble(t)
    if (!e) return null
    const nette = e.valeurNette.nette
    const h = historiqueValeurNette(t)
    const v = h?.variation
    const titre = `La famille vaut ${montant(nette)} net${v != null ? `, ${montant(Math.abs(v))} de ${v >= 0 ? 'plus' : 'moins'} qu’il y a un an` : ''}`
    return { titre, courte: `${montant(nette)}${v != null ? ` · ${montant(v, { signe: true })} en 12 mois` : ''}` }
  })
}

export function reponseDettes(t: BD): Reponse | null {
  return sur(() => {
    const d = dettes(t)
    if (!d.dettes.length) return { titre: 'Aucune dette connue', courte: 'Aucune dette' }
    const chere = d.dettes.find((x) => x.taux != null && x.type !== 'carte')
    if (!chere) return { titre: `${montant(d.total)} de dettes ; entrez leurs taux pour les classer`, courte: `${montant(d.total)} · taux à entrer` }
    return { titre: `D’abord ${chere.nom}, à ${virgule(chere.taux!)} % : la plus chère de vos dettes`, courte: `${chere.nom} d’abord (${virgule(chere.taux!)} %)` }
  })
}

export function reponsePlacements(t: BD): Reponse | null {
  return sur(() => {
    const e = ecranPlacements(t)
    if (!e.comptes.length) return null
    if (e.concentration == null) return { titre: `${montant(e.total)} placés ; les titres ne sont pas encore assez lus pour juger`, courte: `${montant(e.total)} · titres à lire` }
    const trop = e.concentration > 0.6
    const titre = trop ? `Oui : ${pct(e.concentration)} de vos placements tiennent dans 5 titres` : `Non : les 5 premiers titres font ${pct(e.concentration)} de vos placements`
    return { titre, courte: `${pct(e.concentration)} dans 5 titres`, attention: trop }
  })
}

/** Le simulateur avec vos mesures et « Rien ne change », pour les réponses du sommaire « Et si… ». */
type SimPatrimoine = { b: NonNullable<ReturnType<typeof construireBase>>; mesures: Leviers; avec: ReturnType<typeof lancer> }

const anDe = (sim: SimPatrimoine, t: number | null) => (t == null ? null : sim.avec.S.cal.yrOf(t))

export function reponseSimulateur(sim: SimPatrimoine | null): Reponse | null {
  return sur(() => {
    if (!sim) return null
    const { k } = sim.avec
    const libre = anDe(sim, k.libre)
    if (k.detteRetraite <= 1) return { titre: 'Oui, sans dette à la retraite', courte: `Oui${libre ? ` · sans dette en ${libre}` : ''}`, etiquette: 'estime' }
    return { titre: `Non : ${k$(k.detteRetraite * 100)} resteraient à la retraite`, courte: `Non · ${k$(k.detteRetraite * 100)} à la retraite`, etiquette: 'estime', attention: true }
  })
}

export function reponseRetraite(sim: SimPatrimoine | null): Reponse | null {
  return sur(() => {
    if (!sim) return null
    const { k } = sim.avec
    const ecart = Math.round((k.revRetraite - k.depRetraite) * 100)
    return {
      titre: ecart >= 0 ? `Oui : ${montant(ecart)} de marge par mois à la retraite` : `Non : il manquerait ${montant(-ecart)} par mois à la retraite`,
      courte: `${montant(ecart, { signe: true })} / mois en ${k.anRetraite}`,
      etiquette: 'estime',
      attention: ecart < 0,
    }
  })
}

/** « Quand commencer nos rentes ? » : les options que le simulateur recommande, quand il en a. */
export function reponseRentes(sim: SimPatrimoine | null): Reponse | null {
  return sur(() => {
    if (!sim) return null
    const liste = conseils(sim.b.base, sim.mesures).filter((c) => /psv|rrq/i.test(c.cle))
    const { h, d } = sim.b.base
    const rec = liste.filter((c) => c.recommandee >= 0).map((c) => `${c.cle.startsWith('psv') ? 'Pension de vieillesse' : 'RRQ'} de ${c.cle.endsWith('-d') ? d.nom : h.nom} ${c.options[c.recommandee].libelle.replace(/^À/, 'à')}`)
    if (!rec.length) return liste.length ? { titre: 'Peu de différence entre les âges de début de vos rentes', courte: 'Peu de différence entre les âges', etiquette: 'estime' } : null
    return { titre: `Le simulateur penche pour : ${rec.join(' ; ')}`, courte: rec.join(' ; '), etiquette: 'estime' }
  })
}

/** « Garder ou vendre le chalet ? » : l'écart de valeur nette à la retraite entre les deux, avec vos mesures. */
export function reponseChalet(sim: SimPatrimoine | null): Reponse | null {
  return sur(() => {
    if (!sim || (!sim.b.base.dettes.chalet && !sim.mesures.chaletPrix)) return null
    const garde = lancer(sim.b.base, { ...sim.mesures, chaletVendu: false }).k
    const vend = lancer(sim.b.base, { ...sim.mesures, chaletVendu: true }).k
    const d = Math.round((vend.vnRetraite - garde.vnRetraite) * 100)
    const an = sim.mesures.venteAn
    if (Math.abs(d) < 100_000) return { titre: `Le vendre en ${an} change peu votre valeur nette à la retraite`, courte: 'Peu de différence', etiquette: 'estime' }
    return d > 0
      ? { titre: `Le vendre en ${an} ajouterait ${k$(d)} à votre valeur nette à la retraite`, courte: `Vendu en ${an} : +${k$(d)} à la retraite`, etiquette: 'estime' }
      : { titre: `Le garder laisse ${k$(-d)} de plus à votre valeur nette à la retraite`, courte: `Gardé : +${k$(-d)} à la retraite`, etiquette: 'estime' }
  })
}

export function reponseRenouvellement(t: BD): Reponse | null {
  return sur(() => {
    const p = dettes(t).prochainRenouvellement
    if (!p?.finTerme) return { titre: 'Aucun renouvellement à venir', courte: 'Aucun renouvellement à venir' }
    return { titre: `Prochain renouvellement : ${p.nom}, le ${dateCourte(p.finTerme)}`, courte: `${p.nom} · ${dateCourte(p.finTerme)}` }
  })
}

export function reponseEtudes(t: BD): Reponse | null {
  return sur(() => {
    const e = ecranPlacements(t)
    if (!e.reee) return null
    return { titre: `REEE : ${montant(e.reee)} réservés aux études`, courte: `REEE : ${montant(e.reee)}` }
  })
}

/** Les réponses des deux sommaires, par écran (clé = chemin). */
export function reponsesAnalyses(t: BD): Record<string, Reponse | null> {
  return {
    '/analyses/flux': reponseFlux(t),
    '/analyses/reconciliation': reponseReconciliation(t),
    '/analyses/budget': reponseBudget(t),
    '/analyses/plan': reponsePlan(t),
    '/analyses/revenus': reponseRevenus(t),
    '/analyses/tresorerie': reponseTresorerie(t),
    '/analyses/chalet': reponseBien(t, 'chalet'),
    '/analyses/duplex': reponseBien(t, 'duplex'),
  }
}

/** Les réponses du sommaire Patrimoine, par adresse (« Et si… » : une seule porte, le simulateur et ses questions). */
export function reponsesPatrimoine(t: BD): Record<string, Reponse | null> {
  let sim: SimPatrimoine | null = null
  try {
    const b = construireBase(t)
    if (b) {
      const mesures = preReglages(b)[0].p
      sim = { b, mesures, avec: lancer(b.base, mesures) }
    }
  } catch {
    sim = null
  }
  return {
    '/patrimoine/simulateur': reponseSimulateur(sim),
    '/patrimoine/simulateur?question=retraite': reponseRetraite(sim),
    '/patrimoine/simulateur?question=rentes': reponseRentes(sim),
    '/patrimoine/simulateur?question=chalet': reponseChalet(sim),
    '/patrimoine/simulateur?question=renouvellement': reponseRenouvellement(t),
    '/patrimoine/simulateur?question=etudes': reponseEtudes(t),
    '/patrimoine/valeur-nette': reponseValeurNette(t),
    '/patrimoine/placements': reponsePlacements(t),
    '/patrimoine/dettes': reponseDettes(t),
  }
}
