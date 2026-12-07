// Adresse inconnue : une page au style de Boussole, en français (audit UI, lot 1).
import Link from 'next/link'
import { Icone } from '@/components/ui'

export default function Introuvable() {
  return (
    <div className="b-state b-page-etat">
      <Icone nom="vide" />
      <h1 className="titre-ecran">Cette page n’existe pas</h1>
      <p className="corps b-muted">Le lien est peut-être ancien, ou l’écran a changé de place. Rien n’est perdu : vos données sont intactes.</p>
      <Link className="b-btn b-btn--pri" href="/">Revenir à Aujourd’hui</Link>
    </div>
  )
}
