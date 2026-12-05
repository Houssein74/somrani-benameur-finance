// Le SEUL module qui sait qui fait la requête. Rien d'autre dans le code ne lit l'en-tête Tailscale
// (un test le vérifie : src/lib/identite.test.ts).
//
// Deux modes, choisis par BOUSSOLE_IDENTITE :
//  - « tailscale » (défaut en production) : tailscale serve ajoute Tailscale-User-Login et efface toute
//    copie envoyée par le client ; l'app n'écoute que sur 127.0.0.1 derrière lui. Le login doit figurer
//    dans MEMBRES (« login@exemple=houssein,login2@exemple=ferdaous »), sinon 403.
//  - « dev » (défaut hors production) : aucun en-tête n'est lu ; BOUSSOLE_DEV_USER (défaut « houssein »)
//    simule le membre. Sert à faire tourner l'app en local dans Docker, sans Tailscale ni Home Assistant.

const ENTETE_LOGIN = 'tailscale-user-login'

export type ModeIdentite = 'tailscale' | 'dev'

export function modeIdentite(env: NodeJS.ProcessEnv = process.env): ModeIdentite {
  const m = env.BOUSSOLE_IDENTITE
  if (m === 'tailscale' || m === 'dev') return m
  return env.NODE_ENV === 'production' ? 'tailscale' : 'dev'
}

/** MEMBRES : « login=membre » séparés par des virgules. Les logins ne sont jamais dans le dépôt. */
export function membresAutorises(env: NodeJS.ProcessEnv = process.env): Map<string, string> {
  const carte = new Map<string, string>()
  for (const paire of (env.MEMBRES ?? '').split(',')) {
    const [login, membre] = paire.split('=').map((x) => x?.trim())
    if (login && membre) carte.set(login.toLowerCase(), membre.toLowerCase())
  }
  return carte
}

export type Identification = { ok: true; membreId: string; mode: ModeIdentite } | { ok: false; raison: string }

/** Identifie l'auteur d'une requête à partir de ses en-têtes. Pur : testable sans serveur. */
export function identifier(entetes: Headers, env: NodeJS.ProcessEnv = process.env): Identification {
  const mode = modeIdentite(env)
  if (mode === 'dev') return { ok: true, membreId: (env.BOUSSOLE_DEV_USER ?? 'houssein').toLowerCase(), mode }
  const login = entetes.get(ENTETE_LOGIN)?.trim().toLowerCase()
  if (!login) return { ok: false, raison: 'Aucune identité Tailscale sur la requête.' }
  const membreId = membresAutorises(env).get(login)
  if (!membreId) return { ok: false, raison: 'Ce compte Tailscale n’est pas dans la liste des membres.' }
  return { ok: true, membreId, mode }
}

/** Pour les pages et les actions serveur : le membre courant, ou null s'il n'est pas reconnu. */
export async function idMembreCourant(): Promise<string | null> {
  const { headers } = await import('next/headers')
  const r = identifier(await headers())
  return r.ok ? r.membreId : null
}
