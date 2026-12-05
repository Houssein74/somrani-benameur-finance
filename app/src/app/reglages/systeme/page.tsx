import fs from 'node:fs'
import { Retour, Tete } from '@/components/ui'
import { cheminBase, modeDemo } from '@/lib/db'
import { modeIdentite } from '@/lib/identite'
import { compter, journalRecent } from '@/lib/requetes'
import { dateHeure } from '@/lib/format'
import { annulerModification } from '../actions'
import { Message } from '../Message'
import paquet from '../../../../package.json'

const QUI: Record<string, string> = { systeme: 'Boussole', mcp: 'Claude (MCP)' }

export default async function Systeme({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const sp = await searchParams
  const n = compter()
  const j = journalRecent(100)
  const taille = fs.existsSync(cheminBase()) ? fs.statSync(cheminBase()).size : 0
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
                    {!e.annulePar && e.action !== 'annuler' && (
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
