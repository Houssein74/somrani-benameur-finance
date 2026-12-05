import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { and, eq, isNull } from 'drizzle-orm'
import { releveExemple } from '../../../scripts/releve-exemple'
import { ouvrirBase, type BD } from '../db'
import { semerBase } from '../db/base'
import * as s from '../db/schema'
import { annuler } from '../journal'
import { publier, recevoir, relire, retirer, traiterDocument } from './pipeline'

let bd: BD
let dossier: string
const avant = process.env.DATA_DIR

beforeEach(() => {
  dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'boussole-test-'))
  process.env.DATA_DIR = dossier
  bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../../drizzle') })
  semerBase(bd)
})
afterEach(() => {
  process.env.DATA_DIR = avant
  fs.rmSync(dossier, { recursive: true, force: true })
})

const compteCheques = { id: 'cheques', institution: 'Banque Nationale', nom: 'Chèques exemple', type: 'cheques' as const, derniers4: '4567' }
const compteCarte = { id: 'carte', institution: 'Banque Nationale', nom: 'Carte exemple', type: 'carte' as const, derniers4: '9999' }

async function deposer(octets: Uint8Array, nom: string) {
  const r = recevoir(bd, { octets, nom, deposePar: 'houssein' })
  return { ...r, doc: r.deja ? null : await traiterDocument(bd, r.id) }
}
const csv = (lignes: string[]) => new TextEncoder().encode(lignes.join('\n') + '\n')
const ops = (compteId: string) => bd.select().from(s.operation).where(and(eq(s.operation.compteId, compteId), eq(s.operation.statut, 'actif'))).all()
const cas = () => bd.select().from(s.aVerifier).where(isNull(s.aVerifier.resoluLe)).all()

describe('dépôt d’un relevé', () => {
  it('retient un compte inconnu dans « À vérifier », puis publie une fois le compte créé', async () => {
    const { id, doc } = await deposer(await releveExemple(), 'releve.pdf')
    expect(doc).toMatchObject({ statut: 'a_verifier', raison: 'Compte inconnu', lecteur: 'bn-bancaire', periodeDebut: '2026-10-26', periodeFin: '2026-11-25' })
    expect(cas()).toEqual([expect.objectContaining({ type: 'compte_inconnu', documentId: id, donnees: expect.objectContaining({ derniers4: '4567', type: 'cheques' }) })])
    expect(bd.select().from(s.operation).all()).toHaveLength(0)

    bd.insert(s.compte).values(compteCheques).run()
    expect(publier(bd, id, 'houssein')).toEqual({ publie: true, nouvelles: 6, connues: 0 })
    expect(cas()).toHaveLength(0)
    expect(ops('cheques').reduce((t, o) => t + o.montantCents, 0)).toBe(224_500)
    expect(bd.select().from(s.solde).all().map((x) => [x.date, x.soldeCents])).toEqual([
      ['2026-10-25', 120_000],
      ['2026-11-25', 344_500],
    ])
    expect(ops('cheques').find((o) => o.montantCents === 250_000)).toMatchObject({ categorieId: 'paie', nature: 'revenu' })
    // L'original est rangé, sans numéro complet dans le nom.
    const d = bd.select().from(s.document).where(eq(s.document.id, id)).get()!
    expect(d.cheminArchive).toMatch(/^archive[\\/]2026[\\/]BN cheques ··4567[\\/]2026-11-25 BN cheques ··4567\.pdf$/)
    expect(fs.existsSync(path.join(dossier, d.cheminArchive))).toBe(true)
  })

  it('reconnaît un fichier déjà déposé', async () => {
    bd.insert(s.compte).values(compteCheques).run()
    const octets = await releveExemple()
    const a = await deposer(octets, 'releve.pdf')
    const b = await deposer(octets, 'copie.pdf')
    expect(b).toMatchObject({ id: a.id, deja: true })
    expect(bd.select().from(s.document).all()).toHaveLength(1)
  })

  it('garde un fichier qu’il ne sait pas lire, sans rien publier', async () => {
    const { doc } = await deposer(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'capture.png')
    expect(doc).toMatchObject({ statut: 'non_lu', genre: 'image' })
    expect(doc!.raison).toContain('Claude')
  })

  it('retient un relevé qui ne balance pas, et le publie si vous le décidez', async () => {
    bd.insert(s.compte).values(compteCheques).run()
    const { id } = await deposer(await releveExemple(), 'releve.pdf')
    const d = bd.select().from(s.document).where(eq(s.document.id, id)).get()!
    retirer(bd, id, 'houssein')
    const controles = (d.controles as { ecartCents: number | null }[]).map((c) => ({ ...c, ecartCents: 250 }))
    bd.update(s.document).set({ controles }).where(eq(s.document.id, id)).run()
    expect(publier(bd, id, 'houssein').publie).toBe(false)
    expect(cas()).toEqual([expect.objectContaining({ type: 'solde' })])
    expect(publier(bd, id, 'houssein', { malgreEcart: true }).publie).toBe(true)
    expect(cas()).toHaveLength(0)
  })
})

