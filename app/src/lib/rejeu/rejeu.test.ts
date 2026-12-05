import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { releveExemple } from '../../../scripts/releve-exemple'
import { periodeParDefaut } from '../../../scripts/rejeu'
import { ouvrirBase } from '../db'
import { semerBase } from '../db/base'
import type { Appeler, LectureClaude } from '../ingestion/lecteurs/claude'
import { avecCache } from './cache'
import { categorieClasseur, lireClasseurs, lignesDeFeuille } from './classeur'
import { rapportHtml } from './rapport'
import { rejouer } from './rejeu'

// Tout est fictif : relevés fabriqués, numéros et montants inventés.
let dossier: string
const avant = process.env.DATA_DIR

beforeEach(() => {
  dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'boussole-rejeu-'))
})
afterEach(() => {
  process.env.DATA_DIR = avant
  fs.rmSync(dossier, { recursive: true, force: true })
})

const sansNumero = (libelle: string, fin: string, clotureCents: number): LectureClaude => ({
  ...placement,
  dateDocument: fin,
  comptes: [{ numero: '', type: 'reer', libelle, debut: null, fin, ouvertureCents: clotureCents - 1_000, clotureCents, operations: [] }],
})
const lectures: Record<string, () => LectureClaude> = {
  'actions-ete.pdf': () => sansNumero('Régime d’actions exemple', '2026-08-31', 100_000),
  'actions-automne.pdf': () => sansNumero('Régime d’actions exemple', '2026-11-30', 110_000),
  'courtage.pdf': () => sansNumero('Courtage exemple', '2026-11-30', 70_000),
  // Le même relevé reçu deux fois, que Claude nomme un peu autrement : même solde le même jour, même compte.
  'actions-copie.pdf': () => sansNumero('Régime d’actions', '2026-11-30', 110_000),
}
const lectureDe = (r: Parameters<Appeler>[0]) => {
  const nom = Object.keys(lectures).find((n) => JSON.stringify(r.contenu).includes(`Fichier : ${n}`))
  return nom ? lectures[nom]() : placement
}

const placement: LectureClaude = {
  lisible: true,
  genre: 'placement',
  institution: 'BN',
  dateDocument: '2026-11-30',
  resume: 'Relevé trimestriel d’un REER fictif.',
  comptes: [{ numero: '1234', type: 'reer', libelle: 'REER exemple', debut: null, fin: '2026-11-30', ouvertureCents: null, clotureCents: 5_000_000, operations: [] }],
  faits: [],
}

async function preparer() {
  const releves = path.join(dossier, 'Statements')
  const bn = path.join(releves, 'BN cheques')
  fs.mkdirSync(bn, { recursive: true })
  // Novembre puis décembre : la clôture de l'un est l'ouverture de l'autre.
  fs.writeFileSync(path.join(bn, '2026-11-25.pdf'), await releveExemple())
  fs.writeFileSync(
    path.join(bn, '2026-12-25.pdf'),
    await releveExemple({ date: '2026-12-25', precedent: '25 NOV', ouverture: 344_500, lignes: [['02 DEC', 'VERS. PRET HYP.', 150_000, null], ['05 DEC', 'DEPOT SALAIRE EMPLOYEUR EXEMPLE', null, 250_000], ['08 DEC', 'DEPOT CHEQUE', null, 64_000], ['22 DEC', 'DEPOT CHEQUE', null, 64_000]] }),
  )
  // Février sans janvier, et un solde d'ouverture qui ne suit pas : un relevé manque.
  fs.writeFileSync(path.join(bn, '2027-02-25.pdf'), await releveExemple({ date: '2027-02-25', precedent: '25 JANV', ouverture: 10_000, lignes: [['02 FEV', 'RETRAIT', 5_000, null]] }))
  fs.copyFileSync(path.join(bn, '2026-11-25.pdf'), path.join(bn, 'copie.pdf'))
  fs.mkdirSync(path.join(releves, 'REER'))
  fs.writeFileSync(path.join(releves, 'REER', 'reer.pdf'), new TextEncoder().encode('%PDF-1.4 placement fictif'))
  // Deux comptes sans numéro visible, du même type et de la même banque : ils ne se confondent pas.
  for (const n of ['actions-ete', 'actions-automne', 'actions-copie', 'courtage']) fs.writeFileSync(path.join(releves, 'REER', `${n}.pdf`), new TextEncoder().encode(`%PDF-1.4 ${n} fictif`))
  fs.writeFileSync(path.join(releves, 'desktop.ini'), 'ignoré')
  const classeurs = path.join(dossier, 'Analyse')
  fs.mkdirSync(classeurs)
  fs.writeFileSync(
    path.join(classeurs, 'transactions.csv'),
    [
      'Date,Mois de relevé,Compte,Description,Type,Catégorie,Montant ($)',
      '2026-11-05,2026-11,BN chèques,DEPOT SALAIRE,Revenu,Salaire,2500.00',
      '2026-11-02,2026-11,BN chèques,VERS. PRET HYP.,Dépense,Hypothèque du chalet,-1500',
      '2026-11-12,2026-11,BN chèques,PAIEMENT CARTE,Virement interne,Interne,-1200.00',
      '2026-11-30,2026-11,BN chèques,ACHAT FANTOME,Dépense,Divers,-42.00',
      '2026-12-08,2026-12,BN chèques,DEPOT CHEQUE,Revenu,Loyer du logement,640.00',
      '2026-12-22,2026-12,BN chèques,DEPOT CHEQUE,Revenu,Loyer du logement,640.00',
    ].join('\n'),
  )
  return { releves, classeurs }
}

