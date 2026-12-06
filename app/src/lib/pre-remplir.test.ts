import { beforeEach, describe, expect, it } from 'vitest'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { ouvrirBase, type BD } from './db'
import { semerBase } from './db/base'
import * as s from './db/schema'
import { apercu, appliquerPreRemplir, lirePreRemplir } from './pre-remplir'
import { construireBase, lireHypotheses } from './simulateur/base'
import { preReglages } from './simulateur/scenarios'
import { appliquerMarchands } from './ia/categoriser'
import { eq } from 'drizzle-orm'

// Tout est fictif : une paie qui augmente en cours d'année, un service mensuel, de l'épicerie, un prêt.
let bd: BD
const lien = (x: unknown) => Buffer.from(JSON.stringify(x)).toString('base64url')

beforeEach(() => {
  bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../drizzle') })
  semerBase(bd)
  bd.insert(s.compte).values([
    { id: 'cheques', institution: 'Banque Exemple', nom: 'Chèques', type: 'cheques' },
    { id: 'pret', institution: 'Prêteur Exemple', nom: 'Prêt auto exemple', type: 'pret' },
  ]).run()
  bd.insert(s.solde).values({ compteId: 'pret', date: '2026-11-30', soldeCents: -1_000_000 }).run()
  bd.insert(s.marchand).values([{ id: 'svc', nom: 'Service Exemple', cleNormalisee: 'service exemple' }, { id: 'epi', nom: 'Épicerie Exemple', cleNormalisee: 'epicerie exemple' }]).run()
  const ops: (typeof s.operation.$inferInsert)[] = []
  let i = 0
  for (let m = 0; m < 12; m++) {
    const mois = `${m === 0 ? 2025 : 2026}-${String(m === 0 ? 12 : m).padStart(2, '0')}`
    for (const j of ['05', '19']) ops.push({ id: `paie-${i++}`, compteId: 'cheques', dateOperation: `${mois}-${j}`, montantCents: m < 6 ? 200_000 : 220_000, descriptionMasquee: 'PAIE EXEMPLE', nature: 'revenu', categorieId: 'paie' })
    ops.push({ id: `svc-${m}`, compteId: 'cheques', dateOperation: `${mois}-10`, montantCents: -2_000, descriptionMasquee: 'SERVICE EXEMPLE', marchandId: 'svc', nature: 'depense', categorieId: 'loisirs' })
    ops.push({ id: `epi-${m}`, compteId: 'cheques', dateOperation: `${mois}-12`, montantCents: -50_000, descriptionMasquee: 'EPICERIE EXEMPLE', marchandId: 'epi', nature: 'depense', categorieId: 'epicerie' })
  }
  bd.insert(s.operation).values(ops).run()
})

const LIEN = {
  hypotheses: { h: { naissance: '1980-03' }, roles: { 'PAIE EXEMPLE': 'bn' } },
  dettes: [{ compte: 'auto exemple', type: 'pret', taux: 3, paiement: 300, frequence: 'aux_deux_semaines' }],
  budgets: [{ categorie: 'epicerie', montant: 400, periode: 'mois' }],
  abonnements: [{ nom: 'service exemple', statut: 'annule' }, { nom: 'inconnu', statut: 'a_bloquer' }],
  rappels: [{ titre: 'Rappel exemple', date: '2026-12-31', note: 'fictif' }],
}

