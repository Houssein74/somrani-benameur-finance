// Masquage avant tout enregistrement : un numéro de compte ou de carte (7 chiffres ou plus, avec tirets
// ou espaces) ne garde que ses 4 derniers chiffres. Les lecteurs ne prennent jamais les adresses.
import type { ReleveLu } from './types'

export function masquerTexte(s: string): string {
  return s.replace(/\d(?:[\d -]*\d)?/g, (m) => {
    const chiffres = m.replace(/\D/g, '')
    if (chiffres.length < 7) return m
    if (/^\d{4}-\d{2}-\d{2}$|^\d{2}-\d{2}-\d{4}$/.test(m)) return m // une date, pas un numéro
    // « 4 500 » ou « 12 34 » restent : un numéro se distingue par sa longueur, pas par ses espaces.
    return '··' + chiffres.slice(-4)
  })
}

export function masquer(r: ReleveLu): ReleveLu {
  return {
    ...r,
    comptes: r.comptes.map((c) => ({
      ...c,
      libelle: masquerTexte(c.libelle),
      operations: c.operations.map((o) => ({ ...o, description: masquerTexte(o.description), ...(o.marchand ? { marchand: masquerTexte(o.marchand) } : {}) })),
    })),
    ...(r.resume != null ? { resume: masquerTexte(r.resume) } : {}),
    ...(r.faits ? { faits: r.faits.map((f) => ({ libelle: masquerTexte(f.libelle), valeur: masquerTexte(f.valeur) })) } : {}),
  }
}
