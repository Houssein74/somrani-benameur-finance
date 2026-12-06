// Notifications vers Home Assistant : un webhook (POST JSON minimal) qu'un automatisme HA transforme en notification
// sur vos téléphones. Le texte ne contient jamais de montant (il passe par les serveurs de Google et d'Apple) :
// « Boussole : 2 éléments aujourd'hui ». L'adresse vient de l'option webhook_url du module, ou de Réglages › Détecteurs ;
// elle est gardée dans /data/secrets (un webhook HA est une clé : qui la connaît déclenche l'automatisme).
import fs from 'node:fs'
import path from 'node:path'
import { dossierDonnees } from '../db'

const fichier = () => path.join(dossierDonnees(), 'secrets', 'webhook.json')

export function urlWebhook(): { url: string; source: 'option' | 'app' } | null {
  try {
    const v = JSON.parse(fs.readFileSync(fichier(), 'utf8')) as { url?: unknown }
    if (typeof v.url === 'string' && v.url) return { url: v.url, source: 'app' }
  } catch {
    /* pas de réglage dans l'app */
  }
  const env = process.env.WEBHOOK_URL?.trim()
  return env ? { url: env, source: 'option' } : null
}

export const urlValide = (u: string) => {
  try {
    const x = new URL(u)
    return (x.protocol === 'http:' || x.protocol === 'https:') && !x.username && !x.password
  } catch {
    return false
  }
}

export function enregistrerWebhook(url: string | null) {
  const f = fichier()
  if (!url) return fs.rmSync(f, { force: true })
  if (!urlValide(url)) throw new Error('Adresse invalide : elle commence par http:// ou https://.')
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 })
  const tmp = `${f}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify({ url, le: new Date().toISOString() }), { mode: 0o600 })
  fs.renameSync(tmp, f)
}

/** L'adresse sans son identifiant secret, pour l'écran : « http://homeassistant:8123/api/webhook/…a1b2 ». */
export function urlMasquee(u: string): string {
  try {
    const x = new URL(u)
    const morceaux = x.pathname.split('/')
    const der = morceaux.pop() ?? ''
    return `${x.origin}${morceaux.join('/')}/…${der.slice(-4)}`
  } catch {
    return '…'
  }
}

export type Notification = { titre: string; message: string; nombre: number; urgents: number }

/** Envoie la notification ; ne lève jamais : rend « ok » ou la raison de l'échec. */
export async function envoyer(n: Notification, envoi: typeof fetch = fetch): Promise<{ ok: boolean; raison?: string }> {
  const w = urlWebhook()
  if (!w) return { ok: false, raison: 'Aucune adresse de webhook.' }
  try {
    const r = await envoi(w.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(n), signal: AbortSignal.timeout(8000) })
    return r.ok ? { ok: true } : { ok: false, raison: `Home Assistant a répondu ${r.status}.` }
  } catch (e) {
    return { ok: false, raison: e instanceof Error ? e.message : 'Échec de l’envoi.' }
  }
}
