// Lot 4 : tout est fictif (fournisseurs, montants, adresses, numéros de commande).
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { eq } from 'drizzle-orm'
import { ouvrirBase, type BD } from '../db'
import { semerBase } from '../db/base'
import * as s from '../db/schema'
import { choisirPlafond } from '../ia/reglages'
import { publier, recevoir, resoudreCas, traiterDocument } from '../ingestion/pipeline'
import type { Appeler, LectureClaude } from '../ingestion/lecteurs/claude'
import { valeurAu } from '../analyses'
import type { AppelerPiece, Piece } from './lecture-piece'
import { lireGardesAuDemarrage, lirePiece, lirePositionsDe } from './pieces'
import { apparierPieces } from './appariement'
import { attribuerLieu, consommations, ecranFactures, lignesSuivies, polices } from './factures'
import { enregistrerAmazon, lireAmazon } from './amazon'
import { commandes, retoursSansRemboursement, separerSelonArticles } from './amazon-ecran'
import { empreinteAdresse, ENTITES_DOCUMENTS } from './commun'
import { dossierFiscal, exporterDossier } from './fiscalite'
import { poserEtiquette, semerEtiquettes } from './etiquettes'
import { mettreAJourCours } from './cours'
import { ecranPlacements, positionsActuelles } from './placements'
import { echeancesDocuments, facturesImpayees, prixSuivis, retoursSansRemboursement as retours5 } from '../aujourdhui/sources-documents'
import { classeur } from './xlsx'

let bd: BD
let dossier: string
const avant = process.env.DATA_DIR

beforeEach(() => {
  dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'boussole-docs-'))
  process.env.DATA_DIR = dossier
  bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../../drizzle') })
  semerBase(bd)
  semerEtiquettes(bd)
  bd.insert(s.compte).values([
    { id: 'cheques', institution: 'Banque Exemple', nom: 'Chèques', type: 'cheques', derniers4: '0001' },
    { id: 'visa', institution: 'Banque Exemple', nom: 'Visa', type: 'carte', derniers4: '0002' },
    { id: 'financement', institution: 'Prêteur Exemple', nom: 'Prêt toiture', type: 'pret', derniers4: '0003', bienId: 'duplex' },
    { id: 'reer', institution: 'Courtier Exemple', nom: 'REER', type: 'reer', derniers4: 'ABCD' },
  ]).run()
})
afterEach(() => {
  process.env.DATA_DIR = avant
  fs.rmSync(dossier, { recursive: true, force: true })
})

const PDF = new TextEncoder().encode('%PDF-1.4 document fictif')
const reference: LectureClaude = { lisible: true, genre: 'reference', institution: null, dateDocument: '2026-11-03', resume: 'Une facture.', comptes: [], faits: [] }
const claude: Appeler = async (r) => ({ lecture: reference, arret: 'end_turn', modeleServi: r.modele, entree: 1000, sortie: 100 })
const fauxPiece = (piece: Piece | null) => {
  const recues: string[] = []
  const appelerPiece: AppelerPiece = async (r) => {
    recues.push(JSON.stringify(r.contenu.at(-1)))
    return { piece, arret: 'end_turn', modeleServi: r.modele, entree: 2000, sortie: 300 }
  }
  return { appelerPiece, recues }
}
const vide: Piece = { genre: 'autre', facture: null, police: null, taxes: null, recu: null, date: null, positions: [] }
const facture = (x: Partial<NonNullable<Piece['facture']>> = {}): Piece => ({
  ...vide,
  genre: 'facture',
  facture: {
    fournisseur: 'Électricité Exemple',
    typeFournisseur: 'electricite',
    compte4: '123456789',
    date: '2026-11-03',
    periodeDebut: '2026-09-01',
    periodeFin: '2026-10-31',
    description: null,
    montantCents: 41_236,
    taxesCents: 3_500,
    echeance: '2026-11-24',
    adresseDesservie: '12 chemin du Lac Fictif, Village Exemple',
    consommation: 2940,
    unite: 'kWh',
    forfait: 'D',
    fraisRetardCents: null,
    lignes: [],
    versements: [],
    ...x,
  },
})
let n = 0
async function deposer(piece: Piece) {
  const { id } = recevoir(bd, { octets: new Uint8Array([...PDF, n++]), nom: `facture-${n}.pdf`, deposePar: 'houssein' })
  const f = fauxPiece(piece)
  await traiterDocument(bd, id, { appeler: claude, appelerPiece: f.appelerPiece })
  return { id, ...f }
}
const op = (id: string, compteId: string, date: string, cents: number, desc: string, extra: Partial<typeof s.operation.$inferInsert> = {}) =>
  bd.insert(s.operation).values({ id, compteId, dateOperation: date, montantCents: cents, descriptionMasquee: desc, nature: cents < 0 ? 'depense' : 'revenu', ...extra }).run()