describe('le lien « Ce que l’on sait déjà »', () => {
  it('montre ce qui changerait, sans rien enregistrer', () => {
    const a = apercu(bd, lirePreRemplir(lien(LIEN)))
    expect(a.champs.map((c) => c.nom)).toEqual(expect.arrayContaining([expect.stringMatching(/naissance/i), expect.stringContaining('PAIE EXEMPLE')]))
    // Jamais de nom interne ni de crochets dans l'aperçu (revue B4).
    for (const c of a.champs) expect(`${c.nom} ${c.avant} ${c.apres}`).not.toMatch(/\[|\]|\{|naissance:|\bh\.|serviceA65|bn65|hRed|rentes\./)
    expect(a.dettes[0].comptes.map((c) => c.id)).toEqual(['pret'])
    expect(a.mesures?.abonnements.find((x) => x.nom === 'inconnu')?.trouves).toEqual([])
    expect(bd.select().from(s.budget).all()).toHaveLength(0)
  })

  it('fusionne les hypothèses au lieu de les remplacer, et n’enregistre rien deux fois', () => {
    const n = appliquerPreRemplir(bd, lirePreRemplir(lien(LIEN)), 'houssein')
    expect(n).toBeGreaterThanOrEqual(6)
    const h = lireHypotheses(bd)
    expect(h.h.naissance).toBe('1980-03')
    expect(h.roles['PAIE EXEMPLE']).toBe('bn')
    expect(bd.select().from(s.dette).all()[0]).toMatchObject({ paiementCents: 30_000, frequence: 'aux_deux_semaines', taux: 3 })
    expect(bd.select().from(s.abonnement).all()).toMatchObject([{ marchandId: 'svc', statut: 'annule' }])
    expect(bd.select().from(s.rappel).all()).toHaveLength(1)
    // Un second lien qui ne touche qu'à une rente garde la naissance enregistrée.
    appliquerPreRemplir(bd, lirePreRemplir(lien({ hypotheses: { rentes: { rrqH: 1000 } } })), 'houssein')
    expect(lireHypotheses(bd).h.naissance).toBe('1980-03')
    expect(appliquerPreRemplir(bd, lirePreRemplir(lien(LIEN)), 'houssein')).toBe(0)
  })

  it('refuse un rôle inconnu ou un rappel sans date', () => {
    expect(() => lirePreRemplir(lien({ hypotheses: { roles: { X: 'rien' } } }))).toThrow(/Rôle/)
    expect(() => lirePreRemplir(lien({ rappels: [{ titre: 'X', date: '' }] }))).toThrow(/Rappel/)
  })

  it('« Vos mesures » prend les budgets et retire les abonnements arrêtés ; « Rien ne change » garde le mesuré', () => {
    appliquerPreRemplir(bd, lirePreRemplir(lien(LIEN)), 'houssein')
    const b = construireBase(bd, '2026-12-05')!
    const epi = b.base.depenses.find((d) => d.id === 'epicerie')!
    const loi = b.base.depenses.find((d) => d.id === 'loisirs')!
    expect(epi).toMatchObject({ base: 6000, cible: 4800 })
    expect(loi).toMatchObject({ base: 240, cible: 0 })
    const [mesures, rien] = preReglages(b)
    expect(mesures.p.cibles.epicerie).toBe(4800)
    expect(rien.p.cibles.epicerie).toBe(6000)
    // La paie au montant d'aujourd'hui : 2 200 $ × 24 dépôts, pas la moyenne de l'année.
    expect(b.base.revenus.bn).toBe(52_800)
  })

  it('un remboursement d’assurance sans nature réduit la catégorie choisie, et les suivants aussi', () => {
    bd.insert(s.marchand).values({ id: 'ass', nom: 'Assureur Exemple', cleNormalisee: 'assureur exemple' }).run()
    bd.insert(s.operation).values([
      { id: 'sante-1', compteId: 'cheques', dateOperation: '2026-05-02', montantCents: -30_000, descriptionMasquee: 'PHARMACIE EXEMPLE', nature: 'depense', categorieId: 'sante' },
      { id: 'ass-1', compteId: 'cheques', dateOperation: '2026-05-20', montantCents: 12_000, descriptionMasquee: 'ASSUREUR EXEMPLE', marchandId: 'ass' },
    ]).run()
    const l = lirePreRemplir(lien({ marchands: [{ nom: 'assureur', categorie: 'sante' }] }))
    expect(apercu(bd, l).mesures?.marchands[0].trouves).toMatchObject([{ marchandId: 'ass', n: 1, cents: 12_000 }])
    expect(appliquerPreRemplir(bd, l, 'houssein')).toBe(1)
    expect(bd.select().from(s.operation).where(eq(s.operation.id, 'ass-1')).get()).toMatchObject({ categorieId: 'sante', nature: 'remboursement' })
    const b = construireBase(bd, '2026-12-05')!
    expect(b.base.depenses.find((d) => d.id === 'sante')?.base).toBe(180)
    bd.insert(s.operation).values({ id: 'ass-2', compteId: 'cheques', dateOperation: '2026-11-20', montantCents: 5_000, descriptionMasquee: 'ASSUREUR EXEMPLE', marchandId: 'ass' }).run()
    expect(appliquerMarchands(bd)).toBe(1)
    expect(bd.select().from(s.operation).where(eq(s.operation.id, 'ass-2')).get()).toMatchObject({ categorieId: 'sante', nature: 'remboursement' })
    expect(appliquerPreRemplir(bd, l, 'houssein')).toBe(0)
  })
})
