// La mise en route guidée : six étapes, chacune enregistrée seule. L'app propose ce qu'elle a trouvé, vous confirmez.
import Link from 'next/link'
import { Icone, Retour, Tete } from '@/components/ui'
import { bd } from '@/lib/db'
import { dateCourte } from '@/lib/format'
import { construireBase } from '@/lib/simulateur/base'
import { etatMiseEnRoute } from '@/lib/mise-en-route'
import { Message } from '../Message'

export const dynamic = 'force-dynamic'

export default async function MiseEnRoute({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const sp = await searchParams
  const t = bd()
  const b = construireBase(t)
  const { etapes, faites, total } = etatMiseEnRoute(t, b)
  const premiere = etapes.find((e) => !e.fait)
  const titre = faites === total ? 'La mise en route est terminée' : faites === 0 ? 'Six étapes pour une projection juste' : `${faites} étape${faites > 1 ? 's' : ''} sur ${total} : il en reste ${total - faites}`
  return (
    <>
      <Retour href="/reglages" libelle="Réglages" />
      <Tete
        titre={titre}
        contexte="L’app part de vos relevés et propose ce qu’elle a trouvé ; vous confirmez ou corrigez. Chaque étape s’enregistre seule, dans l’ordre que vous voulez, et se reprend à tout moment."
      />
      <Message {...sp} />
      {!b && <p className="corps">Déposez d’abord un relevé : la mise en route part de ce que vos relevés disent déjà.</p>}
      <ol className="mer-liste">
        {etapes.map((e, i) => (
          <li key={e.cle} className="b-card mer-etape" data-fait={e.fait ? '1' : undefined}>
            <span className="mer-etat">
              <Icone nom={e.fait ? 'check' : 'horloge'} />
              {e.fait ? 'Fait' : e.confirmeeLe ? 'À compléter' : 'À faire'}
            </span>
            <div className="mer-corps">
              <div className="titre-carte">{i + 1}. {e.titre}</div>
              <div className="note b-muted">{e.question}</div>
              {e.confirmeeLe && <div className="note b-muted">Confirmée le {dateCourte(e.confirmeeLe)}.</div>}
              {e.manques.length > 0 && <div className="note mer-manque">{e.manques.length === 1 ? e.manques[0].texte : `${e.manques.length} choses manquent encore.`}</div>}
            </div>
            <Link className={premiere?.cle === e.cle ? 'b-btn b-btn--pri' : 'b-btn b-btn--sec'} href={e.lien}>{e.fait ? 'Revoir' : e.confirmeeLe ? 'Compléter' : 'Commencer'}</Link>
          </li>
        ))}
      </ol>
      <p className="note" style={{ marginTop: 24 }}>
        Tout ce que la projection retient, en lecture, avec la source de chaque chiffre : <Link href="/patrimoine/hypotheses">Ce que la projection suppose</Link>.
      </p>
    </>
  )
}
