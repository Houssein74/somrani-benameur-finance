// RBC Banque Royale, relevé de compte bancaire (forfait bancaire personnel).
// Le sommaire donne le solde d'ouverture et de clôture. Le tableau Date · Description · Retraits · Dépôts · Solde
// n'écrit la date qu'à la première opération du jour, une description peut tenir sur deux lignes (le montant
// est sur la dernière), et le solde n'apparaît qu'en fin de journée. Les soldes négatifs sont entre parenthèses.
import { avecAnnee, ajouterJours, colonne, iso, lignes, moisFr, montantsFr, quatreDerniers, texteComplet } from '../texte'
import type { CompteLu, Contenu, Lecteur, OperationLue, ReleveLu } from '../types'
import { ErreurLecture } from '../types'

const PERIODE = /Du (\d{1,2}) (\S+) (\d{4}) au (\d{1,2}) (\S+) (\d{4})/

export const rbcCheques: Lecteur = {
  id: 'rbc-cheques',
  nom: 'RBC, relevé bancaire',
  reconnait(c) {
    if (c.genre !== 'pdf') return false
    const t = texteComplet(c.pages)
    return /Banque Royale du Canada/.test(t) && /Détails de l.activité du compte/.test(t) && PERIODE.test(t)
  },
  lire(c: Contenu): ReleveLu {
    if (c.genre !== 'pdf') throw new ErreurLecture('PDF attendu')
    const ls = lignes(c.pages)
    const tout = ls.map((l) => l.texte).join('\n')
    const p = PERIODE.exec(tout)
    if (!p) throw new ErreurLecture('Période introuvable')
    const md = moisFr(p[2])
    const mf = moisFr(p[5])
    if (!md || !mf) throw new ErreurLecture('Mois illisible dans la période')
    const ouvertureLe = iso(Number(p[3]), md, Number(p[1]))
    const fin = iso(Number(p[6]), mf, Number(p[4]))
    const num = /numéro de compte\s*:\s*([\d-]+)/.exec(tout)?.[1]
    if (!num) throw new ErreurLecture('Numéro de compte introuvable')

    const avertissements: string[] = []
    let ouverture: number | null = null
    let cloture: number | null = null
    for (const l of ls) {
      if (/^Votre solde d.ouverture/.test(l.texte)) ouverture = montantsFr(l.mots).pop()?.cents ?? null
      if (/^Votre solde de clôture/.test(l.texte)) cloture = montantsFr(l.mots).pop()?.cents ?? null
    }
    if (ouverture == null || cloture == null) throw new ErreurLecture('Soldes d’ouverture et de clôture introuvables au sommaire')

    const ops: OperationLue[] = []
    let table: { xDate: number; xDesc: number; xMontants: number; cols: { retrait: number; depot: number; solde: number } } | null = null
    let page = 0
    let date: string | null = null
    let attente: string[] = []
    let courant = ouverture
    let fini = false

    for (const l of ls) {
      if (fini) break
      if (l.page !== page) {
        page = l.page
        table = null
      }
      const ms = l.mots
      if (ms.some((m) => m.t === 'Date') && ms.some((m) => m.t === 'Description') && ms.some((m) => m.t === 'Retraits')) {
        const bord = (re: RegExp) => {
          const i = ms.findIndex((m) => re.test(m.t))
          return ms[i + 1]?.t === '($)' ? ms[i + 1].x1 : ms[i].x1
        }
        table = {
          xDate: ms.find((m) => m.t === 'Date')!.x0,
          xDesc: ms.find((m) => m.t === 'Description')!.x0,
          xMontants: ms.find((m) => m.t === 'Retraits')!.x0 - 40,
          cols: { retrait: bord(/^Retraits$/), depot: bord(/^Dépôts$/), solde: bord(/^Solde$/) },
        }
        continue
      }
      if (!table) continue
      const tb = table
      const utiles = ms.filter((m) => m.x1 >= tb.xDate - 3) // la marge gauche porte des codes d'impression
      if (!utiles.length) continue
      const motsDate = utiles.filter((m) => m.x0 < tb.xDesc - 3)
      const desc = utiles.filter((m) => m.x0 >= tb.xDesc - 3 && m.x1 < tb.xMontants).map((m) => m.t).join(' ').replace(/\s+/g, ' ').trim()
      if (motsDate.length >= 2 && /^\d{1,2}$/.test(motsDate[0].t)) {
        const mois = moisFr(motsDate[1].t)
        if (mois) date = avecAnnee(mois, Number(motsDate[0].t), fin)
      }
      const par: Partial<Record<'retrait' | 'depot' | 'solde', number>> = {}
      for (const m of montantsFr(utiles, tb.xMontants)) {
        const k = colonne(m, tb.cols)
        if (k) par[k] = m.cents
      }
      if (/^Solde d.ouverture/.test(desc)) continue
      if (/^Solde de clôture/.test(desc)) {
        fini = true
        continue
      }
      if (desc) attente.push(desc)
      if (par.retrait != null || par.depot != null) {
        if (!date) throw new ErreurLecture('Opération sans date')
        const cents = (par.depot ?? 0) - (par.retrait ?? 0)
        ops.push({ dateOperation: date, description: attente.join(' '), montantCents: cents })
        attente = []
        courant += cents
      }
      if (par.solde != null) {
        if (par.solde !== courant) avertissements.push(`${date} : le solde lu (${par.solde / 100}) ne suit pas les montants (${courant / 100}).`)
        courant = par.solde
      }
    }
    const compte: CompteLu = {
      derniers4: quatreDerniers(num),
      type: 'cheques',
      libelle: 'Forfait bancaire personnel RBC',
      periode: { debut: ajouterJours(ouvertureLe, 1), fin },
      soldeOuvertureCents: ouverture,
      soldeClotureCents: cloture,
      operations: ops,
    }
    return { lecteur: 'rbc-cheques', institution: 'RBC', typeDocument: 'releve_compte', dateReleve: fin, comptes: [compte], avertissements }
  },
}
