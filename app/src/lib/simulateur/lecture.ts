// Lecture du simulateur pour les écrans : effets des leviers, fourchette du budget, pont des mesures au budget,
// série mois par mois et conseils. Contrats figés par le socle de la revue (S0) : les écrans (simulateur, plan)
// construisent dessus. Les corps ci-dessous sont PROVISOIRES ; le chantier du moteur (C1) les remplace sans changer
// les signatures. Un besoin nouveau passe par une demande à C1.
import { lancer, type Base } from './moteur'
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

/** PROVISOIRE : bas = haut = le chiffre central, aucune cause. */
export function fourchetteBudget(base: Base, p: Leviers): Fourchette {
  const k = lancer(base, p).k
  return { bas: k.budgetAn1, haut: k.budgetAn1, causes: [] }
}

/** Une ligne du passage des mesures au budget. `lien` : vers les opérations qui la composent (Transactions filtré). */
export type LignePont = { cle: string; libelle: string; montant: number; lien?: string; detail?: string }

/**
 * Des 12 derniers mois mesurés au budget de la première année pleine, ligne par ligne. La somme des lignes égale
 * l'écart (budget de l'an 1 × 12 moins le flux mesuré).
 * PROVISOIRE : une seule ligne, « Écart total ».
 */
export function pontBudget(b: BaseConstruite, p: Leviers): LignePont[] {
  const k = lancer(b.base, p).k
  const flux = fluxMesure(b)
  return [{ cle: 'total', libelle: 'Écart total entre les 12 mois mesurés et la première année', montant: k.budgetAn1 * 12 - flux }]
}

/** PROVISOIRE : le flux des 12 mois mesurés, en dollars, tel que la base l'a retenu (revenus annuels moins dépenses de vie annuelles). */
export function fluxMesure(b: BaseConstruite): number {
  const r = b.base.revenus
  const revenus = r.bn + r.boni + r.mcgill + r.hec + r.chalet + r.loyer + r.alloc + r.impot + r.autres
  const depenses = b.base.depenses.reduce((x, d) => x + d.base, 0)
  return revenus - depenses
}

/** Un mois projeté : surplus (positif) ou déficit (négatif) du mois, en dollars. */
export type MoisProjete = { mois: string; ecart: number }

const moisPlus = (m: string, n: number) => {
  const [a, mm] = m.split('-').map(Number)
  return new Date(Date.UTC(a, mm - 1 + n, 1)).toISOString().slice(0, 7)
}

/** PROVISOIRE : l'écart annuel du moteur divisé par 12, sans saisons. 36 mois par défaut, à partir de `base.debut`. */
export function serieMensuelle(base: Base, p: Leviers, nbMois = 36): MoisProjete[] {
  const { S } = lancer(base, p)
  return Array.from({ length: nbMois }, (_, i) => {
    const mois = moisPlus(base.debut, i)
    const an = Number(mois.slice(0, 4))
    const y = S.years.find((x) => x.an === an) ?? S.years[S.years.length - 1]
    return { mois, ecart: (y?.ecart ?? 0) / 12 }
  })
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

/** Les décisions que le simulateur sait comparer, avec l'option qu'il recommande et pourquoi. PROVISOIRE : aucune. */
export function conseils(_base: Base, _p: Leviers): Conseil[] {
  return []
}