describe('doublons entre sources', () => {
  it('un export qui chevauche un relevé n’ajoute que les opérations nouvelles', async () => {
    bd.insert(s.compte).values(compteCheques).run()
    await deposer(await releveExemple(), 'releve.pdf')
    const { doc } = await deposer(
      csv(['Compte;Date;Description;Débit;Crédit', '12-345-67;2026-11-06;DEPOT SALAIRE EMPLOYEUR;;2500,00', '12-345-67;2026-11-19;DEPOT SALAIRE EMPLOYEUR;;2500,00', '12-345-67;2026-11-27;EPICERIE EXEMPLE;52,10;']),
      'export.csv',
    )
    expect(doc).toMatchObject({ statut: 'publie', typeDocument: 'export' })
    expect(ops('cheques')).toHaveLength(7)
    expect(ops('cheques').filter((o) => o.documentId === doc!.id).map((o) => o.montantCents)).toEqual([-5_210])
  })

  it('le relevé remplace l’export et reprend vos corrections ; le retirer rend l’export', async () => {
    bd.insert(s.compte).values(compteCheques).run()
    const exp = await deposer(csv(['Compte;Date;Description;Montant', '12-345-67;2026-11-02;PRET HYPOTHECAIRE;-1500,00']), 'export.csv')
    const [o] = ops('cheques')
    bd.update(s.operation).set({ note: 'Hypothèque du chalet', categorieId: 'maison' }).where(eq(s.operation.id, o.id)).run()

    const rel = await deposer(await releveExemple(), 'releve.pdf')
    const actives = ops('cheques')
    expect(actives).toHaveLength(6)
    expect(actives.find((x) => x.montantCents === -150_000)).toMatchObject({ documentId: rel.id, note: 'Hypothèque du chalet', categorieId: 'maison', prioriteSource: 3 })
    expect(bd.select().from(s.operation).where(eq(s.operation.id, o.id)).get()).toMatchObject({ statut: 'remplace' })

    retirer(bd, rel.id, 'houssein')
    expect(ops('cheques').map((x) => x.documentId)).toEqual([exp.id])
  })

  it('deux relevés qui se suivent gardent chacun leur café au même prix, même à 2 jours d’écart', async () => {
    bd.insert(s.compte).values(compteCheques).run()
    const nov = await deposer(await releveExemple({ lignes: [['24 NOV', 'CAFE EXEMPLE', 450, null]] }), 'nov.pdf')
    const dec = await deposer(await releveExemple({ date: '2026-12-25', precedent: '25 NOV', ouverture: 119_550, lignes: [['26 NOV', 'CAFE EXEMPLE', 450, null]] }), 'dec.pdf')
    expect([nov.doc!.statut, dec.doc!.statut]).toEqual(['publie', 'publie'])
    expect(ops('cheques').map((o) => o.dateOperation)).toEqual(['2026-11-24', '2026-11-26'])
  })

  it('deux opérations identiques le même jour restent deux opérations', async () => {
    bd.insert(s.compte).values(compteCheques).run()
    const lignes = ['Compte;Date;Description;Montant', '12-345-67;2026-11-02;CAFE;-4,50', '12-345-67;2026-11-02;CAFE;-4,50']
    await deposer(csv(lignes), 'a.csv')
    expect(ops('cheques')).toHaveLength(2)
    await deposer(csv([...lignes, '12-345-67;2026-11-03;CAFE;-4,50']), 'b.csv')
    expect(ops('cheques')).toHaveLength(3)
  })
})

