// Banque Nationale, relevés bancaires (chèques, épargne, Tout-En-Un : marge et prêts hypothécaires).
// Un relevé contient une ou plusieurs sections « N° de compte » / « N° du prêt », chacune avec un tableau
// Date · Description · Retraits · Dépôts · Soldes, qui commence par SOLDE PRECEDENT et finit par Total.
// Chaque ligne donne le solde courant : on vérifie chaque montant contre la différence des soldes.
import { avecAnnee, ajouterJours, colonne, lignes, montantsFr, moisFr, quatreDerniers, texteComplet } from '../texte'
import type { CompteLu, Contenu, Lecteur, Ligne, OperationLue, ReleveLu, TypeCompteLu } from '../types'
import { ErreurLecture } from '../types'

type Colonnes = Partial<Record<'retrait' | 'depot' | 'solde' | 'taux', number>>

function typeDe(libelle: string): TypeCompteLu | null {
  const l = libelle.toUpperCase()
  if (/PRET HYPOTH/.test(l)) return 'hypotheque'
  if (/MARGE/.test(l)) return 'marge'
  if (/EPARGNE/.test(l)) return 'epargne'
  if (/CHEQUE/.test(l)) return 'cheques'
  if (/PRET/.test(l)) return 'pret'
  return null // Tout-En-Un : l'enveloppe, sans tableau à elle
}

function bordDroit(l: Ligne, mot: RegExp): number | undefined {
  const i = l.mots.findIndex((m) => mot.test(m.t))
  if (i < 0) return undefined
  const suivant = l.mots[i + 1]
  return suivant && /^\((\$|%)\)$/.test(suivant.t) ? suivant.x1 : l.mots[i].x1
}

