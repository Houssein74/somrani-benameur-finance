import { desc, eq, sql } from 'drizzle-orm'
import { Retour, Tete } from '@/components/ui'
import { bd } from '@/lib/db'
import * as s from '@/lib/db/schema'
import { finDeCle, lireCle } from '@/lib/ia/cle'
import { depenseDuMois, MODELES, modele, plafond } from '@/lib/ia/reglages'
import { dateHeure } from '@/lib/format'
import { Message } from '../Message'
import { effacerCleAction, enregistrerCleAction, lireGardesAction, reglerAction } from './actions'

const usd = (n: number) => `${n.toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $ US`

export default async function ReglagesClaude({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const sp = await searchParams
  const b = bd()
  const cle = lireCle()
  const m = modele(b)
  const max = plafond(b)
  const mois = depenseDuMois(b)
  const gardes = b.select({ n: sql<number>`count(*)` }).from(s.document).where(eq(s.document.statut, 'non_lu')).get()?.n ?? 0
  const appels = b
    .select({ a: s.appelIa, nom: s.document.nomOriginal })
    .from(s.appelIa)
    .leftJoin(s.document, eq(s.document.id, s.appelIa.documentId))
    .orderBy(desc(s.appelIa.id))
    .limit(20)
    .all()
  return (
    <>
      <Retour href="/reglages" libelle="Réglages" />
      <Tete
        titre={cle ? `Claude lit vos documents : ${usd(mois)} ce mois-ci` : 'Claude ne lit pas encore vos documents'}
        contexte={cle ? `Plafond ${usd(max)} par mois. Au-delà, les documents attendent le mois suivant.` : 'Sans clé, les placements, prêts, relevés de retraite et captures sont gardés sans être lus.'}
      />
      <Message {...sp} />

      <h2 className="titre-section sec-h">Clé de l’API</h2>
      <div className="b-card" style={{ padding: 16 }}>
        {cle ? (
          <>
            <p className="corps" style={{ marginTop: 0 }}>Clé enregistrée, se terminant par <strong>{finDeCle(cle)}</strong>. Elle reste sur ce serveur et n’est jamais réaffichée.</p>
            <form action={effacerCleAction}><button className="b-btn b-btn--quiet" type="submit">Effacer la clé</button></form>
          </>
        ) : (
          <form action={enregistrerCleAction} className="form">
            <label className="champ">
              <span>Clé (commence par sk-ant-)</span>
              <input className="inp" name="cle" type="password" autoComplete="off" spellCheck={false} required />
            </label>
            <p className="note b-muted">Boussole l’essaie avant de la garder (sans rien envoyer), puis lit les documents gardés.</p>
            <div className="b-actions"><button className="b-btn b-btn--pri" type="submit">Enregistrer et essayer</button></div>
          </form>
        )}
      </div>

      <h2 className="titre-section sec-h">Modèle et plafond</h2>
      <form action={reglerAction} className="b-card form" style={{ padding: 16 }}>
        {Object.entries(MODELES).map(([id, x]) => (
          <label key={id} className="champ" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <input type="radio" name="modele" value={id} defaultChecked={id === m} />
            <span><strong>{x.nom}</strong><br /><span className="note b-muted">{x.note}</span></span>
          </label>
        ))}
        <label className="champ">
          <span>Plafond par mois ($ US)</span>
          <input className="inp" name="plafond" inputMode="decimal" defaultValue={String(max).replace('.', ',')} />
        </label>
        <div className="b-actions"><button className="b-btn b-btn--sec" type="submit">Enregistrer</button></div>
      </form>

      {cle && gardes > 0 && (
        <form action={lireGardesAction} style={{ marginTop: 12 }}>
          <button className="b-btn b-btn--pri b-btn--block" type="submit">Lire les {gardes} document(s) gardé(s)</button>
        </form>
      )}

      <h2 className="titre-section sec-h">Dernières lectures</h2>
      {!appels.length ? (
        <p className="corps b-muted">Aucune pour l’instant.</p>
      ) : (
        <div className="b-card" style={{ padding: '4px 16px' }}>
          <table className="t">
            <thead><tr><th>Quand</th><th>Document</th><th>Modèle</th><th className="n">Coût</th></tr></thead>
            <tbody>
              {appels.map(({ a, nom }) => (
                <tr key={a.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{dateHeure(a.quand)}</td>
                  <td>{nom ?? (a.documentId ? '—' : 'Classement des marchands')}{a.resultat !== 'ok' ? <span className="note b-muted"> · {a.resultat === 'refus' ? 'refusé' : 'échec'}</span> : null}</td>
                  <td>{MODELES[a.modele as keyof typeof MODELES]?.nom ?? a.modele}</td>
                  <td className="n">{usd(a.coutMicro / 1_000_000)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="note b-muted" style={{ marginTop: 12 }}>
        Chaque document est envoyé à Anthropic le temps de la lecture. Boussole n’en garde que ce qu’elle a lu, numéros masqués.
      </p>
    </>
  )
}
