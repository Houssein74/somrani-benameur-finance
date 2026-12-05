// Un lien qui propose des frais à enregistrer : « ?frais=Nom|montant|mois ou an|texte des relevés;… ».
// Rien n'est enregistré avant que vous ayez vu la liste et cliqué : le lien ne fait que remplir le formulaire.
import type { FraisSaisi } from './analyses'

/** Un lien sûr partout : la liste en base64url (lettres, chiffres, - et _), qu'aucune messagerie ne coupe. */
export const lotEnLien = (v: string) => Buffer.from(v, 'utf8').toString('base64url')

/**
 * « Taxes municipales|3000|an|;Cooptel||an|COOPTEL » → les frais lus, ou null si une ligne est illisible.
 * Les lignes se séparent par « ; » ou par un retour à la ligne (liste collée) ; la liste peut aussi venir en base64url.
 */
export function lireLotFrais(v: string): FraisSaisi[] | null {
  let texte = v
  if (!v.includes('|') && /^[A-Za-z0-9_-]+$/.test(v.trim())) texte = Buffer.from(v.trim(), 'base64url').toString('utf8')
  const lignes = texte.split(/[;\n]/).map((x) => x.trim()).filter(Boolean)
  if (!lignes.length || lignes.length > 40) return null
  const lot: FraisSaisi[] = []
  for (const l of lignes) {
    const [nom = '', m = '', p = '', motif = ''] = l.split('|').map((x) => x.trim())
    const t = m.replace(/[\s  $]/g, '').replace(',', '.')
    const n = t ? Number(t) : null
    if (!nom || nom.length > 80 || motif.length > 80 || (n != null && (!Number.isFinite(n) || n < 0))) return null
    if (n == null && !motif) return null
    lot.push({ nom, montantCents: n == null ? null : Math.round(n * 100), periode: p === 'mois' ? 'mois' : 'an', motif: motif || null })
  }
  return lot
}