describe('lecture d’une pièce par Claude', () => {
  it('tire la facture d’un document gardé, au même plafond et au même compteur de coûts', async () => {
    const { id } = await deposer(facture())
    const d = bd.select().from(s.document).where(eq(s.document.id, id)).get()!
    expect(d).toMatchObject({ statut: 'reference', typeDocument: 'facture' })
    expect(bd.select().from(s.lecturePiece).get()).toMatchObject({ documentId: id, statut: 'lue', genre: 'facture' })
    const f = bd.select().from(s.facture).get()!
    expect(f).toMatchObject({ montantCents: 41_236, echeance: '2026-11-24', compte4: '6789', bienId: null, consommation: 2940, unite: 'kWh', statut: 'a_payer' })
    // L'adresse n'est jamais gardée : seulement son empreinte.
    expect(JSON.stringify(bd.select().from(s.facture).all())).not.toMatch(/Lac Fictif/)
    expect(f.adresseEmpreinte).toBe(empreinteAdresse('12, ch. du Lac-Fictif'))
    expect(bd.select().from(s.appelIa).all()).toHaveLength(2) // relevé, puis pièce
    expect(bd.select().from(s.fournisseur).get()).toMatchObject({ nom: 'Électricité Exemple', motifPaiement: 'ELECTRICITE EXEMPLE' })
  })

  it('relie un lieu à un bien une fois ; les pièces suivantes du même lieu suivent seules', async () => {
    await deposer(facture())
    const e = bd.select().from(s.facture).get()!.adresseEmpreinte!
    expect(attribuerLieu(bd, e, 'chalet', 'houssein')).toBe(1)
    await deposer(facture({ date: '2027-01-03', periodeFin: '2026-12-31', echeance: '2027-01-24' }))
    expect(bd.select().from(s.facture).all().map((f) => f.bienId)).toEqual(['chalet', 'chalet'])
    // « famille » : aucun bien, et le lieu n'est plus à relier.
    await deposer(facture({ adresseDesservie: '7 rue Imaginaire, Ville Exemple', montantCents: 16_480 }))
    const e2 = bd.select().from(s.facture).where(eq(s.facture.montantCents, 16_480)).get()!.adresseEmpreinte!
    attribuerLieu(bd, e2, null, 'houssein')
    expect(bd.select().from(s.facture).where(eq(s.facture.montantCents, 16_480)).get()).toMatchObject({ bienId: null, adresseEmpreinte: null })
  })

  it('ne lit rien au-delà du plafond, sans clé, ni pendant le rejeu (sauf demande)', async () => {
    choisirPlafond(bd, 0.000_001) // le relevé passe sous le plafond ; la pièce, lue ensuite, non
    await deposer(facture())
    expect(bd.select().from(s.lecturePiece).get()).toMatchObject({ statut: 'plafond' })
    expect(bd.select().from(s.facture).all()).toHaveLength(0)
    choisirPlafond(bd, 20)
    const d = bd.select().from(s.document).get()!
    await lirePiece(bd, d, PDF)
    expect(bd.select().from(s.lecturePiece).get()).toMatchObject({ statut: 'sans_cle' })
    // Le rejeu fournit son propre appel : pas de seconde lecture.
    const { id } = recevoir(bd, { octets: new Uint8Array([...PDF, 99]), nom: 'r.pdf', deposePar: null })
    await traiterDocument(bd, id, { appeler: claude })
    expect(bd.select().from(s.lecturePiece).where(eq(s.lecturePiece.documentId, id)).get()).toBeUndefined()
    // « Lire les documents gardés » les reprend.
    fs.mkdirSync(path.join(dossier, 'archive'), { recursive: true })
    for (const x of bd.select().from(s.document).all()) {
      fs.mkdirSync(path.dirname(path.join(dossier, x.cheminArchive)), { recursive: true })
      fs.writeFileSync(path.join(dossier, x.cheminArchive), PDF)
    }
    // Sans clé, rien ne se lit au démarrage ; avec un appel, les gardés sont lus une fois, puis plus rien.
    expect(await lireGardesAuDemarrage(bd)).toBeNull()
    const r = await lireGardesAuDemarrage(bd, { appelerPiece: fauxPiece(facture()).appelerPiece })
    expect(r?.pieces).toBe(2)
    expect(bd.select().from(s.facture).all()).toHaveLength(2)
    expect((await lireGardesAuDemarrage(bd, { appelerPiece: fauxPiece(facture()).appelerPiece }))?.pieces).toBe(0)
  })

  it('un contrat en versements donne une échéance par versement ; des travaux entrent au registre', async () => {
    await deposer({ ...vide, genre: 'travaux', facture: { ...facture().facture!, fournisseur: 'Déneigement Exemple', typeFournisseur: 'deneigement', montantCents: 90_000, versements: [{ date: '2026-11-15', montantCents: 45_000 }, { date: '2027-01-15', montantCents: 45_000 }], consommation: null, unite: null } })
    expect(bd.select().from(s.facture).all().map((f) => [f.montantCents, f.echeance, f.genre])).toEqual([
      [45_000, '2026-11-15', 'travaux'],
      [45_000, '2027-01-15', 'travaux'],
    ])
    await deposer({ ...vide, genre: 'travaux', facture: { ...facture().facture!, fournisseur: 'Rénovation Exemple', typeFournisseur: 'travaux', description: 'Remplacement des fenêtres', montantCents: 874_000, consommation: null, unite: null } })
    expect(bd.select().from(s.travaux).get()).toMatchObject({ description: 'Remplacement des fenêtres', montantCents: 874_000, nature: 'a_trancher' })
  })
})

