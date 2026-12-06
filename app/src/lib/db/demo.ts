// Mode démo : une famille fictive, pour essayer l'app et pour les tests de bout en bout.
// Aucun chiffre ici ne vient de vos relevés.
//
// 14 mois de relevés (octobre 2025 à novembre 2026), pour montrer ce qu'un seul trimestre cache : une paie aux deux
// semaines et une autre le 1er et le 15, un boni déposé un jour à part en janvier, des unités d'actions versées avec
// la paie de décembre (à la place d'une paie ordinaire), un relevé de carte manquant (août 2026 : mois incomplet), un
// budget annuel fixé en cours de route, un chalet loué avec son rapport Airbnb, un prêt à taux élevé, une hypothèque
// à taux variable sans fin de terme et une autre avec, deux enfants aux études, une marge de crédit utilisée.
import type { BD } from './index'
import { semerDemoAujourdhui } from '../aujourdhui/demo'
import { budget, compte, dette, document, evaluation, fraisBien, marchand, operation, parametre, solde } from './schema'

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

const AU_HASARD = MARCHANDS.filter(([id]) => id !== 'demo-streaming' && id !== 'demo-telecom' && id !== 'demo-hydro')

/** Les 14 mois de relevés de la démo. */
export const MOIS_DEMO = ['2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']
/** Le mois dont le relevé de la carte n'a pas été déposé : il reste incomplet. */
export const MOIS_SANS_RELEVE_CARTE = '2026-08'

/** Générateur pseudo-aléatoire déterministe : la démo est la même à chaque démarrage. */
function hasard(graine: number) {
  let s = graine >>> 0
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32)
}

