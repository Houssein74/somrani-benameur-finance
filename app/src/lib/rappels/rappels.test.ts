import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { ouvrirBase, type BD } from '../db'
import { semerBase } from '../db/base'
import * as s from '../db/schema'
import { annuler } from '../journal'
import { ajouterRappel, lireLotRappels, rappelsOuverts } from './rappels'
import { enregistrerWebhook, envoyer, urlMasquee, urlWebhook } from './webhook'

describe('rappels', () => {
  let bd: BD
  beforeEach(() => {
    bd = ouvrirBase(':memory:').bd
    migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../../drizzle') })
    semerBase(bd)
  })

  it('lit un lot « Titre|date|montant|note », refuse une ligne illisible', () => {
    expect(lireLotRappels('Cotisation exemple|2026-12-31|2 500,50|avant la fin de l’année;Renouvellement|2026-12-18')).toEqual([
      { titre: 'Cotisation exemple', date: '2026-12-31', montantCents: 250_050, note: 'avant la fin de l’année' },
      { titre: 'Renouvellement', date: '2026-12-18', montantCents: null, note: null },
    ])
    expect(lireLotRappels('Sans date|31/12/2026')).toBeNull()
    expect(lireLotRappels('Montant|2026-12-31|abc')).toBeNull()
    expect(lireLotRappels('')).toBeNull()
  })

  it('un rappel ajouté passe par le journal et s’annule', () => {
    ajouterRappel(bd, { titre: 'Essai', date: '2026-12-31', montantCents: null, note: null }, 'houssein')
    expect(rappelsOuverts(bd)).toHaveLength(1)
    const j = bd.select().from(s.journal).all().at(-1)!
    annuler(bd, j.id, 'houssein')
    expect(rappelsOuverts(bd)).toHaveLength(0)
    expect(() => ajouterRappel(bd, { titre: '', date: '2026-12-31', montantCents: null, note: null }, 'houssein')).toThrow()
  })
})

describe('webhook', () => {
  let dossier: string
  const avant = { DATA_DIR: process.env.DATA_DIR, WEBHOOK_URL: process.env.WEBHOOK_URL }
  beforeEach(() => {
    dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'webhook-'))
    process.env.DATA_DIR = dossier
    delete process.env.WEBHOOK_URL
  })
  afterEach(() => {
    fs.rmSync(dossier, { recursive: true, force: true })
    for (const [k, v] of Object.entries(avant)) if (v === undefined) delete process.env[k]
    else process.env[k] = v
  })

  it('l’adresse de l’app passe avant l’option, se masque, s’efface', () => {
    process.env.WEBHOOK_URL = 'http://ha.exemple:8123/api/webhook/option-1234'
    expect(urlWebhook()).toEqual({ url: process.env.WEBHOOK_URL, source: 'option' })
    enregistrerWebhook('http://ha.exemple:8123/api/webhook/secret-abcd')
    expect(urlWebhook()?.source).toBe('app')
    expect(urlMasquee(urlWebhook()!.url)).toBe('http://ha.exemple:8123/api/webhook/…abcd')
    enregistrerWebhook(null)
    expect(urlWebhook()?.source).toBe('option')
    expect(() => enregistrerWebhook('ftp://x')).toThrow()
  })

  it('envoie un message sans montant et ne lève jamais', async () => {
    enregistrerWebhook('http://ha.exemple/api/webhook/abc')
    const f = vi.fn(async () => new Response(null, { status: 200 }))
    expect(await envoyer({ titre: 'Boussole', message: 'Boussole : 2 éléments aujourd’hui', nombre: 2, urgents: 1 }, f as unknown as typeof fetch)).toEqual({ ok: true })
    expect(JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string).message).not.toMatch(/\$/)
    const casse = vi.fn(async () => {
      throw new Error('réseau coupé')
    })
    expect(await envoyer({ titre: 'B', message: 'm', nombre: 1, urgents: 0 }, casse as unknown as typeof fetch)).toEqual({ ok: false, raison: 'réseau coupé' })
  })
})
