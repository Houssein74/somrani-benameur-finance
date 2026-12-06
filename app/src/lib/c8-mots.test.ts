// Chantier C8 de la revue : aucun mot de jargon ne reste dans un texte visible des écrans (revue B3).
// On cherche dans src/app et src/components, commentaires retirés. Les identifiants du code (`Resultat`, `reconciliation`,
// `/insights`) ne portent pas d'accent ni de majuscule de titre : ils ne sont pas visés. Le texte rendu des écrans en démo
// est vérifié aussi, par scripts/ecrans/c8.mjs.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

/** Les termes de la colonne de gauche du plan (§5 C8), tels qu'ils apparaîtraient dans un texte. */
const TERMES_INTERDITS: [string, RegExp][] = [
  ['Flux de trésorerie', /flux de trésorerie/i],
  ['Résultat', /résultat/i],
  ['Pont', /\bPont\b/],
  ['Réconciliation', /réconciliation/i],
  ['Plan de redressement', /plan de redressement/i],
  ['Trésorerie 90 jours', /trésorerie 90/i],
  ['Hypothèses', /hypothèse/i],
  ['Insights', /\bInsights?\b(?!\s*\()/],
  ['« app · »', /(^|[\s«])app ·/],
]

const SRC = path.resolve(__dirname, '..')

function fichiers(dossier: string): string[] {
  return readdirSync(dossier).flatMap((n) => {
    const p = path.join(dossier, n)
    if (statSync(p).isDirectory()) return fichiers(p)
    return /\.(tsx?|mjs)$/.test(n) && !/\.test\./.test(n) ? [p] : []
  })
}

/** Retire les commentaires (bloc, JSX et ligne) en gardant les numéros de ligne. */
function sansCommentaires(s: string): string {
  return s
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1')
}

describe('C8 : mots simples', () => {
  it('aucun terme de jargon dans les textes de src/app et src/components', () => {
    const trouves: string[] = []
    for (const f of [...fichiers(path.join(SRC, 'app')), ...fichiers(path.join(SRC, 'components'))]) {
      sansCommentaires(readFileSync(f, 'utf8'))
        .split('\n')
        .forEach((ligne, i) => {
          for (const [terme, rx] of TERMES_INTERDITS) if (rx.test(ligne)) trouves.push(`${path.relative(SRC, f)}:${i + 1} « ${terme} » : ${ligne.trim().slice(0, 120)}`)
        })
    }
    expect(trouves).toEqual([])
  })
})
