import Link from 'next/link'
import { Retour, Tete } from '@/components/ui'
import { Section } from '@/components/analyse'
import { Message } from '@/app/reglages/Message'
import '@/styles/aujourdhui.css'
import { essaiWebhookAction, reglagesAffichageAction, reglerDetecteurAction, webhookAction } from './actions'
import { bd } from '@/lib/db'
import { DETECTEURS } from '@/lib/aujourdhui/detecteurs'
import { lireReglages, reglagesDetecteurs } from '@/lib/aujourdhui/moteur'
import { urlMasquee, urlWebhook } from '@/lib/rappels/webhook'

const v2 = (x: number) => (Math.round(x * 100) / 100).toString().replace('.', ',')

export default async function Detecteurs({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const sp = await searchParams
  const b = bd()
  const regs = reglagesDetecteurs(b)
  const r = lireReglages(b)
  const w = urlWebhook()
  return (
    <>
      <Retour href="/reglages" libelle="Réglages" />
      <Tete titre="Ce que l’app surveille" contexte="Ce qui peut apparaître dans Aujourd’hui, et quand. « Ne plus me montrer ce genre de chose » divise le poids par 2 et multiplie le seuil par 1,5 ; ici, tout se règle et se remet par défaut." />
      <Message ok={sp.ok} erreur={sp.erreur} />

      <Section titre="Les 16 détecteurs" id="detecteurs" sous="Chacun est une règle ou une statistique testable ; Claude n’écrit que la phrase.">
        <div className="b-card auj-dets">
          {DETECTEURS.map((d) => {
            const x = regs.get(d.id)!
            const change = x.poids !== 1 || x.multiplicateurSeuil !== 1 || !x.actif
            return (
              <div className="auj-det" key={d.id}>
                <div className="auj-det-corps">
                  <span className="titre-carte">{d.nom}{!x.actif && ' (arrêté)'}</span>
                  <span className="note b-muted">Quand : {d.seuil}</span>
                  <span className="note b-muted">Impact : {d.impact}{x.note ? ` · ${x.note}` : ''}</span>
                </div>
                <div className="auj-det-reglages">
                  <span className="b-chip">poids {v2(x.poids)}</span>
                  <span className="b-chip">seuil × {v2(x.multiplicateurSeuil)}</span>
                </div>
                <details>
                  <summary className="b-btn b-btn--sec">Régler</summary>
                  <form action={reglerDetecteurAction} className="auj-form">
                    <input type="hidden" name="detecteur" value={d.id} />
                    <label>
                      Poids (0 à 2)
                      <input className="inp" name="poids" defaultValue={v2(x.poids)} inputMode="decimal" />
                    </label>
                    <label>
                      Seuil × (1 = par défaut)
                      <input className="inp" name="seuil" defaultValue={v2(x.multiplicateurSeuil)} inputMode="decimal" />
                    </label>
                    <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <input type="checkbox" name="actif" defaultChecked={x.actif} /> Actif
                    </label>
                    <button className="b-btn b-btn--pri">Enregistrer</button>
                    {change && (
                      <button className="b-btn b-btn--quiet" name="defaut" value="1">
                        Remettre par défaut
                      </button>
                    )}
                  </form>
                </details>
              </div>
            )
          })}
        </div>
      </Section>

      <Section titre="Affichage" id="affichage">
        <form action={reglagesAffichageAction} className="b-card auj-form">
          <label>
            Score minimum
            <input className="inp" name="scoreMin" defaultValue={v2(r.scoreMin)} inputMode="decimal" />
          </label>
          <label>
            Éléments au plus
            <input className="inp" name="max" defaultValue={r.max} inputMode="numeric" />
          </label>
          <label>
            Notifier à partir de l’urgence
            <select className="inp" name="notifUrgence" defaultValue={String(r.notifUrgence)}>
              <option value="1">1,0 : 7 jours ou moins, ou date passée</option>
              <option value="0.7">0,7 : aussi les mois qui viennent de se clore</option>
              <option value="2">jamais</option>
            </select>
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" name="redaction" defaultChecked={r.redaction} /> Phrases rédigées par Claude (sinon, gabarits)
          </label>
          <button className="b-btn b-btn--pri">Enregistrer</button>
        </form>
      </Section>

      <Section titre="Notifications sur vos téléphones" id="notifications" sous="Par un webhook de Home Assistant, qui notifie vos téléphones. Le texte ne contient jamais de montant : « Boussole : 2 éléments aujourd’hui ».">
        <div className="b-card">
          <p className="corps" style={{ marginTop: 0 }}>
            {w ? (
              <>
                Adresse : <code>{urlMasquee(w.url)}</code> ({w.source === 'option' ? 'option webhook_url du module' : 'saisie ici'}).
              </>
            ) : (
              'Aucune adresse : les éléments restent dans l’app, sans notification.'
            )}
          </p>
          <form action={webhookAction} className="auj-form">
            <label>
              Adresse du webhook Home Assistant
              <input className="inp" name="url" type="url" placeholder="http://homeassistant:8123/api/webhook/…" autoComplete="off" />
            </label>
            <button className="b-btn b-btn--pri">Enregistrer</button>
            {w?.source === 'app' && (
              <button className="b-btn b-btn--quiet" name="effacer" value="1">
                Effacer
              </button>
            )}
          </form>
          {w && (
            <form action={essaiWebhookAction} style={{ marginTop: 12 }}>
              <button className="b-btn b-btn--sec">Envoyer un essai</button>
            </form>
          )}
        </div>
      </Section>

      <Section titre="Rejeu d’Aujourd’hui" sous="Les détecteurs rejoués lundi par lundi sur les 52 dernières semaines, comme si l’app avait existé : ce qui serait sorti, et ce qui est resté juste sous le seuil.">
        <Link className="b-btn b-btn--sec" href="/reglages/detecteurs/rejeu">
          Rejouer les 52 semaines
        </Link>
      </Section>
    </>
  )
}
