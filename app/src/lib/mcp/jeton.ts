// Le jeton MCP : créé dans Réglages › Accès, affiché une seule fois, gardé seulement sous forme d'empreinte SHA-256.
// Même fichier et mêmes clés que le module de l'étape 0 (DATA_DIR/secrets.json) : un jeton déjà créé reste valable.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { dossierDonnees } from '@/lib/db'

type Secrets = { mcp_jeton_sha256?: string; mcp_jeton_cree?: string; mcp_jeton_par?: string; [k: string]: unknown }

export const fichierSecrets = (dossier = dossierDonnees()) => path.join(dossier, 'secrets.json')

function lire(dossier?: string): Secrets {
  try {
    return JSON.parse(fs.readFileSync(fichierSecrets(dossier), 'utf8')) as Secrets
  } catch {
    return {}
  }
}
function ecrire(v: Secrets, dossier?: string) {
  const f = fichierSecrets(dossier)
  fs.mkdirSync(path.dirname(f), { recursive: true })
  const tmp = `${f}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(v, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, f)
}

export type EtatJeton = { cree: string | null; par: string | null } | null

export function etatJeton(dossier?: string): EtatJeton {
  const s = lire(dossier)
  return s.mcp_jeton_sha256 ? { cree: s.mcp_jeton_cree ?? null, par: s.mcp_jeton_par ?? null } : null
}

const empreinte = (jeton: string) => crypto.createHash('sha256').update(jeton).digest('hex')

/** Crée un nouveau jeton (l'ancien cesse de marcher) et le rend en clair, pour l'afficher une fois. */
export function creerJeton(membre: string, dossier?: string): string {
  const jeton = `bsl_${crypto.randomBytes(32).toString('base64url')}`
  ecrire({ ...lire(dossier), mcp_jeton_sha256: empreinte(jeton), mcp_jeton_cree: new Date().toISOString(), mcp_jeton_par: membre }, dossier)
  return jeton
}

export function revoquerJeton(dossier?: string) {
  const { mcp_jeton_sha256: _h, mcp_jeton_cree: _c, mcp_jeton_par: _p, ...reste } = lire(dossier)
  ecrire(reste, dossier)
}

/** L'en-tête Authorization porte-t-il le jeton en vigueur ? Comparaison à temps constant. */
export function jetonValide(authorization: string | null | undefined, dossier?: string): boolean {
  const m = /^Bearer\s+(\S+)$/i.exec((authorization ?? '').trim())
  const attendu = lire(dossier).mcp_jeton_sha256
  if (!m || !attendu || !/^[0-9a-f]{64}$/.test(attendu)) return false
  return crypto.timingSafeEqual(Buffer.from(empreinte(m[1]), 'hex'), Buffer.from(attendu, 'hex'))
}
