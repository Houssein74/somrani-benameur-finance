import Link from 'next/link'
import { Icone, Retour, Tete } from '@/components/ui'
import { bd } from '@/lib/db'
import { etapesAFaire, type Etape } from '@/lib/a-faire'
import '@/styles/a-faire.css'

export const dynamic = 'force-dynamic'

function Carte({ e, premier }: { e: Etape; premier?: boolean }) {
  return (
    <div className="b-card b-afaire" data-fait={e.fait ? '1' : undefined}>
      <span className="b-afaire-etat">
        <Icone nom={e.fait ? 'check' : 'horloge'} />
        {e.fait ? 'Fait' : 'À faire'}
      </span>
      <div className="b-afaire-corps">
        <div className="titre-carte">{e.titre}</div>
        <div className="corps">{e.etat}</div>
        <div className="note b-muted">{e.pourquoi}</div>
      </div>
      <Link className={premier ? 'b-btn b-btn--pri' : 'b-btn b-btn--sec'} href={e.lien}>{e.fait ? 'Voir' : e.action}</Link>
    </div>
  )
}

export default function AFaire() {
  const etapes = etapesAFaire(bd())
  const reste = etapes.filter((e) => !e.fait)
  const faites = etapes.filter((e) => e.fait)
  const titre = reste.length === 0 ? 'Tout est fait' : `${reste.length} chose${reste.length > 1 ? 's' : ''} à faire une fois`
  return (
    <>
      <Retour href="/reglages" libelle="Réglages" />
      <Tete
        titre={titre}
        contexte="Les réglages que seule la famille peut faire. Chacun se coche seul quand la donnée est dans Boussole ; rien à cocher à la main."
      />
      <div className="stack">
        {reste.map((e, i) => <Carte key={e.cle} e={e} premier={i === 0} />)}
      </div>
      {faites.length > 0 && (
        <details className="b-afaire-faites" open={reste.length === 0}>
          <summary className="titre-section">Déjà fait ({faites.length})</summary>
          <div className="stack">
            {faites.map((e) => <Carte key={e.cle} e={e} />)}
          </div>
        </details>
      )}
    </>
  )
}
