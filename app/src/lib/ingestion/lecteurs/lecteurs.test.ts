import { describe, expect, it } from 'vitest'
import { releveExemple } from '../../../../scripts/releve-exemple'
import { pagesPdf, lignesCsv } from '../contenu'
import { controler, balance } from '../controle'
import { reconnaitre } from '.'
import { bnBancaire } from './bn-bancaire'
import { cents, lireTableau } from './tableur'

describe('relevé PDF de la Banque Nationale (fictif)', () => {
  it('lit le compte, la période, les soldes et chaque opération, au cent près', async () => {
    const pages = await pagesPdf(await releveExemple())
    const contenu = { genre: 'pdf' as const, pages }
    expect(reconnaitre(contenu)?.id).toBe('bn-bancaire')
    const r = bnBancaire.lire(contenu)
    expect(r.dateReleve).toBe('2026-11-25')
    expect(r.comptes).toHaveLength(1)
    const c = r.comptes[0]
    expect(c).toMatchObject({ derniers4: '4567', type: 'cheques', periode: { debut: '2026-10-26', fin: '2026-11-25' }, soldeOuvertureCents: 120_000 })
    expect(c.operations.map((o) => [o.dateOperation, o.montantCents])).toEqual([
      ['2026-10-26', 7_000],
      ['2026-10-26', -12_500],
      ['2026-11-02', -150_000],
      ['2026-11-05', 250_000],
      ['2026-11-12', -120_000],
      ['2026-11-19', 250_000],
    ])
    expect(balance(controler(r))).toBe(true)
  })

  it('suit un tableau qui continue sur une autre page, sans perdre les opérations d’après', async () => {
    const r = bnBancaire.lire({ genre: 'pdf', pages: await pagesPdf(await releveExemple({ sautApres: 3, totalAffiche: 344_500 })) })
    expect(r.comptes).toHaveLength(1)
    expect(r.comptes[0].operations).toHaveLength(6)
    expect(r.comptes[0].soldeClotureCents).toBe(344_500)
    expect(balance(controler(r))).toBe(true)
  })

  it('signale un relevé qui ne balance pas', async () => {
    const r = bnBancaire.lire({ genre: 'pdf', pages: await pagesPdf(await releveExemple()) })
    r.comptes[0].soldeClotureCents! += 1
    const [k] = controler(r)
    expect(k.ecartCents).toBe(-1)
    expect(balance([k])).toBe(false)
  })
})

describe('exports CSV et Excel', () => {
  it('laisse à Claude un tableau qui n’est pas une liste d’opérations (historique d’un prêt…)', () => {
    expect(reconnaitre({ genre: 'tableur', feuilles: [{ nom: 'pret.csv', lignes: [['No', 'Échéance', 'Versement'], ['1', '2026-11-05', '123,45']] }] })).toBeNull()
    expect(reconnaitre({ genre: 'tableur', feuilles: [{ nom: 'a.csv', lignes: [['Date', 'Description', 'Montant']] }] })?.id).toBe('tableur')
  })

  it('lit un CSV français (point-virgule, virgule décimale, windows-1252)', async () => {
    const texte = 'Compte;Date;Description;Débit;Crédit;Solde\n12-345-67;2026-11-02;Épicerie;45,10;;954,90\n12-345-67;2026-11-03;Dépôt;;100,00;1 054,90\n'
    const octets = new Uint8Array([...texte].map((ch) => ch.charCodeAt(0))) // latin-1 : « É » sur un octet
    const r = lireTableau(await lignesCsv(octets))
    const c = r.comptes[0]
    expect(c.derniers4).toBe('4567')
    expect(c.operations.map((o) => o.montantCents)).toEqual([-4_510, 10_000])
    expect(c.operations[0].description).toBe('Épicerie')
    expect([c.soldeOuvertureCents, c.soldeClotureCents]).toEqual([100_000, 105_490])
    expect(r.avertissements).toEqual([])
  })

  it('remet dans l’ordre un export du plus récent au plus ancien, montant signé', () => {
    const r = lireTableau([
      ['Transaction Date', 'Description', 'Amount'],
      ['11/20/2026', 'GROCERY', '-12.50'],
      ['11/05/2026', 'PAYMENT - THANK YOU', '300.00'],
    ], 'carte-9999.csv')
    expect(r.comptes[0].derniers4).toBe('9999')
    expect(r.comptes[0].operations.map((o) => o.dateOperation)).toEqual(['2026-11-05', '2026-11-20'])
    expect(r.comptes[0].soldeOuvertureCents).toBeNull()
  })

  it('lit les montants des cellules', () => {
    expect(['1 234,56', '-12,5', '1,234.56', '$12.00', '(12.00)', '600.00-', ''].map(cents)).toEqual([123_456, -1_250, 123_456, 1_200, -1_200, -60_000, null])
  })

  it('refuse un tableau sans en-tête reconnaissable', () => {
    expect(() => lireTableau([['a', 'b'], ['1', '2']])).toThrow('en-tête')
  })
})