describe('appariement des pièces à leurs paiements', () => {
  it('facture payée, impayée, arrangement ; le lien suit une opération recréée', async () => {
    await deposer(facture())
    await deposer(facture({ date: '2026-09-03', periodeFin: '2026-08-31', echeance: '2026-09-24', montantCents: 29_817, consommation: 2120 }))
    op('p1', 'cheques', '2026-11-20', -41_236, 'PAIEMENT ELECTRICITE EXEMPLE')
    apparierPieces(bd, '2026-12-05')
    const [nov, sep] = bd.select().from(s.facture).all().sort((a, b) => b.date.localeCompare(a.date))
    expect(nov).toMatchObject({ statut: 'payee', operationId: 'p1', opMontantCents: -41_236 })
    expect(sep.statut).toBe('en_retard')
    expect(facturesImpayees(bd, '2026-12-05')).toHaveLength(1)
    // Versements égaux : un montant payé deux fois du même montant est un montant d'arrangement.
    op('a1', 'cheques', '2026-07-20', -15_000, 'ELECTRICITE EXEMPLE')
    op('a2', 'cheques', '2026-08-20', -15_000, 'ELECTRICITE EXEMPLE')
    op('a3', 'cheques', '2026-09-20', -15_000, 'ELECTRICITE EXEMPLE')
    apparierPieces(bd, '2026-12-05')
    expect(bd.select().from(s.facture).where(eq(s.facture.id, sep.id)).get()).toMatchObject({ statut: 'payee', operationId: 'a3' })
    // Reprise du rejeu : l'opération revient sous un autre id, même empreinte.
    bd.delete(s.operation).where(eq(s.operation.id, 'p1')).run()
    op('p1-bis', 'cheques', '2026-11-20', -41_236, 'PAIEMENT ELECTRICITE EXEMPLE')
    apparierPieces(bd, '2026-12-05')
    expect(bd.select().from(s.facture).where(eq(s.facture.id, nov.id)).get()?.operationId).toBe('p1-bis')
  })

  it('consommation anormale (+20 %), lignes Bell et hausse par ligne', async () => {
    await deposer(facture({ date: '2025-11-03', periodeFin: '2025-10-31', consommation: 2370, montantCents: 33_000 }))
    await deposer(facture())
    const c = consommations(bd)
    expect(c).toHaveLength(1)
    expect(c[0].alerte).toMatchObject({ quantite: 2940, avant: 2370 })
    const bell = (date: string, internet: number): Piece => ({
      ...vide,
      genre: 'facture',
      facture: { ...facture().facture!, fournisseur: 'Télécom Exemple', typeFournisseur: 'telecom', date, adresseDesservie: null, consommation: null, unite: null, montantCents: internet + 6_500, lignes: [{ ligne: 'Internet', membre: null, libelle: null, quantite: null, unite: null, montantCents: internet, ponctuel: false }, { ligne: 'Cellulaire ··0101', membre: 'Exemple', libelle: null, quantite: null, unite: null, montantCents: 6_500, ponctuel: false }] },
    })
    for (const [d, i] of [['2026-07-01', 9_500], ['2026-08-01', 9_500], ['2026-09-01', 9_500], ['2026-10-01', 11_000]] as const) await deposer(bell(d, i))
    const l = lignesSuivies(bd)
    expect(l.find((x) => x.nom === 'Internet')?.hausse).toEqual({ de: 9_500, a: 11_000 })
    expect(l.find((x) => x.nom.startsWith('Cellulaire'))?.hausse).toBeNull()
    expect(prixSuivis(bd).filter((p) => p.genre === 'ligne_bell')).toHaveLength(2)
  })

  it('polices : renouvellement à 30 jours, hausse de prime, échéances pour Aujourd’hui', async () => {
    const pol = (debut: string, prime: number): Piece => ({ ...vide, genre: 'police', police: { type: 'chalet', assureur: 'Assureur Exemple', vehicule: null, adresseAssuree: null, debut, fin: null, primeAnnuelleCents: prime, frequencePaiement: 'annuel', franchiseCents: 100_000, protections: ['Bâtiment'], renouvellement: `${Number(debut.slice(0, 4)) + 1}${debut.slice(4)}` } })
    await deposer(pol('2025-12-20', 140_000))
    await deposer(pol('2026-12-20', 150_000))
    const p = polices(bd, '2026-12-05')
    expect(p.find((x) => x.debut === '2026-12-20')).toMatchObject({ bienId: 'chalet', hausse: 10_000 })
    expect(p.find((x) => x.debut === '2025-12-20')?.bientot).toBe(true)
    expect(echeancesDocuments(bd, '2026-12-05').map((e) => e.genre)).toContain('police')
  })

  it('compte de taxes : versements appariés, rôle gardé à part de la valeur nette', async () => {
    bd.insert(s.evaluation).values({ bienId: 'duplex', date: '2026-02-01', valeurCents: 90_000_000, source: 'evaluation' }).run()
    await deposer({ ...vide, genre: 'compte_taxes', taxes: { organisme: 'Ville Exemple', type: 'municipale', annee: 2026, adresseImmeuble: '7 rue Imaginaire', totalCents: 120_000, versements: [{ date: '2026-03-01', montantCents: 60_000 }, { date: '2026-06-01', montantCents: 60_000 }], evalTerrainCents: 20_000_000, evalBatimentCents: 32_000_000, evalTotalCents: 52_000_000 } })
    attribuerLieu(bd, bd.select().from(s.compteTaxes).get()!.adresseEmpreinte!, 'duplex', 'houssein')
    op('t1', 'cheques', '2026-02-27', -60_000, 'VILLE EXEMPLE TAXES')
    apparierPieces(bd, '2026-12-05')
    expect(bd.select().from(s.versementTaxes).all().map((v) => v.statut).sort()).toEqual(['en_retard', 'payee'])
    expect(valeurAu(bd, '2026-12-01').immobilier).toBe(90_000_000)
    expect(ecranFactures(bd, '2026-12-05').evaluations.find((x) => x.bienId === 'duplex')).toMatchObject({ role: { total: 52_000_000 }, marche: { cents: 90_000_000 } })
  })

  it('reçu attaché à son opération', async () => {
    op('r1', 'visa', '2026-10-04', -129_999, 'MAGASIN EXEMPLE')
    await deposer({ ...vide, genre: 'recu', recu: { marchand: 'Magasin Exemple', date: '2026-10-02', montantCents: 129_999, articles: ['Laveuse'], finGarantie: '2027-10-02' } })
    apparierPieces(bd, '2026-12-05')
    expect(bd.select().from(s.pieceJointe).get()).toMatchObject({ operationId: 'r1', finGarantie: '2027-10-02' })
  })
})

