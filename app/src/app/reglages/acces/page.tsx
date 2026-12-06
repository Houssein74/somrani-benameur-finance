import { headers } from 'next/headers'
import { desc } from 'drizzle-orm'
import { Retour, Tete } from '@/components/ui'
import { Section } from '@/components/analyse'
import { Message } from '@/app/reglages/Message'
import '@/styles/aujourdhui.css'
import { bd } from '@/lib/db'
import * as s from '@/lib/db/schema'
import { membres } from '@/lib/requetes'
import { visites } from '@/lib/acces'
import { etatJeton } from '@/lib/mcp/jeton'
import { OUTILS } from '@/lib/mcp/outils'
import { revoquerJetonAction } from './actions'
import { NouveauJeton } from './NouveauJeton'

const quand = (iso: string) => new Date(iso).toLocaleString('fr-CA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
function ilYa(iso: string) {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000)
  if (min < 2) return 'à l’instant'
  if (min < 60) return `il y a ${min} min`
  if (min < 48 * 60) return `il y a ${Math.round(min / 60)} h`
  return `le ${quand(iso)}`
}
const RESULTAT = { ok: 'ok', erreur: 'erreur', refus: 'refusé' } as const

export default async function Acces({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const sp = await searchParams
  const h = await headers()
  const hote = h.get('x-forwarded-host') ?? h.get('host') ?? 'boussole'
  const proto = h.get('x-forwarded-proto') ?? (hote.startsWith('localhost') || hote.startsWith('127.') ? 'http' : 'https')
  const adresse = `${proto}://${hote}/mcp`
  const b = bd()
  const vus = visites(b)
  const jeton = etatJeton()
  const journal = b.select().from(s.appelMcp).orderBy(desc(s.appelMcp.id)).limit(50).all()
  const config = JSON.stringify(
    { mcpServers: { boussole: { command: 'npx', args: ['-y', 'mcp-remote', adresse, '--transport', 'http-only', '--header-file', 'CHEMIN/VERS/boussole-mcp.txt'] } } },
    null,
    2,
  )
  return (
    <>
      <Retour href="/reglages" libelle="Réglages" />
      <Tete titre="Accès et Claude Desktop" contexte="Qui entre, et comment Claude Desktop lit vos données." />
      <Message ok={sp.ok} erreur={sp.erreur} />

      <Section titre="Membres (identité Tailscale)" sous="Mêmes droits pour les deux. Une requête sans identité Tailscale reçoit un refus. Pour couper un appareil : console Tailscale.">
        <div className="b-card">
          {membres().map((m) => {
            const v = vus.get(m.id)
            return (
              <div key={m.id} className="auj-ligne">
                <span className="corps">
                  <strong>{m.nom}</strong>{' '}
                  <span className="b-muted">· {v ? `${v.appareil ? `${v.appareil}, ` : ''}vu ${ilYa(v.vuLe)}` : 'jamais vu'}</span>
                </span>
                <span className={`b-chip${m.actif ? ' b-chip--good' : ''}`}>{m.actif ? 'actif' : 'en attente'}</span>
              </div>
            )
          })}
        </div>
      </Section>

      <Section titre="Claude Desktop (MCP)" sous="Pour poser vos questions libres dans Claude Desktop. C’est un complément : chaque réponse vient des mêmes calculs que les écrans.">
        <div className="b-card">
          <div className="auj-ligne">
            <span className="corps">Adresse</span>
            <code>{adresse}</code>
          </div>
          <div className="auj-ligne">
            <span className="corps">Mode</span>
            <span className="corps">lecture seule ({OUTILS.length} outils)</span>
          </div>
          <div className="auj-ligne">
            <span className="corps">Écritures (recatégoriser, règle, note)</span>
            <span className="b-chip">désactivées</span>
          </div>
          <div className="auj-ligne">
            <span className="corps">Jeton</span>
            <span className="corps">{jeton ? `•••• créé ${jeton.cree ? `le ${quand(jeton.cree)}` : ''}${jeton.par ? ` par ${jeton.par}` : ''}` : 'aucun : Claude Desktop ne peut pas lire Boussole'}</span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12, alignItems: 'flex-start' }}>
            <NouveauJeton existe={!!jeton} />
            {jeton && (
              <form action={revoquerJetonAction}>
                <button className="b-btn b-btn--quiet">Révoquer</button>
              </form>
            )}
          </div>
        </div>
        <details className="b-card" style={{ marginTop: 12 }}>
          <summary className="titre-carte" style={{ cursor: 'pointer' }}>Config Claude Desktop</summary>
          <p className="corps">
            Dans <code>claude_desktop_config.json</code> du portable (qui doit être sur le tailnet). Le fichier d’en-têtes contient une seule ligne, celle affichée à la création du jeton.
          </p>
          <code className="auj-code">{config}</code>
          <p className="note b-muted">Remplacez CHEMIN/VERS par le dossier où vous gardez le fichier d’en-têtes. Le jeton n’est jamais dans cette config.</p>
        </details>
      </Section>

      <Section titre="Ce que Claude Desktop a lu" sous="Les 50 derniers appels. Les réponses ne sont pas gardées, seulement l’outil, la demande et le nombre de lignes.">
        <div className="b-card tw">
          {journal.length ? (
            <table className="auj-table">
              <thead>
                <tr>
                  <th>Quand</th>
                  <th>Outil</th>
                  <th className="cache-n">Demande</th>
                  <th className="n">Lignes</th>
                  <th>Issue</th>
                </tr>
              </thead>
              <tbody>
                {journal.map((a) => (
                  <tr key={a.id}>
                    <td className="note">
                      {quand(a.quand)} · {a.qui}
                    </td>
                    <td>
                      <code>{a.outil}</code>
                    </td>
                    <td className="cache-n note">{a.demande && a.demande !== '{}' ? a.demande : '—'}</td>
                    <td className="n b-num">{a.lignes ?? '—'}</td>
                    <td className="note">{RESULTAT[a.resultat]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="corps b-muted" style={{ margin: 0 }}>Aucun appel pour l’instant.</p>
          )}
        </div>
      </Section>
    </>
  )
}
