// La réponse du jour de chaque écran d'Analyses et de Patrimoine (option A de la navigation) :
// une phrase-conclusion pour le titre de l'écran, et une réponse courte pour sa ligne dans le sommaire.
// Les deux viennent du même calcul que l'écran, pour que le sommaire et l'écran disent toujours la même chose.
import type { BD } from '@/lib/db'
import { budgets, compteDeResultat, dettes, historiqueValeurNette, reconciliation, revenus } from '@/lib/analyses'
import { ensemble } from '@/lib/ensemble'
import { tresorerie } from '@/lib/tresorerie'
import { ecranPlacements } from '@/lib/documents/placements'
import { construireBase } from '@/lib/simulateur/base'
import { lancer } from '@/lib/simulateur/moteur'
import { preReglages } from '@/lib/simulateur/scenarios'
import { dateCourte, montant } from '@/lib/format'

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
    const sousZero = e.parMois.filter((m) => m.flux < 0).length
    const titre = f < 0 ? `Il est sorti ${montant(-f)} de plus qu’entré en 12 mois` : `Il est entré ${montant(f)} de plus que sorti en 12 mois`
    return { titre, courte: `${montant(f, { signe: true })} sur 12 mois${sousZero ? ` · ${sousZero} mois sous zéro` : ''}`, attention: f < 0 }
  })
}

export const SEUIL_RECONCILIATION = 0.005 // 0,5 % de la valeur nette

export function reponseReconciliation(t: BD): Reponse | null {
  return sur(() => {
    const r = reconciliation(t)
    if (!r) return null
    if (r.termes.some((x) => x.cents == null)) return { titre: 'Il manque des soldes pour tout vérifier', courte: 'Soldes manquants', attention: true }
    const ecart = Math.abs(r.vn.ecart)
    const part = Math.abs(r.vn.apres.nette) > 0 ? ecart / Math.abs(r.vn.apres.nette) : 0
    if (part <= SEUIL_RECONCILIATION) return { titre: `Les chiffres se tiennent : ${montant(ecart)} d’écart, sous le seuil`, courte: `Ils se tiennent · écart de ${montant(ecart)}` }
    return { titre: `Un écart de ${montant(ecart)} reste à expliquer`, courte: `Écart de ${montant(ecart)} à expliquer`, attention: true }
  })
}

export function reponseBudget(t: BD): Reponse | null {
  return sur(() => {
    const b = budgets(t)
    if (!b) return null
    if (!b.lignes.length) return { titre: 'Aucun budget fixé pour l’instant', courte: 'Aucun budget fixé' }
    const ratio = (l: (typeof b.lignes)[number]) => l.depense / Math.max(1, l.montant)
    const depasses = b.lignes.filter((l) => l.depense > l.montant).sort((x, y) => ratio(y) - ratio(x))
    const mois = moisLong(b.periode.fin)
    if (!depasses.length) return { titre: `${majuscule(mois)} : tous vos budgets sont tenus`, courte: `Tous tenus en ${mois}` }
    const pire = depasses[0]
    const quand = pire.periode === 'mois' ? `en ${mois}` : 'sur 12 mois'
    const titre =
      depasses.length === 1
        ? `${pire.nom} dépasse son budget de ${montant(pire.depense - pire.montant)} ${quand}`
        : `${depasses.length} budgets dépassés ; ${pire.nom.toLowerCase()} le plus (${pct(ratio(pire))})`
    return { titre, courte: `${pire.nom} : ${pct(ratio(pire))} ${quand}`, attention: true }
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
    const titre = `${montant(r.total)} sont entrés en 12 mois${retard ? ` ; ${retard} revenu${retard > 1 ? 's' : ''} en retard` : ', rien en retard'}`
    return { titre, courte: retard ? `${retard} en retard · ${montant(r.total)} sur 12 mois` : `${montant(r.total)} sur 12 mois · rien en retard`, attention: retard > 0 }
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
    const titre = c.resultat >= 0 ? `${qui} a rapporté ${montant(c.resultat)} en 12 mois, avant impôt` : `${qui} a coûté ${montant(-c.resultat)} en 12 mois, avant impôt`
    return { titre, courte: `${montant(c.resultat, { signe: true })} sur 12 mois, avant impôt`, attention: c.resultat < 0 }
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

export function reponseSimulateur(sim: ReturnType<typeof simulation>): Reponse | null {
  return sur(() => {
    if (!sim) return null
    const { avec } = sim
    if (avec.detteRetraite <= 0) return { titre: 'Oui, sans dette à la retraite', courte: `Oui${avec.libre ? ` · sans dette en ${avec.libre}` : ''}`, etiquette: 'estime' }
    return { titre: `Non : ${k$(avec.detteRetraite * 100)} resteraient à la retraite`, courte: `Non · ${k$(avec.detteRetraite * 100)} à la retraite`, etiquette: 'estime', attention: true }
  })
}

export function reponseRetraite(sim: ReturnType<typeof simulation>): Reponse | null {
  return sur(() => {
    if (!sim) return null
    const { avec } = sim
    const ecart = Math.round((avec.revRetraite - avec.depRetraite) * 100)
    return {
      titre: ecart >= 0 ? `Oui : ${montant(ecart)} de marge par mois à la retraite` : `Non : il manquerait ${montant(-ecart)} par mois à la retraite`,
      courte: `${montant(ecart, { signe: true })} / mois en ${avec.anRetraite}`,
      etiquette: 'estime',
      attention: ecart < 0,
    }
  })
}

export function reponseRenouvellement(t: BD): Reponse | null {
  return sur(() => {
    const p = dettes(t).prochainRenouvellement
    if (!p?.finTerme) return null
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

export function reponsesPatrimoine(t: BD): Record<string, Reponse | null> {
  let sim: ReturnType<typeof simulation> = null
  try {
    sim = simulation(t)
  } catch {
    sim = null
  }
  return {
    '/patrimoine/simulateur': reponseSimulateur(sim),
    '/patrimoine/retraite': reponseRetraite(sim),
    '/patrimoine/renouvellement': reponseRenouvellement(t),
    '/patrimoine/etudes': reponseEtudes(t),
    '/patrimoine/valeur-nette': reponseValeurNette(t),
    '/patrimoine/placements': reponsePlacements(t),
    '/patrimoine/dettes': reponseDettes(t),
  }
}