describe('Amazon', () => {
  const CSV = [
    ['Website', 'Order ID', 'Order Date', 'Currency', 'Unit Price', 'Unit Price Tax', 'Shipment Item Subtotal', 'Shipment Item Subtotal Tax', 'Quantity', 'Payment Instrument Type', 'Order Status', 'Ship Date', 'Shipping Address', 'Product Name'],
    ['Amazon.ca', '000-1', '2026-11-04T10:00:00Z', 'CAD', '19.99', '3.00', '19.99', '3.00', '1', 'Visa - 0002', 'Closed', '2026-11-05T01:00:00Z', '7 rue Imaginaire', 'Filtre à eau'],
    ['Amazon.ca', '000-1', '2026-11-04T10:00:00Z', 'CAD', '10.00', '1.49', '20.00', '2.98', '2', 'Visa - 0002', 'Closed', '2026-11-05T01:00:00Z', '7 rue Imaginaire', 'Ampoules'],
    ['Amazon.ca', '000-1', '2026-11-04T10:00:00Z', 'CAD', '5.00', '0.75', '5.00', '0.75', '1', 'Visa - 0002', 'Closed', '2026-11-08T01:00:00Z', '7 rue Imaginaire', 'Câble'],
    ['Amazon.ca', '000-2', '2026-10-09T10:00:00Z', 'CAD', '22.00', '3.29', '22.00', '3.29', '1', 'Visa - 0002', 'Cancelled', 'Not Available', '7 rue Imaginaire', 'Annulé'],
  ]
  it('reconnaît l’export, apparie par expédition, sépare par catégorie, signale un retour non remboursé', () => {
    const lu = lireAmazon({ genre: 'tableur', feuilles: [{ nom: 'f', lignes: CSV }] })
    expect(lu).toMatchObject({ genre: 'commandes', commandes: [{ commande: '000-1', articles: [{ prixCents: 1_999, taxesCents: 300 }, { quantite: 2, prixCents: 2_000, taxesCents: 298 }, { prixCents: 500 }] }] })
    expect(JSON.stringify(lu)).not.toMatch(/Imaginaire/)
    bd.insert(s.document).values({ id: 'amz', sha256: 'x', nomOriginal: 'Retail.OrderHistory.1.csv', taille: 1, genre: 'csv', cheminArchive: 'a.csv', recuLe: '2026-12-01' }).run()
    enregistrerAmazon(bd, 'amz', lu!)
    enregistrerAmazon(bd, 'amz', lu!) // déposé deux fois : rien n'est doublé
    expect(bd.select().from(s.achatArticle).all()).toHaveLength(3)
    op('d1', 'visa', '2026-11-06', -4_597, 'AMAZON.CA', { categorieId: 'magasinage' })
    op('d2', 'visa', '2026-11-09', -575, 'AMZN MKTP CA', { categorieId: 'magasinage' })
    const c = commandes(bd, '2026-12-05').commandes[0]
    expect(c.apparie).toBe('oui')
    expect(c.operations.map((o) => o.id).sort()).toEqual(['d1', 'd2'])
    // Une catégorie de plus sur un article : le débit se sépare.
    const amp = bd.select().from(s.achatArticle).where(eq(s.achatArticle.article, 'Ampoules')).get()!
    bd.update(s.achatArticle).set({ categorieId: 'maison' }).where(eq(s.achatArticle.id, amp.id)).run()
    expect(separerSelonArticles(bd, 'd1', 'houssein')).toBe(2)
    expect(bd.select().from(s.operation).where(eq(s.operation.parentId, 'd1')).all().map((o) => [o.categorieId, o.montantCents]).sort()).toEqual([
      ['magasinage', -2_299],
      ['maison', -2_298],
    ])
    // Retour sans remboursement après 21 jours ; le fichier des retours le règle.
    const cable = bd.select().from(s.achatArticle).where(eq(s.achatArticle.article, 'Câble')).get()!
    bd.update(s.achatArticle).set({ retourneLe: '2026-11-10' }).where(eq(s.achatArticle.id, cable.id)).run()
    expect(retours5(bd, '2026-12-05')).toHaveLength(1)
    const retours = lireAmazon({ genre: 'tableur', feuilles: [{ nom: 'r', lignes: [['OrderID', 'ReversalID', 'RefundCompletionDate', 'Currency', 'AmountRefunded', 'Status'], ['000-1', 'R1', '2026-11-20', 'CAD', '5.75', 'Completed']] }] })
    enregistrerAmazon(bd, 'amz', retours!)
    op('c1', 'visa', '2026-11-21', 575, 'AMAZON.CA REMBOURSEMENT')
    expect(retoursSansRemboursement(bd, '2026-12-05')).toHaveLength(0)
    expect(bd.select().from(s.achatArticle).where(eq(s.achatArticle.id, cable.id)).get()?.remboursementId).toBe('c1')
  })
})

