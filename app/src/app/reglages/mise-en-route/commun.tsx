// Le cadre commun aux six étapes de la mise en route : où on en est, la question, le formulaire, la suite.
import Link from 'next/link'
import type { ReactNode } from 'react'
import { Retour, Tete } from '@/components/ui'
import { bd } from '@/lib/db'
import { construireBase, type BaseConstruite } from '@/lib/simulateur/base'
import { ETAPES, etatMiseEnRoute, lienEtape, type CleEtape } from '@/lib/mise-en-route'
import { dateCourte } from '@/lib/format'
import { Message } from '../Message'
import { enregistrerEtapeAction } from './actions'

export const v = (n: number | null | undefined) => (n == null || n === 0 ? '' : String(n).replace('.', ','))

export function Champ({ nom, libelle, valeur, aide, largeur = 180, mode = 'decimal', unite }: { nom: string; libelle: ReactNode; valeur: string | number; aide?: ReactNode; largeur?: number; mode?: 'decimal' | 'numeric' | 'text'; unite?: string }) {
  return (
    <label className="champ">
      <span>{libelle}</span>
      <span className="mer-saisie" style={{ maxWidth: largeur }}>
        <input className="inp" name={nom} defaultValue={valeur} inputMode={mode === 'text' ? undefined : mode} autoComplete="off" />
        {unite && <span className="mer-unite">{unite}</span>}
      </span>
      {aide && <small className="note b-muted">{aide}</small>}
    </label>
  )
}

export function ChoixAnnee({ nom, libelle, valeur, de, a, vide = '—', aide }: { nom: string; libelle: ReactNode; valeur: number | null | undefined; de: number; a: number; vide?: string; aide?: ReactNode }) {
  return (
    <label className="champ">
      <span>{libelle}</span>
      <select className="inp" name={nom} defaultValue={valeur ? String(valeur) : ''} style={{ maxWidth: 200 }}>
        <option value="">{vide}</option>
        {Array.from({ length: a - de + 1 }, (_, i) => de + i).map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
      {aide && <small className="note b-muted">{aide}</small>}
    </label>
  )
}

/** Une valeur trouvée par l'app, montrée avec sa source. */
export function Trouve({ libelle, valeur, source }: { libelle: ReactNode; valeur: ReactNode; source: ReactNode }) {
  return (
    <div className="mer-trouve">
      <span className="note b-muted">{libelle}</span>
      <span className="mer-trouve-valeur">{valeur}</span>
      <span className="note b-muted">{source}</span>
    </div>
  )
}

export async function CadreEtape({ cle, sp, children }: { cle: CleEtape; sp: { ok?: string; erreur?: string }; children: (b: BaseConstruite) => ReactNode }) {
  const t = bd()
  const b = construireBase(t)
  const i = ETAPES.findIndex((e) => e.cle === cle)
  const e = ETAPES[i]
  const etat = etatMiseEnRoute(t, b)
  const ici = etat.etapes[i]
  const suivante = ETAPES[i + 1]
  return (
    <>
      <Retour href="/reglages/mise-en-route" libelle="Mise en route" />
      <p className="note b-muted mer-pas">Étape {i + 1} sur {ETAPES.length}{ici.confirmeeLe ? ` · confirmée le ${dateCourte(ici.confirmeeLe)}` : ''}</p>
      <Tete titre={e.titre} contexte={e.question} />
      <Message {...sp} />
      {!b ? (
        <p className="corps">Déposez d’abord un relevé : la mise en route part de ce que vos relevés disent déjà.</p>
      ) : (
        <form action={enregistrerEtapeAction} className="form mer-form">
          <input type="hidden" name="etape" value={cle} />
          {ici.manques.length > 0 && (
            <div className="b-card mer-manques">
              <p className="corps" style={{ margin: 0 }}>Il manque encore :</p>
              <ul className="corps" style={{ margin: 0 }}>{ici.manques.map((m) => <li key={m.champ}>{m.texte}</li>)}</ul>
            </div>
          )}
          {children(b)}
          <div className="mer-actions">
            <button className="b-btn b-btn--pri" type="submit">{suivante ? 'Enregistrer et continuer' : 'Enregistrer et terminer'}</button>
            {suivante && <Link className="b-btn b-btn--sec" href={lienEtape(suivante.cle)}>Passer cette étape</Link>}
          </div>
          <p className="note b-muted" style={{ margin: 0 }}>Enregistrer confirme cette étape, même sans rien changer. Tout passe par le journal et s’annule dans Réglages › Système.</p>
        </form>
      )}
    </>
  )
}
