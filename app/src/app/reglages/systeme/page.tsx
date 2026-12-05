import fs from 'node:fs'
import Database from 'better-sqlite3'
import { Retour, Tete } from '@/components/ui'
import { cheminBase, modeDemo } from '@/lib/db'
import { modeIdentite } from '@/lib/identite'
import { compter, journalRecent } from '@/lib/requetes'
import { dateHeure } from '@/lib/format'
import { etatRejeu, sauvegardes } from '@/lib/rejeu/reprise'
import { annulerModification, reprendreLeRejeu, restaurerSauvegarde } from '../actions'
import { Message } from '../Message'
import paquet from '../../../../package.json'

const QUI: Record<string, string> = { systeme: 'Boussole', mcp: 'Claude (MCP)' }

export default async function Systeme({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const sp = await searchParams
  const n = compter()
  const j = journalRecent(100)
  const taille = fs.existsSync(cheminBase()) ? fs.statSync(cheminBase()).size : 0
  const rejeu = modeDemo() ? null : etatRejeu(Database)
  const copies = modeDemo() ? [] : sauvegardes()
  return (
    <>
      <Retour href="/reglages" libelle="Réglages" />
      <Tete titre={`Version ${paquet.version}, ${n.operations} opérations, ${n.journal} modifications au journal`} />
      <Message {...sp} />
      <div className="b-card">
        <table className="t">
          <tbody>
            <tr><td>Base</td><td>{cheminBase()} ({(taille / 1024).toFixed(0)} ko){modeDemo() ? ' · démo' : ''}</td></tr>
            <tr><td>Identité</td><td>{modeIdentite() === 'dev' ? 'Mode développement (aucun en-tête Tailscale lu)' : 'Tailscale'}</td></tr>
            <tr><td>Comptes</td><td>{n.comptes}</td></tr>
          </tbody>
        </table>
      </div>

      {rejeu && (
        <>
          <h2 className="titre-section sec-h">Vos relevés du rejeu</h2>
          <div className="b-card">
            <p className="corps">
              Rejeu du {dateHeure(rejeu.quand)} : {rejeu.documents} fichiers, dont {rejeu.publies} relevés publiés, {rejeu.comptes} comptes et {rejeu.operations} opérations
              {rejeu.aVerifier ? `, ${rejeu.aVerifier} cas à vérifier` : ''}{rejeu.echecs ? `, ${rejeu.echecs} lecture(s) impossible(s)` : ''}.
            </p>
            <p className="corps b-muted">
              Les reprendre remplace les comptes, documents et opérations de l’app par ceux du rejeu, sans relire ni repayer Claude. Vos membres, biens, catégories, règles,
              scénarios et réglages restent. Votre base actuelle est d’abord sauvegardée en entier : vous pouvez la restaurer ci-dessous.
            </p>
            <form action={reprendreLeRejeu} style={{ display: 'grid', gap: 12, marginTop: 8 }}>
              <label className="corps" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input type="checkbox" name="compris" /> Je remplace les comptes et opérations actuels de l’app par ceux du rejeu
              </label>
              <div className="b-actions"><button className="b-btn b-btn--pri" type="submit">Reprendre ces relevés</button></div>
            </form>
          </div>
        </>
      )}
      {copies.length > 0 && (
        <>
          <h2 className="titre-section sec-h">Sauvegardes</h2>
          <div className="b-card" style={{ padding: '4px 16px' }}>
            <table className="t">
              <tbody>
                {copies.map((c) => (
                  <tr key={c.nom}>
                    <td style={{ whiteSpace: 'nowrap' }}>{dateHeure(c.quand)}</td>
                    <td>{c.nom} ({(c.taille / 1024).toFixed(0)} ko)</td>
                    <td className="n">
                      <form action={restaurerSauvegarde}>
                        <input type="hidden" name="nom" value={c.nom} />
                        <button className="b-btn b-btn--quiet" type="submit" style={{ minHeight: 36 }}>Restaurer</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h2 className="titre-section sec-h">Journal des modifications</h2>
      {!j.length ? (
        <p className="corps b-muted">Aucune modification pour l’instant. Changez un compte, un bien ou une catégorie : il apparaîtra ici, avec « Annuler ».</p>
      ) : (
        <div className="b-card" style={{ padding: '4px 16px' }}>
          <table className="t journal">
            <thead><tr><th>Quand</th><th>Quoi</th><th>Qui</th><th></th></tr></thead>
            <tbody>
              {j.map((e) => (
                <tr key={e.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{dateHeure(e.quand)}</td>
                  <td>{e.resume}{e.annulePar ? <span className="note b-muted"> · annulé</span> : null}</td>
                  <td>{QUI[e.qui] ?? e.qui.charAt(0).toUpperCase() + e.qui.slice(1)}</td>
                  <td className="n">
                    {!e.annulePar && e.action !== 'annuler' && e.action !== 'reprendre' && (
                      <form action={annulerModification}>
                        <input type="hidden" name="journalId" value={e.id} />
                        <button className="b-btn b-btn--quiet" type="submit" style={{ minHeight: 36 }}>Annuler</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
