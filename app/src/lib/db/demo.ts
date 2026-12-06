// Mode démo : une famille fictive, pour essayer l'app et pour les tests de bout en bout.
// Aucun chiffre ici ne vient de vos relevés.
import type { BD } from './index'
import { semerDemoAujourdhui } from '../aujourdhui/demo'
import { budget, compte, dette, evaluation, fraisBien, marchand, operation, solde } from './schema'

const COMPTES = [
  { id: 'demo-cheques', institution: 'Banque Exemple', nom: 'Compte chèques commun', type: 'cheques' as const, titulaire: null, derniers4: '0001' },
  { id: 'demo-visa', institution: 'Banque Exemple', nom: 'Visa familiale', type: 'carte' as const, titulaire: 'houssein', derniers4: '0002' },
  { id: 'demo-marge', institution: 'Banque Exemple', nom: 'Marge de crédit', type: 'marge' as const, titulaire: null, derniers4: '0003' },
  { id: 'demo-hypo', institution: 'Banque Exemple', nom: 'Hypothèque du duplex', type: 'hypotheque' as const, titulaire: null, derniers4: '0004', bienId: 'duplex' },
  { id: 'demo-pret-chalet', institution: 'Banque Exemple', nom: 'Hypothèque du chalet', type: 'hypotheque' as const, titulaire: null, derniers4: '0007', bienId: 'chalet' },
  { id: 'demo-pret-reno', institution: 'Prêteur Exemple', nom: 'Prêt rénovation', type: 'pret' as const, titulaire: null, derniers4: '0008', bienId: 'duplex' },
  { id: 'demo-reer', institution: 'Courtier Exemple', nom: 'REER de Houssein', type: 'reer' as const, titulaire: 'houssein', derniers4: '0005' },
  { id: 'demo-reee', institution: 'Courtier Exemple', nom: 'REEE des filles', type: 'reee' as const, titulaire: null, derniers4: '0006' },
]

const MARCHANDS: [string, string, string][] = [
  ['demo-epicerie', 'Épicerie du Coin', 'epicerie'],
  ['demo-entrepot', 'Entrepôt Club', 'epicerie'],
  ['demo-cafe', 'Café Boréal', 'restos'],
  ['demo-essence', 'Station Nord', 'auto'],
  ['demo-telecom', 'Télécom Exemple', 'maison'],
  ['demo-hydro', 'Électricité Exemple', 'maison'],
  ['demo-librairie', 'Librairie Exemple', 'magasinage'],
  ['demo-streaming', 'Vidéo en continu', 'loisirs'],
]

const AU_HASARD = MARCHANDS.filter(([id]) => id !== 'demo-streaming' && id !== 'demo-telecom')

/** Générateur pseudo-aléatoire déterministe : la démo est la même à chaque démarrage. */
function hasard(graine: number) {
  let s = graine >>> 0
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32)
}

