// Les classeurs de référence (Excel ou CSV) : la liste des transactions faite à la main avant Boussole.
// Ils ne sont pas une vérité : chaque différence avec Boussole est listée pour être tranchée ensemble.
import fs from 'node:fs'
import path from 'node:path'
import { feuillesXlsx, lignesCsv } from '../ingestion/contenu'
import { cents } from '../ingestion/lecteurs/tableur'

export type LigneClasseur = { fichier: string; date: string; compte: string; description: string; type: string; categorie: string; montantCents: number }

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

/** Une feuille est une liste de transactions si son en-tête a au moins une date, une description et un montant. */
function colonnes(entete: string[]) {
  const i = (re: RegExp) => entete.findIndex((c) => re.test(norm(c)))
  const c = { date: i(/^date$/), compte: i(/^compte$/), description: i(/^description$/), type: i(/^type$/), categorie: i(/^categorie$/), montant: i(/^montant/) }
  return c.date >= 0 && c.description >= 0 && c.montant >= 0 ? c : null
}

export function lignesDeFeuille(fichier: string, lignes: string[][]): LigneClasseur[] {
  const k = lignes.findIndex((l) => colonnes(l))
  if (k < 0) return []
  const c = colonnes(lignes[k])!
  const res: LigneClasseur[] = []
  for (const l of lignes.slice(k + 1)) {
    const date = (l[c.date] ?? '').trim().slice(0, 10)
    const m = cents(l[c.montant] ?? '')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || m == null) continue
    const v = (j: number) => (j >= 0 ? (l[j] ?? '').trim() : '')
    res.push({ fichier, date, compte: v(c.compte), description: v(c.description), type: v(c.type), categorie: v(c.categorie), montantCents: m })
  }
  return res
}

/** Toutes les transactions des classeurs d'un dossier (.xlsx et .csv), feuille par feuille. */
export async function lireClasseurs(dossier: string): Promise<LigneClasseur[]> {
  if (!fs.existsSync(dossier)) return []
  const res: LigneClasseur[] = []
  for (const nom of fs.readdirSync(dossier).sort()) {
    if (nom.startsWith('~$') || nom.startsWith('.')) continue
    const f = path.join(dossier, nom)
    const octets = new Uint8Array(fs.readFileSync(f))
    if (/\.xlsx$/i.test(nom)) for (const feuille of await feuillesXlsx(octets)) res.push(...lignesDeFeuille(`${nom} › ${feuille.nom}`, feuille.lignes))
    else if (/\.csv$/i.test(nom)) res.push(...lignesDeFeuille(nom, await lignesCsv(octets)))
  }
  return res
}

/** Nature Boussole qu'une ligne du classeur annonce, d'après sa colonne « Type ». */
export function natureClasseur(type: string): 'revenu' | 'depense' | 'transfert' | 'epargne' | null {
  const t = norm(type)
  if (/revenu/.test(t)) return 'revenu'
  if (/depense/.test(t)) return 'depense'
  if (/virement|transfert|interne|paiement de carte/.test(t)) return 'transfert'
  if (/epargne|reee|reer|placement/.test(t)) return 'epargne'
  return null
}
