import { describe, expect, it } from 'vitest'
import { dateCourte, fourchette, montant, nomMoisAnnee } from './format'

describe('formats', () => {
  it('montants en fr-CA avec espaces insécables et vrai moins', () => {
    expect(montant(-184_400)).toBe('−1 844 $')
    expect(montant(47_301_900)).toBe('473 019 $')
    expect(montant(165_804, { decimales: true })).toBe('1 658,04 $')
    expect(montant(268_400, { signe: true })).toBe('+2 684 $')
  })
  it('dates courtes', () => {
    expect(dateCourte('2026-12-18')).toBe('18 déc. 2026')
  })
  it('fourchettes', () => {
    const attendu = `entre ${montant(-40_000)} et ${montant(15_000, { signe: true })}`
    expect(attendu.replace(/\s/g, ' ')).toBe('entre −400 $ et +150 $')
    expect(fourchette(-40_000, 15_000)).toBe(attendu)
    expect(fourchette(15_000, -40_000)).toBe(attendu)
    expect(fourchette(-12_000, -12_000)).toBe(montant(-12_000))
  })
  it('mois en toutes lettres', () => {
    expect(nomMoisAnnee('2026-11')).toBe('novembre 2026')
  })
})