const jourPlus = (d: string, n: number) => {
  const x = new Date(d + 'T12:00:00Z')
  x.setUTCDate(x.getUTCDate() + n)
  return x.toISOString().slice(0, 10)
}
const finMois = (m: string) => {
  const d = new Date(`${m}-01T12:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + 1, 0)
  return d.toISOString().slice(0, 10)
}
const moisAvant = (m: string) => {
  const [a, mm] = m.split('-').map(Number)
  return new Date(Date.UTC(a, mm - 2, 1)).toISOString().slice(0, 7)
}

type Op = typeof operation.$inferInsert

/** Les hypothèses du simulateur de la famille fictive (dates et montants inventés). */
const HYPOTHESES_DEMO = {
  h: { nom: 'Houssein', naissance: '1976-03', serviceA65: 24, membre: 'houssein' },
  d: { nom: 'Ferdaous', membre: 'ferdaous', naissance: '1978-05' },
  roles: {},
  rolesParMotif: [{ motif: 'PAIE UNIVERSITE EXEMPLE', role: 'hec' }],
  rolesDettes: {},
  moisBoni: 1,
  allocFin: '2027-01',
  reeeFinAn: 2027,
  rsu: [],
  rentes: { bn65: 28_000, hRed: 4, rrqH: 15_000, psvH: 8_500, dRrq: 12_000, dPsv: 8_500, dDep: 2040, d65: 2043, hecPre: [[2035, 24_000], [2040, 30_000]], hecPost: [[2035, 20_000], [2040, 30_000]] },
  chaletCout: 300_000,
  courtageTaux: 0,
  anFin: 2055,
  etudes: [
    { nom: 'Aînée', debut: 2025, annees: 4 },
    { nom: 'Cadette', debut: 2027, annees: 4 },
  ],
}

export function semerDemo(bd: BD) {
  const deja = bd.select({ id: compte.id }).from(compte).limit(1).all()
  if (deja.length) return
  const r = hasard(42)
  bd.transaction((tx) => {
    tx.insert(compte).values(COMPTES).run()
    tx.insert(dette).values([
      { compteId: 'demo-marge', taux: 6.7, typeTaux: 'variable', limiteCents: 5_000_000 },
      // Le chalet : taux variable, avec une vraie fin de terme. Le duplex : taux variable, sans terme.
      { compteId: 'demo-pret-chalet', taux: 5.2, typeTaux: 'variable', paiementCents: 100_000, frequence: 'mensuel', finTerme: '2027-06-01' },
      { compteId: 'demo-pret-reno', taux: 13.99, typeTaux: 'fixe', paiementCents: 30_000, frequence: 'mensuel', finTerme: '2029-06-01' },
      { compteId: 'demo-hypo', taux: 4.45, typeTaux: 'variable', paiementCents: 240_000, frequence: 'mensuel' },
    ]).run()
    tx.insert(marchand).values(MARCHANDS.map(([id, nom, cat]) => ({ id, nom, cleNormalisee: nom.toLowerCase(), categorieDefaut: cat, classePar: 'vous' as const }))).run()
    tx.insert(evaluation).values([
      { bienId: 'duplex', date: '2026-02-01', valeurCents: 62_000_000, source: 'evaluation' },
      { bienId: 'chalet', date: '2026-06-01', valeurCents: 38_000_000, source: 'estimation' },
    ]).run()
    tx.insert(budget).values([
      { categorieId: 'epicerie', periode: 'mois', montantCents: 70_000, depuis: '2026-11-01' },
      // Fixé en cours de route : l'enveloppe annuelle ne compte que depuis juin.
      { categorieId: 'voyages', periode: 'an', montantCents: 600_000, depuis: '2026-06-01' },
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

    const ops: Op[] = []
    let n = 0
    const ajouter = (o: Omit<Op, 'id'>) => ops.push({ id: `demo-op-${++n}`, ...o })
    const carte = (date: string, cents: number, desc: string, cat: string, extra: Partial<Op> = {}) =>
      ajouter({ compteId: 'demo-visa', dateOperation: date, montantCents: cents, descriptionMasquee: desc, categorieId: cat, nature: 'depense', carte4: '0002', ...extra })
    const cheques = (date: string, cents: number, desc: string, cat: string | null, nature: Op['nature'], extra: Partial<Op> = {}) =>
      ajouter({ compteId: 'demo-cheques', dateOperation: date, montantCents: cents, descriptionMasquee: desc, categorieId: cat, nature, ...extra })
    const premier = `${MOIS_DEMO[0]}-01`
    const dernier = finMois(MOIS_DEMO[MOIS_DEMO.length - 1])

    // Paie de Houssein aux deux semaines (le vendredi), augmentée en janvier. Les unités d'actions de décembre arrivent
    // avec la paie du 26 décembre, en un seul dépôt ; le boni de janvier, un jour à part.
    for (let d = '2025-10-03'; d <= dernier; d = jourPlus(d, 14)) {
      const paie = d < '2026-01-01' ? 190_000 : 196_000
      cheques(d, d === '2025-12-26' ? paie + 400_000 : paie, 'PAIE EMPLOYEUR EXEMPLE', 'paie', 'revenu')
    }
    cheques('2026-01-22', 600_000, 'PAIE EMPLOYEUR EXEMPLE', 'paie', 'revenu')
    // Paie de Ferdaous le 1er et le 15, à dates fixes.
    for (const mois of MOIS_DEMO) {
      cheques(`${mois}-01`, 130_000, 'PAIE UNIVERSITE EXEMPLE', 'paie', 'revenu')
      cheques(`${mois}-15`, 130_000, 'PAIE UNIVERSITE EXEMPLE', 'paie', 'revenu')
    }

    // Chalet loué : deux versements par mois, plus forts l'hiver et l'été.
    const saison: Record<string, number> = { '01': 1.5, '02': 1.6, '03': 1.2, '04': 0.6, '05': 0.7, '06': 1.1, '07': 1.6, '08': 1.6, '09': 0.9, '10': 0.8, '11': 0.5, '12': 1.3 }
    const airbnb: { code: string; date: string; netCents: number; fraisCents: number; brutCents: number }[] = []
    for (const mois of MOIS_DEMO) {
      const k = saison[mois.slice(5)]
      for (const jour of ['08', '22']) {
        const net = Math.round((40_000 + r() * 50_000) * k)
        cheques(`${mois}-${jour}`, net, 'PLATEFORME LOCATION EXEMPLE', 'location-chalet', 'revenu')
        const brut = Math.round(net / 0.97)
        airbnb.push({ code: `DEMO${airbnb.length + 1}`, date: `${mois}-${jour}`, netCents: net, fraisCents: brut - net, brutCents: brut })
      }
    }

    for (const mois of MOIS_DEMO) {
      // Loyer du logement loué du duplex.
      cheques(`${mois}-01`, 95_000, 'DEPOT CHEQUE', 'loyer', 'revenu')
      // Hypothèque du duplex : capital et intérêts.
      cheques(`${mois}-02`, -130_000, 'HYPOTHEQUE CAPITAL', 'capital', 'capital', { bienId: 'duplex', groupeTransfert: `demo-hypo-${mois}` })
      ajouter({ compteId: 'demo-hypo', dateOperation: `${mois}-02`, montantCents: 130_000, descriptionMasquee: 'PAIEMENT RECU CAPITAL', categorieId: 'capital', nature: 'capital', bienId: 'duplex', groupeTransfert: `demo-hypo-${mois}` })
      cheques(`${mois}-02`, -110_000, 'HYPOTHEQUE INTERETS', 'interets', 'interets', { bienId: 'duplex' })
      // Hypothèque du chalet, coupée en capital et intérêts.
      cheques(`${mois}-05`, -40_000, 'PRET HYP CHALET (capital)', 'capital', 'capital', { bienId: 'chalet', regleId: 'ventilation', groupeTransfert: `demo-chalet-${mois}` })
      cheques(`${mois}-05`, -60_000, 'PRET HYP CHALET (intérêts)', 'interets', 'interets', { bienId: 'chalet', regleId: 'ventilation' })
      ajouter({ compteId: 'demo-pret-chalet', dateOperation: `${mois}-05`, montantCents: 40_000, descriptionMasquee: 'VARIATION DE CAPITAL', categorieId: 'capital', nature: 'capital', groupeTransfert: `demo-chalet-${mois}` })
      // Prêt rénovation à taux élevé.
      cheques(`${mois}-12`, -30_000, 'PRET RENOVATION', 'capital', 'capital', { bienId: 'duplex' })
      cheques(`${mois}-10`, -25_000, 'COTISATION REEE', 'epargne', 'epargne')
      cheques(`${mois}-06`, -20_000, 'RETRAIT GUICHET', 'comptant', 'depense')
      cheques(`${mois}-15`, -20_000, 'ASSUREUR EXEMPLE', 'assurances', 'depense')
      // Des factures payées en ligne, sans le nom du fournisseur (comme sur un vrai relevé) : à lier à un frais à la main.
      cheques(`${mois}-18`, -(12_000 + Math.round(r() * 5_000)), 'PAIEMENT FACTURE INTERNET', 'maison', 'depense')
      cheques(`${mois}-19`, -6_450, 'PAIEMENT FACTURE INTERNET', 'maison', 'depense')
      // Électricité du chalet, plus forte l'hiver.
      const hiver = ['12', '01', '02', '03'].includes(mois.slice(5))
      carte(`${mois}-14`, -((hiver ? 16_000 : 9_000) + Math.round(r() * 6_000)), 'ELECTRICITE CHALET', 'maison', { marchandId: 'demo-hydro', bienId: 'chalet' })
      // Deux abonnements, prélevés au même jour chaque mois.
      carte(`${mois}-09`, -1_899, 'VIDEO EN CONTINU', 'loisirs', { marchandId: 'demo-streaming' })
      carte(`${mois}-28`, mois === '2026-11' ? -11_840 : -10_840, 'TELECOM EXEMPLE', 'maison', { marchandId: 'demo-telecom' })
      for (let i = 0; i < 46; i++) {
        const [mid, nom, cat] = AU_HASARD[Math.floor(r() * AU_HASARD.length)]
        const jour = String(1 + Math.floor(r() * 28)).padStart(2, '0')
        const montant = -Math.round((cat === 'epicerie' ? 60 + r() * 180 : 8 + r() * 90) * 100)
        carte(`${mois}-${jour}`, montant, nom.toUpperCase(), cat, { marchandId: mid })
      }
    }
    // Ponctuels : taxes, assurance habitation, voyages, études des deux filles, un retour, un virement reçu.
    cheques('2026-09-25', -120_000, 'TAXES MUNICIPALES EXEMPLE', 'maison', 'depense', { bienId: 'duplex' })
    cheques('2026-03-01', -105_000, 'PAIEMENT FACTURE INTERNET', 'maison', 'depense')
    cheques('2025-12-20', -110_000, 'ASSUREUR EXEMPLE HABITATION', 'assurances', 'depense', { bienId: 'duplex' })
    carte('2025-12-27', -120_000, 'TRANSPORTEUR AERIEN EXEMPLE', 'voyages')
    carte('2026-02-10', -180_000, 'TRANSPORTEUR AERIEN EXEMPLE', 'voyages')
    carte('2026-06-15', -180_000, 'TRANSPORTEUR AERIEN EXEMPLE', 'voyages')
    carte('2026-07-05', -170_000, 'HOTEL EXEMPLE', 'voyages')
    cheques('2026-01-10', -320_000, 'FRAIS SCOLARITE UNIVERSITE EXEMPLE', 'famille', 'depense')
    cheques('2026-08-25', -320_000, 'FRAIS SCOLARITE UNIVERSITE EXEMPLE', 'famille', 'depense')
    cheques('2026-01-15', -20_000, 'FRAIS CEGEP EXEMPLE', 'famille', 'depense')
    cheques('2026-08-20', -20_000, 'FRAIS CEGEP EXEMPLE', 'famille', 'depense')
    cheques('2026-10-17', 30_000, 'VIREMENT INTERAC', null, null)
    carte('2026-11-22', 4_599, 'LIBRAIRIE EXEMPLE RETOUR', 'magasinage', { marchandId: 'demo-librairie', nature: 'remboursement' })

    // Paiement de la carte le 20 : le total des achats du mois d'avant. Puis, chaque fin de mois, le surplus du compte
    // chèques rembourse la marge (ou la marge couvre un découvert) et la marge porte ses intérêts.
    const somme = (compteId: string, de: string, a: string) => ops.filter((o) => o.compteId === compteId && o.dateOperation >= de && o.dateOperation <= a).reduce((x, o) => x + o.montantCents, 0)
    for (const mois of MOIS_DEMO) {
      const avant = moisAvant(mois)
      const achats = ops.filter((o) => o.compteId === 'demo-visa' && o.nature !== 'transfert' && o.dateOperation >= `${avant}-01` && o.dateOperation <= finMois(avant)).reduce((x, o) => x + o.montantCents, 0)
      const du = mois === MOIS_DEMO[0] ? 150_000 : -achats
      cheques(`${mois}-20`, -du, 'PAIEMENT VISA', 'paiement-carte', 'transfert', { groupeTransfert: `demo-visa-${mois}` })
      ajouter({ compteId: 'demo-visa', dateOperation: `${mois}-20`, montantCents: du, descriptionMasquee: 'PAIEMENT RECU MERCI', categorieId: 'paiement-carte', nature: 'transfert', groupeTransfert: `demo-visa-${mois}` })
    }
    const DEPART = { 'demo-cheques': 300_000, 'demo-visa': -150_000, 'demo-marge': -2_500_000 } as const
    const soldes: { compteId: string; date: string; soldeCents: number }[] = []
    for (const mois of MOIS_DEMO) {
      const fin = finMois(mois)
      const solde = (id: keyof typeof DEPART) => DEPART[id] + somme(id, premier, fin)
      // La marge porte ses intérêts, prélevés sur elle-même le dernier jour du mois.
      const interets = Math.round((-solde('demo-marge') * 6.7) / 100 / 12)
      ajouter({ compteId: 'demo-marge', dateOperation: fin, montantCents: -interets, descriptionMasquee: 'INTERETS MARGE', categorieId: 'interets', nature: 'interets' })
      const ch = solde('demo-cheques')
      const v = Math.min(Math.floor((ch - 400_000) / 10_000) * 10_000, Math.floor(-solde('demo-marge') / 10_000) * 10_000)
      if (ch > 600_000 && v > 0) {
        cheques(jourPlus(fin, -2), -v, 'VIREMENT A LA MARGE', 'virement', 'transfert', { groupeTransfert: `demo-marge-${mois}` })
        ajouter({ compteId: 'demo-marge', dateOperation: jourPlus(fin, -2), montantCents: v, descriptionMasquee: 'PAIEMENT RECU', categorieId: 'virement', nature: 'transfert', groupeTransfert: `demo-marge-${mois}` })
      } else if (ch < 100_000) {
        const avance = Math.ceil((300_000 - ch) / 10_000) * 10_000
        cheques(jourPlus(fin, -2), avance, 'AVANCE MARGE', 'avance-marge', 'transfert', { groupeTransfert: `demo-marge-${mois}` })
        ajouter({ compteId: 'demo-marge', dateOperation: jourPlus(fin, -2), montantCents: -avance, descriptionMasquee: 'AVANCE AU COMPTE', categorieId: 'avance-marge', nature: 'transfert', groupeTransfert: `demo-marge-${mois}` })
      }
      for (const id of Object.keys(DEPART) as (keyof typeof DEPART)[]) soldes.push({ compteId: id, date: fin, soldeCents: solde(id) })
    }
    // Le relevé de la carte d'août 2026 n'a pas été déposé : ses opérations ne sont pas dans la base (son solde, oui,
    // celui de septembre l'inclut). Seul le paiement fait depuis le compte chèques apparaît.
    tx.insert(operation).values(ops.filter((o) => !(o.compteId === 'demo-visa' && o.dateOperation.startsWith(MOIS_SANS_RELEVE_CARTE)))).run()

    // Relevés mensuels publiés des comptes du flux : ils fixent la couverture de chaque mois. Celui de la carte d'août
    // 2026 n'a pas été déposé.
    const docs: (typeof document.$inferInsert)[] = []
    for (const so of soldes) {
      const mois = so.date.slice(0, 7)
      if (so.compteId === 'demo-visa' && mois === MOIS_SANS_RELEVE_CARTE) continue
      const id = `demo-doc-${so.compteId.replace('demo-', '')}-${mois}`
      docs.push({ id, sha256: id, nomOriginal: `releve-${so.compteId.replace('demo-', '')}-${mois}.pdf`, taille: 1, genre: 'pdf', cheminArchive: `demo/${id}.pdf`, institution: 'Banque Exemple', typeDocument: 'releve', periodeDebut: `${mois}-01`, periodeFin: so.date, dateReleve: so.date, statut: 'publie', recuLe: jourPlus(so.date, 3) })
    }
    tx.insert(document).values(docs).run()
    const avecDoc = new Set(docs.map((d) => d.id))
    tx.insert(solde).values(soldes.map((so) => {
      const id = `demo-doc-${so.compteId.replace('demo-', '')}-${so.date.slice(0, 7)}`
      return { ...so, documentId: avecDoc.has(id) ? id : null }
    })).run()
    // Dettes et placements : des soldes saisis ou relevés de temps en temps.
    tx.insert(solde).values([
      { compteId: 'demo-hypo', date: '2025-09-30', soldeCents: -31_220_000 },
      { compteId: 'demo-hypo', date: '2026-11-30', soldeCents: -29_400_000 },
      { compteId: 'demo-pret-chalet', date: '2025-09-30', soldeCents: -20_440_000 },
      { compteId: 'demo-pret-chalet', date: '2026-11-30', soldeCents: -19_880_000 },
      { compteId: 'demo-pret-reno', date: '2025-09-30', soldeCents: -1_320_000 },
      { compteId: 'demo-pret-reno', date: '2026-11-30', soldeCents: -900_000 },
      { compteId: 'demo-reer', date: '2025-09-30', soldeCents: 9_000_000 },
      { compteId: 'demo-reer', date: '2026-03-31', soldeCents: 9_300_000 },
      { compteId: 'demo-reer', date: '2026-08-31', soldeCents: 9_500_000 },
      { compteId: 'demo-reer', date: '2026-11-30', soldeCents: 9_870_000 },
      { compteId: 'demo-reee', date: '2025-09-30', soldeCents: 2_100_000 },
      { compteId: 'demo-reee', date: '2026-11-30', soldeCents: 2_450_000 },
    ]).run()
    // Le rapport des transactions d'Airbnb (frais reconstitués) et les hypothèses du simulateur.
    tx.insert(parametre).values([
      { cle: 'rapport-airbnb', valeur: { importeLe: '2026-12-01', lignes: airbnb } },
      { cle: 'simulateur.hypotheses', valeur: HYPOTHESES_DEMO },
    ]).onConflictDoNothing().run()
  })
  semerDemoAujourdhui(bd)
}
