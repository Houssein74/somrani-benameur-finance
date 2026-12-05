import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import Anthropic from '@anthropic-ai/sdk'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { eq, isNull } from 'drizzle-orm'
import { ouvrirBase, type BD } from '../../db'
import { semerBase } from '../../db/base'
import * as s from '../../db/schema'
import { enregistrerCle, lireCle, cleValide } from '../../ia/cle'
import { choisirPlafond, cout, depenseDuMois } from '../../ia/reglages'
import { publier, recevoir, traiterDocument } from '../pipeline'
import { bloc, suffixe, versReleve, type Appeler, type LectureClaude, type Requete } from './claude'

let bd: BD
let dossier: string
const avant = process.env.DATA_DIR

beforeEach(() => {
  dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'boussole-claude-'))
  process.env.DATA_DIR = dossier
  bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../../../drizzle') })
  semerBase(bd)
})
afterEach(() => {
  process.env.DATA_DIR = avant
  fs.rmSync(dossier, { recursive: true, force: true })
})

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const PDF = new TextEncoder().encode('%PDF-1.4 document fictif')
const base: LectureClaude = { lisible: true, genre: 'reference', institution: null, dateDocument: '2026-10-31', resume: 'Relevé annuel du régime de retraite.', comptes: [], faits: [] }

/** Un faux Claude : rend la lecture donnée et retient ce qu'on lui a envoyé. */
function faux(lecture: LectureClaude | null, autre: Partial<Awaited<ReturnType<Appeler>>> = {}) {
  const recues: Requete[] = []
  const appeler: Appeler = async (r) => {
    recues.push(r)
    return { lecture, arret: 'end_turn', modeleServi: r.modele, entree: 20_000, sortie: 1_500, ...autre }
  }
  return { appeler, recues }
}
async function deposer(octets: Uint8Array, nom: string, appeler?: Appeler) {
  const { id } = recevoir(bd, { octets, nom, deposePar: 'houssein' })
  return traiterDocument(bd, id, { appeler })
}
const cas = () => bd.select().from(s.aVerifier).where(isNull(s.aVerifier.resoluLe)).all()

describe('sans clé', () => {
  it('garde les PDF et captures non reconnus, avec la marche à suivre', async () => {
    expect(lireCle()).toBeNull()
    const d = await deposer(PNG, 'capture.png')
    expect(d).toMatchObject({ statut: 'non_lu', genre: 'image' })
    expect(d.raison).toContain('Réglages › Claude')
  })

  it('garde la clé dans /data/secrets, lisible par l’app seule', () => {
    expect(cleValide('sk-ant-api03-abcdefghijklmnopqrstuvwxyz')).toBe(true)
    expect(cleValide('bonjour')).toBe(false)
    enregistrerCle(' sk-ant-api03-abcdefghijklmnopqrstuvwxyz ')
    expect(lireCle()).toBe('sk-ant-api03-abcdefghijklmnopqrstuvwxyz')
    expect(fs.statSync(path.join(dossier, 'secrets', 'claude.json')).mode & 0o777).toBe(0o600)
  })
})

