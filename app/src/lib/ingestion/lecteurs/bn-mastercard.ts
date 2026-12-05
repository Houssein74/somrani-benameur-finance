// Banque Nationale, relevé Mastercard (texte à chasse fixe, une opération par ligne).
//   10 23   U1234567   10 26 EPICERIE EXEMPLE      MONTREAL QC   123.45
//   11 02   1234567    11 02 PAIEMENT RECU MERCI!                500.00-
// Les montants sont positifs pour un achat et suivis de « - » pour un crédit. Chaque page rappelle
// la date du relevé et le nouveau solde (« 26 11 24 $1,234.56 $50.00 2026 12 15 ») et le solde précédent
// (« 1234 … 001 $987.65 »). Une ligne « **** ****** **0002 » dit quelle carte a fait les achats qui suivent.
import { avecAnnee, centsEn, iso, lignes, quatreDerniers, texteComplet } from '../texte'
import type { Contenu, Lecteur, Mot, OperationLue, ReleveLu } from '../types'
import { ErreurLecture } from '../types'

const ENTETE = /(?:^|STATEMENT DATE )(\d\d) (\d\d) (\d\d) (\$[\d,]+\.\d\d-?) (\$[\d,]+\.\d\d-?) (\d{4}) (\d\d) (\d\d)$/
const PRECEDENT = /^([\dX* ]+?) (\d{3}) (\$[\d,]+\.\d\d-?)$/
const PERIODE = /(\d\d)\/(\d\d)\/(\d\d) AU (\d\d)\/(\d\d)\/(\d\d)/
const CARTE = /^\*{4} \*{6} \*\*(\d{4})$/
const OPERATION = /^(\d\d) (\d\d) (\S+) (\d\d) (\d\d) (.+?) (\$?[\d,]*\d\.\d\d-?)$/
const DEVISE = /^MONTANT ORIGINAL EN DEVISE ([A-Z]{3}) ([\d,]+\.\d\d)$/

/**
 * Le relevé est à chasse fixe : le nom du marchand occupe 23 caractères, puis viennent la ville et la province.
 * On mesure un caractère sur la date (« 10 », deux caractères) pour couper au bon endroit.
 */
function marchandSeul(mots: Mot[]): string | null {
  if (mots.length < 7) return null
  const cw = (mots[0].x1 - mots[0].x0) / 2
  const debut = mots[5].x0
  const coupe = debut + 22.5 * cw
  const noms = mots.slice(5, -1).filter((m) => m.x0 < coupe).map((m) => m.t)
  return noms.length ? noms.join(' ') : null
}

export const bnMastercard: Lecteur = {
  id: 'bn-mastercard',
  nom: 'Banque Nationale, relevé Mastercard',
  reconnait(c) {
    if (c.genre !== 'pdf') return false
    const t = texteComplet(c.pages)
    return PERIODE.test(t) && /PAIEMENT RECU MERCI|A LA CARTE|MONTANT ORIGINAL EN DEVISE/.test(t) && t.split('\n').some((l) => OPERATION.test(l))
  },
  lire(c: Contenu): ReleveLu {
    if (c.genre !== 'pdf') throw new ErreurLecture('PDF attendu')
    const ls = lignes(c.pages)
    let dateReleve: string | null = null
    let nouveau: number | null = null
    let precedent: number | null = null
    let compte4: string | null = null
    let carte4: string | undefined
    let debut: string | null = null
    const ops: OperationLue[] = []
    const avertissements: string[] = []

    for (const l of ls) {
      const t = l.texte.replace(/\s+/g, ' ').trim()
      let m: RegExpExecArray | null
      if ((m = ENTETE.exec(t))) {
        dateReleve = iso(2000 + Number(m[1]), Number(m[2]), Number(m[3]))
        nouveau = centsEn(m[4])
        continue
      }
      if ((m = PERIODE.exec(t))) {
        debut = iso(2000 + Number(m[1]), Number(m[2]), Number(m[3]))
        continue
      }
      if ((m = PRECEDENT.exec(t)) && /\d{4}/.test(m[1])) {
        precedent = centsEn(m[3])
        compte4 ??= quatreDerniers(m[1])
        continue
      }
      if ((m = CARTE.exec(t))) {
        carte4 = m[1]
        continue
      }
      if ((m = DEVISE.exec(t))) {
        const der = ops[ops.length - 1]
        if (der && m[1] !== 'CAD') {
          der.deviseOrigine = m[1]
          der.montantOrigineCents = Math.sign(der.montantCents) * Math.round(Number(m[2].replace(/,/g, '')) * 100)
        }
        continue
      }
      if ((m = OPERATION.exec(t)) && dateReleve) {
        const cents = centsEn(m[7])
        if (cents == null) continue
        ops.push({
          dateOperation: avecAnnee(Number(m[1]), Number(m[2]), dateReleve),
          dateInscription: avecAnnee(Number(m[4]), Number(m[5]), dateReleve),
          description: m[6].replace(/\s+/g, ' ').trim(),
          marchand: marchandSeul(l.mots) ?? undefined,
          montantCents: -cents, // un achat sort de la carte ; un paiement (« - ») y entre
          ...(carte4 ? { carte4 } : {}),
        })
      }
    }
    if (!dateReleve || nouveau == null) throw new ErreurLecture('Date du relevé ou nouveau solde introuvable')
    if (precedent == null) throw new ErreurLecture('Solde précédent introuvable')
    if (!compte4) throw new ErreurLecture('Numéro de compte introuvable')
    // Le solde d'une carte est une dette : négatif dans Boussole.
    return {
      lecteur: 'bn-mastercard',
      institution: 'BN',
      typeDocument: 'releve_carte',
      dateReleve,
      comptes: [
        {
          derniers4: compte4,
          type: 'carte',
          libelle: 'Mastercard',
          periode: { debut: debut ?? dateReleve, fin: dateReleve },
          soldeOuvertureCents: -precedent,
          soldeClotureCents: -nouveau,
          operations: ops,
        },
      ],
      avertissements,
    }
  },
}
