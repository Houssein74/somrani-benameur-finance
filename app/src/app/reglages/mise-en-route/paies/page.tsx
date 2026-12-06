// Étape 2 : vos paies. Ce que l'app a trouvé dans vos dépôts, ce qu'elle en retient, et le rôle de chaque source.
// C'est ici que vous vérifiez vous-mêmes les chiffres des paies (jours de paie, paie habituelle, salaire annuel, boni).
import { dateCourte, montant } from '@/lib/format'
import { ROLES, type Role } from '@/lib/simulateur/base'
import { libelleRole } from '@/lib/mise-en-route'
import { CadreEtape, Trouve } from '../commun'

export const dynamic = 'force-dynamic'

const PAIES: Role[] = ['bn', 'hec', 'mcgill']

export default async function Paies({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const sp = await searchParams
  return (
    <CadreEtape cle="paies" sp={sp}>
      {(b) => {
        const h = b.hypotheses
        const sources = b.sources.filter((x) => x.total > 0)
        if (!sources.length) return <p className="corps">Aucun dépôt dans vos 12 derniers mois de relevés.</p>
        return (
          <div className="stack">
            {b.manques.some((m) => m.champ === 'roles') && <input type="hidden" name="roles-confirmer" value="1" />}
            <p className="note b-muted" style={{ margin: 0 }}>Les {sources.length} sources de dépôts de vos 12 derniers mois. Un gros dépôt isolé (boni, unités d’actions) est mis à part et ne gonfle pas la paie.</p>
            {sources.map((x) => {
              const paie = PAIES.includes(x.role)
              return (
                <section key={x.cle} className="b-card mer-bloc">
                  <div className="mer-tete-source">
                    <div className="titre-carte">{x.nom}</div>
                    {x.categorie && <span className="note b-muted">{x.categorie}</span>}
                  </div>
                  <div className="mer-trouves">
                    {paie && x.joursPaie > 0 && <Trouve libelle="Jours de paie sur 12 mois" valeur={x.joursPaie} source="comptés dans vos relevés" />}
                    {paie && x.paieHabituelle > 0 && <Trouve libelle="Paie habituelle" valeur={montant(x.paieHabituelle)} source="la médiane des 6 dernières paies" />}
                    {paie && x.rythme != null && <Trouve libelle="Salaire annuel retenu (net)" valeur={montant(x.rythme)} source="paie habituelle × jours de paie" />}
                    <Trouve libelle="Reçu sur 12 mois" valeur={montant(x.total)} source={x.exceptionnels.length ? `dont ${montant(x.regulier)} régulier` : 'tout régulier'} />
                  </div>
                  {x.exceptionnels.length > 0 && (
                    <div className="note">
                      {paie ? 'Mis à part (boni, unités d’actions)' : 'Gros dépôts mis à part'} :{' '}
                      {x.exceptionnels.map((e) => `${dateCourte(e.date)} ${montant(e.cents)}${e.contientPaie ? ' (sans la paie versée le même jour)' : ''}`).join(' ; ')}.
                    </div>
                  )}
                  {x.moisCouverts && <div className="note b-muted">Cette source ne couvre que {String(x.moisCouverts).replace('.', ',')} mois : son rythme annuel est extrapolé.</div>}
                  <label className="champ">
                    <span>C’est…</span>
                    <input type="hidden" name={`role-propose:${x.cle}`} value={x.role} />
                    <select className="inp" name={`role:${x.cle}`} defaultValue={x.role} style={{ maxWidth: 360 }}>
                      {(Object.keys(ROLES) as Role[]).map((r) => <option key={r} value={r}>{libelleRole(r, h)}</option>)}
                    </select>
                    <small className="note b-muted">{x.choisi ? 'Votre choix.' : 'Proposé par l’app d’après le texte du dépôt : confirmez ou changez.'}</small>
                  </label>
                </section>
              )
            })}
          </div>
        )
      }}
    </CadreEtape>
  )
}
