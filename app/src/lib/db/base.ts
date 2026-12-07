// Données de base, sans aucun chiffre de la famille : membres, biens, catégories.
// Idempotent : n'ajoute que ce qui manque, ne modifie jamais ce que vous avez changé.
import { sql } from 'drizzle-orm'
import type { BD } from './index'
import { bien, categorie, membre, type Nature } from './schema'

export const MEMBRES_BASE = [
  // Houssein est le seul membre actif au début ; Ferdaous sera activée à la fin (décision du 4 déc.).
  { id: 'houssein', nom: 'Houssein', actif: true },
  { id: 'ferdaous', nom: 'Ferdaous', actif: false },
]

export const BIENS_BASE = [
  // Duplex : la famille habite un logement, l'autre est loué (un tiers) ; la part s'applique aux frais communs.
  { id: 'duplex', nom: 'Duplex', proRataLocatif: 3333, usageLocatifPct: 0 },
  { id: 'chalet', nom: 'Chalet', proRataLocatif: 0, usageLocatifPct: 0 },
]

type Cat = [id: string, nom: string, groupe: string, nature: Nature, description: string]

export const CATEGORIES_BASE: Cat[] = [
  // Dépenses (les 12 groupes du simulateur)
  ['epicerie', 'Épicerie', 'Épicerie', 'depense', 'Supermarchés, Costco, marchés.'],
  ['restos', 'Restos, livraison, dépanneur, boulangeries', 'Restos', 'depense', 'Repas pris dehors ou livrés, dépanneurs, boulangeries.'],
  ['voyages', 'Voyages', 'Voyages', 'depense', 'Vols, hébergement, location d’auto et achats en voyage, devises comprises.'],
  ['magasinage', 'Magasinage, cadeaux, vêtements', 'Magasinage', 'depense', 'Vêtements, cadeaux, achats en ligne, maison et déco.'],
  ['loisirs', 'Loisirs, abonnements, logiciels', 'Loisirs', 'depense', 'Abonnements, logiciels, sorties, sport.'],
  ['maison', 'Maison et services', 'Maison', 'depense', 'Taxes, électricité, Bell, ménage, entretien.'],
  ['comptant', 'Argent comptant et achats par débit', 'Comptant', 'depense', 'Retraits au guichet et paiements par carte de débit dont on ne connaît pas le détail.'],
  ['auto', 'Auto et transport', 'Auto', 'depense', 'Essence, entretien, stationnement, transport en commun. Sans le prêt auto.'],
  ['assurances', 'Assurances', 'Assurances', 'depense', 'Primes d’assurance auto, habitation, chalet et assurance des prêts.'],
  ['famille', 'Famille, éducation, dons', 'Famille', 'depense', 'Études, activités des enfants, dons.'],
  ['sante', 'Santé, soins, animaux', 'Santé', 'depense', 'Pharmacie, soins, vétérinaire.'],
  ['frais', 'Frais bancaires et administration', 'Frais', 'depense', 'Frais de compte, de conversion, d’administration.'],
  ['interets', 'Intérêts', 'Intérêts', 'interets', 'Intérêts des prêts, de la marge et des cartes. Une dépense.'],
  // Revenus
  ['paie', 'Paies nettes', 'Revenus', 'revenu', 'Paies nettes déposées, bonis et unités d’actions versés en argent.'],
  ['loyer', 'Loyer du duplex', 'Revenus', 'revenu', 'Loyer reçu du logement loué.'],
  ['location-chalet', 'Location du chalet', 'Revenus', 'revenu', 'Airbnb, VRBO et locations directes.'],
  ['youtube', 'YouTube', 'Revenus', 'revenu', 'Revenus de la chaîne.'],
  ['impot-retour', 'Remboursements d’impôt et allocations', 'Revenus', 'revenu', 'Retours d’impôt, allocations familiales.'],
  ['placements-revenu', 'Intérêts et dividendes reçus', 'Revenus', 'revenu', 'Revenus de placements versés dans vos comptes.'],
  ['vente-biens', 'Ventes entre particuliers', 'Revenus', 'revenu', 'Objets vendus à des particuliers : Marketplace, Kijiji, vente de garage. Rare.'],
  // Transferts : ni revenu ni dépense
  ['virement', 'Virement entre vos comptes', 'Transferts', 'transfert', 'Argent qui passe d’un de vos comptes à un autre.'],
  ['paiement-carte', 'Paiement de carte', 'Transferts', 'transfert', 'Paiement du solde d’une carte de crédit.'],
  ['avance-marge', 'Avance de marge', 'Transferts', 'transfert', 'Argent tiré de la marge de crédit.'],
  ['capital', 'Capital remboursé', 'Transferts', 'capital', 'Part d’un paiement de prêt qui réduit la dette. Pas une dépense.'],
  ['epargne', 'Épargne et cotisations', 'Transferts', 'epargne', 'Cotisations REEE, REER, CELI et placements.'],
]

export function semerBase(bd: BD) {
  bd.insert(membre).values(MEMBRES_BASE).onConflictDoNothing().run()
  bd.insert(bien).values(BIENS_BASE).onConflictDoNothing().run()
  bd.insert(categorie)
    .values(CATEGORIES_BASE.map(([id, nom, groupe, nature, description], i) => ({ id, nom, groupe, nature, description, ordre: i })))
    .onConflictDoNothing()
    .run()
  bd.run(sql`insert or ignore into parametre (cle, valeur) values ('inflation', '2.1')`)
  // 7 déc. 2026 : une seule catégorie pour toutes les assurances (auto, habitation, chalet, prêts). Seulement si
  // l'ancien nom n'a pas été changé à la main.
  bd.run(sql`update categorie set nom = 'Assurances', description = 'Primes d’assurance auto, habitation, chalet et assurance des prêts.' where id = 'assurances' and nom = 'Assurances auto et habitation'`)
}
