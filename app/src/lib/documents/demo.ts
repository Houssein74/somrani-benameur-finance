// Mode démo, lot 4 : factures, polices, taxes, reçu, travaux, commandes Amazon et positions d'une famille fictive.
// Aucun chiffre ici ne vient de vos documents. Les factures reprennent les montants des opérations fictives de la démo.
import { and, eq, like } from 'drizzle-orm'
import type { BD } from '../db'
import * as s from '../db/schema'
import { plusJours } from './commun'

export function semerDemoDocuments(bd: BD) {
  if (!bd.select().from(s.compte).where(eq(s.compte.id, 'demo-cheques')).get()) return
  if (bd.select().from(s.fournisseur).limit(1).get()) return
  bd.transaction((tx) => {
    const t = tx as unknown as BD
    t.insert(s.fournisseur).values([
      { id: 'demo-f-elec', nom: 'Électricité Exemple', type: 'electricite', motifPaiement: 'ELECTRICITE CHALET' },
      { id: 'demo-f-tel', nom: 'Télécom Exemple', type: 'telecom', motifPaiement: 'TELECOM EXEMPLE' },
      { id: 'demo-f-ville', nom: 'Ville Exemple', type: 'taxes', motifPaiement: 'TAXES MUNICIPALES' },
    ]).run()
    // Électricité du chalet : une facture par paiement, la dernière plus forte (+30 %), puis une à payer.
    const elec = t.select().from(s.operation).where(and(eq(s.operation.compteId, 'demo-visa'), eq(s.operation.descriptionMasquee, 'ELECTRICITE CHALET'))).all().sort((a, b) => a.dateOperation.localeCompare(b.dateOperation))
    elec.forEach((o, i) => {
      t.insert(s.facture)
        .values({ id: `demo-fact-elec-${i}`, fournisseurId: 'demo-f-elec', date: plusJours(o.dateOperation, -14), periodeDebut: plusJours(o.dateOperation, -45), periodeFin: plusJours(o.dateOperation, -15), montantCents: -o.montantCents, echeance: plusJours(o.dateOperation, 3), bienId: 'chalet', consommation: i === elec.length - 1 ? 1430 : 1100, unite: 'kWh', compte4: '0042' })
        .run()
    })
    t.insert(s.facture).values({ id: 'demo-fact-elec-a-payer', fournisseurId: 'demo-f-elec', date: '2026-12-01', periodeDebut: '2026-10-31', periodeFin: '2026-11-30', montantCents: 13_480, echeance: '2026-12-22', bienId: 'chalet', consommation: 1250, unite: 'kWh', compte4: '0042' }).run()
    // Télécom : facture unifiée, une ligne par service ; Internet augmente en novembre.
    const tel = t.select().from(s.operation).where(eq(s.operation.descriptionMasquee, 'TELECOM EXEMPLE')).all().sort((a, b) => a.dateOperation.localeCompare(b.dateOperation))
    tel.forEach((o, i) => {
      const id = `demo-fact-tel-${i}`
      const total = -o.montantCents
      const internet = total > 11_000 ? 6_000 : 5_000
      t.insert(s.facture).values({ id, fournisseurId: 'demo-f-tel', date: plusJours(o.dateOperation, -10), montantCents: total, echeance: o.dateOperation, compte4: '0099' }).run()
      t.insert(s.factureLigne).values([
        { id: `${id}-i`, factureId: id, ligne: 'Internet', montantCents: internet },
        { id: `${id}-1`, factureId: id, ligne: 'Cellulaire ··0101', membre: 'Houssein', montantCents: 3_000 },
        { id: `${id}-2`, factureId: id, ligne: 'Cellulaire ··0202', membre: 'Ferdaous', montantCents: total - internet - 3_000 },
      ]).run()
    })
    t.insert(s.police).values([
      { id: 'demo-pol-hab-25', type: 'habitation', assureur: 'Assureur Exemple', bienId: 'duplex', debut: '2025-12-20', fin: '2026-12-19', primeCents: 110_000, frequencePaiement: 'annuel', franchiseCents: 100_000, protections: ['Bâtiment', 'Biens', 'Responsabilité civile'], renouvellement: '2026-12-20', motifPaiement: 'ASSUREUR EXEMPLE' },
      { id: 'demo-pol-hab-26', type: 'habitation', assureur: 'Assureur Exemple', bienId: 'duplex', debut: '2026-12-20', fin: '2027-12-19', primeCents: 121_000, frequencePaiement: 'annuel', franchiseCents: 100_000, protections: ['Bâtiment', 'Biens', 'Responsabilité civile', 'Dégât d’eau'], renouvellement: '2027-12-20', motifPaiement: 'ASSUREUR EXEMPLE' },
      { id: 'demo-pol-auto', type: 'auto', assureur: 'Assureur Exemple', vehicule: 'VUS hybride 2026', debut: '2026-08-15', fin: '2027-08-14', primeCents: 240_000, frequencePaiement: 'mensuel', franchiseCents: 50_000, protections: ['Collision', 'Vol', 'Responsabilité 2 M$'], renouvellement: '2027-08-15', motifPaiement: 'ASSUREUR EXEMPLE' },
    ]).run()
    t.insert(s.compteTaxes).values({ id: 'demo-taxes-26', organisme: 'Ville Exemple', type: 'municipale', bienId: 'duplex', annee: 2026, totalCents: 120_000, evalTerrainCents: 20_000_000, evalBatimentCents: 32_000_000, evalTotalCents: 52_000_000, motifPaiement: 'TAXES MUNICIPALES' }).run()
    t.insert(s.versementTaxes).values({ id: 'demo-vers-26', compteTaxesId: 'demo-taxes-26', date: '2026-09-25', montantCents: 120_000 }).run()
    t.insert(s.travaux).values({ id: 'demo-trav-fenetres', bienId: 'chalet', date: '2026-10-20', description: 'Remplacement de deux fenêtres', fournisseur: 'Rénovation Exemple', montantCents: 450_000, nature: 'a_trancher' }).run()
    const livre = t.select().from(s.operation).where(and(eq(s.operation.marchandId, 'demo-librairie'), like(s.operation.id, 'demo-op-%'))).all().find((o) => o.montantCents < 0)
    if (livre)
      t.insert(s.pieceJointe).values({ id: 'demo-recu-livre', type: 'recu', marchand: 'Librairie Exemple', date: livre.dateOperation, montantCents: -livre.montantCents, description: 'Livres', finGarantie: null }).run()
    // Amazon : deux débits (une commande en deux expéditions… et un retour jamais remboursé).
    t.insert(s.operation).values([
      { id: 'demo-doc-amz-1', compteId: 'demo-visa', dateOperation: '2026-11-06', montantCents: -4_597, descriptionMasquee: 'AMAZON.CA', categorieId: 'magasinage', nature: 'depense', carte4: '0002' },
      { id: 'demo-doc-amz-2', compteId: 'demo-visa', dateOperation: '2026-10-11', montantCents: -2_529, descriptionMasquee: 'AMAZON.CA', categorieId: 'magasinage', nature: 'depense', carte4: '0002' },
    ]).run()
    t.insert(s.achatDetail).values([
      { id: 'demo-cmd-1', marchand: 'Amazon', commande: '000-0000001-0000001', date: '2026-11-04' },
      { id: 'demo-cmd-2', marchand: 'Amazon', commande: '000-0000002-0000002', date: '2026-10-09' },
    ]).run()
    t.insert(s.achatArticle).values([
      { id: 'demo-art-1', detailId: 'demo-cmd-1', article: 'Filtre à eau (exemple)', prixCents: 1_999, taxesCents: 300, expedition: '2026-11-05' },
      { id: 'demo-art-2', detailId: 'demo-cmd-1', article: 'Ampoules DEL pour le chalet (exemple)', prixCents: 2_000, taxesCents: 298, expedition: '2026-11-05', bienId: 'chalet' },
      { id: 'demo-art-3', detailId: 'demo-cmd-2', article: 'Câble USB-C (exemple)', prixCents: 2_200, taxesCents: 329, expedition: '2026-10-10', retourneLe: '2026-10-20' },
    ]).run()
    // Positions du REER fictif, à la valeur du relevé (aucun cours demandé en démo).
    const titres = [
      ['FONDS:indicielcanadien', 'Fonds indiciel canadien (exemple)', 3_100_000],
      ['FONDS:indicielmondial', 'Fonds indiciel mondial (exemple)', 2_400_000],
      ['FONDS:obligations', 'Fonds d’obligations (exemple)', 1_800_000],
      ['FONDS:techno', 'Fonds technologie (exemple)', 1_300_000],
      ['FONDS:dividendes', 'Fonds de dividendes (exemple)', 900_000],
      ['FONDS:marchemonetaire', 'Fonds du marché monétaire (exemple)', 370_000],
    ] as const
    for (const [id, nom, cents] of titres) {
      t.insert(s.titre).values({ id, nom, devise: 'CAD', source: 'releve' }).run()
      t.insert(s.position).values({ compteId: 'demo-reer', titreId: id, date: '2026-11-30', quantite: Math.round(cents / 2_500), valeurCents: cents }).run()
    }
  })
}
