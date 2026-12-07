import { beforeEach, describe, expect, it } from 'vitest'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { ouvrirBase, type BD } from './db'
import { semerBase } from './db/base'
import * as s from './db/schema'
import { abonnements, decider, frequenceDe, rangerPrelevement, resume } from './abonnements'
import { compteDeResultat } from './analyses'

// Tout est fictif.
let bd: BD
beforeEach(() => {
  bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../drizzle') })
  semerBase(bd)
  bd.insert(s.membre).values({ id: 'moi', nom: 'Moi' }).onConflictDoNothing().run()
  bd.insert(s.compte).values({ id: 'carte', institution: 'Banque Exemple', nom: 'Carte', type: 'carte' }).run()
  bd.insert(s.marchand).values([
    { id: 'video', nom: 'Video Exemple', cleNormalisee: 'VIDEO EXEMPLE' },
    { id: 'gym', nom: 'Gym Exemple', cleNormalisee: 'GYM EXEMPLE' },
    { id: 'epi', nom: 'Epicerie Exemple', cleNormalisee: 'EPICERIE EXEMPLE' },
    { id: 'cloud', nom: 'Cloud Exemple', cleNormalisee: 'CLOUD EXEMPLE' },
  ]).run()
  const ops: (typeof s.operation.$inferInsert)[] = []
  let n = 0
  const add = (m: string, d: string, c: number) => ops.push({ id: `o${++n}`, compteId: 'carte', marchandId: m, dateOperation: d, montantCents: -c, descriptionMasquee: m, nature: 'depense' })
  for (let i = 1; i <= 11; i++) add('video', `2026-${String(i).padStart(2, '0')}-09`, i < 8 ? 1_799 : 2_299) // hausse en août
  for (let i = 1; i <= 10; i++) add('gym', `2026-${String(i).padStart(2, '0')}-01`, 4_296)
  for (const d of ['2026-10-02', '2026-10-09', '2026-10-15', '2026-11-01', '2026-11-20']) add('epi', d, 8_000 + d.length * 731)
  add('cloud', '2025-03-14', 13_900)
  add('cloud', '2026-03-14', 13_900)
  bd.insert(s.operation).values(ops).run()
})

