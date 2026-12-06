import Link from 'next/link'
import { Icone, Ligne, Tete } from '@/components/ui'
import { Kpi, Kpis } from '@/components/analyse'
import { Message } from '@/app/reglages/Message'
import { Carte } from '@/components/aujourdhui'
import { bd } from '@/lib/db'
import { aujourdhui } from '@/lib/aujourdhui/moteur'
import { rediger } from '@/lib/aujourdhui/redaction'
import { aujourdhuiLocal, joursEntre } from '@/lib/aujourdhui/dates'
import { ensemble } from '@/lib/ensemble'
import { dettes } from '@/lib/analyses'
import { compter, nbAVerifier } from '@/lib/requetes'
import { montant } from '@/lib/format'

const v2 = (x: number) => x.toFixed(2).replace('.', ',')

export default async function Aujourdhui({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const sp = await searchParams
  const b = bd()
  const date = aujourdhuiLocal()
  const n = { ...compter(), aVerifier: nbAVerifier() }
  const j = aujourdhui(b, date)
  // Claude rédige en arrière-plan ; l'écran montre le gabarit en attendant (jamais bloqué par l'IA).
  void rediger(b, j.affiches).catch(() => undefined)
  const e = n.operations ? ensemble(b, date) : null
  const marge = n.operations ? dettes(b, date).marges[0] : undefined
  const margeFin = marge?.points.at(-1)?.cents
  const margeDebut = marge?.points[0]?.cents
  const enJeu = [...j.affiches, ...j.horsDesCinq].reduce((t, x) => t + Math.abs(x.c.effetAnCents ?? 0), 0)
  const jour = new Intl.DateTimeFormat('fr-CA', { weekday: 'long', day: 'numeric', month: 'long', timeZone: process.env.TZ || 'America/Toronto' }).format(new Date())
  const premier = j.affiches[0]

  const enHaut = (
    <div className="topline">
      <span className="note">{jour.charAt(0).toUpperCase() + jour.slice(1)}</span>
      <Link className="icon-btn" href="/reglages" aria-label="Réglages">
        <Icone nom="reglages" />
      </Link>
    </div>
  )

  if (!n.operations)
    return (
      <>
        <Tete enHaut={enHaut} titre="Déposez vos premiers relevés" contexte={`${n.comptes} compte(s) dans la base. Les éléments du jour apparaîtront dès que vos relevés seront là.`} />
        <Ligne href="/deposer" titre="Déposer" note="Relevés, factures, contrats : glissez-les, l’app reconnaît tout." />
      </>
    )

  const presse = j.affiches.length > 0 && premier.c.genre === 'echeance' && premier.c.date && joursEntre(date, premier.c.date) <= 14 ? joursEntre(date, premier.c.date!) : null
  return (
    <div className="auj-page">
      <div className="auj-tete">
      <Tete
        enHaut={enHaut}
        chiffre={presse != null && presse >= 0 ? (
          <>
            <span className="chiffre b-num">{presse === 0 ? 'Aujourd’hui' : `${presse} jour${presse > 1 ? 's' : ''}`}</span>
            {!!premier.c.effetAnCents && <span className="note b-muted">pour {montant(Math.abs(premier.c.effetAnCents))}</span>}
          </>
        ) : undefined}
        titre={j.affiches.length ? (presse != null ? `Une chose presse : ${premier.c.titre.charAt(0).toLowerCase()}${premier.c.titre.slice(1)}` : `${j.affiches.length} élément${j.affiches.length > 1 ? 's' : ''} à regarder aujourd’hui`) : 'Rien à signaler aujourd’hui'}
        contexte={j.affiches.length ? `Du plus important au moins important. Chacun dit pourquoi il est là ; « C’est fait » le retire.` : 'Aucune échéance dans les 30 jours et rien d’inhabituel dans vos relevés.'}
      />
      <Message ok={sp.ok} erreur={sp.erreur} />
      </div>

      {/* Sur ordinateur, cette colonne passe à droite (écrans hi-fi) ; sur téléphone, elle reste sous le titre. */}
      <aside className="auj-cote" aria-label="En un coup d’œil">

      <div className="duo">
        <Ligne href="/ensemble" titre="Vue d’ensemble" note="12 mois, dettes, avoirs, valeur nette" />
        <Ligne href="/insights" titre="Insights" note={enJeu ? `${montant(enJeu)} par an en jeu` : 'Tout ce qui est en cours'} />
      </div>
      {e && (
        <Kpis>
          <Kpi titre="Flux, 12 mois" valeur={montant(e.total.flux, { signe: true })} note="ce qui entre moins ce qui sort" ton={e.total.flux >= 0 ? 'bon' : 'mauvais'} />
          <Kpi titre="Résultat, 12 mois" valeur={montant(e.total.resultat, { signe: true })} note="capital et épargne exclus" />
          {margeFin != null && (
            <Kpi titre={marge!.nom} valeur={montant(-margeFin)} note={margeDebut != null ? `${montant(margeDebut - margeFin, { signe: true })} en 12 mois` : undefined} ton={margeDebut != null && margeFin < margeDebut ? 'mauvais' : undefined} />
          )}
        </Kpis>
      )}
      </aside>

      <div className="auj-corps">

      {j.affiches.length ? (
        <div className="auj-items">
          {j.affiches.map((x, i) => (
            <Carte key={x.id} e={x} rang={i + 1} aujourdhui={date} retour="/" />
          ))}
        </div>
      ) : (
        <p className="note b-muted">Les détecteurs repassent chaque matin à 6 h, et à chaque visite de cet écran.</p>
      )}

      {(j.horsDesCinq.length > 0 || j.sousLeSeuil.length > 0) && (
        <p className="note b-muted auj-hors">
          {j.horsDesCinq.length > 0 && <>Au-dessus du seuil mais hors des {j.reglages.max} : {j.horsDesCinq.slice(0, 2).map((x) => `${x.c.titre} (${v2(x.note.score)})`).join(' ; ')}. </>}
          {j.sousLeSeuil.length > 0 && <>{j.sousLeSeuil.length} autre{j.sousLeSeuil.length > 1 ? 's' : ''} sous le seuil. </>}
          Tout est dans <Link href="/insights">Insights et recommandations</Link>.
        </p>
      )}
      {j.erreurs.length > 0 && (
        <p className="note b-muted">
          {j.erreurs.length} détecteur{j.erreurs.length > 1 ? 's n’ont' : ' n’a'} pas pu tourner aujourd’hui ({j.erreurs.map((x) => x.detecteur).join(', ')}) ; les autres éléments sont justes.
        </p>
      )}

      {(n.aClasser > 0 || n.aVerifier > 0) && (
        <>
          <h2 className="titre-section sec-h">Ce qui demande un geste</h2>
          <div className="stack">
            {n.aClasser > 0 && <Ligne href="/classer" titre="Classer les dépenses" note={`${n.aClasser} opération(s) sans catégorie`} />}
            {n.aVerifier > 0 && <Ligne href="/deposer/verifier" titre="À vérifier" note={`${n.aVerifier} cas que l’app n’a pas pu trancher seule`} />}
          </div>
        </>
      )}
      </div>
    </div>
  )
}
