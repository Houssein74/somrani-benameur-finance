import { Ligne, ReponseDuJour, Tete } from '@/components/ui'
import { bd } from '@/lib/db'
import { reponsesAnalyses, reponseFlux } from '@/lib/reponses'

export const dynamic = 'force-dynamic'

// Option A : l'onglet s'ouvre sur un sommaire de questions ; chacune mène à son écran.
export const QUESTIONS_ANALYSES: [string, string, string | null][] = [
  ['Flux et résultat', 'Où va l’argent ?', '/analyses/flux'],
  ['Réconciliation', 'Les chiffres se tiennent-ils ?', '/analyses/reconciliation'],
  ['Budget', 'Tenons-nous nos budgets ?', '/analyses/budget'],
  ['Plan de redressement', 'Le plan avance-t-il ?', '/analyses/plan'],
  ['Revenus', 'D’où vient l’argent, et est-il arrivé ?', '/analyses/revenus'],
  ['Trésorerie 90 jours', 'La marge va-t-elle tenir ?', '/analyses/tresorerie'],
  ['Chalet', 'Le chalet rapporte-t-il ?', '/analyses/chalet'],
  ['Duplex', 'Le logement loué rapporte-t-il ?', '/analyses/duplex'],
  ['Fiscalité', 'Que faut-il préparer pour les impôts ?', '/analyses/fiscalite'],
]

export default function Analyses() {
  const t = bd()
  const rep = reponsesAnalyses(t)
  // Le titre du sommaire est une conclusion : celle du flux, la question la plus large.
  const titre = reponseFlux(t)?.titre ?? 'Neuf questions sur l’argent de la famille'
  return (
    <>
      <div className="topline"><span className="note">Analyses</span></div>
      <Tete titre={titre} contexte="Neuf questions, mesurées sur vos relevés, aux mêmes règles comptables partout." />
      <div className="stack">
        {QUESTIONS_ANALYSES.map(([ecran, q, href]) => <Ligne key={ecran} sur={ecran} titre={q} href={href ?? undefined} reponse={href ? <ReponseDuJour r={rep[href]} /> : undefined} note={href ? undefined : 'À venir'} desactivee={!href} />)}
      </div>
    </>
  )
}
