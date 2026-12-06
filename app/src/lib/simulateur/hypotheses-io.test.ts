import { describe, expect, it } from 'vitest'
import { HYPOTHESES_VIDES, indexationRrum } from './base'
import { ecrireCourbe, ecrireEtudes, ecrireRsu, LIBELLES_HYPOTHESES, lireEtudes, hypothesesDuFormulaire, lireCourbe, lireLienHypotheses, lireRsu, verifierHypotheses } from './hypotheses-io'

// Valeurs fictives.
const formulaire = (x: Record<string, string>) => {
  const f = new FormData()
  for (const [k, v] of Object.entries(x)) f.set(k, v)
  return f
}

describe('hypothèses du simulateur', () => {
  it('lit les courbes et les unités d’actions, et les réécrit pareil', () => {
    expect(lireCourbe('2034:20000; 2030:10000')).toEqual([[2030, 10_000], [2034, 20_000]])
    expect(lireCourbe('2030:abc')).toBeNull()
    expect(ecrireCourbe(lireCourbe('2030:10000; 2034:20000')!)).toBe('2030:10000; 2034:20000')
    expect(lireRsu('2027-12:5000')).toEqual([{ mois: '2027-12', net: 5000 }])
    expect(lireRsu('2027-13:5000')).toBeNull()
    expect(ecrireRsu([{ mois: '2027-12', net: 5000 }])).toBe('2027-12:5000')
  })

  it('prend un formulaire, garde les rôles choisis et refuse l’illisible', () => {
    const h = hypothesesDuFormulaire(
      formulaire({ hNom: 'Alex', dNom: 'Sam', hNaissance: '1975-06', dNaissance: '1970-02', serviceA65: '30', moisBoni: '1', 'role:PAIE A': 'hec', 'roleDette:pret-1': 'pret', bn65: '40 000', rrqH: '15000,50', 'lignes:rrum': '1', 'rrum-an': '2030', 'rrum-avant': '10000', 'rrum-apres': '12000', anFin: '2060', dDep: '2032' }),
      HYPOTHESES_VIDES,
    )
    expect(h.h).toMatchObject({ nom: 'Alex', naissance: '1975-06', serviceA65: 30 })
    expect(h.roles['PAIE A']).toBe('hec')
    expect(h.rolesDettes['pret-1']).toBe('pret')
    expect(h.rentes).toMatchObject({ bn65: 40_000, rrqH: 15_000.5, dDep: 2032, d65: 2035, hecPre: [[2030, 10_000]] })
    expect(h.anFin).toBe(2060)
    expect(h.rentes.hecPost).toEqual([[2030, 12_000]])
    expect(() => hypothesesDuFormulaire(formulaire({ hNaissance: '1975' }), HYPOTHESES_VIDES)).toThrow(/mois et l’année/)
    expect(() => hypothesesDuFormulaire(formulaire({ bn65: 'beaucoup' }), HYPOTHESES_VIDES)).toThrow(/rente de Personne 1 à 65 ans/)
    expect(() => hypothesesDuFormulaire(formulaire({ 'lignes:rrum': '1', 'rrum-an': '', 'rrum-avant': '2030' }), HYPOTHESES_VIDES)).toThrow(/Une ligne de rente/)
  })

  it('reprend un fichier ou un lien vérifiés', () => {
    const h = { ...HYPOTHESES_VIDES, h: { ...HYPOTHESES_VIDES.h, nom: 'Alex', naissance: '1975-06' } }
    expect(lireLienHypotheses(Buffer.from(JSON.stringify(h)).toString('base64url'))?.h.nom).toBe('Alex')
    expect(lireLienHypotheses('pas-du-json')).toBeNull()
    expect(() => verifierHypotheses({ roles: { x: 'inconnu' } })).toThrow(/Rôle/)
    expect(verifierHypotheses({}).anFin).toBe(HYPOTHESES_VIDES.anFin)
  })
})

