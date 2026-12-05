// La clé de l'API Claude : saisie dans Réglages › Claude, gardée dans /data/secrets (lisible par l'app seule),
// jamais dans la base, les options Home Assistant, les journaux ou l'écran (seuls ses 4 derniers caractères).
import fs from 'node:fs'
import path from 'node:path'
import { dossierDonnees } from '../db'

const fichier = () => path.join(dossierDonnees(), 'secrets', 'claude.json')

export function lireCle(): string | null {
  try {
    const v = JSON.parse(fs.readFileSync(fichier(), 'utf8')) as { cle?: unknown }
    return typeof v.cle === 'string' && v.cle ? v.cle : null
  } catch {
    return null
  }
}

/** Forme d'une clé de l'API Anthropic ; le vrai test est l'essai fait juste après l'enregistrement. */
export const cleValide = (cle: string) => /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(cle.trim())

export function enregistrerCle(cle: string) {
  const f = fichier()
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 })
  const tmp = `${f}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify({ cle: cle.trim(), le: new Date().toISOString() }), { mode: 0o600 })
  fs.renameSync(tmp, f)
}

export function effacerCle() {
  fs.rmSync(fichier(), { force: true })
}

export const finDeCle = (cle: string | null) => (cle ? `…${cle.slice(-4)}` : null)
