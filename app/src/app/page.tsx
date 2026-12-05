import Link from 'next/link'
import { Icone, Ligne, Tete } from '@/components/ui'
import { bilanMois, compter, dernierMoisAvecOperations } from '@/lib/requetes'
import { montant } from '@/lib/format'

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
const nomMois = (m: string) => MOIS[Number(m.slice(5, 7)) - 1]

export default function Aujourdhui() {
  const n = compter()
  const m = dernierMoisAvecOperations()
  const b = m ? bilanMois(m) : null
  const auj = new Intl.DateTimeFormat('fr-CA', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Toronto' }).format(new Date())

  const enHaut = (
    <div className="topline">
      <span className="note">{auj.charAt(0).toUpperCase() + auj.slice(1)}</span>
      <Link className="icon-btn" href="/reglages" aria-label="Réglages">
        <Icone nom="reglages" />
      </Link>
    </div>
  )

  return (
    <>
      {b && m ? (
        <Tete
          enHaut={enHaut}
          titre={`${nomMois(m).charAt(0).toUpperCase() + nomMois(m).slice(1)} finit ${b.flux >= 0 ? 'au-dessus' : 'sous'} de zéro`}
          chiffre={<span className="chiffre b-num">{montant(b.flux, { signe: true })}</span>}
          contexte={`Ce qui entre moins ce qui sort des comptes chèques, cartes et marge. Résultat (revenus moins dépenses) : ${montant(b.resultat, { signe: true })}.`}
        />
      ) : (
        <Tete enHaut={enHaut} titre="Déposez vos premiers relevés" contexte={`${n.comptes} compte(s), ${n.operations} opération(s) dans la base.`} />
      )}

      <div className="duo">
        <Ligne href="/ensemble" titre="Vue d’ensemble" note="12 mois, dettes, avoirs, valeur nette" />
        <Ligne titre="Insights" note="À venir" desactivee />
      </div>

      <h2 className="titre-section sec-h">En attendant les détecteurs</h2>
      <p className="note b-muted">Les cinq éléments du jour, classés par les détecteurs, arrivent avec le lot 5. D’ici là, ce qui demande un geste :</p>
      <div className="stack">
        <Ligne href="/classer" titre="Classer les dépenses" note={`${n.aClasser} opération(s) sans catégorie`} />
        <Ligne href="/deposer/verifier" titre="À vérifier" note="Les cas que l’app n’a pas pu trancher seule." />
        <Ligne href="/transactions" titre="Transactions" note={`${n.operations} opération(s)`} />
      </div>
    </>
  )
}
