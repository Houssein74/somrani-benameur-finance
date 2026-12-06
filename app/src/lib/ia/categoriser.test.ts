import { beforeEach, describe, expect, it } from 'vitest'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { eq } from 'drizzle-orm'
import { ouvrirBase, type BD } from '../db'
import { semerBase } from '../db/base'
import * as s from '../db/schema'
import { categoriserMarchands, choisirCategorie, demanderClassement, marchandsAClasser, rapprocherPropositions, type Classer } from './categoriser'

// Tout est fictif : une carte avec des achats chez des marchands d'exemple.
let bd: BD
beforeEach(() => {
  bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../../drizzle') })
  semerBase(bd)
  bd.insert(s.compte).values({ id: 'carte', institution: 'Banque Exemple', nom: 'Carte', type: 'carte', derniers4: '1111' }).run()
  const ops: [string, number, string, s.Nature][] = [
    ['e1', -12_000, 'EPICERIE EXEMPLE #123', 'depense'],
    ['e2', -8_000, 'EPICERIE EXEMPLE #456', 'depense'],
    ['e3', 1_500, 'EPICERIE EXEMPLE #123', 'remboursement'],
    ['l1', -2_000, 'LOGICIEL EXEMPLE', 'depense'],
    ['i1', -5_000, 'INTERAC A UNE PERSONNE', 'depense'],
  ]
  for (const [id, cents, d, nature] of ops) bd.insert(s.operation).values({ id, compteId: 'carte', dateOperation: '2026-03-10', montantCents: cents, descriptionMasquee: d, nature }).run()
  // Un virement apparié et une opération déjà classée ne sont jamais touchés.
  bd.insert(s.operation).values({ id: 'v1', compteId: 'carte', dateOperation: '2026-03-11', montantCents: -9_000, descriptionMasquee: 'EPICERIE EXEMPLE', nature: 'depense', groupeTransfert: 'g' }).run()
  bd.insert(s.operation).values({ id: 'c1', compteId: 'carte', dateOperation: '2026-03-12', montantCents: -3_000, descriptionMasquee: 'LOGICIEL EXEMPLE', nature: 'depense', categorieId: 'famille', regleId: 'classeur' }).run()
})

const op = (id: string) => bd.select().from(s.operation).where(eq(s.operation.id, id)).get()!
const marchand = (cle: string) => bd.select().from(s.marchand).where(eq(s.marchand.cleNormalisee, cle)).get()!

/** Un faux Claude : répond d'après le nom, et garde ce qu'on lui a demandé. */
function fauxClaude(reponses: Record<string, string>, demandes: string[][] = []): Classer {
  return async ({ texte, categories }) => {
    const lignes = texte.split('\n').filter((l) => /^\d+\. /.test(l))
    demandes.push(lignes)
    expect(categories).toContain('epicerie')
    expect(categories).not.toContain('paie')
    return {
      classements: lignes.map((l) => {
        const [, n, nom] = /^(\d+)\. (.+?) — /.exec(l)!
        return { n: Number(n), categorie: reponses[nom] ?? 'inconnu' }
      }),
      arret: 'end_turn',
      modeleServi: 'claude-haiku-5-5',
      entree: 1000,
      sortie: 200,
    }
  }
}

