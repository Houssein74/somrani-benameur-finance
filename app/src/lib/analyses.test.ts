import { beforeEach, describe, expect, it } from 'vitest'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { inArray } from 'drizzle-orm'
import { ouvrirBase, type BD } from './db'
import { semerBase } from './db/base'
import * as s from './db/schema'
import { budgets, choisirPaiements, compteDeResultat, dettes, enregistrerBudget, enregistrerFrais, paiementsProposes, retirerFrais, historiqueValeurNette, joursOuvrables, reconciliation, revenus, revenusAttendus } from './analyses'
import { attribuerBiens } from './ingestion/ventilation'
import { lireLotFrais, lotEnLien } from './frais-lien'
import { enregistrerImpotBien, enregistrerRapportAirbnb, impotBien } from './chalet-impot'
import { etapesAFaire } from './a-faire'

// Tout est fictif : une paie aux deux semaines, un loyer, une location de chalet, une épicerie, un prêt du chalet.
let bd: BD
const MOIS = Array.from({ length: 12 }, (_, i) => `${2025 + Math.floor((i + 11) / 12)}-${String(((i + 11) % 12) + 1).padStart(2, '0')}`) // 2025-12 … 2026-11
beforeEach(() => {
  bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../drizzle') })
  semerBase(bd)
  bd.insert(s.compte)
    .values([
      { id: 'cheques', institution: 'Banque Exemple', nom: 'Chèques', type: 'cheques' },
      { id: 'marge', institution: 'Banque Exemple', nom: 'Marge', type: 'marge' },
      { id: 'pret-chalet', institution: 'Banque Exemple', nom: 'Prêt du chalet', type: 'hypotheque', bienId: 'chalet' },
      { id: 'reer', institution: 'Courtier Exemple', nom: 'REER', type: 'reer' },
    ])
    .run()
  bd.insert(s.dette).values([
    { compteId: 'marge', taux: 4, limiteCents: 10_000_000 },
    { compteId: 'pret-chalet', taux: 9, paiementCents: 100_000, frequence: 'mensuel', finTerme: '2027-01-15' },
  ]).run()
  const ops: (typeof s.operation.$inferInsert)[] = []
  let d = '2025-12-05'
  let n = 0
  while (d <= '2026-11-30') {
    ops.push({ id: `paie${n++}`, compteId: 'cheques', dateOperation: d, montantCents: 250_000, descriptionMasquee: `PAIE EMPLOYEUR ${n}`, nature: 'revenu', categorieId: 'paie' })
    d = new Date(Date.parse(`${d}T12:00:00Z`) + 14 * 86_400_000).toISOString().slice(0, 10)
  }
  for (const m of MOIS) {
    ops.push({ id: `loyer-${m}`, compteId: 'cheques', dateOperation: `${m}-01`, montantCents: 90_000, descriptionMasquee: 'DEPOT CHEQUE', nature: 'revenu', categorieId: 'loyer' })
    ops.push({ id: `chalet-${m}`, compteId: 'cheques', dateOperation: `${m}-10`, montantCents: 150_000, descriptionMasquee: 'PLATEFORME LOCATION', nature: 'revenu', categorieId: 'location-chalet' })
    ops.push({ id: `epi-${m}`, compteId: 'cheques', dateOperation: `${m}-12`, montantCents: m === '2026-11' ? -150_000 : -80_000, descriptionMasquee: 'EPICERIE', nature: 'depense', categorieId: 'epicerie' })
    ops.push({ id: `taxes-${m}`, compteId: 'cheques', dateOperation: `${m}-20`, montantCents: -30_000, descriptionMasquee: 'TAXES', nature: 'depense', categorieId: 'maison', bienId: 'duplex' })
    // Le paiement du prêt du chalet, coupé en capital et intérêts (comme le ferait la ventilation).
    ops.push({ id: `pp-${m}`, compteId: 'cheques', dateOperation: `${m}-02`, montantCents: -100_000, descriptionMasquee: 'PRET HYP', statut: 'ventile' })
    ops.push({ id: `pc-${m}`, compteId: 'cheques', dateOperation: `${m}-02`, montantCents: -60_000, descriptionMasquee: 'PRET HYP (capital)', nature: 'capital', categorieId: 'capital', parentId: `pp-${m}`, regleId: 'ventilation', groupeTransfert: `g-${m}` })
    ops.push({ id: `pi-${m}`, compteId: 'cheques', dateOperation: `${m}-02`, montantCents: -40_000, descriptionMasquee: 'PRET HYP (intérêts)', nature: 'interets', categorieId: 'interets', parentId: `pp-${m}`, regleId: 'ventilation' })
    ops.push({ id: `pl-${m}`, compteId: 'pret-chalet', dateOperation: `${m}-02`, montantCents: 60_000, descriptionMasquee: 'VARIATION DE CAPITAL', nature: 'capital', categorieId: 'capital', groupeTransfert: `g-${m}` })
  }
  ops.push({ id: 'cotis', compteId: 'cheques', dateOperation: '2026-03-01', montantCents: -200_000, descriptionMasquee: 'REER', nature: 'epargne', categorieId: 'epargne' })
  ops.push({ id: 'inconnu', compteId: 'cheques', dateOperation: '2026-07-07', montantCents: 45_000, descriptionMasquee: 'VIREMENT INTERAC' })
  bd.insert(s.operation).values(ops).run()
  bd.insert(s.solde).values([
    { compteId: 'cheques', date: '2025-11-30', soldeCents: 100_000 },
    { compteId: 'marge', date: '2025-11-30', soldeCents: -500_000 },
    { compteId: 'marge', date: '2026-11-30', soldeCents: -500_000 },
    { compteId: 'pret-chalet', date: '2025-11-30', soldeCents: -10_000_000 },
    { compteId: 'pret-chalet', date: '2026-11-30', soldeCents: -9_280_000 },
    { compteId: 'reer', date: '2025-11-30', soldeCents: 1_000_000 },
    { compteId: 'reer', date: '2026-11-30', soldeCents: 1_300_000 },
  ]).run()
  bd.insert(s.evaluation).values([{ bienId: 'chalet', date: '2025-06-01', valeurCents: 30_000_000, source: 'estimation' }]).run()
})

