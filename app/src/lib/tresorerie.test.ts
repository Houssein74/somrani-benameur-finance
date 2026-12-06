import { beforeEach, describe, expect, it } from 'vitest'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { ouvrirBase, type BD } from './db'
import { semerBase } from './db/base'
import { semerDemo } from './db/demo'
import { semerDemoDocuments } from './documents/demo'
import * as s from './db/schema'
import { soldeMarge, tresorerie } from './tresorerie'

// Tout est fictif : une paie aux deux semaines, une épicerie chaque semaine, un prêt mensuel, une marge à 6 %.
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
let bd: BD
beforeEach(() => {
  bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../drizzle') })
  semerBase(bd)
  bd.insert(s.compte).values([
    { id: 'cheques', institution: 'Banque Exemple', nom: 'Chèques', type: 'cheques' },
    { id: 'marge', institution: 'Banque Exemple', nom: 'Marge', type: 'marge' },
    { id: 'pret', institution: 'Prêteur Exemple', nom: 'Prêt auto', type: 'pret' },
  ]).run()
  bd.insert(s.dette).values([
    { compteId: 'pret', taux: 5, paiementCents: 50_000, frequence: 'mensuel', motifPaiement: 'PRET AUTO' },
    { compteId: 'marge', taux: 6, typeTaux: 'variable' },
  ]).run()
  const ops: (typeof s.operation.$inferInsert)[] = []
  let n = 0
  for (let d = '2026-06-05'; d <= '2026-11-30'; d = plus(d, 14)) ops.push({ id: `p${n++}`, compteId: 'cheques', dateOperation: d, montantCents: 200_000, descriptionMasquee: 'PAIE EMPLOYEUR', nature: 'revenu', categorieId: 'paie' })
  // Une épicerie par semaine, la dernière le 24 novembre : les relevés vont jusque-là.
  for (let d = '2026-06-02'; d <= '2026-11-30'; d = plus(d, 7)) ops.push({ id: `e${n++}`, compteId: 'cheques', dateOperation: d, montantCents: -30_000, descriptionMasquee: 'EPICERIE', nature: 'depense', categorieId: 'epicerie' })
  for (const m of ['2026-09', '2026-10', '2026-11']) ops.push({ id: `pa-${m}`, compteId: 'cheques', dateOperation: `${m}-10`, montantCents: -50_000, descriptionMasquee: 'PRET AUTO 123', nature: 'capital', categorieId: 'capital' })
  // La marge prélève ses intérêts le 20 de chaque mois.
  for (const m of ['2026-09', '2026-10', '2026-11']) ops.push({ id: `im-${m}`, compteId: 'marge', dateOperation: `${m}-20`, montantCents: -5_000, descriptionMasquee: 'INTERETS', nature: 'interets', categorieId: 'interets' })
  bd.insert(s.operation).values(ops).run()
  bd.insert(s.solde).values([{ compteId: 'marge', date: '2026-11-24', soldeCents: -1_000_000 }]).run()
})

