import { describe, expect, it } from 'vitest'
import { HYPOTHESES_VIDES } from './base'
import { ecrireCourbe, ecrireRsu, hypothesesDuFormulaire, lireCourbe, lireLienHypotheses, lireRsu, verifierHypotheses } from './hypotheses-io'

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
      formulaire({ hNom: 'Alex', dNom: 'Sam', hNaissance: '1975-06', serviceA65: '30', moisBoni: '1', 'role:PAIE A': 'hec', 'roleDette:pret-1': 'pret', bn65: '40 000', rrqH: '15000,50', hecPre: '2030:10000', hecPost: '2030:12000', rsu: '', anFin: '2060', dDep: '2032', d65: '2035' }),
      HYPOTHESES_VIDES,
    )
    expect(h.h).toMatchObject({ nom: 'Alex', naissance: '1975-06', serviceA65: 30 })
    expect(h.roles['PAIE A']).toBe('hec')
    expect(h.rolesDettes['pret-1']).toBe('pret')
    expect(h.rentes).toMatchObject({ bn65: 40_000, rrqH: 15_000.5, dDep: 2032, d65: 2035, hecPre: [[2030, 10_000]] })
    expect(h.anFin).toBe(2060)
    expect(() => hypothesesDuFormulaire(formulaire({ hNaissance: '1975' }), HYPOTHESES_VIDES)).toThrow(/AAAA-MM/)
    expect(() => hypothesesDuFormulaire(formulaire({ bn65: 'beaucoup' }), HYPOTHESES_VIDES)).toThrow(/bn65/)
    expect(() => hypothesesDuFormulaire(formulaire({ hecPre: '2030' }), HYPOTHESES_VIDES)).toThrow(/Rentes/)
  })

  it('reprend un fichier ou un lien vérifiés', () => {
    const h = { ...HYPOTHESES_VIDES, h: { ...HYPOTHESES_VIDES.h, nom: 'Alex', naissance: '1975-06' } }
    expect(lireLienHypotheses(Buffer.from(JSON.stringify(h)).toString('base64url'))?.h.nom).toBe('Alex')
    expect(lireLienHypotheses('pas-du-json')).toBeNull()
    expect(() => verifierHypotheses({ roles: { x: 'inconnu' } })).toThrow(/Rôle/)
    expect(verifierHypotheses({}).anFin).toBe(HYPOTHESES_VIDES.anFin)
  })
})