describe('fiscalité', () => {
  it('locatif à la part louée, capital jamais, améliorations à part ; export lisible par Excel', async () => {
    bd.update(s.bien).set({ usageLocatifPct: 0 }).where(eq(s.bien.id, 'chalet')).run()
    op('loyer', 'cheques', '2026-03-01', 90_000, 'DEPOT CHEQUE', { categorieId: 'loyer' })
    op('int', 'cheques', '2026-03-12', -9_000, 'PRET TOITURE INTERETS', { compteId: 'cheques', bienId: 'duplex', nature: 'interets', categorieId: 'interets' })
    op('cap', 'cheques', '2026-03-12', -30_000, 'PRET TOITURE CAPITAL', { bienId: 'duplex', nature: 'capital', categorieId: 'capital' })
    op('loc', 'cheques', '2026-07-10', 150_000, 'PLATEFORME LOCATION', { categorieId: 'location-chalet' })
    op('reno', 'cheques', '2026-10-30', -874_000, 'RENOVATION EXEMPLE', { bienId: 'chalet', categorieId: 'maison' })
    op('mena', 'cheques', '2026-08-02', -20_000, 'MENAGE EXEMPLE', { bienId: 'chalet', categorieId: 'maison' })
    bd.insert(s.travaux).values({ id: 'tr', bienId: 'chalet', date: '2026-10-30', description: 'Fenêtres', montantCents: 874_000, nature: 'amelioration', operationId: 'reno' }).run()
    op('don', 'visa', '2026-12-10', -5_000, 'FONDATION EXEMPLE', { categorieId: 'famille' })
    poserEtiquette(bd, 'don', 'fisc-don', 'une', 'houssein')
    const d = dossierFiscal(bd, 2026, '2026-12-31')
    const duplex = d.locatifs.find((l) => l.bienId === 'duplex')!
    expect(duplex).toMatchObject({ revenus: 90_000, totalBrut: 9_000, totalDeductible: 3_000 }) // intérêts × 1/3, capital exclu
    const chalet = d.locatifs.find((l) => l.bienId === 'chalet')!
    expect(chalet).toMatchObject({ revenus: 150_000, totalBrut: 20_000, part: null, totalDeductible: null })
    expect(chalet.aTrancher).toEqual([{ description: 'Fenêtres', cents: 874_000, nature: 'amelioration' }])
    expect(d.etiquettes.find((e) => e.id === 'fisc-don')).toMatchObject({ cents: 5_000, n: 1 })
    const x = exporterDossier(bd, 2026)
    expect(x.zip.subarray(0, 2).toString()).toBe('PK')
    expect(x.zip.includes(Buffer.from('Boussole fiscalité 2026.xlsx'))).toBe(true) // nom en UTF-8 (drapeau 11)
  })

  it('le classeur écrit se relit', async () => {
    const f = path.join(dossier, 'essai.xlsx')
    fs.writeFileSync(f, classeur([{ nom: 'Résumé', lignes: [['Élément', 'Montant'], ['Loyer « reçu »', 1234.5], ['Pièce', { lien: 'pieces/a.pdf', texte: 'ouvrir' }]], colonnesMontant: [1] }]))
    const lire = (await import('read-excel-file/node')).default
    const feuilles = await lire(f)
    const lignes = (Array.isArray(feuilles[0]) ? feuilles : (feuilles as unknown as { data: unknown[][] }[])[0].data) as unknown[][]
    expect(lignes[1]).toEqual(['Loyer « reçu »', 1234.5])
    expect(lignes[2][1]).toBe('ouvrir')
  })
})