describe('analyses mesurées', () => {
  it('compte les jours ouvrables sans les fins de semaine', () => {
    expect(joursOuvrables('2026-12-04', 3)).toBe('2026-12-09') // vendredi → mercredi
  })

  it('réconcilie le flux terme par terme et la valeur nette', () => {
    const r = reconciliation(bd, '2026-12-05')!
    expect(r.periode).toMatchObject({ veille: '2025-11-30', a: '2026-11-30' })
    const cheques = r.termes.find((x) => x.type === 'cheques')!
    expect(cheques.cents).toBe(r.flux) // un seul compte chèques, la marge ne bouge pas
    expect(r.ecartFlux).toBe(0)
    // Le REER a monté de 3 000 $ dont 2 000 $ versés : 1 000 $ de rendement.
    expect(r.vn.apports).toBe(200_000)
    expect(r.vn.rendement).toBe(100_000)
    // Le capital remboursé baisse la dette autant qu'il sort du compte ; seul le dépôt pas encore classé reste inexpliqué.
    expect(r.vn.ecart).toBe(45_000)
  })

  it('reconnaît les revenus qui reviennent et ne crie pas au retard avant le relevé', () => {
    const a = revenusAttendus(bd, '2026-12-20')
    const paie = a.find((x) => x.nom.startsWith('PAIE'))!
    expect(paie.frequence).toBe('aux deux semaines')
    // La prochaine paie (déc.) est passée le 20 déc., mais le compte n'est couvert que jusqu'au 30 nov. : à confirmer.
    expect(paie.statut).toBe('a_confirmer')
    const loyer = a.find((x) => x.nom === 'DEPOT CHEQUE')!
    expect(loyer).toMatchObject({ frequence: 'mensuel', montant: 90_000, statut: 'a_confirmer' })
    // Un relevé de décembre arrive sans le loyer : il est en retard.
    bd.insert(s.solde).values({ compteId: 'cheques', date: '2026-12-15', soldeCents: 0 }).run()
    expect(revenusAttendus(bd, '2026-12-20').find((x) => x.nom === 'DEPOT CHEQUE')!.statut).toBe('en_retard')
    const r = revenus(bd, '2026-12-05')!
    expect(r.locatif).toBe(12 * (90_000 + 150_000))
    expect(r.aClasser).toEqual({ n: 1, cents: 45_000 })
  })

  it('suit un budget au mois et une enveloppe annuelle, jamais jugée sur les dépenses d’avant sa date de départ', () => {
    enregistrerBudget(bd, { categorieId: 'epicerie', periode: 'mois', montantCents: 100_000 }, 'houssein', '2026-12-05')
    enregistrerBudget(bd, { categorieId: 'maison', periode: 'an', montantCents: 300_000 }, 'houssein', '2026-12-05')
    expect(() => enregistrerBudget(bd, { categorieId: 'paie', periode: 'mois', montantCents: 1 }, 'houssein')).toThrow()
    const b = budgets(bd, '2026-12-05')!
    // Fixée le 5 décembre : rien n'est encore dépensé depuis ; les 12 derniers mois (360 $) ne sont qu'un repère.
    expect(b.lignes.map((l) => [l.categorieId, l.depense])).toEqual([['epicerie', 150_000], ['maison', 0]])
    expect(b.lignes[1]).toMatchObject({ debutPeriode: '2026-12-05', finPeriode: '2026-12-31', enveloppePeriode: Math.round((300_000 * 27) / 365), repere12Mois: 360_000, depasse: false })
    expect(b.lignes[1].projeteAn).toBeUndefined()
    expect(b.fixes).toEqual([expect.objectContaining({ compteId: 'pret-chalet', parMois: 100_000 })])
    expect(b.sansBudget.find((x) => x.categorieId === 'interets')).toBeUndefined()
  })

  it('fait le compte de résultat du chalet et la part louée du duplex', () => {
    attribuerBiens(bd)
    const c = compteDeResultat(bd, 'chalet', '2026-12-05')!
    expect(c.totalRevenus).toBe(12 * 150_000)
    expect(c.totalDepenses).toBe(12 * 40_000) // les intérêts du prêt du chalet
    expect(c.capital).toBe(12 * 60_000)
    expect(c.auComptant).toBe(12 * (150_000 - 100_000))
    const d = compteDeResultat(bd, 'duplex', '2026-12-05')!
    expect(d.totalRevenus).toBe(12 * 90_000)
    // Un tiers des taxes communes.
    expect(d.totalDepenses).toBe(Math.round(12 * 30_000 * 0.3333))
  })

  it('compte les frais du chalet : trouvés dans les relevés, sinon déclarés, jamais deux fois', () => {
    attribuerBiens(bd)
    // Deux paiements de ménage par virement (aucun bien sur l'opération), un internet par carte, rattaché par erreur au chalet.
    bd.insert(s.operation).values([
      { id: 'men1', compteId: 'cheques', dateOperation: '2026-02-03', montantCents: -15_000, descriptionMasquee: 'Virement envoyé Personne ménage chalet AB12', nature: 'transfert' },
      { id: 'men2', compteId: 'cheques', dateOperation: '2026-07-03', montantCents: -14_000, descriptionMasquee: 'Virement envoyé Personne Ménage Chalet CD34', nature: 'depense', categorieId: 'maison' },
      { id: 'net1', compteId: 'cheques', dateOperation: '2026-04-09', montantCents: -7_500, descriptionMasquee: 'NBX*INTERNET EXEMPLE', nature: 'depense', categorieId: 'maison', bienId: 'chalet' },
    ]).run()
    for (const f of [
      { nom: 'Taxes', montantCents: 250_000, periode: 'an' as const, motif: null },
      { nom: 'Électricité', montantCents: 15_000, periode: 'mois' as const, motif: null },
      { nom: 'Ménage', montantCents: 50_000, periode: 'an' as const, motif: 'menage chalet' },
      { nom: 'Internet', montantCents: null, periode: 'an' as const, motif: 'INTERNET EXEMPLE' },
      { nom: 'Déneigement', montantCents: null, periode: 'an' as const, motif: 'DENEIGEMENT' },
    ]) enregistrerFrais(bd, 'chalet', f, 'h')
    const c = compteDeResultat(bd, 'chalet', '2026-12-05')!
    const par = Object.fromEntries(c.frais.map((f) => [f.nom, f]))
    expect(par['Ménage']).toMatchObject({ origine: 'releves', cents: 29_000, n: 2 }) // les relevés l'emportent sur le montant déclaré
    expect(par['Taxes']).toMatchObject({ origine: 'declare', cents: 250_000 })
    expect(par['Électricité']).toMatchObject({ origine: 'declare', cents: 180_000 })
    expect(par['Internet']).toMatchObject({ origine: 'releves', cents: 7_500 })
    expect(par['Déneigement']).toMatchObject({ origine: 'absent', cents: 0 })
    // L'internet n'est compté qu'une fois, sous son frais, pas aussi dans sa catégorie.
    expect(c.totalDepenses).toBe(12 * 40_000 + 29_000 + 250_000 + 180_000 + 7_500)
    expect(c.totalDeclare).toBe(430_000)
    expect(c.depenses.find((x) => x.cle === 'maison')).toBeUndefined()
    // Un même nom modifie le frais au lieu d'en créer un second ; retirer l'enlève.
    enregistrerFrais(bd, 'chalet', { nom: 'taxes', montantCents: 300_000, periode: 'an', motif: null }, 'h')
    expect(compteDeResultat(bd, 'chalet', '2026-12-05')!.frais.filter((f) => f.nom.toLowerCase() === 'taxes')).toHaveLength(1)
    retirerFrais(bd, par['Déneigement'].id, 'h')
    expect(compteDeResultat(bd, 'chalet', '2026-12-05')!.frais).toHaveLength(4)
    expect(() => enregistrerFrais(bd, 'chalet', { nom: 'Bois', montantCents: null, periode: 'an', motif: null }, 'h')).toThrow()
  })

  it('lie un frais à ses factures payées sans nom, compte les semblables, exclut, et survit à une relecture', () => {
    attribuerBiens(bd)
    // Des factures payées en ligne, toutes au même texte : l'électricité du chalet (~190 $), un téléphone (60 $), le déneigement (2 × 450 $).
    const hydro = MOIS.map((m, i) => ({ id: `hy-${m}`, compteId: 'cheques', dateOperation: `${m}-16`, montantCents: -(17_000 + i * 300), descriptionMasquee: 'MOBILE PAIEM/FAC', nature: 'depense' as const, categorieId: 'maison' }))
    const tel = MOIS.map((m) => ({ id: `tel-${m}`, compteId: 'cheques', dateOperation: `${m}-17`, montantCents: -6_000, descriptionMasquee: 'MOBILE PAIEM/FAC', nature: 'depense' as const, categorieId: 'maison' }))
    const neige = [
      { id: 'ne1', compteId: 'cheques', dateOperation: '2025-12-22', montantCents: -45_000, descriptionMasquee: 'MOBILE PAIEM/FAC', nature: 'depense' as const, categorieId: 'maison' },
      { id: 'ne2', compteId: 'cheques', dateOperation: '2026-02-22', montantCents: -45_000, descriptionMasquee: 'MOBILE PAIEM/FAC', nature: 'depense' as const, categorieId: 'maison' },
    ]
    bd.insert(s.operation).values([...hydro, ...tel, ...neige]).run()
    const h = enregistrerFrais(bd, 'chalet', { nom: 'Hydro-Québec', montantCents: 19_000, periode: 'mois', motif: null }, 'h')
    const d = enregistrerFrais(bd, 'chalet', { nom: 'Déneigement', montantCents: 90_000, periode: 'an', motif: null }, 'h')
    const auj = '2026-12-05'
    // Rien de lié : des propositions, les plus proches du montant en premier dans le tri, aucune n'est comptée.
    const props = paiementsProposes(bd, h, auj)
    expect(props.every((p) => p.etat === 'propose')).toBe(true)
    expect(props.map((p) => p.id)).toEqual(expect.arrayContaining(['hy-2025-12', 'tel-2025-12', 'ne1']))
    expect(compteDeResultat(bd, 'chalet', auj)!.frais.find((f) => f.id === h)).toMatchObject({ origine: 'declare', cents: 228_000 })
    // Vous cochez deux factures d'électricité : les dix autres, même compte, même texte, montant proche, suivent seules.
    expect(choisirPaiements(bd, h, props.map((p) => p.id), ['hy-2025-12', 'hy-2026-01'], 'h')).toBe(2)
    choisirPaiements(bd, d, ['ne1', 'ne2'], ['ne1', 'ne2'], 'h')
    const somme = -hydro.reduce((x, o) => x + o.montantCents, 0)
    let c = compteDeResultat(bd, 'chalet', auj)!
    expect(c.frais.find((f) => f.id === h)).toMatchObject({ origine: 'releves', n: 12, lies: 2, semblables: 10, cents: somme })
    expect(c.frais.find((f) => f.id === d)).toMatchObject({ origine: 'releves', n: 2, lies: 2, cents: 90_000 })
    // Le déneigement montre que les factures d'électricité liées le sont déjà ailleurs.
    expect(paiementsProposes(bd, d, auj).find((p) => p.id === 'hy-2025-12')?.ailleurs).toBe('Hydro-Québec')
    // Décocher un semblable l'exclut ; décocher un lien l'exclut aussi (sinon il reviendrait comme semblable).
    choisirPaiements(bd, h, ['hy-2026-05', 'hy-2025-12'], [], 'h')
    c = compteDeResultat(bd, 'chalet', auj)!
    expect(c.frais.find((f) => f.id === h)).toMatchObject({ n: 10, lies: 1, semblables: 9 })
    // Une relecture des relevés recrée les opérations sous d'autres identifiants : les choix tiennent par l'empreinte.
    const toutes = bd.select().from(s.operation).all().filter((o) => o.descriptionMasquee === 'MOBILE PAIEM/FAC')
    bd.delete(s.operation).where(inArray(s.operation.id, toutes.map((o) => o.id))).run()
    bd.insert(s.operation).values(toutes.map((o) => ({ ...o, id: `r-${o.id}` }))).run()
    expect(compteDeResultat(bd, 'chalet', auj)!.frais.find((f) => f.id === h)).toMatchObject({ n: 10, lies: 1, semblables: 9 })
    // Chercher par montant, avec une virgule ou un point.
    expect(paiementsProposes(bd, d, auj, '170,00').map((p) => p.id)).toContain('r-hy-2025-12')
    expect(paiementsProposes(bd, d, auj, '170.00').map((p) => p.id)).toContain('r-hy-2025-12')
    // Retirer le frais retire ses choix.
    retirerFrais(bd, h, 'h')
    expect(bd.select().from(s.fraisPaiement).all().every((x) => x.fraisId === d)).toBe(true)
  })

  it('lit un lien de frais et refuse une ligne illisible', () => {
    expect(lireLotFrais('Taxes|2 500|an|;Électricité|150,50|mois|;Internet|||NBX*INTERNET')).toEqual([
      { nom: 'Taxes', montantCents: 250_000, periode: 'an', motif: null },
      { nom: 'Électricité', montantCents: 15_050, periode: 'mois', motif: null },
      { nom: 'Internet', montantCents: null, periode: 'an', motif: 'NBX*INTERNET' },
    ])
    // Collée (une par ligne, espaces autour des barres) ou en base64url : le même résultat.
    expect(lireLotFrais('Taxes | 2 500 | an |\nÉlectricité | 150,50 | mois |\nInternet | | | NBX*INTERNET')).toEqual(lireLotFrais('Taxes|2 500|an|;Électricité|150,50|mois|;Internet|||NBX*INTERNET'))
    expect(lireLotFrais(lotEnLien('Taxes|2500|an|;Bois|200|an|'))).toEqual([
      { nom: 'Taxes', montantCents: 250_000, periode: 'an', motif: null },
      { nom: 'Bois', montantCents: 20_000, periode: 'an', motif: null },
    ])
    expect(lireLotFrais('Bois|||')).toBeNull()
    expect(lireLotFrais('Taxes|abc|an|')).toBeNull()
    expect(lireLotFrais('')).toBeNull()
  })

  it('retrace la valeur nette et classe les dettes de la plus chère à la moins chère', () => {
    const v = historiqueValeurNette(bd, '2026-12-05')!
    expect(v.points).toHaveLength(13)
    const x = dettes(bd, '2026-12-05')
    expect(x.dettes.map((d) => d.compteId)).toEqual(['pret-chalet', 'marge'])
    expect(x.recommandations[0].titre).toContain('Prêt du chalet')
    expect(x.recommandations[0].economieAn).toBe(Math.round((9_280_000 * 5) / 100))
    expect(x.recommandations[1].titre).toContain('renouvellement')
    expect(x.marges[0].parMois).toBe(0)
  })
  it('propose des budgets : la médiane au mois pour une dépense régulière, rien pour ce qui a déjà un budget', () => {
    let b = budgets(bd, '2026-12-05')!
    const epi = b.propositions.find((x) => x.categorieId === 'epicerie')
    expect(epi).toMatchObject({ periode: 'mois', montant: 80_000 })
    expect(b.propositions.every((x) => x.montant > 0)).toBe(true)
    enregistrerBudget(bd, { categorieId: 'epicerie', periode: 'mois', montantCents: epi!.montant }, 'houssein', '2026-12-05')
    b = budgets(bd, '2026-12-05')!
    expect(b.propositions.find((x) => x.categorieId === 'epicerie')).toBeUndefined()
  })

  it('rend au chalet les frais Airbnb du rapport, des deux côtés, sans changer le résultat au comptant', () => {
    attribuerBiens(bd)
    const avant = compteDeResultat(bd, 'chalet', '2026-12-05')!
    enregistrerRapportAirbnb(bd, [
      { code: 'HMAAA', date: '2026-03-10', netCents: 150_000, fraisCents: 4_650, brutCents: 154_650 },
      { code: 'HMBBB', date: '2026-04-10', netCents: 150_000, fraisCents: 4_650, brutCents: 154_650 },
      { code: 'HMOLD', date: '2024-01-10', netCents: 100_000, fraisCents: 3_100, brutCents: 103_100 },
    ], 'houssein', '2026-12-05')
    const c = compteDeResultat(bd, 'chalet', '2026-12-05')!
    expect(c.totalRevenus - avant.totalRevenus).toBe(9_300)
    expect(c.depenses.find((d) => d.cle === 'airbnb-frais')).toMatchObject({ cents: 9_300, origine: 'rapport', n: 2 })
    expect(c.auComptant).toBe(avant.auComptant)
    // Un second rapport remplace les réservations déjà connues et garde les autres.
    enregistrerRapportAirbnb(bd, [{ code: 'HMAAA', date: '2026-03-10', netCents: 150_000, fraisCents: 5_000, brutCents: 155_000 }], 'houssein', '2026-12-06')
    expect(compteDeResultat(bd, 'chalet', '2026-12-05')!.depenses.find((d) => d.cle === 'airbnb-frais')!.cents).toBe(9_650)
  })

  it('estime l’impôt du chalet seulement quand l’usage locatif et le taux sont entrés', () => {
    attribuerBiens(bd)
    const c = compteDeResultat(bd, 'chalet', '2026-12-05')!
    expect(impotBien(bd, 'chalet', c)).toMatchObject({ usagePct: null, impot: null })
    expect(() => enregistrerImpotBien(bd, { bienId: 'chalet', usagePct: 120, tauxMarginal: null }, 'houssein')).toThrow()
    enregistrerImpotBien(bd, { bienId: 'chalet', usagePct: 50, tauxMarginal: 40 }, 'houssein')
    const i = impotBien(bd, 'chalet', c)
    expect(i.deductibles).toBe(Math.round(c.totalDepenses / 2))
    expect(i.net).toBe(c.totalRevenus - i.deductibles!)
    expect(i.impot).toBe(Math.round((i.net! * 40) / 100))
  })

  it('liste les étapes à faire une fois, chacune cochée par la donnée elle-même', () => {
    const avant = etapesAFaire(bd)
    expect(avant.find((e) => e.cle === 'usage')!.fait).toBe(false)
    expect(avant.find((e) => e.cle === 'budgets')!.fait).toBe(false)
    expect(avant.find((e) => e.cle === 'valeurs')!.etat).toContain('Duplex')
    enregistrerImpotBien(bd, { bienId: 'chalet', usagePct: 60, tauxMarginal: 45.7 }, 'houssein')
    enregistrerBudget(bd, { categorieId: 'epicerie', periode: 'mois', montantCents: 80_000 }, 'houssein', '2026-12-05')
    const apres = etapesAFaire(bd)
    expect(apres.find((e) => e.cle === 'usage')).toMatchObject({ fait: true, etat: '60 % de l’année en location.' })
    expect(apres.find((e) => e.cle === 'taux')).toMatchObject({ fait: true, etat: '45,7 %.' })
    expect(apres.find((e) => e.cle === 'budgets')!.fait).toBe(true)
    expect(apres.find((e) => e.cle === 'airbnb')!.fait).toBe(false)
  })
  it('propose en premier une facture payée en double ou en triple, même sous un autre texte', () => {
    attribuerBiens(bd)
    const op = (id: string, d: string, c: number, t = 'MOBILE PAIEM/FAC') => ({ id, compteId: 'cheques', dateOperation: d, montantCents: -c, descriptionMasquee: t, nature: 'depense' as const, categorieId: 'maison' })
    bd.insert(s.operation).values([
      op('m1', '2026-01-15', 15_000), op('m2', '2026-02-12', 15_000), op('m3', '2026-04-13', 30_120), op('m4', '2026-06-01', 15_090),
      op('m5', '2026-11-05', 30_300, 'PMT FACT'), op('autre', '2026-04-13', 33_000),
    ]).run()
    const h = enregistrerFrais(bd, 'chalet', { nom: 'Électricité', montantCents: 15_500, periode: 'mois', motif: null }, 'h')
    choisirPaiements(bd, h, ['m1', 'm2'], ['m1', 'm2'], 'h')
    const props = paiementsProposes(bd, h, '2026-12-05').filter((p) => p.etat === 'propose')
    expect(props.find((p) => p.id === 'm3')).toMatchObject({ fois: 2 })
    expect(props.find((p) => p.id === 'm5')).toMatchObject({ fois: 2 })
    expect(props.find((p) => p.id === 'autre')?.fois).toBeUndefined()
  })
})
