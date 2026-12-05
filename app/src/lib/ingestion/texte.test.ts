import { describe, expect, it } from 'vitest'
import { motif } from './classement'
import { masquerTexte } from './masquage'
import { avecAnnee, centsEn, centsFr, colonne, ecartJoursOuvrables, lignesDePage, moisFr, montantsFr, quatreDerniers } from './texte'
import type { Mot } from './types'

const mot = (t: string, x0: number, y = 100, largeur = t.length * 4): Mot => ({ t, x0, x1: x0 + largeur, y })

describe('montants', () => {
  it('lit les montants à la française et à l’anglaise', () => {
    expect(centsFr('1 234,56')).toBe(123_456)
    expect(centsFr('-500,00')).toBe(-50_000)
    expect(centsFr('(12,50)')).toBe(-1_250)
    expect(centsFr('12 345 678,00')).toBe(1_234_567_800)
    expect(centsFr('abc')).toBeNull()
    expect(centsEn('$1,234.56')).toBe(123_456)
    expect(centsEn('600.00-')).toBe(-60_000)
  })

  it('recolle les milliers séparés et ignore la description', () => {
    const mots = [mot('DEPOT', 10), mot('2026', 40), mot('1', 400, 100, 4), mot('234,56', 407, 100, 24), mot('3,00', 500, 100, 16)]
    const m = montantsFr(mots, 300)
    expect(m.map((x) => x.cents)).toEqual([123_456, 300])
    expect(colonne(m[0], { retrait: 446, depot: 522 })).toBe('retrait')
    expect(colonne(m[1], { retrait: 446, depot: 522 })).toBe('depot')
    expect(colonne({ ...m[1], x1: 700 }, { retrait: 446, depot: 522 })).toBeNull()
  })
})

describe('dates', () => {
  it('reconnaît les mois, y compris JUN et JUI de la Banque Nationale', () => {
    expect(['JAN', 'FÉVR', 'MAR', 'AVR', 'MAI', 'JUN', 'JUI', 'juillet', 'AOÛ', 'SEP', 'OCT', 'NOV', 'DÉC'].map(moisFr)).toEqual([1, 2, 3, 4, 5, 6, 7, 7, 8, 9, 10, 11, 12])
    expect(moisFr('XYZ')).toBeNull()
  })

  it('donne l’année d’avant à décembre dans un relevé de janvier', () => {
    expect(avecAnnee(12, 28, '2027-01-24')).toBe('2026-12-28')
    expect(avecAnnee(1, 3, '2027-01-24')).toBe('2027-01-03')
  })

  it('compte les jours ouvrables', () => {
    expect(ecartJoursOuvrables('2026-11-13', '2026-11-16')).toBe(1) // vendredi → lundi
    expect(ecartJoursOuvrables('2026-11-16', '2026-11-13')).toBe(1)
    expect(ecartJoursOuvrables('2026-11-16', '2026-11-20')).toBe(4)
  })
})

describe('lignes', () => {
  it('regroupe les mots par hauteur et les met dans l’ordre', () => {
    const l = lignesDePage({ n: 1, largeur: 612, hauteur: 792, mots: [mot('B', 50, 101), mot('A', 10, 100), mot('C', 10, 120)] })
    expect(l.map((x) => x.texte)).toEqual(['A B', 'C'])
  })
})

describe('masquage et motifs', () => {
  it('ne garde que les 4 derniers chiffres d’un numéro', () => {
    expect(masquerTexte('VIR. ENTRE COMPTES 12-345-67')).toBe('VIR. ENTRE COMPTES ··4567')
    expect(masquerTexte('CARTE 5555 1234 5678 0002')).toBe('CARTE ··0002')
    expect(masquerTexte('LOYER 4 500 MAI 2026')).toBe('LOYER 4 500 MAI 2026')
    expect(quatreDerniers('12-345-67')).toBe('4567')
  })

  it('distingue les virements sûrs des virements Interac', () => {
    expect(motif('PAIEMENT RECU MERCI')?.transfert).toBe('fort')
    expect(motif('VIREMENT INTERAC A UNE PERSONNE')?.transfert).toBe('faible')
    expect(motif('DEPOT SALAIRE EMPLOYEUR')?.categorie).toBe('paie')
    expect(motif('INTERNET VIR.DEBIT')?.transfert).toBe('fort')
    expect(motif('Remboursement D’Impôt GOUV. QUEBEC')?.categorie).toBe('impot-retour')
    expect(motif('Intérêts sur dépôt')?.categorie).toBe('placements-revenu')
    expect(motif('Intérêts sur découvert')?.categorie).toBe('interets')
    expect(motif('Paiement divers VRBO HOLDINGS', 45_000)?.categorie).toBe('location-chalet')
    expect(motif('AIRBNB * HMXYZ', -45_000)).toBeNull() // un séjour payé en voyage n'est pas un revenu
    expect(motif('VERS. PRET HYP.')).toBeNull() // découpé en capital et intérêts à l'étape 3
  })
})
