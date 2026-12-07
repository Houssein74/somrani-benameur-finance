// Aujourd'hui : trois réponses, dans cet ordre (constat B6 de la revue) : ce mois-ci, où on s'en va, à faire.
import Link from 'next/link'
import { Etiquette, Fiabilite, Icone, Ligne, Tete } from '@/components/ui'
import { Message } from '@/app/reglages/Message'
import { Carte, Reponse } from '@/components/aujourdhui'
import { bd, type BD } from '@/lib/db'
import { aujourdhui, enJeu, ouverts, sensDe, type Element } from '@/lib/aujourdhui/moteur'
import { rediger } from '@/lib/aujourdhui/redaction'
import { aujourdhuiLocal } from '@/lib/aujourdhui/dates'
import { ensemble } from '@/lib/ensemble'
import { resumeCouverture } from '@/lib/couverture'
import { construireBase } from '@/lib/simulateur/base'
import { preReglages } from '@/lib/simulateur/scenarios'
import { lancer } from '@/lib/simulateur/moteur'
import { compter, nbAVerifier } from '@/lib/requetes'
import { montant, nomMoisAnnee } from '@/lib/format'

/** Où finir de renseigner la projection. La mise en route guidée (C7 de la revue) prendra cette place. */
const LIEN_MISE_EN_ROUTE = '/reglages/mise-en-route'

/** Un montant de projection (en dollars) arrondi au millier : la projection n'est pas plus précise. */
const auMillier = (dollars: number) => montant(Math.round(dollars / 1000) * 100_000)

/** Vos mesures contre rien ne change : la dette à la retraite, comme le simulateur la calcule. */
function trajectoire(t: BD, date: string) {
  try {
    const b = construireBase(t, date)
    if (!b) return null
    const [mesures, rien] = preReglages(b)
    const avec = lancer(b.base, mesures.p)
    // `libre` est un nombre de mois depuis le départ de la projection : on le rend en année.
    const libreAn = avec.S.libre != null ? avec.S.cal.yrOf(avec.S.libre) : null
    return { avec: avec.k, libreAn, sans: lancer(b.base, rien.p).k, manques: b.manques.length }
  } catch (e) {
    console.error('[aujourdhui] projection impossible :', e)
    return 'erreur' as const
  }
}