describe('conditions des dettes dans un lien', () => {
  it('les lit, les montre par compte et les pose au journal', async () => {
    const path = await import('node:path')
    const { migrate } = await import('drizzle-orm/better-sqlite3/migrator')
    const { ouvrirBase } = await import('../db')
    const { semerBase } = await import('../db/base')
    const s = await import('../db/schema')
    const { appliquerDettes, comptesVises, lireLien } = await import('./hypotheses-io')
    const bd = ouvrirBase(':memory:').bd
    migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../../drizzle') })
    semerBase(bd)
    bd.insert(s.compte).values([
      { id: 'h1', institution: 'Banque Exemple', nom: 'Prêt hypothécaire 1 - Maison', type: 'hypotheque' },
      { id: 'h2', institution: 'Banque Exemple', nom: 'Prêt hypothécaire 2 - Maison', type: 'hypotheque' },
      { id: 'h3', institution: 'Banque Exemple', nom: 'Prêt hypothécaire - Chalet', type: 'hypotheque' },
    ]).run()
    bd.insert(s.dette).values({ compteId: 'h3', taux: 4, motifPaiement: 'VERS. PRET' }).run()
    const json = { h: { nom: 'Personne 1' }, dettes: [{ compte: 'maison', type: 'hypotheque', taux: 3.5, finTerme: '2027-01-15' }, { compte: 'CHALET', paiement: 1200.5, typeTaux: 'variable' }, { compte: 'bateau', taux: 9 }] }
    const lien = lireLien(Buffer.from(JSON.stringify(json)).toString('base64url'))!
    expect(lien.hypotheses.h.nom).toBe('Personne 1')
    expect('dettes' in lien.hypotheses).toBe(false)
    expect(comptesVises(bd, lien.dettes).map((x) => x.comptes.length)).toEqual([2, 1, 0])
    expect(appliquerDettes(bd, lien.dettes, 'test')).toHaveLength(3)
    const d = Object.fromEntries(bd.select().from(s.dette).all().map((x) => [x.compteId, x]))
    expect(d.h1).toMatchObject({ taux: 3.5, finTerme: '2027-01-15' })
    expect(d.h3).toMatchObject({ taux: 4, typeTaux: 'variable', paiementCents: 120_050, frequence: 'mensuel', motifPaiement: 'VERS. PRET' })
    expect(lireLien(Buffer.from(JSON.stringify({ dettes: [{ compte: 'x', finTerme: '18/12/2026' }] })).toString('base64url'))).toBeNull()
  })
})

describe('naissance de la personne 2', () => {
  it('fixe l’année de ses 65 ans', () => {
    const h = hypothesesDuFormulaire(formulaire({ dNaissance: '1980-04' }), { ...HYPOTHESES_VIDES, rentes: { ...HYPOTHESES_VIDES.rentes, d65: 2040 } })
    expect(h.d.naissance).toBe('1980-04')
    expect(h.rentes.d65).toBe(2045)
    const sans = hypothesesDuFormulaire(formulaire({ dNaissance: '' }), { ...HYPOTHESES_VIDES, rentes: { ...HYPOTHESES_VIDES.rentes, d65: 2040 } })
    expect(sans.rentes.d65).toBe(2040)
    expect(() => verifierHypotheses({ d: { nom: 'X', naissance: '04/1980' } })).toThrow()
  })

  it('garde les hypothèses sorties du code (revue A10) : régimes, fiscalité, horizon, coût des études', () => {
    const v = verifierHypotheses({ regimes: { rrumPartAvant2025: 80 }, fiscal: { impotRetraite: 30 }, etudes: [{ nom: 'Aînée', debut: 2025, annees: 4, coutAn: 7000 }] })
    expect(v.regimes).toEqual({ ...HYPOTHESES_VIDES.regimes, rrumPartAvant2025: 80 })
    expect(v.fiscal).toEqual({ gainPart: 50, gainTaux: 53.31, impotRetraite: 30 })
    expect(v.horizon).toEqual({ finAge: 95, esperanceVie: 90 })
    expect(verifierHypotheses(JSON.parse(JSON.stringify(v)))).toEqual(v)
    expect(indexationRrum(v.regimes)).toEqual({ taux: 1.9, aConfirmer: false })
    expect(indexationRrum(HYPOTHESES_VIDES.regimes)).toEqual({ taux: 1.75, aConfirmer: true })
    expect(() => verifierHypotheses({ regimes: { rrumPartAvant2025: 140 } })).toThrow()
    expect(() => verifierHypotheses({ horizon: { finAge: 40 } })).toThrow()
    expect(lireEtudes(ecrireEtudes(v.etudes))).toEqual(v.etudes)
    expect(lireEtudes('Cadette:2027:4')).toEqual([{ nom: 'Cadette', debut: 2027, annees: 4 }])
    for (const x of Object.values(LIBELLES_HYPOTHESES)) expect(x.source.length).toBeGreaterThan(5)
  })
})