/** Un rejeu complet dans une base neuve, comme la commande. */
async function unRejeu(releves: string, classeurs: string, appeler: Appeler) {
  const donnees = path.join(dossier, 'donnees')
  fs.rmSync(donnees, { recursive: true, force: true })
  process.env.DATA_DIR = donnees
  const { bd, sqlite } = ouvrirBase(':memory:')
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../../drizzle') })
  semerBase(bd)
  const r = await rejouer(bd, { releves, classeur: await lireClasseurs(classeurs), appeler, du: '2026-11-01', au: '2027-02-28' })
  sqlite.close()
  return r
}

describe('le rejeu', () => {
  it('relit tout dans une base neuve, crée les comptes, contrôle les chaînes de soldes et compare au classeur', async () => {
    const { releves, classeurs } = await preparer()
    let appels = 0
    const faux: Appeler = async (r) => {
      appels++
      return { lecture: lectureDe(r), arret: 'end_turn', modeleServi: r.modele, entree: 10_000, sortie: 500 }
    }
    const cache = avecCache(faux, path.join(dossier, 'cache'))
    const r = await unRejeu(releves, classeurs, cache.appeler)

    expect(r.fichiers).toBe(9) // desktop.ini ignoré
    const verdicts = Object.fromEntries(r.documents.map((d) => [d.fichier, d.verdict]))
    expect(verdicts).toEqual({
      'BN cheques/2026-11-25.pdf': 'balance',
      'BN cheques/2026-12-25.pdf': 'balance',
      'BN cheques/2027-02-25.pdf': 'balance',
      'BN cheques/copie.pdf': 'doublon',
      'REER/actions-automne.pdf': 'non_controle',
      'REER/actions-copie.pdf': 'non_controle',
      'REER/actions-ete.pdf': 'non_controle',
      'REER/courtage.pdf': 'non_controle',
      'REER/reer.pdf': 'non_controle',
    })

    const cheques = r.comptes.find((c) => c.type === 'cheques')!
    expect(cheques).toMatchObject({ nom: 'Banque Nationale CHEQUES/ FORFAIT EXEMPLE ··4567', soldeDebut: 120_000, soldeFin: 5_000 })
    expect(cheques.maillons.map((m) => [m.du, m.au])).toEqual([
      ['2026-10-26', '2026-11-25'],
      ['2026-11-26', '2026-12-25'],
      ['2027-01-26', '2027-02-25'],
    ])
    expect(cheques.ruptures).toEqual([expect.objectContaining({ type: 'trou', detail: expect.stringContaining('du 2026-12-26 au 2027-01-25') })])
    // Le trou de janvier se voit aussi dans la réconciliation : la variation des soldes n'est pas la somme des opérations.
    expect(cheques.ecart).toBe(5_000 - 120_000 - (224_500 + 228_000 - 5_000))
    expect(r.comptes.find((c) => c.nom.endsWith('··1234'))).toMatchObject({ soldeFin: 5_000_000 })
    // Des soldes sans opérations : pas de relevé manquant à signaler entre l'été et l'automne.
    expect(r.comptes.find((c) => c.nom.includes('Régime d’actions'))).toMatchObject({ soldeFin: 110_000, ruptures: [], maillons: [expect.anything(), expect.anything(), expect.objectContaining({ fichier: 'actions-copie.pdf' })] })
    expect(r.comptes.find((c) => c.nom.includes('Courtage exemple'))).toMatchObject({ soldeFin: 70_000 })
    expect(r.comptes.filter((c) => c.nom.includes('Régime d’actions'))).toHaveLength(1)

    const nov = r.mois.find((m) => m.mois === '2026-11')!
    expect(nov.revenus).toBe(500_000)

    const cmp = r.comparaison!
    expect(cmp).toMatchObject({ lignes: 6, appariees: 5 })
    // Les deux dépôts et le paiement de carte, que Boussole ne savait pas classer, prennent la catégorie du classeur ;
    // le paiement d'hypothèque, non (capital et intérêts ne sont pas une catégorie de dépense).
    expect(r.reprises).toEqual({ operations: 3, marchands: 1 })
    expect(r.mois.find((m) => m.mois === '2026-12')!.revenus).toBe(250_000 + 128_000)
    expect(cmp.classeurSeul.map((l) => l.description)).toEqual(['ACHAT FANTOME'])
    // Le paiement de carte était « classé autrement » ; il a pris la catégorie du classeur, il ne reste aucun désaccord.
    expect(cmp.natures).toEqual([])
    expect(r.numerosVisibles).toEqual([])

    const html = rapportHtml(r, { genereLe: 'maintenant', claude: cache.compteurs, empreintePrecedente: null, classeurs })
    expect(html).toContain('Critère bloquant tenu')
    expect(html).toContain('relevé manquant ?')

    // Rejouer donne exactement le même résultat, sans redemander à Claude.
    const r2 = await unRejeu(releves, classeurs, cache.appeler)
    expect(r2.empreinte).toBe(r.empreinte)
    expect(appels).toBe(5)
    expect(cache.compteurs).toMatchObject({ appels: 5, depuisCache: 5 })
  })

  it('signale un relevé qui ne balance pas comme bloquant', async () => {
    const releves = path.join(dossier, 'Statements')
    fs.mkdirSync(releves)
    fs.writeFileSync(path.join(releves, 'faux.pdf'), await releveExemple({ totalAffiche: 344_600 }))
    const r = await unRejeu(releves, path.join(dossier, 'rien'), async () => {
      throw new Error('pas appelé')
    })
    expect(r.documents).toEqual([expect.objectContaining({ verdict: 'ecart' })])
    expect(rapportHtml(r, { genereLe: '', claude: null, empreintePrecedente: null, classeurs: null })).toContain('Critère bloquant pas encore tenu')
  })
})

