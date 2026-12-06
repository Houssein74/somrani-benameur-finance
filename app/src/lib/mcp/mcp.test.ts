import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { ouvrirBase, type BD } from '../db'
import { semerBase } from '../db/base'
import * as s from '../db/schema'
import { creerJeton, etatJeton, jetonValide, revoquerJeton } from './jeton'
import { traiter } from './serveur'
import { OUTILS } from './outils'

// Données fictives : deux comptes, quelques opérations.
let bd: BD
let dossier: string
const JOUR = '2026-12-05'
const ctx = () => ({ bd, membre: 'houssein', version: 'test', aujourdhui: JOUR })
const appel = (name: string, args: Record<string, unknown> = {}) => traiter({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name, arguments: args } }, ctx()) as {
  result: { content: { text: string }[]; isError: boolean }
}
const donnees = (r: ReturnType<typeof appel>) => JSON.parse(r.result.content[0].text)

beforeEach(() => {
  dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-'))
  bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../../drizzle') })
  semerBase(bd)
  bd.insert(s.compte)
    .values([
      { id: 'cheques', institution: 'Banque Exemple', nom: 'Chèques', type: 'cheques' },
      { id: 'carte', institution: 'Banque Exemple', nom: 'Carte', type: 'carte' },
    ])
    .run()
  bd.insert(s.operation)
    .values([
      { id: 'p1', compteId: 'cheques', dateOperation: '2026-10-15', montantCents: 300_000, descriptionMasquee: 'PAIE EXEMPLE', nature: 'revenu', categorieId: 'paie' },
      { id: 'p2', compteId: 'cheques', dateOperation: '2026-11-15', montantCents: 300_000, descriptionMasquee: 'PAIE EXEMPLE', nature: 'revenu', categorieId: 'paie' },
      { id: 'e1', compteId: 'carte', dateOperation: '2026-10-20', montantCents: -50_000, descriptionMasquee: 'EPICERIE EXEMPLE', nature: 'depense', categorieId: 'epicerie' },
      { id: 'e2', compteId: 'carte', dateOperation: '2026-11-20', montantCents: -70_000, descriptionMasquee: 'EPICERIE EXEMPLE', nature: 'depense', categorieId: 'epicerie' },
      { id: 't1', compteId: 'cheques', dateOperation: '2026-11-21', montantCents: -70_000, descriptionMasquee: 'PAIEMENT CARTE', nature: 'transfert' },
      { id: 't2', compteId: 'carte', dateOperation: '2026-11-21', montantCents: 70_000, descriptionMasquee: 'PAIEMENT RECU', nature: 'transfert' },
    ])
    .run()
})
afterEach(() => fs.rmSync(dossier, { recursive: true, force: true }))