export const bnBancaire: Lecteur = {
  id: 'bn-bancaire',
  nom: 'Banque Nationale, relevé bancaire',
  reconnait(c) {
    if (c.genre !== 'pdf') return false
    const t = texteComplet(c.pages)
    return /BANQUE NATIONALE/.test(t) && /Votre relevé/.test(t) && /Retraits \(\$\)/.test(t) && /SOLDE PRECEDENT/.test(t)
  },
  lire(c: Contenu): ReleveLu {
    if (c.genre !== 'pdf') throw new ErreurLecture('PDF attendu')
    const ls = lignes(c.pages)
    const dateReleve = /en date du (\d{4}-\d{2}-\d{2})/.exec(ls.map((l) => l.texte).join('\n'))?.[1]
    if (!dateReleve) throw new ErreurLecture('Date du relevé introuvable')
    const avertissements: string[] = []
    const comptes: CompteLu[] = []

    let compte: { num: string; libelle: string; type: TypeCompteLu | null } | null = null
    let attendNumero: { xType: number; xInst: number } | null = null
    let table: { cols: Colonnes; xDesc: number; xMontants: number; cl: CompteLu; solde: number | null; derniere?: OperationLue } | null = null
    let recap = false

    const fermer = () => {
      if (table && table.cl.soldeOuvertureCents != null) {
        if (table.cl.soldeClotureCents == null) table.cl.soldeClotureCents = table.solde
        comptes.push(table.cl)
      }
      table = null
    }

    for (const l of ls) {
      const t = l.texte
      if (/^N° (de compte|du prêt)/.test(t)) {
        fermer()
        recap = false
        const xType = l.mots.find((m) => m.t === 'Type')?.x0 ?? 170
        const xInst = l.mots.find((m) => /^Institution/.test(m.t))?.x0 ?? 310
        attendNumero = { xType, xInst }
        continue
      }
      if (attendNumero) {
        const num = l.mots.find((m) => m.x0 < attendNumero!.xType - 5 && /\d{3}/.test(m.t))
        if (num) {
          const libelle = l.mots.filter((m) => m.x0 >= attendNumero!.xType - 3 && m.x0 < attendNumero!.xInst - 3).map((m) => m.t).join(' ')
          compte = { num: quatreDerniers(num.t), libelle, type: typeDe(libelle) }
          attendNumero = null
        }
        continue
      }
      if (/Récapitulatif/.test(t)) {
        fermer()
        recap = true
        continue
      }
      if (l.mots.some((m) => m.t === 'Date') && l.mots.some((m) => m.t === 'Description') && l.mots.some((m) => m.t === 'Retraits')) {
        if (recap || !compte?.type) continue
        const retrait = bordDroit(l, /^Retraits$/)!
        const depot = bordDroit(l, /^Dépôts$/)
        const solde = bordDroit(l, /^Soldes?$/)
        if (!depot || !solde) throw new ErreurLecture('En-tête de tableau incomplet')
        const taux = bordDroit(l, /^taux$/)
        const xDesc = l.mots.find((m) => m.t === 'Description')!.x0
        const xRet = l.mots.find((m) => m.t === 'Retraits')!.x0
        if (table) {
          // Le même tableau continue sur une nouvelle page (« Suite », SOLDE REPORTE) : on garde le compte et le solde courant.
          const tb = table as NonNullable<typeof table>
          Object.assign(tb, { cols: { retrait, depot, solde, ...(taux ? { taux } : {}) } as Colonnes, xDesc, xMontants: xRet - 40 })
          continue
        }
        table = {
          cols: { retrait, depot, solde, ...(taux ? { taux } : {}) } as Colonnes,
          xDesc,
          xMontants: xRet - 40,
          solde: null,
          cl: { derniers4: compte.num, type: compte.type, libelle: compte.libelle, periode: { debut: '', fin: dateReleve }, soldeOuvertureCents: null, soldeClotureCents: null, operations: [] },
        }
        continue
      }
      if (!table) continue
      const tb = table as NonNullable<typeof table>
      if (/^Total\b/.test(t)) {
        const s = montantsFr(l.mots, tb.xMontants).filter((m) => colonne(m, tb.cols) === 'solde').pop()
        if (s) tb.cl.soldeClotureCents = s.cents
        fermer()
        continue
      }
      const [m0, m1] = l.mots
      const mois = m1 ? moisFr(m1.t) : null
      const estDate = m0 && /^\d{1,2}$/.test(m0.t) && mois && m1.x1 < tb.xDesc
      const desc = l.mots.filter((m) => m.x0 >= tb.xDesc - 3 && m.x1 < tb.xMontants).map((m) => m.t).join(' ').replace(/\s+/g, ' ').trim()
      const montants = montantsFr(l.mots, tb.xMontants)
      const par: Partial<Record<keyof Colonnes, number>> = {}
      for (const m of montants) {
        const k = colonne(m, tb.cols)
        if (k) par[k] = m.cents
      }
      if (!estDate) {
        // Suite d'une description sur deux lignes.
        if (tb.derniere && desc && !montants.length) tb.derniere.description += ' ' + desc
        continue
      }
      const date = avecAnnee(mois!, Number(m0.t), dateReleve)
      if (/^SOLDE PRECEDENT/.test(desc)) {
        if (par.solde == null) throw new ErreurLecture('SOLDE PRECEDENT sans montant')
        tb.cl.soldeOuvertureCents = par.solde
        tb.cl.periode.debut = ajouterJours(date, 1)
        tb.solde = par.solde
        continue
      }
      if (par.retrait == null && par.depot == null) {
        tb.derniere = undefined // changement de taux, ou ligne d'information
        continue
      }
      const cents = (par.depot ?? 0) - (par.retrait ?? 0)
      const op: OperationLue = { dateOperation: date, description: desc, montantCents: cents }
      tb.cl.operations.push(op)
      tb.derniere = op
      if (tb.solde != null) tb.solde += cents
      if (par.solde != null) {
        if (tb.solde != null && tb.solde !== par.solde) avertissements.push(`Compte ··${tb.cl.derniers4}, ${date} : le solde lu (${par.solde / 100}) ne suit pas les montants (${tb.solde / 100}).`)
        tb.solde = par.solde
      }
    }
    fermer()
    if (!comptes.length) throw new ErreurLecture('Aucun tableau d’opérations trouvé')
    const type = comptes.every((x) => x.type === 'hypotheque' || x.type === 'pret') ? 'releve_pret' : 'releve_compte'
    return { lecteur: 'bn-bancaire', institution: 'BN', typeDocument: type, dateReleve, comptes, avertissements }
  },
}