describe('virements entre vos comptes', () => {
  async function relevéEtCarte() {
    bd.insert(s.compte).values([compteCheques, compteCarte]).run()
    await deposer(await releveExemple({ lignes: [['12 NOV', 'MOBILE VIREMENT MC', 120_000, null]] }), 'releve.pdf')
    return deposer(csv(['Compte;Date;Description;Montant', '****9999;2026-11-13;PAIEMENT RECU MERCI;1200,00', '****9999;2026-11-14;LIBRAIRIE EXEMPLE;-45,00']), 'carte.csv')
  }

  it('apparie le paiement de la carte avec sa sortie du compte chèques', async () => {
    await relevéEtCarte()
    const sortie = ops('cheques')[0]
    const entree = ops('carte').find((o) => o.montantCents === 120_000)!
    expect(sortie.groupeTransfert).toBeTruthy()
    expect(entree.groupeTransfert).toBe(sortie.groupeTransfert)
    expect([sortie.categorieId, entree.categorieId]).toEqual(['paiement-carte', 'paiement-carte'])
    expect(ops('carte').find((o) => o.montantCents === -4_500)).toMatchObject({ nature: 'depense', groupeTransfert: null })
  })

  it('un Interac sans autre moitié n’est pas un virement', async () => {
    bd.insert(s.compte).values(compteCheques).run()
    await deposer(await releveExemple({ lignes: [['12 NOV', 'VIREMENT INTERAC', 5_000, null]] }), 'releve.pdf')
    expect(ops('cheques')[0]).toMatchObject({ groupeTransfert: null, categorieId: null })
  })

  it('retirer la carte défait l’appariement ; annuler le retrait le refait', async () => {
    const carte = await relevéEtCarte()
    const j = bd.select().from(s.journal).where(eq(s.journal.entiteId, carte.id)).all()
    expect(j.map((x) => x.action)).toEqual(['publier'])
    retirer(bd, carte.id, 'houssein')
    expect(ops('carte')).toHaveLength(0)
    expect(ops('cheques')[0]).toMatchObject({ groupeTransfert: null })
    const retrait = bd.select().from(s.journal).where(and(eq(s.journal.entiteId, carte.id), eq(s.journal.action, 'retirer'))).get()!
    annuler(bd, retrait.id, 'houssein')
    expect(ops('carte')).toHaveLength(2)
    expect(ops('cheques')[0].groupeTransfert).toBe(ops('carte').find((o) => o.montantCents === 120_000)!.groupeTransfert)
    expect(bd.select().from(s.document).where(eq(s.document.id, carte.id)).get()!.statut).toBe('publie')
  })

  it('relire remet le document dans la file', async () => {
    const carte = await relevéEtCarte()
    relire(bd, carte.id, 'houssein')
    expect(ops('carte')).toHaveLength(0)
    expect(bd.select().from(s.document).where(eq(s.document.id, carte.id)).get()!.statut).toBe('recu')
    expect(bd.select().from(s.tache).where(and(eq(s.tache.documentId, carte.id), eq(s.tache.etat, 'attente'))).all()).toHaveLength(2)
    await traiterDocument(bd, carte.id)
    expect(ops('carte')).toHaveLength(2)
  })
})