describe('placements', () => {
  it('positions lues, cours du soir et change, revalorisation du compte', async () => {
    bd.insert(s.solde).values({ compteId: 'reer', date: '2026-11-30', soldeCents: 1_100_000, documentId: 'releve-reer' }).run()
    bd.insert(s.document).values({ id: 'releve-reer', sha256: 'r', nomOriginal: 'reer.pdf', taille: 1, genre: 'pdf', cheminArchive: 'reer.pdf', recuLe: '2026-12-01', lecteur: 'claude', typeDocument: 'placement', statut: 'publie', dateReleve: '2026-11-30' }).run()
    const d = bd.select().from(s.document).get()!
    await lirePiece(bd, d, PDF, {
      appelerPiece: fauxPiece({ ...vide, genre: 'positions', date: '2026-11-30', positions: [{ compte: '12ABCD', nom: 'Exemple Corp', symbole: 'EXC', bourse: 'NASDAQ', devise: 'USD', quantite: 10, valeurCadCents: 140_000 }, { compte: '12ABCD', nom: 'Fonds Exemple', symbole: null, bourse: null, devise: 'CAD', quantite: 100, valeurCadCents: 900_000 }] }).appelerPiece,
    })
    expect(positionsActuelles(bd)).toHaveLength(2)
    const fs_ = new Map<string, unknown>([
      ['bankofcanada', { observations: [{ d: '2026-12-03', FXUSDCAD: { v: '1.40' } }, { d: '2026-12-04', FXUSDCAD: { v: '1.40' } }] }],
      ['twelvedata', { status: 'ok', values: [{ datetime: '2026-12-04', close: '110' }, { datetime: '2026-12-03', close: '100' }] }],
    ])
    fs.mkdirSync(path.join(dossier, 'secrets'), { recursive: true })
    fs.writeFileSync(path.join(dossier, 'secrets', 'twelvedata.json'), JSON.stringify({ cle: 'abcdefghijklmnop1234' }))
    const recus: string[] = []
    const etat = await mettreAJourCours(bd, { recuperer: async (u) => (recus.push(u), { ok: true, status: 200, json: async () => fs_.get(u.includes('bankofcanada') ? 'bankofcanada' : 'twelvedata') }), pause: 0 })
    expect(etat).toMatchObject({ ok: true, titres: 1 })
    expect(recus.some((u) => u.includes('symbol=EXC') && u.includes('exchange=NASDAQ'))).toBe(true)
    const e = ecranPlacements(bd, '2026-12-05')
    // 10 × 110 $ US × 1,40 = 1 540 $ ; le fonds garde 9 000 $ ; le compte passe de 11 000 $ à 10 540 + 1 540.
    expect(e.titres.map((t) => [t.titre, t.valeurCents])).toEqual([['Fonds Exemple', 900_000], ['Exemple Corp', 154_000]])
    expect(bd.select().from(s.solde).where(eq(s.solde.date, '2026-12-04')).get()).toMatchObject({ soldeCents: 1_114_000, documentId: 'cours:2026-12-04' })
    expect(e.titres[1].variationJour).toBeCloseTo(0.1)
  })
})

