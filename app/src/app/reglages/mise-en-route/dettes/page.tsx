// Étape 4 : vos dettes. Pour chacune : ce qu'elle représente, son taux, son paiement (vu sur vos relevés quand c'est
// possible) et son terme : une date de fin, ou « taux variable, sans terme ». Enregistré dans Réglages › Comptes.
import { montant } from '@/lib/format'
import { ROLES_DETTE, type RoleDette } from '@/lib/simulateur/base'
import { LIBELLES_DETTE } from '@/lib/mise-en-route'
import { CadreEtape, Champ, Trouve, v } from '../commun'
import { ChoixTerme } from '../champs'

export const dynamic = 'force-dynamic'

export default async function Dettes({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const sp = await searchParams
  return (
    <CadreEtape cle="dettes" sp={sp}>
      {(b) => {
        const h = b.hypotheses
        const dettes = b.dettes.filter((d) => d.type !== 'carte')
        const cartes = b.dettes.filter((d) => d.type === 'carte')
        if (!b.dettes.length) return <p className="corps">Aucune dette sur vos derniers relevés.</p>
        return (
          <div className="stack">
            {dettes.map((d) => {
              const aTerme = d.type === 'hypotheque' || d.type === 'pret'
              return (
                <section key={d.compteId} className="b-card mer-bloc">
                  <div className="mer-tete-source">
                    <div className="titre-carte">{d.nom}</div>
                    <span className="note b-muted">Solde : {montant(d.solde)}</span>
                  </div>
                  <label className="champ">
                    <span>C’est…</span>
                    <input type="hidden" name={`roleDette-propose:${d.compteId}`} value={d.role} />
                    <select className="inp" name={`roleDette:${d.compteId}`} defaultValue={d.role} style={{ maxWidth: 360 }}>
                      {(Object.keys(ROLES_DETTE) as RoleDette[]).map((r) => <option key={r} value={r}>{LIBELLES_DETTE[r]}</option>)}
                    </select>
                  </label>
                  <div className="duo mer-duo">
                    <Champ nom={`taux:${d.compteId}`} libelle="Taux d’intérêt" valeur={v(d.taux)} unite="%" largeur={140} aide={d.taux == null ? 'Sur le dernier relevé du prêt ou dans l’appli de la banque.' : undefined} />
                    <label className="champ">
                      <span>Le taux est…</span>
                      <select className="inp" name={`typeTaux:${d.compteId}`} defaultValue={d.typeTaux ?? ''} style={{ maxWidth: 200 }}>
                        <option value="">je ne sais pas</option>
                        <option value="fixe">fixe</option>
                        <option value="variable">variable</option>
                      </select>
                    </label>
                  </div>
                  {d.paiementVu ? (
                    <Trouve libelle="Paiement vu sur vos relevés" valeur={`${montant(d.paiement)} par mois`} source="les 4 derniers paiements" />
                  ) : d.type !== 'marge' ? (
                    <Champ nom={`paiement:${d.compteId}`} libelle="Paiement par mois" valeur={d.paiement ? String(Math.round(d.paiement) / 100).replace('.', ',') : ''} unite="$" largeur={180} aide={d.paiement ? 'Entré dans Réglages › Comptes.' : 'Aucun paiement trouvé sur vos relevés.'} />
                  ) : null}
                  {aTerme && <ChoixTerme id={d.compteId} nom={d.nom} finTerme={d.finTerme} sansTerme={!d.finTerme && d.typeTaux === 'variable'} />}
                </section>
              )
            })}
            {b.dettes.some((d) => d.role === 'courtage') && (
              <Champ nom="courtageTaux" libelle="Taux d’un emprunt sur un compte de placement, s’il n’a pas de taux connu" valeur={v(h.courtageTaux)} unite="%" largeur={140} />
            )}
            {cartes.length > 0 && <p className="note b-muted" style={{ margin: 0 }}>Les cartes de crédit ({cartes.map((c) => c.nom).join(', ')}) sont payées chaque mois : la projection ne les compte pas comme une dette qui dure.</p>}
          </div>
        )
      }}
    </CadreEtape>
  )
}
