// Exports Excel et CSV des banques : on cherche la ligne d'en-tête, puis les colonnes date, description,
// débit, crédit (ou montant) et solde, en français ou en anglais. Sans IA.
// Un export n'a ni solde d'ouverture ni de clôture : s'il a une colonne de solde, on les déduit et on
// vérifie la continuité ligne à ligne ; sinon le mois reste « non contrôlé » jusqu'à l'arrivée du relevé.
import { iso, quatreDerniers } from '../texte'
import type { Contenu, Lecteur, OperationLue, ReleveLu } from '../types'
import { ErreurLecture } from '../types'

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

const COLONNES: Record<'date' | 'description' | 'debit' | 'credit' | 'montant' | 'solde' | 'compte', RegExp> = {
  date: /^(date( de (l.)?operation| de transaction| d.inscription)?|transaction date|posted date|date posted)$/,
  description: /^(description|libelle|details?|operation|transaction|description 1|merchant)$/,
  debit: /^(debit|debits|retrait|retraits|withdrawals?|montant debit)( \(\$\))?$/,
  credit: /^(credit|credits|depot|depots|deposits?|montant credit)( \(\$\))?$/,
  montant: /^(montant|amount|montant \(\$\)|cad\$|montant cad)$/,
  solde: /^(solde|balance|soldes)( \(\$\))?$/,
  compte: /^(compte|account|numero de compte|account number)$/,
}

/** Montant d'une cellule : « 1 234,56 », « -12,5 », « 1,234.56 », « $12.00 », « (12.00) », « 600.00- ». */
export function cents(v: string): number | null {
  let t = v.trim().replace(/[\u00a0\u202f\s$]/g, '')
  if (!/\d/.test(t)) return null
  let neg = false
  if (/^\(.*\)$/.test(t)) [neg, t] = [true, t.slice(1, -1)]
  if (t.endsWith('-')) [neg, t] = [!neg, t.slice(0, -1)]
  if (t.startsWith('-')) [neg, t] = [!neg, t.slice(1)]
  t = /,\d{1,2}$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '')
  const n = Number(t)
  if (!Number.isFinite(n)) return null
  return (neg ? -1 : 1) * Math.round(n * 100)
}

type Ordre = 'jm' | 'mj'

function dateIso(v: string, ordre: Ordre = 'jm'): string | null {
  const t = v.trim()
  let m: RegExpExecArray | null
  if ((m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(t))) return iso(+m[1], +m[2], +m[3])
  if ((m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(t))) return ordre === 'jm' ? iso(+m[3], +m[2], +m[1]) : iso(+m[3], +m[1], +m[2])
  return null
}

/**
 * jj/mm/aaaa ou mm/jj/aaaa ? Toute la colonne tranche : un premier nombre au-delà de 12 est un jour, un second
 * au-delà de 12 aussi. Si rien ne tranche, un en-tête anglais veut dire mm/jj (exports RBC), sinon jj/mm.
 */
function ordreDates(valeurs: string[], anglais: boolean): Ordre {
  for (const v of valeurs) {
    const m = /^(\d{1,2})[-/](\d{1,2})[-/]\d{4}$/.exec(v.trim())
    if (m && +m[1] > 12) return 'jm'
    if (m && +m[2] > 12) return 'mj'
  }
  return anglais ? 'mj' : 'jm'
}

const ligneEntete = (lignes: string[][]) =>
  lignes.findIndex((l) => {
    const n = l.map(norm)
    return n.some((c) => COLONNES.date.test(c)) && n.some((c) => COLONNES.description.test(c)) && n.some((c) => COLONNES.debit.test(c) || COLONNES.montant.test(c))
  })