describe('lecture par Claude', () => {
  it('envoie le PDF tel quel, note le coût, et garde un document de référence avec ses faits masqués', async () => {
    const f = faux({ ...base, faits: [{ libelle: 'Rente estimée à 65 ans', valeur: '12 345 $ par an' }, { libelle: 'Date de retraite', valeur: '2039-08-01' }, { libelle: 'NAS', valeur: '123 456 789' }] })
    const d = await deposer(PDF, 'retraite.pdf', f.appeler)
    expect(f.recues[0].contenu[0]).toMatchObject({ type: 'document', source: { media_type: 'application/pdf' } })
    expect(d).toMatchObject({ statut: 'reference', lecteur: 'claude', typeDocument: 'reference', confiance: 0.9 })
    const lu = d.lu as { resume: string; faits: { valeur: string }[] }
    expect(lu.faits.map((x) => x.valeur)).toEqual(['12 345 $ par an', '2039-08-01', '··6789'])
    const [a] = bd.select().from(s.appelIa).all()
    expect(a).toMatchObject({ documentId: d.id, modele: 'claude-sonnet-5-5', entree: 20_000, sortie: 1_500, resultat: 'ok', coutMicro: cout('claude-sonnet-5-5', 20_000, 1_500) })
    expect(a.coutMicro).toBe(55_000) // 20 000 × 2 $ + 1 500 × 10 $ par million
  })

  it('un relevé de placement : compte inconnu d’abord, puis sa valeur entre comme solde', async () => {
    const f = faux({ ...base, genre: 'placement', institution: 'BN', resume: 'Relevé trimestriel du REER.', comptes: [{ numero: '1234', type: 'reer', libelle: 'REER autogéré', debut: null, fin: '2026-09-30', ouvertureCents: null, clotureCents: 12_345_600, operations: [] }] })
    const d = await deposer(PDF, 'reer.pdf', f.appeler)
    expect(d).toMatchObject({ statut: 'a_verifier', raison: 'Compte inconnu' })
    expect(cas()[0].donnees).toMatchObject({ derniers4: '1234', type: 'reer' })
    bd.insert(s.compte).values({ id: 'reer', institution: 'Banque Nationale', nom: 'REER', type: 'reer', derniers4: '1234' }).run()
    expect(publier(bd, d.id, 'houssein')).toMatchObject({ publie: true, nouvelles: 0 })
    expect(bd.select().from(s.solde).where(eq(s.solde.compteId, 'reer')).all().map((x) => [x.date, x.soldeCents])).toEqual([['2026-09-30', 12_345_600]])
  })

  it('une capture d’écran : ses opérations passent le même contrôle et les mêmes doublons', async () => {
    bd.insert(s.compte).values({ id: 'cheques', institution: 'RBC', nom: 'Chèques', type: 'cheques', derniers4: '5678' }).run()
    const f = faux({ ...base, genre: 'capture', institution: 'RBC', resume: 'Capture des dernières opérations.', comptes: [{ numero: '5678', type: 'cheques', libelle: 'Compte chèques', debut: null, fin: '2026-12-03', ouvertureCents: null, clotureCents: null, operations: [{ date: '2026-12-02', description: 'EPICERIE EXEMPLE', montantCents: -4_210 }, { date: '2026-12-03', description: 'VIREMENT INTERAC', montantCents: 10_000 }] }] })
    const d = await deposer(PNG, 'capture.png', f.appeler)
    expect(f.recues[0].contenu[0]).toMatchObject({ type: 'image', source: { media_type: 'image/png' } })
    expect(d.statut).toBe('publie')
    const ops = bd.select().from(s.operation).all()
    expect(ops.map((o) => [o.montantCents, o.prioriteSource])).toEqual([[-4_210, 1], [10_000, 1]])
  })

  it('un relevé lu par Claude qui ne balance pas va dans « À vérifier »', async () => {
    bd.insert(s.compte).values({ id: 'pret', institution: 'Financeit', nom: 'Prêt toiture', type: 'pret', derniers4: '9999' }).run()
    const f = faux({ ...base, genre: 'releve_pret', institution: 'Financeit', resume: 'Relevé de prêt.', comptes: [{ numero: '9999', type: 'pret', libelle: 'Prêt', debut: '2026-11-01', fin: '2026-11-30', ouvertureCents: -1_000_000, clotureCents: -950_000, operations: [{ date: '2026-11-15', description: 'PAIEMENT', montantCents: 40_000 }] }] })
    const d = await deposer(PDF, 'pret.pdf', f.appeler)
    expect(d).toMatchObject({ statut: 'a_verifier', raison: 'Un solde ne balance pas' })
    expect(cas()).toEqual([expect.objectContaining({ type: 'solde' })])
  })

  it('un refus, une réponse incomplète ou une clé refusée ne publient rien', async () => {
    const refus = await deposer(PDF, 'a.pdf', faux(null, { arret: 'refusal' }).appeler)
    expect(refus).toMatchObject({ statut: 'a_verifier' })
    expect(refus.raison).toContain('refusé')
    const incomplet = await deposer(new TextEncoder().encode('%PDF-1.4 b'), 'b.pdf', faux(null, { arret: 'max_tokens' }).appeler)
    expect(incomplet.raison).toContain('trop long')
    const cleRefusee: Appeler = async () => {
      throw new Anthropic.AuthenticationError(401, undefined, 'invalid x-api-key', new Headers())
    }
    const c = await deposer(new TextEncoder().encode('%PDF-1.4 c'), 'c.pdf', cleRefusee)
    expect(c).toMatchObject({ statut: 'non_lu' })
    expect(c.raison).toContain('refusé la clé')
    expect(bd.select().from(s.appelIa).all().map((a) => a.resultat)).toEqual(['refus', 'erreur', 'erreur'])
  })

  it('une panne réseau remonte : la file réessaiera', async () => {
    const panne: Appeler = async () => {
      throw new Anthropic.APIConnectionError({ message: 'Connection error.' })
    }
    await expect(deposer(PDF, 'a.pdf', panne)).rejects.toThrow('Connection error')
  })

  it('le plafond du mois atteint, les documents attendent sans appel', async () => {
    choisirPlafond(bd, 0.05)
    const f = faux(base)
    await deposer(PDF, 'a.pdf', f.appeler)
    expect(depenseDuMois(bd)).toBeCloseTo(0.055)
    const d = await deposer(new TextEncoder().encode('%PDF-1.4 b'), 'b.pdf', f.appeler)
    expect(d).toMatchObject({ statut: 'non_lu' })
    expect(d.raison).toContain('plafond')
    expect(f.recues).toHaveLength(1)
  })
})