describe('classer les marchands avec Claude', () => {
  it('demande chaque marchand une fois, puis classe ses opérations par sa règle', async () => {
    const demandes: string[][] = []
    const b = await categoriserMarchands(bd, { classer: fauxClaude({ 'Epicerie Exemple': 'epicerie', 'Logiciel Exemple': 'loisirs' }, demandes) })
    expect(b).toMatchObject({ demandes: 3, classes: 2, inconnus: 1, operations: 4 })
    expect(demandes[0][0]).toMatch(/^1\. Epicerie Exemple — 3 opérations, 185 \$ dépensés \(carte de crédit\)/)
    expect(op('e1')).toMatchObject({ categorieId: 'epicerie', nature: 'depense', regleId: 'marchand' })
    expect(op('e3')).toMatchObject({ categorieId: 'epicerie', nature: 'remboursement' })
    expect(op('l1')).toMatchObject({ categorieId: 'loisirs' })
    expect(op('i1').categorieId).toBeNull()
    expect(op('v1').categorieId).toBeNull()
    expect(op('c1').categorieId).toBe('famille')
    expect(marchand('EPICERIE EXEMPLE')).toMatchObject({ categorieDefaut: 'epicerie', classePar: 'claude' })
    expect(marchand('INTERAC A UNE PERSONNE')).toMatchObject({ categorieDefaut: null, classePar: 'claude' })
    expect(bd.select().from(s.appelIa).all()).toMatchObject([{ documentId: null, resultat: 'ok' }])

    // Une deuxième fois : rien à redemander, aucun appel.
    const encore = await categoriserMarchands(bd, { classer: fauxClaude({}, demandes) })
    expect(encore.demandes).toBe(0)
    expect(demandes).toHaveLength(1)
    // Le marchand sans réponse reste à classer par vous.
    expect(marchandsAClasser(bd).map((m) => m.nom)).toEqual(['Interac A Une Personne'])
  })

  it('ne passe jamais par-dessus votre choix ni celui du classeur', async () => {
    bd.insert(s.marchand).values({ id: 'm-epi', nom: 'Epicerie Exemple', cleNormalisee: 'EPICERIE EXEMPLE', categorieDefaut: 'restos', classePar: 'classeur' }).run()
    const demandes: string[][] = []
    await categoriserMarchands(bd, { classer: fauxClaude({ 'Epicerie Exemple': 'epicerie' }, demandes) })
    expect(demandes.flat().some((l) => l.includes('Epicerie'))).toBe(false)
    expect(op('e1').categorieId).toBe('restos')
    expect(marchand('EPICERIE EXEMPLE').classePar).toBe('classeur')
  })

  it('votre correction vaut pour toutes les opérations classées par la règle du marchand', async () => {
    await categoriserMarchands(bd, { classer: fauxClaude({ 'Epicerie Exemple': 'restos', 'Logiciel Exemple': 'loisirs' }) })
    const m = marchand('EPICERIE EXEMPLE')
    expect(choisirCategorie(bd, m.id, 'epicerie', 'houssein')).toBe(3)
    expect(op('e2')).toMatchObject({ categorieId: 'epicerie', nature: 'depense' })
    expect(op('e3')).toMatchObject({ categorieId: 'epicerie', nature: 'remboursement' })
    expect(op('v1').categorieId).toBeNull()
    expect(marchand('EPICERIE EXEMPLE')).toMatchObject({ categorieDefaut: 'epicerie', classePar: 'vous' })
    // Ce qui n'est pas de la règle du marchand (le classeur) ne bouge pas.
    choisirCategorie(bd, marchand('LOGICIEL EXEMPLE').id, 'maison', 'houssein')
    expect(op('l1').categorieId).toBe('maison')
    expect(op('c1').categorieId).toBe('famille')
    // Sans catégorie : ses opérations redeviennent à classer.
    choisirCategorie(bd, m.id, null, 'houssein')
    expect(op('e1')).toMatchObject({ categorieId: null, nature: 'depense' })
    expect(op('e3')).toMatchObject({ categorieId: null, nature: 'remboursement' })
  })

  it('s’arrête au plafond du mois et ne met le classement qu’une fois dans la file', async () => {
    bd.insert(s.parametre).values({ cle: 'claude.plafond', valeur: 0 }).run()
    const b = await categoriserMarchands(bd, { classer: fauxClaude({}) })
    expect(b.demandes).toBe(0)
    expect(b.message).toMatch(/plafond/)
    expect(demanderClassement(bd, true)).toBe(true)
    expect(demanderClassement(bd, true)).toBe(false)
  })

  it('rapproche des propositions par nom (sans casse ni accents) et accepte le capital remboursé', () => {
    const noms = marchandsAClasser(bd).map((m) => m.nom)
    const epicerie = noms.find((n) => /epicerie/i.test(n))!
    const interac = noms.find((n) => /interac/i.test(n))!
    const p = rapprocherPropositions(bd, { [epicerie.toUpperCase()]: 'epicerie', [interac]: 'capital', 'Marchand Absent': 'restos', [noms.find((n) => /logiciel/i.test(n))!]: 'inexistante' })
    expect(p.map((x) => x.categorieId).sort()).toEqual(['capital', 'epicerie'])
    const i = p.find((x) => x.categorieId === 'capital')!
    choisirCategorie(bd, i.m.id, 'capital', 'test')
    expect(op('i1')).toMatchObject({ categorieId: 'capital', nature: 'capital' })
  })
})

