'use client'
// Un écran qui plante : une page au style de Boussole, en français, avec « Réessayer » (audit UI, lot 1).
import Link from 'next/link'
import { useEffect } from 'react'

export default function Erreur({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error)
  }, [error])
  return (
    <div className="b-state b-page-etat" role="alert">
      <h1 className="titre-ecran">Quelque chose a coincé</h1>
      <p className="corps b-muted">
        Cet écran n’a pas pu s’afficher. Vos données ne sont pas touchées : réessayez, ou revenez à Aujourd’hui.
        {error.digest ? <> Code à donner à Claude : <span className="b-num">{error.digest}</span>.</> : null}
      </p>
      <div className="b-actions" style={{ justifyContent: 'center' }}>
        <button className="b-btn b-btn--pri" type="button" onClick={() => retry()}>Réessayer</button>
        <Link className="b-btn b-btn--sec" href="/">Revenir à Aujourd’hui</Link>
      </div>
    </div>
  )
}