export function lireTableau(lignes: string[][], nomFichier = ''): ReleveLu {
  const iEntete = ligneEntete(lignes)
  if (iEntete < 0) throw new ErreurLecture('Ligne d’en-tête introuvable (date, description, montant)')
  const tete = lignes[iEntete].map(norm)
  const col = Object.fromEntries(Object.entries(COLONNES).map(([k, re]) => [k, tete.findIndex((c) => re.test(c))])) as Record<keyof typeof COLONNES, number>
  const corps = lignes.slice(iEntete + 1)
  const anglais = tete.some((c) => /^(transaction date|posted date|date posted|amount|withdrawals?|deposits?|balance|merchant)$/.test(c))
  const ordre = ordreDates(corps.map((l) => l[col.date] ?? ''), anglais)
  const ops: (OperationLue & { solde: number | null })[] = []
  for (const l of corps) {
    const d = dateIso(l[col.date] ?? '', ordre)
    if (!d) continue
    let c: number | null
    if (col.debit >= 0 || col.credit >= 0) {
      const deb = col.debit >= 0 ? cents(l[col.debit] ?? '') : null
      const cre = col.credit >= 0 ? cents(l[col.credit] ?? '') : null
      if (deb == null && cre == null) continue
      c = (cre ?? 0) - Math.abs(deb ?? 0)
    } else {
      c = cents(l[col.montant] ?? '')
      if (c == null) continue
    }
    ops.push({ dateOperation: d, description: (l[col.description] ?? '').replace(/\s+/g, ' ').trim(), montantCents: c, solde: col.solde >= 0 ? cents(l[col.solde] ?? '') : null })
  }
  if (!ops.length) throw new ErreurLecture('Aucune opération lisible')
  // Les exports listent souvent du plus récent au plus ancien : on remet dans l'ordre des dates.
  if (ops[0].dateOperation > ops[ops.length - 1].dateOperation) ops.reverse()
  const avertissements: string[] = []
  let ouverture: number | null = null
  let cloture: number | null = null
  if (ops.every((o) => o.solde != null)) {
    ouverture = ops[0].solde! - ops[0].montantCents
    let s = ouverture
    for (const o of ops) {
      s += o.montantCents
      if (s !== o.solde) {
        avertissements.push(`${o.dateOperation} : le solde de l’export ne suit pas les montants.`)
        s = o.solde!
      }
    }
    cloture = ops[ops.length - 1].solde
  }
  const compteCol = col.compte >= 0 ? lignes[iEntete + 1]?.[col.compte] : undefined
  const derniers4 = quatreDerniers(compteCol ?? '') || (/(\d{4})\D*$/.exec(nomFichier.replace(/\.[a-z]+$/i, ''))?.[1] ?? '')
  const dates = ops.map((o) => o.dateOperation).sort()
  return {
    lecteur: 'tableur',
    institution: '',
    typeDocument: 'export',
    dateReleve: dates[dates.length - 1],
    comptes: [
      {
        derniers4,
        type: 'cheques',
        libelle: 'Export',
        periode: { debut: dates[0], fin: dates[dates.length - 1] },
        soldeOuvertureCents: ouverture,
        soldeClotureCents: cloture,
        operations: ops.map(({ solde: _, ...o }) => o),
      },
    ],
    avertissements,
  }
}

export const tableur: Lecteur = {
  id: 'tableur',
  nom: 'Export Excel ou CSV',
  // Seulement une liste d'opérations qu'il sait lire ; un autre tableau (historique d'un prêt…) va à Claude.
  reconnait: (c) => c.genre === 'tableur' && c.feuilles.some((f) => ligneEntete(f.lignes) >= 0),
  lire(c: Contenu): ReleveLu {
    if (c.genre !== 'tableur') throw new ErreurLecture('Tableur attendu')
    let derniere: unknown
    for (const f of c.feuilles) {
      try {
        return lireTableau(f.lignes, f.nom)
      } catch (e) {
        derniere = e
      }
    }
    throw derniere instanceof Error ? derniere : new ErreurLecture('Aucune feuille lisible')
  },
}
