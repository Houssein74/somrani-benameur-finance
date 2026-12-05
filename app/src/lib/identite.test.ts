import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { identifier, membresAutorises } from './identite'

const h = (o: Record<string, string> = {}) => new Headers(o)
const prod = { NODE_ENV: 'production', MEMBRES: 'Houssein@Exemple.ca=houssein, autre@exemple.ca=ferdaous' } as NodeJS.ProcessEnv

describe('identité', () => {
  it('en mode Tailscale, refuse une requête sans en-tête', () => {
    expect(identifier(h(), prod)).toMatchObject({ ok: false })
  })
  it('en mode Tailscale, refuse un login hors de la liste', () => {
    expect(identifier(h({ 'Tailscale-User-Login': 'inconnu@exemple.ca' }), prod)).toMatchObject({ ok: false })
  })
  it('en mode Tailscale, reconnaît un membre listé, sans tenir compte de la casse', () => {
    expect(identifier(h({ 'Tailscale-User-Login': 'houssein@exemple.ca' }), prod)).toEqual({ ok: true, membreId: 'houssein', mode: 'tailscale' })
  })
  it('en mode dev, ignore tout en-tête et simule le membre choisi', () => {
    const env = { NODE_ENV: 'production', BOUSSOLE_IDENTITE: 'dev', BOUSSOLE_DEV_USER: 'ferdaous' } as NodeJS.ProcessEnv
    expect(identifier(h({ 'Tailscale-User-Login': 'houssein@exemple.ca' }), env)).toEqual({ ok: true, membreId: 'ferdaous', mode: 'dev' })
  })
  it('lit la liste MEMBRES', () => {
    expect([...membresAutorises(prod).entries()]).toEqual([['houssein@exemple.ca', 'houssein'], ['autre@exemple.ca', 'ferdaous']])
  })
  it('aucun autre fichier ne lit l’en-tête Tailscale', () => {
    const racine = path.resolve(__dirname, '..')
    const fautifs: string[] = []
    const parcourir = (d: string) => {
      for (const f of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, f.name)
        if (f.isDirectory()) parcourir(p)
        else if (/\.(ts|tsx)$/.test(f.name) && !/identite(\.test)?\.ts$/.test(f.name) && /tailscale-user/i.test(fs.readFileSync(p, 'utf8'))) fautifs.push(p)
      }
    }
    parcourir(racine)
    expect(fautifs).toEqual([])
  })
})