describe('abonnements', () => {
  it('reconnaît mensuel et annuel, jamais une épicerie', () => {
    expect(frequenceDe(['2026-01-09', '2026-02-09', '2026-03-10'], [1_799, 1_799, 1_799])).toBe('mensuel')
    expect(frequenceDe(['2026-01-09', '2026-01-16', '2026-01-23'], [1_799, 1_799, 1_799])).toBeNull()
    const l = abonnements(bd)
    expect(l.map((a) => [a.nom, a.frequence])).toEqual([
      ['Gym Exemple', 'mensuel'],
      ['Video Exemple', 'mensuel'],
      ['Cloud Exemple', 'annuel'],
    ])
    expect(l[1]).toMatchObject({ montantCents: 2_299, payeCes3Mois: true, arrete: false })
    expect(l[2]).toMatchObject({ parMoisCents: Math.round(13_900 / 12), prochain: '2027-03-14' })
  })

  it('signale une hausse de prix, et un service annulé qui revient', () => {
    // La hausse est vue au premier prélèvement plus cher ; ensuite, le nouveau prix devient la norme.
    const video = () => abonnements(bd).find((a) => a.marchandId === 'video')!
    expect(video().hausse).toBeNull()
    bd.insert(s.operation).values({ id: 'v12', compteId: 'carte', marchandId: 'video', dateOperation: '2026-12-09', montantCents: -2_799, descriptionMasquee: 'video', nature: 'depense' }).run()
    expect(video().hausse).toEqual({ de: 2_299, a: 2_799 })
    decider(bd, { marchandId: 'gym', statut: 'a_annuler', note: 'en personne' }, 'moi', '2026-09-15')
    const gym = abonnements(bd).find((a) => a.marchandId === 'gym')!
    expect(gym).toMatchObject({ statut: 'a_annuler', note: 'en personne', revient: { date: '2026-10-01', cents: 4_296 } })
    // Plus prélevé depuis deux échéances : sans doute arrêté, il ne compte plus dans « à faire ».
    expect(gym.arrete).toBe(true)
    expect(resume(abonnements(bd)).aFaireAn).toBe(0)
  })

  it('les assurances et les factures ne sont pas des abonnements ; un prélèvement se range dans les frais d’un bien (7 déc. 2026)', () => {
    bd.insert(s.marchand).values([
      { id: 'assur', nom: 'Assurance Exemple', cleNormalisee: 'ASSURANCE EXEMPLE' },
      { id: 'net', nom: 'Internet Exemple', cleNormalisee: 'INTERNET EXEMPLE' },
    ]).run()
    const ops: (typeof s.operation.$inferInsert)[] = []
    for (let i = 1; i <= 11; i++) {
      const m = String(i).padStart(2, '0')
      ops.push({ id: `as${i}`, compteId: 'carte', marchandId: 'assur', dateOperation: `2026-${m}-24`, montantCents: -15_858, descriptionMasquee: 'ASSURANCE EXEMPLE', nature: 'depense', categorieId: 'assurances' })
      ops.push({ id: `ne${i}`, compteId: 'carte', marchandId: 'net', dateOperation: `2026-${m}-09`, montantCents: -9_417, descriptionMasquee: 'INTERNET EXEMPLE', nature: 'depense', categorieId: 'loisirs' })
    }
    bd.insert(s.operation).values(ops).run()
    const avant = resume(abonnements(bd)).coutMois
    // L'assurance (catégorie Assurances) est un frais fixe d'office ; l'Internet, en loisirs, reste un abonnement.
    expect(abonnements(bd).find((a) => a.marchandId === 'assur')).toMatchObject({ genre: 'frais_fixe', genreChoisi: false, anneeCents: 11 * 15_858, anneeEstimeeCents: 12 * 15_858 })
    expect(abonnements(bd).find((a) => a.marchandId === 'net')?.genre).toBe('abonnement')
    // L'Internet du chalet : rangé dans les frais du chalet, il sort des abonnements et entre au compte du chalet.
    rangerPrelevement(bd, 'net', 'chalet', 'moi')
    expect(abonnements(bd).find((a) => a.marchandId === 'net')).toMatchObject({ genre: 'chalet', genreChoisi: true })
    expect(resume(abonnements(bd)).coutMois).toBe(avant - 9_417)
    const chalet = compteDeResultat(bd, 'chalet', '2026-11-30')
    expect(chalet?.frais.find((f) => f.nom === 'Internet Exemple')).toMatchObject({ n: expect.any(Number) })
    expect(chalet!.frais.find((f) => f.nom === 'Internet Exemple')!.n).toBeGreaterThanOrEqual(10) // les mois de la période mesurée
    // L'assurance du prêt : un frais du duplex, sous son propre nom.
    rangerPrelevement(bd, 'assur', 'assurance_pret', 'moi')
    expect(bd.select().from(s.fraisBien).all().map((f) => [f.bienId, f.nom])).toEqual(expect.arrayContaining([['duplex', 'Assurance de prêt (Assurance Exemple)']]))
    // Et on peut le remettre dans les abonnements.
    rangerPrelevement(bd, 'net', 'abonnement', 'moi')
    expect(abonnements(bd).find((a) => a.marchandId === 'net')?.genre).toBe('abonnement')
  })

  it('un abonnement annuel connu se voit dès un seul prélèvement, et un montant en dollars américains qui varie ne le cache pas', () => {
    bd.insert(s.marchand).values([
      { id: 'g1', nom: 'Google *google One', cleNormalisee: 'GOOGLE *GOOGLE ONE' },
      { id: 'gd', nom: 'Paypal *godaddy', cleNormalisee: 'PAYPAL *GODADDY' },
      { id: 'ia', nom: 'Anthropic', cleNormalisee: 'ANTHROPIC' },
      { id: 'resto', nom: 'Resto Exemple', cleNormalisee: 'RESTO EXEMPLE' },
    ]).run()
    const ops: (typeof s.operation.$inferInsert)[] = [
      { id: 'g1a', compteId: 'carte', marchandId: 'g1', dateOperation: '2026-04-02', montantCents: -26_999, descriptionMasquee: 'GOOGLE *Google One', nature: 'depense' },
      { id: 'gda', compteId: 'carte', marchandId: 'gd', dateOperation: '2026-06-15', montantCents: -4_520, descriptionMasquee: 'PAYPAL *GODADDY', nature: 'depense' },
      { id: 'rea', compteId: 'carte', marchandId: 'resto', dateOperation: '2026-06-15', montantCents: -4_520, descriptionMasquee: 'RESTO EXEMPLE', nature: 'depense' },
      // En dollars américains : 28,15 $, puis 29,02 $, puis un forfait plus cher.
      ...[['2026-08-03', 2_815], ['2026-09-03', 2_902], ['2026-10-03', 14_210], ['2026-11-03', 14_388]].map(([d, c], i) => ({ id: `ia${i}`, compteId: 'carte', marchandId: 'ia', dateOperation: d as string, montantCents: -(c as number), descriptionMasquee: 'ANTHROPIC', nature: 'depense' as const })),
    ]
    bd.insert(s.operation).values(ops).run()
    const l = abonnements(bd)
    expect(l.find((a) => a.marchandId === 'g1')).toMatchObject({ frequence: 'annuel', prochain: '2027-04-02' })
    expect(l.find((a) => a.marchandId === 'gd')).toMatchObject({ frequence: 'annuel' })
    expect(l.find((a) => a.marchandId === 'ia')).toMatchObject({ frequence: 'mensuel', montantCents: 14_388 })
    expect(l.find((a) => a.marchandId === 'resto')).toBeUndefined()
  })
})