export default async function Aujourdhui({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const sp = await searchParams
  const b = bd()
  const date = aujourdhuiLocal()
  const n = { ...compter(), aVerifier: nbAVerifier() }
  const jour = new Intl.DateTimeFormat('fr-CA', { weekday: 'long', day: 'numeric', month: 'long', timeZone: process.env.TZ || 'America/Toronto' }).format(new Date())
  const titreJour = jour.charAt(0).toUpperCase() + jour.slice(1)
  const enHaut = (
    <div className="topline">
      <span className="note">Aujourd’hui</span>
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

  const j = aujourdhui(b, date)
  // Claude rédige en arrière-plan ; l'écran montre le gabarit en attendant (jamais bloqué par l'IA).
  void rediger(b, j.affiches).catch(() => undefined)
  const ej = enJeu(ouverts(j))

  // 1. Ce mois-ci : le dernier mois clos. Si ses relevés ne sont pas encore tous arrivés (le cycle d'un compte n'est
  // pas fini : rien n'est en retard), on montre le dernier mois complet et on dit que l'autre est en attente.
  const e = ensemble(b, date)
  const cFin = e?.periode.couverture.find((x) => x.mois === e.periode.fin)
  const enAttente = cFin?.etat === 'incomplet' && cFin.manquants.length > 0 && cFin.manquants.every((m) => m.attendu)
  const completPrec = enAttente ? [...(e?.periode.couverture ?? [])].reverse().find((x) => x.etat === 'complet') : undefined
  const moisMontre = completPrec?.mois ?? e?.periode.fin
  const dernier = e?.parMois.find((x) => x.mois === moisMontre) ?? e?.parMois.at(-1)
  const cMois = e?.periode.couverture.find((x) => x.mois === moisMontre)
  const resume = cMois ? resumeCouverture([cMois]) : null

  // 2. Où on s'en va.
  const tr = trajectoire(b, date)

  // 3. À faire : les éléments du jour, en deux groupes.
  const aPayer = j.affiches.filter((x) => sensDe(x.c) !== 'gagner')
  const aGagner = j.affiches.filter((x) => sensDe(x.c) === 'gagner')
  const autres = j.horsDesCinq.length + j.sousLeSeuil.length
  const groupe = (titre: string, liste: Element[], depart: number) =>
    liste.length > 0 && (
      <div className="auj-groupe">
        <h3 className="auj-groupe-titre">{titre}</h3>
        <div className="auj-items">
          {liste.map((x, i) => (
            <Carte key={x.id} e={x} rang={depart + i + 1} aujourdhui={date} retour="/" />
          ))}
        </div>
      </div>
    )

  return (
    <div className="auj-page">
      <Tete enHaut={enHaut} titre={titreJour} />
      <Message ok={sp.ok} erreur={sp.erreur} />

      <div className="auj-reps">
        <Reponse sur={e && moisMontre ? `${completPrec ? 'Dernier mois complet' : 'Ce mois-ci'} · ${nomMoisAnnee(moisMontre)}` : 'Ce mois-ci'} id="rep-mois">
          {!e || !dernier ? (
            <p className="auj-rep-phrase">Pas encore de mois complet dans vos relevés.</p>
          ) : cMois?.etat === 'vide' ? (
            <p className="auj-rep-phrase">Pas encore de relevé pour {nomMoisAnnee(moisMontre ?? e.periode.fin)}.</p>
          ) : (
            // La même mesure que Vue d'ensemble et Entrées et sorties (phraseFlux) : le flux, ici celui du dernier mois clos.
            <p className="auj-rep-phrase" data-flux={dernier.flux}>
              {dernier.flux === 0 ? (
                <>Vous avez dépensé exactement vos revenus.</>
              ) : (
                <>Vous avez dépensé <b className="b-num">{montant(Math.abs(dernier.flux))}</b> de {dernier.flux < 0 ? 'plus' : 'moins'} que vos revenus.</>
              )}
            </p>
          )}
          {resume && <Fiabilite resume={resume} />}
          {completPrec && cFin && <Fiabilite resume={resumeCouverture([cFin])} />}
          <Link className="auj-rep-lien" href="/ensemble">
            Vue d’ensemble des 12 mois
          </Link>
        </Reponse>

        <Reponse sur="Où on s’en va" id="rep-trajectoire">
          {tr === 'erreur' || tr == null ? (
            <p className="auj-rep-phrase">{tr === 'erreur' ? 'La projection n’a pas pu être calculée aujourd’hui.' : 'La projection attend vos premiers renseignements.'}</p>
          ) : (
            <>
              <p className="auj-rep-phrase" data-dette-mesures={Math.round(tr.avec.detteRetraite)}>
                Avec vos mesures,{' '}
                {tr.avec.detteRetraite > 0 ? (
                  <>
                    <b className="b-num">{auMillier(tr.avec.detteRetraite)}</b> de dette à la retraite.
                  </>
                ) : (
                  <>aucune dette à la retraite{tr.libreAn ? `, plus de dette dès ${tr.libreAn}` : ''}.</>
                )}{' '}
                <span className="auj-rep-sans">
                  Si rien ne change : {tr.sans.detteRetraite > 0 ? <b className="b-num">{auMillier(tr.sans.detteRetraite)}</b> : 'aucune dette non plus'}.
                </span>
              </p>
              <p className="auj-rep-tag">
                <Etiquette type="estime" />
              </p>
            </>
          )}
          {tr != null && tr !== 'erreur' && tr.manques > 0 && (
            <Link className="auj-rep-lien" href={LIEN_MISE_EN_ROUTE}>
              Terminer la mise en route : {tr.manques} renseignement{tr.manques > 1 ? 's' : ''} {tr.manques > 1 ? 'manquent' : 'manque'}
            </Link>
          )}
          <Link className="auj-rep-lien" href="/patrimoine/simulateur">
            Ouvrir le simulateur
          </Link>
        </Reponse>
      </div>

      <section className="auj-afaire" aria-labelledby="rep-afaire">
        <div className="auj-afaire-tete">
          <h2 className="titre-section" id="rep-afaire">
            À faire
          </h2>
          <span className="note b-muted">Mis à jour ce matin</span>
        </div>
        {j.affiches.length ? (
          <>
            {groupe('À payer ou à régler bientôt', aPayer, 0)}
            {groupe('À gagner', aGagner, aPayer.length)}
          </>
        ) : (
          <p className="note b-muted">Rien à faire aujourd’hui : aucune échéance dans les 30 jours et rien d’inhabituel dans vos relevés.</p>
        )}
        <Ligne
          href="/insights"
          titre="Tout ce qui est en cours"
          note={
            <span data-a-gagner={ej.aGagner}>
              {ej.aGagner ? `${montant(ej.aGagner)} par an à gagner` : 'Rien à gagner pour l’instant'}
              {ej.aPayer ? ` · ${montant(ej.aPayer)} à payer` : ''}
              {autres ? ` · ${autres} autre${autres > 1 ? 's' : ''} élément${autres > 1 ? 's' : ''}` : ''}
            </span>
          }
        />
        {j.erreurs.length > 0 && (
          <p className="note b-muted">
            {j.erreurs.length} vérification{j.erreurs.length > 1 ? 's n’ont' : ' n’a'} pas pu se faire aujourd’hui ; les autres éléments sont justes.
          </p>
        )}
      </section>

      {(n.aClasser > 0 || n.aVerifier > 0) && (
        <section className="auj-gestes">
          <h2 className="titre-section sec-h">Ce qui demande un geste</h2>
          <div className="stack">
            {n.aClasser > 0 && <Ligne href="/classer" titre="Classer les dépenses" note={`${n.aClasser} opération(s) sans catégorie`} />}
            {n.aVerifier > 0 && <Ligne href="/deposer/verifier" titre="À vérifier" note={`${n.aVerifier} cas que l’app n’a pas pu trancher seule`} />}
          </div>
        </section>
      )}
    </div>
  )
}
