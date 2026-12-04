import { beforeEach, describe, expect, it } from 'vitest'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { eq } from 'drizzle-orm'
import { ouvrirBase, type BD } from './db'
import { semerBase } from './db/base'
import { compte, journal } from './db/schema'
import { annuler, creer, ErreurJournal, modifier, supprimer } from './journal'

let bd: BD
beforeEach(() => {
  bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../drizzle') })
  semerBase(bd)
})

const nouveau = { id: 'c1', institution: 'Banque', nom: 'Chèques', type: 'cheques' as const }

describe('journal et annulation', () => {
  it('inscrit une création avec l’état après', () => {
    creer(bd, 'compte', nouveau, 'houssein', 'Compte ajouté')
    const j = bd.select().from(journal).all()
    expect(j).toHaveLength(1)
    expect(j[0]).toMatchObject({ action: 'creer', entite: 'compte', entiteId: 'c1', qui: 'houssein' })
  })

  it('une modification sans changement n’inscrit rien', () => {
    creer(bd, 'compte', nouveau, 'houssein', 'Compte ajouté')
    expect(modifier(bd, 'compte', 'c1', { nom: 'Chèques' }, 'houssein', 'rien')).toBeNull()
  })

  it('annule une modification, puis une création', () => {
    const c = creer(bd, 'compte', nouveau, 'houssein', 'Compte ajouté')
    const m = modifier(bd, 'compte', 'c1', { nom: 'Compte commun' }, 'houssein', 'Renommé')!
    expect(() => annuler(bd, c, 'houssein')).toThrow(ErreurJournal) // la modification est plus récente
    annuler(bd, m, 'houssein')
    expect(bd.select().from(compte).where(eq(compte.id, 'c1')).get()?.nom).toBe('Chèques')
    annuler(bd, c, 'houssein')
    expect(bd.select().from(compte).where(eq(compte.id, 'c1')).get()).toBeUndefined()
    expect(() => annuler(bd, c, 'houssein')).toThrow('déjà annulée')
  })

  it('refuse d’annuler une création dont d’autres données dépendent, avec un message clair', () => {
    const c = creer(bd, 'compte', { ...nouveau, type: 'marge' }, 'houssein', 'Compte ajouté')
    const d = creer(bd, 'dette', { compteId: 'c1', taux: 4.18 }, 'houssein', 'Dette ajoutée')
    expect(() => annuler(bd, c, 'houssein')).toThrow('dépendent')
    annuler(bd, d, 'houssein')
    annuler(bd, c, 'houssein')
    expect(bd.select().from(compte).all()).toHaveLength(0)
  })

  it('annule une suppression en remettant la ligne', () => {
    creer(bd, 'compte', nouveau, 'houssein', 'Compte ajouté')
    const s = supprimer(bd, 'compte', 'c1', 'houssein', 'Supprimé')
    annuler(bd, s, 'houssein')
    expect(bd.select().from(compte).where(eq(compte.id, 'c1')).get()?.institution).toBe('Banque')
  })
})