export function semerDemo(bd: BD) {
  const deja = bd.select({ id: compte.id }).from(compte).limit(1).all()
  if (deja.length) return
  const r = hasard(42)
  bd.transaction((tx) => {
    tx.insert(compte).values(COMPTES).run()
    tx.insert(dette).values([
      { compteId: 'demo-marge', taux: 4.6, typeTaux: 'variable', limiteCents: 5_000_000 },
      { compteId: 'demo-pret-chalet', taux: 5.2, typeTaux: 'variable', paiementCents: 100_000, frequence: 'mensuel', finTerme: '2027-01-15' },
      { compteId: 'demo-pret-reno', taux: 11.99, typeTaux: 'fixe', paiementCents: 30_000, frequence: 'mensuel', finTerme: '2029-06-01' },
      { compteId: 'demo-hypo', taux: 4.1, typeTaux: 'fixe', paiementCents: 185_000, frequence: 'mensuel', finTerme: '2028-06-01' },
    ]).run()
    tx.insert(marchand).values(MARCHANDS.map(([id, nom, cat]) => ({ id, nom, cleNormalisee: nom.toLowerCase(), categorieDefaut: cat, classePar: 'vous' as const }))).run()
    tx.insert(evaluation).values([
      { bienId: 'duplex', date: '2026-02-01', valeurCents: 62_000_000, source: 'evaluation' },
      { bienId: 'chalet', date: '2026-06-01', valeurCents: 38_000_000, source: 'estimation' },
    ]).run()
    tx.insert(budget).values([
      { categorieId: 'epicerie', periode: 'mois', montantCents: 70_000, depuis: '2026-11-01' },
      { categorieId: 'magasinage', periode: 'an', montantCents: 150_000, depuis: '2026-11-01' },
    ]).run()
    // Frais du chalet (fictifs) : un trouvé dans les relevés par son texte, deux déclarés, un ni l'un ni l'autre.
    tx.insert(fraisBien).values([
      { id: 'demo-frais-elec', bienId: 'chalet', nom: 'Électricité', montantCents: 11_000, periode: 'mois', motif: 'ELECTRICITE CHALET', ordre: 0 },
      { id: 'demo-frais-chauffage', bienId: 'chalet', nom: 'Chauffage', montantCents: 15_000, periode: 'mois', ordre: 4 },
      { id: 'demo-frais-taxes', bienId: 'chalet', nom: 'Taxes municipales et scolaires', montantCents: 210_000, periode: 'an', ordre: 1 },
      { id: 'demo-frais-assur', bienId: 'chalet', nom: 'Assurance', montantCents: 90_000, periode: 'an', ordre: 2 },
      { id: 'demo-frais-menage', bienId: 'chalet', nom: 'Ménage', montantCents: null, periode: 'an', motif: 'MENAGE EXEMPLE', ordre: 3 },
    ]).run()

    const ops: (typeof operation.$inferInsert)[] = []
    let n = 0
    const ajouter = (o: Omit<typeof operation.$inferInsert, 'id'>) => ops.push({ id: `demo-op-${++n}`, ...o })
    for (const mois of ['2026-09', '2026-10', '2026-11']) {
      ajouter({ compteId: 'demo-cheques', dateOperation: `${mois}-01`, montantCents: 520_000, descriptionMasquee: 'PAIE EMPLOYEUR EXEMPLE', categorieId: 'paie', nature: 'revenu' })
      ajouter({ compteId: 'demo-cheques', dateOperation: `${mois}-15`, montantCents: 520_000, descriptionMasquee: 'PAIE EMPLOYEUR EXEMPLE', categorieId: 'paie', nature: 'revenu' })
      ajouter({ compteId: 'demo-cheques', dateOperation: `${mois}-02`, montantCents: -130_000, descriptionMasquee: 'HYPOTHEQUE CAPITAL', categorieId: 'capital', nature: 'capital', bienId: 'duplex', groupeTransfert: `demo-hypo-${mois}` })
      ajouter({ compteId: 'demo-hypo', dateOperation: `${mois}-02`, montantCents: 130_000, descriptionMasquee: 'PAIEMENT RECU CAPITAL', categorieId: 'capital', nature: 'capital', bienId: 'duplex', groupeTransfert: `demo-hypo-${mois}` })
      ajouter({ compteId: 'demo-cheques', dateOperation: `${mois}-02`, montantCents: -55_000, descriptionMasquee: 'HYPOTHEQUE INTERETS', categorieId: 'interets', nature: 'interets', bienId: 'duplex' })
      ajouter({ compteId: 'demo-cheques', dateOperation: `${mois}-20`, montantCents: -250_000, descriptionMasquee: 'PAIEMENT VISA', categorieId: 'paiement-carte', nature: 'transfert', groupeTransfert: `demo-visa-${mois}` })
      ajouter({ compteId: 'demo-visa', dateOperation: `${mois}-20`, montantCents: 250_000, descriptionMasquee: 'PAIEMENT RECU MERCI', categorieId: 'paiement-carte', nature: 'transfert', groupeTransfert: `demo-visa-${mois}` })
      ajouter({ compteId: 'demo-cheques', dateOperation: `${mois}-10`, montantCents: -25_000, descriptionMasquee: 'COTISATION REEE', categorieId: 'epargne', nature: 'epargne' })
      // Le loyer du logement loué, et le chalet : locations, électricité, hypothèque coupée en capital et intérêts.
      ajouter({ compteId: 'demo-cheques', dateOperation: `${mois}-01`, montantCents: 95_000, descriptionMasquee: 'DEPOT CHEQUE', categorieId: 'loyer', nature: 'revenu' })
      ajouter({ compteId: 'demo-cheques', dateOperation: `${mois}-08`, montantCents: 60_000 + Math.round(r() * 80_000), descriptionMasquee: 'PLATEFORME LOCATION EXEMPLE', categorieId: 'location-chalet', nature: 'revenu' })
      ajouter({ compteId: 'demo-cheques', dateOperation: `${mois}-22`, montantCents: 40_000 + Math.round(r() * 60_000), descriptionMasquee: 'PLATEFORME LOCATION EXEMPLE', categorieId: 'location-chalet', nature: 'revenu' })
      ajouter({ compteId: 'demo-visa', dateOperation: `${mois}-14`, montantCents: -(9_000 + Math.round(r() * 6_000)), descriptionMasquee: 'ELECTRICITE CHALET', marchandId: 'demo-hydro', categorieId: 'maison', nature: 'depense', bienId: 'chalet', carte4: '0002' })
      ajouter({ compteId: 'demo-cheques', dateOperation: `${mois}-05`, montantCents: -40_000, descriptionMasquee: 'PRET HYP CHALET (capital)', categorieId: 'capital', nature: 'capital', bienId: 'chalet', regleId: 'ventilation', groupeTransfert: `demo-chalet-${mois}` })
      ajouter({ compteId: 'demo-cheques', dateOperation: `${mois}-05`, montantCents: -60_000, descriptionMasquee: 'PRET HYP CHALET (intérêts)', categorieId: 'interets', nature: 'interets', bienId: 'chalet', regleId: 'ventilation' })
      ajouter({ compteId: 'demo-pret-chalet', dateOperation: `${mois}-05`, montantCents: 40_000, descriptionMasquee: 'VARIATION DE CAPITAL', categorieId: 'capital', nature: 'capital', groupeTransfert: `demo-chalet-${mois}` })
      ajouter({ compteId: 'demo-cheques', dateOperation: `${mois}-12`, montantCents: -30_000, descriptionMasquee: 'PRET RENOVATION', categorieId: 'capital', nature: 'capital', bienId: 'duplex' })
      // Deux abonnements, prélevés au même jour chaque mois.
      ajouter({ compteId: 'demo-visa', dateOperation: `${mois}-09`, montantCents: -1_899, descriptionMasquee: 'VIDEO EN CONTINU', marchandId: 'demo-streaming', categorieId: 'loisirs', nature: 'depense', carte4: '0002' })
      ajouter({ compteId: 'demo-visa', dateOperation: `${mois}-28`, montantCents: mois === '2026-11' ? -11_840 : -10_840, descriptionMasquee: 'TELECOM EXEMPLE', marchandId: 'demo-telecom', categorieId: 'maison', nature: 'depense', carte4: '0002' })
      // Des factures payées en ligne, sans le nom du fournisseur (comme sur un vrai relevé) : à lier à un frais à la main.
      const facture = { '2026-09': 14_230, '2026-10': 16_870, '2026-11': 13_910 }[mois]!
      ajouter({ compteId: 'demo-cheques', dateOperation: `${mois}-18`, montantCents: -facture, descriptionMasquee: 'PAIEMENT FACTURE INTERNET', categorieId: 'maison', nature: 'depense' })
      ajouter({ compteId: 'demo-cheques', dateOperation: `${mois}-19`, montantCents: -6_450, descriptionMasquee: 'PAIEMENT FACTURE INTERNET', categorieId: 'maison', nature: 'depense' })
      if (mois === '2026-10') ajouter({ compteId: 'demo-cheques', dateOperation: `${mois}-03`, montantCents: -105_000, descriptionMasquee: 'PAIEMENT FACTURE INTERNET', categorieId: 'maison', nature: 'depense' })
      for (let i = 0; i < 18; i++) {
        const [mid, nom, cat] = AU_HASARD[Math.floor(r() * AU_HASARD.length)]
        const jour = String(1 + Math.floor(r() * 28)).padStart(2, '0')
        const montant = -Math.round((cat === 'epicerie' ? 60 + r() * 180 : 8 + r() * 90) * 100)
        ajouter({ compteId: 'demo-visa', dateOperation: `${mois}-${jour}`, montantCents: montant, descriptionMasquee: nom.toUpperCase(), marchandId: mid, categorieId: cat, nature: 'depense', carte4: '0002' })
      }
    }
    ajouter({ compteId: 'demo-cheques', dateOperation: '2026-09-25', montantCents: -120_000, descriptionMasquee: 'TAXES MUNICIPALES EXEMPLE', categorieId: 'maison', nature: 'depense', bienId: 'duplex' })
    ajouter({ compteId: 'demo-cheques', dateOperation: '2026-10-17', montantCents: 30_000, descriptionMasquee: 'VIREMENT INTERAC' })
    ajouter({ compteId: 'demo-visa', dateOperation: '2026-11-22', montantCents: 4_599, descriptionMasquee: 'LIBRAIRIE EXEMPLE RETOUR', marchandId: 'demo-librairie', categorieId: 'magasinage', nature: 'remboursement', carte4: '0002' })
    tx.insert(operation).values(ops).run()
    tx.insert(solde).values([
      { compteId: 'demo-cheques', date: '2026-11-30', soldeCents: 812_345 },
      { compteId: 'demo-visa', date: '2026-11-30', soldeCents: -183_210 },
      { compteId: 'demo-marge', date: '2026-11-30', soldeCents: -1_250_000 },
      { compteId: 'demo-hypo', date: '2026-11-30', soldeCents: -31_400_000 },
      { compteId: 'demo-pret-chalet', date: '2026-08-31', soldeCents: -20_000_000 },
      { compteId: 'demo-pret-chalet', date: '2026-11-30', soldeCents: -19_880_000 },
      { compteId: 'demo-pret-reno', date: '2026-11-30', soldeCents: -900_000 },
      { compteId: 'demo-reer', date: '2026-08-31', soldeCents: 9_500_000 },
      { compteId: 'demo-reer', date: '2026-11-30', soldeCents: 9_870_000 },
      { compteId: 'demo-reee', date: '2026-11-30', soldeCents: 2_450_000 },
    ]).run()
  })
  semerDemoAujourdhui(bd)
}
