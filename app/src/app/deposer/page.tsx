import { Tete, Vide } from '@/components/ui'

export default function Deposer() {
  return (
    <>
      <div className="topline"><span className="note">Déposer</span></div>
      <Tete titre="Le dépôt de relevés arrive à l’étape 2" />
      <Vide icone="deposer" titre="Rien à déposer pour l’instant" texte="À l’étape 2, cet écran recevra vos relevés PDF, exports Excel et CSV, captures et factures, en un seul geste ou par le partage Android." />
    </>
  )
}
