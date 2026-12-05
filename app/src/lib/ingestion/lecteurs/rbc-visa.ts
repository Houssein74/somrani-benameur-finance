// RBC Banque Royale, relevé de carte Visa. À gauche, le tableau des opérations par carte (titulaire, puis
// utilisateurs autorisés) ; à droite, une colonne de renseignements qu'on ignore.
//   17 AVR  20 AVR LIBRAIRIE EXEMPLE MONTREAL QC         123,45 $
//   24 AVR  24 AVR PAYMENT - THANK YOU / PAIEMENT - MERCI (100,00 $)
import { avecAnnee, iso, lignes, moisFr, montantsFr, texteComplet } from '../texte'
import type { Contenu, Lecteur, Mot, OperationLue, ReleveLu } from '../types'
import { ErreurLecture } from '../types'

const PERIODE = /Revel[ée] du (\d{1,2}) (\S+?)(?: (\d{4}))? au (\d{1,2}) (\S+) (\d{4})/
const CARTE = /(\d{4}) \d\d\*\* \*{4} (\d{4})/

export const rbcVisa: Lecteur = {
  id: 'rbc-visa',
  nom: 'RBC, relevé Visa',
  reconnait(c) {
    if (c.genre !== 'pdf') return false
    const t = texteComplet(c.pages)
    return /Visa/.test(t) && /SOLDE DE COMPTE PRÉCÉDENT/.test(t) && PERIODE.test(t)
  },
  lire(c: Contenu): ReleveLu {
    if (c.genre !== 'pdf') throw new ErreurLecture('PDF attendu')
    const ls = lignes(c.pages)
    const tout = ls.map((l) => l.texte).join('\n')
    const p = PERIODE.exec(tout)
    if (!p) throw new ErreurLecture('Période introuvable')
    const [md, mf] = [moisFr(p[2]), moisFr(p[5])]
    if (!md || !mf) throw new ErreurLecture('Mois illisible dans la période')
    const fin = iso(Number(p[6]), mf, Number(p[4]))
    const debut = iso(p[3] ? Number(p[3]) : md > mf ? Number(p[6]) - 1 : Number(p[6]), md, Number(p[1]))
    const compte4 = CARTE.exec(tout)?.[2]
    if (!compte4) throw new ErreurLecture('Numéro de carte introuvable')

    // Bord droit de la colonne MONTANT ($) : tout ce qui est plus à droite est la colonne de renseignements.
    const tete = ls.flatMap((l) => l.mots).find((m) => m.t === 'MONTANT')
    const bord = (tete?.x1 ?? 340) + 30
    const gauche = (ms: Mot[]) => ms.filter((m) => m.x1 <= bord)

    let ouverture: number | null = null
    let cloture: number | null = null
    let carte4: string | undefined
    const ops: OperationLue[] = []
    for (const l of ls) {
      const ms = gauche(l.mots)
      if (!ms.length) continue
      const t = ms.map((m) => m.t).join(' ')
      if (/^SOLDE DE COMPTE PRÉCÉDENT/.test(t)) {
        ouverture = montantsFr(ms).pop()?.cents ?? null
        continue
      }
      if (/^SOLDE DE COMPTE TOTAL/.test(t)) {
        cloture = montantsFr(ms).pop()?.cents ?? null
        continue
      }
      const carte = CARTE.exec(t)
      if (carte && / - /.test(t)) {
        carte4 = carte[2]
        continue
      }
      const [j1, m1, j2, m2] = ms
      if (!(j1 && /^\d{1,2}$/.test(j1.t) && m1 && moisFr(m1.t) && j2 && /^\d{1,2}$/.test(j2.t) && m2 && moisFr(m2.t))) continue
      const montants = montantsFr(ms.slice(4), (tete?.x0 ?? 300) - 40)
      const montant = montants.pop()
      if (!montant) continue
      const desc = ms.slice(4).filter((m) => m.x1 < montant.x0).map((m) => m.t).join(' ').replace(/\s+/g, ' ').trim()
      ops.push({
        dateOperation: avecAnnee(moisFr(m1.t)!, Number(j1.t), fin),
        dateInscription: avecAnnee(moisFr(m2.t)!, Number(j2.t), fin),
        description: desc,
        montantCents: -montant.cents, // un achat sort de la carte ; un paiement « (100,00 $) » y entre
        ...(carte4 ? { carte4 } : {}),
      })
    }
    if (cloture == null) cloture = montantsFr(ls.find((l) => /Solde de compte total/.test(l.texte))?.mots ?? []).pop()?.cents ?? null
    if (ouverture == null || cloture == null) throw new ErreurLecture('Soldes précédent et total introuvables')
    return {
      lecteur: 'rbc-visa',
      institution: 'RBC',
      typeDocument: 'releve_carte',
      dateReleve: fin,
      comptes: [{ derniers4: compte4, type: 'carte', libelle: 'Visa', periode: { debut, fin }, soldeOuvertureCents: -ouverture, soldeClotureCents: -cloture, operations: ops }],
      avertissements: [],
    }
  },
}