describe('de la réponse au relevé lu', () => {
  it('écarte une opération sans date lisible et ne prétend plus que le relevé balance', () => {
    const r = versReleve({ ...base, genre: 'releve_compte', comptes: [{ numero: 'compte 001234', type: 'cheques', libelle: 'Chèques', debut: '2026-11-01', fin: '2026-11-30', ouvertureCents: 100, clotureCents: 50, operations: [{ date: '2026-11-03', description: 'A', montantCents: -25 }, { date: '3 nov', description: 'B', montantCents: -25 }] }] })
    expect(r.comptes[0]).toMatchObject({ derniers4: '1234', soldeOuvertureCents: null, operations: [{ dateOperation: '2026-11-03' }] })
    expect(r.avertissements).toHaveLength(1)
  })

  it('date le solde d’une capture sans date du jour où elle a été reçue', () => {
    const compte = { numero: 'PRET-0001', type: 'pret' as const, libelle: 'Prêt auto', debut: null, fin: 'inconnue', ouvertureCents: null, clotureCents: -2_000_000, operations: [] }
    expect(versReleve({ ...base, genre: 'capture', dateDocument: null, comptes: [compte] }, '2026-12-05').comptes[0]).toMatchObject({ derniers4: '0001', periode: { fin: '2026-12-05' }, soldeClotureCents: -2_000_000 })
    const releve = { ...base, genre: 'releve_compte' as const, dateDocument: null, comptes: [{ ...compte, operations: [{ date: '2026-11-03', description: 'A', montantCents: -25 }] }] }
    expect(() => versReleve(releve, '2026-12-05')).toThrow('Date de fin')
  })

  it('date une capture sans date ni compte du jour où elle a été reçue', () => {
    const l = { ...base, genre: 'capture' as const, dateDocument: null, comptes: [] }
    expect(versReleve(l, '2026-12-05').dateReleve).toBe('2026-12-05')
    expect(() => versReleve(l)).toThrow('Date du document')
  })

  it('refuse un document illisible', () => {
    expect(() => versReleve({ ...base, lisible: false })).toThrow('lisible')
  })

  it('garde les 4 derniers caractères d’un numéro, lettres comprises', () => {
    expect([suffixe('12-345-67'), suffixe('123ABC-E'), suffixe('··9999'), suffixe('E'), suffixe('')]).toEqual(['4567', 'ABCE', '9999', '', ''])
  })

  it('n’envoie que des PDF, des images connues et le texte des CSV', () => {
    expect(bloc({ octets: PNG, genre: 'image', mime: 'image/png', nom: 'a.png' })).toMatchObject({ type: 'image' })
    expect(bloc({ octets: new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70]), genre: 'image', mime: 'image/heic', nom: 'a.heic' })).toContain('HEIC')
    expect(bloc({ octets: new Uint8Array(31 * 1024 * 1024), genre: 'pdf', mime: null, nom: 'gros.pdf' })).toContain('trop gros')
    expect(bloc({ octets: new TextEncoder().encode('Date,Montant\n2026-11-05,123.45'), genre: 'csv', mime: 'text/csv', nom: 'pret.csv' })).toMatchObject({ type: 'text', text: expect.stringContaining('2026-11-05,123.45') })
  })
})
