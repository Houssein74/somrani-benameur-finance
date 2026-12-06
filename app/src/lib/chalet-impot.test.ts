import { describe, expect, it } from 'vitest'
import { centsDe, lireRapportAirbnb } from './chalet-impot'

// Rapports fictifs, aux colonnes du rapport des transactions d'Airbnb.
const ANGLAIS = `Date,Type,Confirmation Code,Start Date,Nights,Guest,Listing,Details,Reference,Currency,Amount,Paid Out,Service Fee,Gross Earnings
03/15/2026,Reservation,HMEXEMPLE1,03/20/2026,2,Voyageur Fictif,Chalet exemple,,,CAD,485.00,,15.00,500.00
03/15/2026,Payout,,,,,,Transfer,,CAD,,485.00,,
04/02/2026,Reservation,HMEXEMPLE2,04/10/2026,3,Autre Voyageur,Chalet exemple,,,CAD,"1,164.00",,36.00,"1,200.00"
`
const FRANCAIS = `﻿Date;Type;Code de confirmation;Voyageur;Annonce;Montant;Frais de service;Revenus bruts
15/03/2026;Réservation;HMEXEMPLE1;Voyageur Fictif;Chalet exemple;485,00;15,00;500,00
02/04/2026;Versement;;;;;;
`

describe('rapport des transactions Airbnb', () => {
  it('lit les montants', () => {
    expect(centsDe('1,234.56')).toBe(123_456)
    expect(centsDe('1 234,56 $')).toBe(123_456)
    expect(centsDe('-12.30')).toBe(-1_230)
    expect(centsDe('')).toBeNull()
  })

  it('lit le rapport anglais : réservations seulement, dates mois/jour', () => {
    const l = lireRapportAirbnb(ANGLAIS)
    expect(l).toEqual([
      { code: 'HMEXEMPLE1', date: '2026-03-15', netCents: 48_500, fraisCents: 1_500, brutCents: 50_000 },
      { code: 'HMEXEMPLE2', date: '2026-04-02', netCents: 116_400, fraisCents: 3_600, brutCents: 120_000 },
    ])
  })

  it('lit le rapport français : dates jour/mois, et ne garde jamais le voyageur ni l’annonce', () => {
    const l = lireRapportAirbnb(FRANCAIS)
    expect(l).toEqual([{ code: 'HMEXEMPLE1', date: '2026-03-15', netCents: 48_500, fraisCents: 1_500, brutCents: 50_000 }])
    expect(JSON.stringify(l)).not.toMatch(/Voyageur|Chalet/)
  })

  it('refuse un fichier qui n’est pas ce rapport', () => {
    expect(() => lireRapportAirbnb('a,b\n1,2\n')).toThrow(/rapport des transactions/)
    expect(() => lireRapportAirbnb('Date,Type,Amount,Service Fee\n03/15/2026,Payout,485.00,\n')).toThrow(/Aucune réservation/)
  })
})
