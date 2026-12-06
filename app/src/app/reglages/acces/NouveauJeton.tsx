'use client'
// Le jeton n'est jamais dans une adresse ni dans la page enregistrée : il revient de l'action et s'affiche une fois.
import { useActionState, useState } from 'react'
import { nouveauJetonAction, type EtatNouveauJeton } from './actions'

export function NouveauJeton({ existe }: { existe: boolean }) {
  const [etat, action, enCours] = useActionState<EtatNouveauJeton, FormData>(nouveauJetonAction, {})
  const [copie, setCopie] = useState(false)
  const ligne = etat.jeton ? `Authorization: Bearer ${etat.jeton}` : ''
  return (
    <div>
      <form
        action={action}
        onSubmit={(e) => {
          if (existe && !confirm('Un nouveau jeton remplace l’ancien : Claude Desktop devra recevoir le nouveau. Continuer ?')) e.preventDefault()
        }}
      >
        <button className="b-btn b-btn--pri" disabled={enCours}>
          {enCours ? 'Création…' : 'Nouveau jeton'}
        </button>
      </form>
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