describe('régime d’actions de l’employeur (sans numéro de compte)', () => {
  const page: LectureClaude = {
    lisible: true, genre: 'placement', institution: 'BN', dateDocument: '2026-12-06', resume: 'Détail du fonds d’un régime d’actions.',
    comptes: [{ numero: '', type: 'reer', libelle: 'Régime d’acquisition d’actions (REER)', debut: null, fin: '2026-12-06', ouvertureCents: null, clotureCents: 6_194_281, operations: [] }],
    faits: [],
  }
  const lu: Appeler = async (r) => ({ lecture: page, arret: 'end_turn', modeleServi: r.modele, entree: 1000, sortie: 100 })
  const positions: Piece = { ...vide, genre: 'positions', date: '2026-12-06', positions: [{ compte: '', nom: 'Banque Exemple', symbole: 'EX', bourse: 'TSX', devise: 'CAD', quantite: 298.079147, valeurCadCents: 6_168_152 }] }

  it('compte créé sans numéro, positions lues après ; ensuite reconnu par son nom, ou associé à la main', async () => {
    const { id } = recevoir(bd, { octets: new Uint8Array([...PDF, 201]), nom: 'detail-du-fonds.pdf', deposePar: 'houssein' })
    const f = fauxPiece(positions)
    await traiterDocument(bd, id, { appeler: lu, appelerPiece: f.appelerPiece })
    // Retenu : compte inconnu ; les positions ne sont pas lues tant qu'elles n'ont pas de compte.
    expect(bd.select().from(s.document).where(eq(s.document.id, id)).get()?.statut).toBe('a_verifier')
    expect(f.recues).toHaveLength(0)
    const cas = bd.select().from(s.aVerifier).get()!
    expect(cas.type).toBe('compte_inconnu')
    bd.insert(s.compte).values({ id: 'raa', institution: 'Banque Nationale', nom: 'Régime d’actions', type: 'reer', titulaire: null, derniers4: null }).run()
    resoudreCas(bd, cas.id, 'compte raa', 'houssein')
    expect(publier(bd, id, 'houssein', { compteId: 'raa' }).publie).toBe(true)
    await lirePositionsDe(bd, id, { appelerPiece: f.appelerPiece })
    expect(positionsActuelles(bd).map((p) => [p.compteId, p.titre])).toEqual([['raa', 'Banque Exemple']])
    const e = ecranPlacements(bd, '2026-12-07')
    expect(e.unSeulTitre).toMatchObject([{ compteId: 'raa', titre: 'Banque Exemple' }])
    // Le relevé suivant, nommé comme le compte : reconnu tout seul.
    bd.update(s.compte).set({ nom: page.comptes[0].libelle }).where(eq(s.compte.id, 'raa')).run()
    const suivant = (libelle: string, fin: string, cents: number): Appeler => async (r) => ({ lecture: { ...page, dateDocument: fin, comptes: [{ ...page.comptes[0], libelle, fin, clotureCents: cents }] }, arret: 'end_turn', modeleServi: r.modele, entree: 1000, sortie: 100 })
    const deux = recevoir(bd, { octets: new Uint8Array([...PDF, 202]), nom: 'detail-janvier.pdf', deposePar: 'houssein' })
    await traiterDocument(bd, deux.id, { appeler: suivant(page.comptes[0].libelle, '2027-01-06', 6_300_000), appelerPiece: fauxPiece(positions).appelerPiece })
    expect(bd.select().from(s.document).where(eq(s.document.id, deux.id)).get()?.statut).toBe('publie')
    // Nommé autrement : retenu, puis associé à la main au compte sans numéro.
    const trois = recevoir(bd, { octets: new Uint8Array([...PDF, 203]), nom: 'detail-fevrier.pdf', deposePar: 'houssein' })
    await traiterDocument(bd, trois.id, { appeler: suivant('RAA BNC REER', '2027-02-06', 6_400_000), appelerPiece: fauxPiece(positions).appelerPiece })
    expect(bd.select().from(s.document).where(eq(s.document.id, trois.id)).get()?.statut).toBe('a_verifier')
    expect(publier(bd, trois.id, 'houssein', { compteId: 'raa' }).publie).toBe(true)
    expect(bd.select().from(s.solde).where(eq(s.solde.compteId, 'raa')).all().map((x) => x.soldeCents)).toEqual(expect.arrayContaining([6_300_000, 6_400_000]))
  })
})

describe('journal', () => {
  it('les entités du lot 4 sont dans le journal', () => {
    expect(Object.keys(ENTITES_DOCUMENTS)).toEqual(expect.arrayContaining(['facture', 'police', 'compteTaxes', 'travaux', 'achatArticle']))
  })
})
