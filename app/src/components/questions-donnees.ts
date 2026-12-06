// Les questions du simulateur, côté données (utilisables par le serveur comme par le navigateur) : leurs mots,
// les leviers qu'elles montent en haut, et les prêts renouvelables avec leur fin de terme.
import type { Base } from '@/lib/simulateur/moteur'
import type { DetteSource } from '@/lib/simulateur/base'

export type CleQuestion = 'retraite' | 'rentes' | 'chalet' | 'renouvellement' | 'etudes'

/** Les questions, dans l'ordre du sommaire « Et si… ». `leviers` : ceux qui montent en haut, cinq au plus. */
export const QUESTIONS: Record<CleQuestion, { titre: string; sur: string; leviers: string[] }> = {
  retraite: { titre: 'Aurons-nous assez chaque mois à la retraite ?', sur: 'Retraite', leviers: ['hAge', 'dDep', 'retDep', 'depVie', 'chalet'] },
  rentes: { titre: 'Quand commencer nos rentes ?', sur: 'Rentes', leviers: ['hRrqAge', 'dRrqAge', 'hAge', 'dDep'] },
  chalet: { titre: 'Garder ou vendre le chalet ?', sur: 'Chalet', leviers: ['chalet', 'chaletPrix', 'venteDest', 'tauxChalet', 'depVie'] },
  renouvellement: { titre: 'Quelle offre choisir au renouvellement ?', sur: 'Renouvellement', leviers: ['tauxApres', 'depVie', 'hAge', 'chalet', 'sansBoni'] },
  etudes: { titre: 'Le REEE suffira-t-il pour les études ?', sur: 'Études', leviers: ['depVie', 'hAge', 'chalet', 'sansBoni', 'tauxApres'] },
}

export const lireQuestion = (q: unknown): CleQuestion | null => (typeof q === 'string' && q in QUESTIONS ? (q as CleQuestion) : null)

/** Les clés de `conseils()` qui répondent à « Quand commencer nos rentes ? ». */
export const estConseilRentes = (cle: string) => /psv|rrq/i.test(cle)

/** Un prêt qu'on peut renouveler : ses montants pour le moteur, et la fin de son terme si elle est connue. */
export type PretRenouvelable = { cle: string; nom: string; solde: number; paiement: number; taux: number; fin: string | null }

/** Les prêts du simulateur avec leur fin de terme (tirée des comptes). Seuls ceux qui ont une vraie fin de terme se renouvellent. */
export function pretsRenouvelables(base: Base, dettes: DetteSource[], aujourdhui: string): PretRenouvelable[] {
  const prochaine = (f: (d: DetteSource) => boolean) =>
    dettes.filter((d) => f(d) && d.finTerme && d.finTerme.slice(0, 10) >= aujourdhui).map((d) => d.finTerme!.slice(0, 10)).sort()[0] ?? null
  const D = base.dettes
  const l: PretRenouvelable[] = []
  if (D.teu > 0) l.push({ cle: 'duplex', nom: 'Hypothèques du duplex', solde: D.teu, paiement: D.teuP, taux: D.teuTaux, fin: prochaine((d) => d.role === 'duplex') })
  if (D.chalet > 0) l.push({ cle: 'chalet', nom: 'Hypothèque du chalet', solde: D.chalet, paiement: D.chaletP, taux: D.chaletTaux, fin: prochaine((d) => d.role === 'chalet') })
  for (const x of D.prets) l.push({ cle: x.id, nom: x.nom, solde: x.solde, paiement: x.paiement, taux: x.taux, fin: prochaine((d) => d.compteId === x.id) })
  return l
}

/** Le prochain vrai terme, toutes dettes confondues (même contrat que `prochainTerme` du moteur : mois AAAA-MM). */
export function prochainTermeLocal(prets: PretRenouvelable[]): { nom: string; mois: string } | null {
  const p = prets.filter((x) => x.fin).sort((a, b) => a.fin!.localeCompare(b.fin!))[0]
  return p ? { nom: p.nom, mois: p.fin!.slice(0, 7) } : null
}