describe('jeton MCP', () => {
  it('n’accepte que le jeton en vigueur, et plus rien après révocation', () => {
    expect(jetonValide('Bearer x', dossier)).toBe(false)
    const a = creerJeton('houssein', dossier)
    expect(a).toMatch(/^bsl_/)
    expect(jetonValide(`Bearer ${a}`, dossier)).toBe(true)
    expect(jetonValide(`Bearer ${a}x`, dossier)).toBe(false)
    expect(jetonValide(a, dossier)).toBe(false)
    expect(etatJeton(dossier)?.par).toBe('houssein')
    const b = creerJeton('houssein', dossier)
    expect(jetonValide(`Bearer ${a}`, dossier)).toBe(false)
    expect(jetonValide(`bearer ${b}`, dossier)).toBe(true)
    revoquerJeton(dossier)
    expect(etatJeton(dossier)).toBeNull()
    expect(jetonValide(`Bearer ${b}`, dossier)).toBe(false)
  })

  it('garde le format de l’étape 0 (empreinte SHA-256 dans secrets.json) et les autres clés du fichier', () => {
    fs.writeFileSync(path.join(dossier, 'secrets.json'), JSON.stringify({ autre: 1 }))
    const j = creerJeton('houssein', dossier)
    const f = JSON.parse(fs.readFileSync(path.join(dossier, 'secrets.json'), 'utf8'))
    expect(f.autre).toBe(1)
    expect(f.mcp_jeton_sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(JSON.stringify(f)).not.toContain(j)
  })
})

describe('protocole MCP', () => {
  it('initialise, liste des outils en lecture seule, répond 202 aux notifications', () => {
    const i = traiter({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, ctx()) as { result: { protocolVersion: string; serverInfo: { name: string } } }
    expect(i.result.protocolVersion).toBe('2025-06-18')
    expect(i.result.serverInfo.name).toBe('boussole')
    const l = traiter({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, ctx()) as { result: { tools: { name: string; annotations: { readOnlyHint: boolean } }[] } }
    const noms = l.result.tools.map((t) => t.name)
    for (const n of ['definitions', 'chercher_operations', 'totaux', 'budgets', 'abonnements', 'factures', 'revenus_attendus', 'valeur_nette', 'dettes', 'placements', 'reconciliation', 'aujourd_hui'])
      expect(noms).toContain(n)
    expect(l.result.tools.every((t) => t.annotations.readOnlyHint)).toBe(true)
    expect(traiter({ jsonrpc: '2.0', method: 'notifications/initialized' }, ctx())).toBeNull()
    const lot = traiter([{ jsonrpc: '2.0', id: 3, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/initialized' }], ctx())
    expect(Array.isArray(lot) && lot.length).toBe(1)
  })

  it('totaux suit les règles comptables : le paiement de carte n’est ni revenu ni dépense', () => {
    const r = donnees(appel('totaux', { du: '2026-10-01', au: '2026-11-30', grouper: 'mois' }))
    expect(r.total).toEqual({ revenusCents: 600_000, depensesCents: 120_000, resultatCents: 480_000 })
    expect(r.lignes.map((l: { groupe: string }) => l.groupe)).toEqual(['2026-10', '2026-11'])
    const f = donnees(appel('totaux', { du: '2026-10-01', au: '2026-11-30', convention: 'flux' }))
    expect(f.total.fluxCents).toBe(480_000)
  })

  it('chercher_operations filtre, limite et journalise l’appel', () => {
    const r = donnees(appel('chercher_operations', { du: '2026-10-01', au: '2026-11-30', categorie: 'épicerie', limite: 1 }))
    expect(r.trouvees).toBe(2)
    expect(r.rendues).toBe(1)
    expect(r.operations[0].date).toBe('2026-11-20')
    const j = bd.select().from(s.appelMcp).all()
    expect(j).toHaveLength(1)
    expect(j[0]).toMatchObject({ qui: 'houssein', outil: 'chercher_operations', lignes: 1, resultat: 'ok' })
  })

  it('une mauvaise demande rend une erreur lisible, un outil inconnu est refusé', () => {
    const r = appel('totaux', { du: '05/12/2026' })
    expect(r.result.isError).toBe(true)
    expect(r.result.content[0].text).toContain('AAAA-MM-JJ')
    const x = traiter({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'recategoriser' } }, ctx()) as { error: { code: number } }
    expect(x.error.code).toBe(-32602)
    expect(bd.select().from(s.appelMcp).all().map((a) => a.resultat)).toEqual(['erreur', 'refus'])
  })

  it('chaque outil répond sur une base presque vide sans lever d’erreur, et n’écrit rien d’autre que son journal', () => {
    const avant = bd.select().from(s.journal).all().length
    for (const o of OUTILS) expect(appel(o.name).result.isError, o.name).toBe(false)
    expect(bd.select().from(s.journal).all().length).toBe(avant)
    expect(bd.select().from(s.detection).all()).toHaveLength(0)
  })

  it('simuler répond avec sa fourchette, le prochain terme et, sur demande, les conseils', () => {
    const r = donnees(appel('simuler', { scenario: 'mesures', conseils: true, leviers: { hPsvAge: 70, varEcart: 1 } }))
    expect(r.leviersChanges).toEqual({ hPsvAge: 70, varEcart: 1 })
    expect(r.fourchetteBudget.bas).toBeLessThanOrEqual(r.fourchetteBudget.haut)
    expect(r.prochainTerme).toBeNull()
    expect(r.conseils.map((c: { cle: string }) => c.cle)).toContain('surplus')
    expect(appel('simuler', { conseils: 'oui' }).result.isError).toBe(true)
  })
})
