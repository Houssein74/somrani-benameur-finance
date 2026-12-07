'use client'
// Le jeton n'est jamais dans une adresse ni dans la page enregistrée : il revient de l'action et s'affiche une fois.
import { useActionState, useState } from 'react'
import { nouveauJetonAction, type EtatNouveauJeton } from './actions'

export function NouveauJeton({ existe }: { existe: boolean }) {
  const [etat, action, enCours] = useActionState<EtatNouveauJeton, FormData>(nouveauJetonAction, {})
  const [copie, setCopie] = useState(false)
  const [confirmer, setConfirmer] = useState(false)
  const ligne = etat.jeton ? `Authorization: Bearer ${etat.jeton}` : ''
  return (
    <div>
      {existe && !confirmer && !etat.jeton ? (
        <button className="b-btn b-btn--pri" type="button" onClick={() => setConfirmer(true)}>
          Nouveau jeton
        </button>
      ) : (
        // Confirmation dans la page (audit UI) : plus de boîte grise du navigateur. Ce formulaire montre son propre « en cours ».
        <form action={action} data-sans-envoi="" className={existe && !etat.jeton ? 'b-card jeton-confirmer' : undefined}>
          {existe && !etat.jeton && <p className="corps" style={{ margin: 0 }}>Un nouveau jeton remplace l’ancien : Claude Desktop devra recevoir le nouveau.</p>}
          <div className="b-actions">
            <button className="b-btn b-btn--pri" disabled={enCours} aria-busy={enCours || undefined}>
              {enCours ? 'Création…' : existe && !etat.jeton ? 'Remplacer le jeton' : 'Nouveau jeton'}
            </button>
            {existe && !etat.jeton && (
              <button className="b-btn b-btn--quiet" type="button" onClick={() => setConfirmer(false)} disabled={enCours}>
                Garder l’ancien
              </button>
            )}
          </div>
        </form>
      )}
      {etat.erreur && <p className="err-msg" role="alert">{etat.erreur}</p>}
      {etat.jeton && (
        <div style={{ marginTop: 12 }}>
          <p className="corps" style={{ margin: '0 0 6px' }}>
            Votre jeton, affiché <strong>une seule fois</strong>. Collez cette ligne dans le fichier d’en-têtes de Claude Desktop :
          </p>
          <code className="auj-code">{ligne}</code>
          <button
            type="button"
            className="b-btn b-btn--sec"
            style={{ marginTop: 8 }}
            onClick={() => navigator.clipboard?.writeText(ligne).then(() => setCopie(true))}
          >
            {copie ? 'Copié' : 'Copier la ligne'}
          </button>
        </div>
      )}
    </div>
  )
}