describe('les classeurs et la période', () => {
  it('traduit le type et la catégorie du classeur en catégorie de Boussole', () => {
    expect(categorieClasseur('Revenu', 'Salaire')).toBe('paie')
    expect(categorieClasseur('Revenu', 'Location chalet (Airbnb)')).toBe('location-chalet')
    expect(categorieClasseur('Dépense', 'Épicerie')).toBe('epicerie')
    expect(categorieClasseur('Dépense', 'Hypothèque du chalet')).toBeNull()
    expect(categorieClasseur('Dépense', 'Divers')).toBeNull()
    expect(categorieClasseur('Virement interne', 'Interne')).toBe('virement')
  })
  it('trouve la liste de transactions dans une feuille, quelle que soit sa ligne d’en-tête', () => {
    const l = lignesDeFeuille('x', [['Titre'], ['Date', 'Compte', 'Description', 'Type', 'Catégorie', 'Montant ($)'], ['2026-11-02', 'BN', 'A', 'Dépense', 'Divers', '-12.5'], ['total', '', '', '', '', '99']])
    expect(l).toEqual([expect.objectContaining({ date: '2026-11-02', montantCents: -1_250, type: 'Dépense' })])
  })

  it('prend par défaut les 12 derniers mois complets', () => {
    expect(periodeParDefaut(new Date('2026-12-05T12:00:00Z'))).toEqual({ du: '2025-12-01', au: '2026-11-30' })
    expect(periodeParDefaut(new Date('2027-01-10T12:00:00Z'))).toEqual({ du: '2026-01-01', au: '2026-12-31' })
  })
})
