import { beforeEach, describe, expect, it } from 'vitest'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { ouvrirBase, type BD } from './db'
import { semerBase } from './db/base'
import { aRevoir, enregistrerParametre, parametreAnnuel } from './parametres-annuels'

let bd: BD
beforeEach(() => {
  bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../drizzle') })
  semerBase(bd)
})

describe('paramètres annuels', () => {
  it('part des valeurs publiques, se corrige par le journal, et marque l’année passée à revoir', () => {
    expect(parametreAnnuel(bd, 'psv-seuil')).toMatchObject({ an: 2026, unite: '$' })
    expect(aRevoir(bd, '2026-12-06')).toHaveLength(0)
    expect(aRevoir(bd, '2027-01-03').length).toBeGreaterThan(0)
    enregistrerParametre(bd, 'psv-seuil', { valeur: 100000, an: 2027, source: 'test', verifieLe: '2027-01-03' }, 'houssein')
    expect(parametreAnnuel(bd, 'psv-seuil')).toMatchObject({ valeur: 100000, an: 2027, source: 'test' })
    expect(aRevoir(bd, '2027-01-03').map((p) => p.cle)).not.toContain('psv-seuil')
    expect(() => enregistrerParametre(bd, 'inconnu', { valeur: 1, an: 2027, source: '', verifieLe: '2027-01-03' }, 'houssein')).toThrow()
  })
})