describe('les trois prochains mois', () => {
  it('part d’aujourd’hui : la première semaine contient la date du jour', () => {
    const t = tresorerie(bd, 90, '2026-12-06')!
    expect(t.depart).toBe('2026-12-06')
    expect(t.semaines[0].debut <= '2026-12-06' && t.semaines[0].fin >= '2026-12-06').toBe(true)
    expect(t.semaines).toHaveLength(13)
    expect(t.semaines.at(-1)!.fin).toBe(t.fin)
  })

  it('dit jusqu’où vont les relevés et estime les jours entre le dernier solde connu et aujourd’hui', () => {
    const t = tresorerie(bd, 90, '2026-12-06')!
    expect(t.relevesJusquau).toBe('2026-11-24')
    expect(t.margeConnue).toBe(-1_000_000)
    expect(t.estime).toMatchObject({ du: '2026-11-25', au: '2026-12-05', jours: 11 })
    // La paie du 4 décembre tombe dans la période estimée et le dit.
    const paie = t.prevus.find((p) => p.date === '2026-12-04')!
    expect(paie.source).toBe('revenu')
    expect(paie.estime).toBe(true)
    expect(t.prevus.filter((p) => p.date >= t.depart).every((p) => !p.estime)).toBe(true)
    // Ce matin = le dernier solde connu plus l'estimation.
    expect(t.margeDepart).toBe(t.margeConnue + t.estime!.net)
  })

  it('prévoit paies et paiements de prêt au bon jour, et en tire la marge', () => {
    const t = tresorerie(bd, 90, '2026-11-25')!
    expect(t.estime).toBeNull()
    expect(t.rythme).toBe(30_000)
    const paies = t.prevus.filter((p) => p.source === 'revenu')
    expect(paies.length).toBeGreaterThanOrEqual(6)
    expect(paies.every((p) => p.cents === 200_000)).toBe(true)
    expect(t.prevus.filter((p) => p.source === 'pret').map((p) => p.date)).toEqual(['2026-12-10', '2027-01-10', '2027-02-10'])
    // 91 jours : tout ce qui est prévu, plus 13 semaines de rythme.
    const net = t.prevus.reduce((a, p) => a + p.cents, 0) - t.rythme * 13
    expect(t.semaines.at(-1)!.marge).toBe(-1_000_000 + net)
    expect(t.pointBas).not.toBeNull()
  })

  it('une grosse dépense irrégulière des 13 dernières semaines pèse sur le rythme', () => {
    const avant = tresorerie(bd, 90, '2026-12-06')!.rythme
    bd.insert(s.operation).values({ id: 'voyage', compteId: 'cheques', dateOperation: '2026-10-15', montantCents: -650_000, descriptionMasquee: 'AGENCE DE VOYAGE', nature: 'depense', categorieId: 'voyages' }).run()
    const apres = tresorerie(bd, 90, '2026-12-06')!
    expect(apres.semainesRythme).toBe(13)
    expect(apres.rythme - avant).toBe(50_000) // 6 500 $ ÷ 13 semaines
    // Hors des 13 semaines, elle ne compte plus.
    bd.insert(s.operation).values({ id: 'vieux', compteId: 'cheques', dateOperation: '2026-07-15', montantCents: -650_000, descriptionMasquee: 'AGENCE DE VOYAGE', nature: 'depense', categorieId: 'voyages' }).run()
    expect(tresorerie(bd, 90, '2026-12-06')!.rythme).toBe(apres.rythme)
  })

  it('les intérêts de la marge apparaissent chaque mois, à leur jour habituel, sur le solde prévu', () => {
    const t = tresorerie(bd, 90, '2026-12-06')!
    const interets = t.prevus.filter((p) => p.source === 'interets')
    expect(interets.map((p) => p.date)).toEqual(['2026-12-20', '2027-01-20', '2027-02-20'])
    expect(t.interets).toMatchObject({ taux: 6, jour: 'le 20 du mois', suppose: false })
    for (const p of interets) expect(p.cents).toBeLessThan(0)
    // Environ 10 000 $ × 6 % ÷ 12 = 50 $ : le solde prévu bouge un peu d'un mois à l'autre.
    expect(Math.abs(-interets[0].cents - 5_000)).toBeLessThan(2_000)
  })

  it('ajoute les taxes, l’assurance au renouvellement et les factures de vos documents, sans les compter deux fois', () => {
    bd.insert(s.fournisseur).values([{ id: 'f-elec', nom: 'Électricité Exemple', type: 'electricite' }]).run()
    // Électricité : une facture par mois, payée le 3 ; la dernière n'est pas encore payée.
    const factures: (typeof s.facture.$inferInsert)[] = []
    for (const [i, m] of ['2026-09', '2026-10', '2026-11'].entries()) {
      const id = `elec-${m}`
      const payee = i < 2
      factures.push({ id, fournisseurId: 'f-elec', date: `${m}-01`, echeance: `${m}-20`, montantCents: 12_000, statut: payee ? 'payee' : 'a_payer', bienId: 'duplex', compte4: '0042', ...(payee ? { operationId: `op-${id}`, opDate: `${m}-18`, opMontantCents: -12_000 } : {}) })
      if (payee) bd.insert(s.operation).values({ id: `op-${id}`, compteId: 'cheques', dateOperation: `${m}-18`, montantCents: -12_000, descriptionMasquee: 'ELECTRICITE', nature: 'depense', categorieId: 'maison' }).run()
    }
    bd.insert(s.facture).values(factures).run()
    bd.insert(s.compteTaxes).values({ id: 'tx', organisme: 'Ville Exemple', type: 'municipale', bienId: 'duplex', annee: 2027, totalCents: 240_000 }).run()
    bd.insert(s.versementTaxes).values({ id: 'tx-1', compteTaxesId: 'tx', date: '2027-02-01', montantCents: 120_000 }).run()
    bd.insert(s.police).values([
      { id: 'pol-25', type: 'habitation', assureur: 'Assureur Exemple', bienId: 'duplex', debut: '2025-12-20', fin: '2026-12-19', primeCents: 110_000, frequencePaiement: 'annuel', renouvellement: '2026-12-20' },
      { id: 'pol-26', type: 'habitation', assureur: 'Assureur Exemple', bienId: 'duplex', debut: '2026-12-20', fin: '2027-12-19', primeCents: 121_000, frequencePaiement: 'annuel', renouvellement: '2027-12-20' },
      { id: 'pol-auto', type: 'auto', assureur: 'Assureur Exemple', vehicule: 'Auto', debut: '2026-08-15', fin: '2027-08-14', primeCents: 240_000, frequencePaiement: 'mensuel', renouvellement: '2026-12-30' },
    ] as (typeof s.police.$inferInsert)[]).run()
    const t = tresorerie(bd, 90, '2026-12-06')!
    const de = (src: string) => t.prevus.filter((p) => p.source === src)
    expect(de('taxes').map((p) => [p.date, p.cents])).toEqual([['2027-02-01', -120_000]])
    // La nouvelle prime, déjà déposée, remplace l'ancienne ; une prime prélevée chaque mois reste dans le rythme.
    expect(de('assurance').map((p) => [p.date, p.cents])).toEqual([['2026-12-20', -121_000]])
    // La facture reçue, puis la série qui continue au même pas.
    const elec = de('facture')
    // Échue le 20 novembre sans paiement trouvé : elle reste à payer, dès le lendemain du dernier solde connu.
    expect(elec[0]).toMatchObject({ date: '2026-11-25', estime: true, cents: -12_000 })
    expect(elec[0].note).toMatch(/^en retard/)
    expect(elec.slice(1).every((p) => p.note === 'comme d’habitude' && p.cents === -12_000)).toBe(true)
    expect(elec[1].date).toBe('2026-12-20')
    expect(elec.length).toBeGreaterThanOrEqual(3)
    // Ses paiements passés sortent du rythme : il reste l'épicerie seule.
    expect(t.rythme).toBe(30_000)
  })

  it('une dette qui passerait sous zéro s’affiche comme un solde disponible', () => {
    expect(soldeMarge(-1_234_500)).toMatch(/^12.345.\$ dus$/)
    expect(soldeMarge(50_000)).toMatch(/500.*\$ disponibles$/)
    expect(soldeMarge(0)).toMatch(/disponible$/)
  })

  it('tourne sur la démo de 14 mois', () => {
    const demo = ouvrirBase(':memory:').bd
    migrate(demo, { migrationsFolder: path.resolve(__dirname, '../../drizzle') })
    semerBase(demo)
    semerDemo(demo)
    semerDemoDocuments(demo)
    const t = tresorerie(demo, 90, '2026-12-06')!
    expect(t.semaines[0].debut).toBe('2026-12-06')
    expect(t.semainesRythme).toBe(13)
    expect(t.prevus.filter((p) => p.source === 'interets').length).toBe(3)
    expect(t.prevus.some((p) => p.source === 'facture')).toBe(true)
  })
})
