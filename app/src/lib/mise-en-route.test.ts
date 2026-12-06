import { describe, expect, it } from 'vitest'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { ouvrirBase } from './db'
import { semerBase } from './db/base'
import { semerDemo } from './db/demo'
import * as s from './db/schema'
import { construireBase, ecrireHypotheses, HYPOTHESES_VIDES, lireHypotheses, type Hypotheses } from './simulateur/base'
import { hypothesesDuFormulaire, verifierHypotheses } from './simulateur/hypotheses-io'
import { appliquerChangementsDettes, CHAMPS, confirmerEtape, dettesDuFormulaire, differences, ETAPES, etatMiseEnRoute, etapeDuManque, libelleChamp, lignesSupposees, valeurLisible } from './mise-en-route'
import { etapesAFaire } from './a-faire'
import { apercu, lirePreRemplir } from './pre-remplir'

// Famille fictive de la démo. Les formulaires ci-dessous envoient les mêmes champs que les six écrans.
const ouvrir = () => {
  const bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../drizzle') })
  semerBase(bd)
  semerDemo(bd)
  return bd
}
const JOUR = '2026-12-06'
const v = (n: number | null | undefined) => (n == null || n === 0 ? '' : String(n).replace('.', ','))

type Champs = [string, string][]
const form = (c: Champs) => {
  const f = new FormData()
  for (const [k, x] of c) f.append(k, x)
  return f
}

/** Ce que chaque écran envoie quand on enregistre sans rien toucher (même logique que les pages). */
function formulaireEtape(cle: (typeof ETAPES)[number]['cle'], b: NonNullable<ReturnType<typeof construireBase>>): Champs {
  const h = b.hypotheses
  const r = h.rentes
  const g = h.regimes
  switch (cle) {
    case 'vous-deux':
      return [['hNom', h.h.nom], ['hNaissance', h.h.naissance], ['hRetraiteAge', String(h.h.retraiteAge ?? 65)], ['dNom', h.d.nom], ['dNaissance', h.d.naissance ?? ''], ['dDep', r.dDep ? String(r.dDep) : '']]
    case 'paies':
      return [
        ...(b.manques.some((m) => m.champ === 'roles') ? [['roles-confirmer', '1'] as [string, string]] : []),
        ...b.sources.filter((x) => x.total > 0).flatMap((x) => [[`role-propose:${x.cle}`, x.role], [`role:${x.cle}`, x.role]] as Champs),
      ]
    case 'rentes': {
      const ans = [...new Set([...r.hecPre.map((p) => p[0]), ...r.hecPost.map((p) => p[0])])].sort((x, y) => x - y)
      return [
        ['bn65', v(r.bn65)], ['serviceA65', v(h.h.serviceA65)], ['hRed', v(r.hRed || 4)], ['bnIndex', String(g.bnIndex)], ['bnReductionConjoint', String(g.bnReductionConjoint)],
        ['lignes:rrum', '1'],
        ...ans.flatMap((an) => [['rrum-an', String(an)], ['rrum-avant', v(r.hecPre.find((p) => p[0] === an)?.[1])], ['rrum-apres', v(r.hecPost.find((p) => p[0] === an)?.[1])]] as Champs),
        ['rrumPartAvant2025', g.rrumPartAvant2025 == null ? '' : String(g.rrumPartAvant2025)], ['rrumAvant2025', String(g.rrumAvant2025).replace('.', ',')], ['rrumDepuis2025', String(g.rrumDepuis2025).replace('.', ',')],
        ['rrqH', v(r.rrqH)], ['dRrq', v(r.dRrq)], ['psvH', v(r.psvH)], ['dPsv', v(r.dPsv)], ['impotRetraite', String(h.fiscal.impotRetraite)],
      ]
    }
    case 'dettes':
      return b.dettes.filter((d) => d.type !== 'carte').flatMap((d) => [
        [`roleDette-propose:${d.compteId}`, d.role], [`roleDette:${d.compteId}`, d.role], [`taux:${d.compteId}`, v(d.taux)], [`typeTaux:${d.compteId}`, d.typeTaux ?? ''],
        ...(d.paiementVu || d.type === 'marge' ? [] : [[`paiement:${d.compteId}`, d.paiement ? String(Math.round(d.paiement) / 100).replace('.', ',') : '']]),
        ...(d.type === 'hypotheque' || d.type === 'pret' ? (d.finTerme ? [[`terme:${d.compteId}`, 'date'], [`finTerme:${d.compteId}`, d.finTerme]] : d.typeTaux === 'variable' ? [[`terme:${d.compteId}`, 'sans']] : []) : []),
      ] as Champs)
    case 'etudes': {
      const calcules = b.base.etudes ?? []
      const propose = Math.round(b.mesure.etudes / Math.max(1, calcules.filter((e) => e.mesureAn > 0).length))
      return [
        ['lignes:etude', '1'],
        ...h.etudes.flatMap((e, i) => {
          const cout = e.coutAn ?? calcules[i]?.coutAn ?? propose
          return [['etude-cout-propose', e.coutAn != null ? '' : String(cout)], ['etude-nom', e.nom], ['etude-debut', String(e.debut)], ['etude-annees', String(e.annees)], ['etude-cout', cout ? String(cout) : '']] as Champs
        }),
        ['allocFin', h.allocFin], ['reeeFinAn', h.reeeFinAn ? String(h.reeeFinAn) : ''],
      ]
    }
    case 'a-venir':
      return [
        ['moisBoni', String(h.moisBoni)], ['lignes:rsu', '1'], ...h.rsu.flatMap((x) => [['rsu-mois', x.mois], ['rsu-montant', v(x.net)]] as Champs),
        ['achatAn', h.achat ? String(h.achat.an) : ''], ['achatMontant', v(h.achat?.montant)],
        ['chaletCout', h.chaletCout == null ? '' : v(h.chaletCout)], ['gainPart', v(h.fiscal.gainPart)], ['gainTaux', v(h.fiscal.gainTaux)], ['anFin', String(h.anFin)], ['finAge', v(h.horizon.finAge)], ['esperanceVie', v(h.horizon.esperanceVie)],
      ]
  }
}

describe('mise en route : chaque étape enregistrée seule', () => {
  it('enregistrer chaque étape sans rien changer laisse les hypothèses et les dettes identiques', () => {
    const bd = ouvrir()
    // Avec un enfant à coût fixé, une rente du RRUM en lignes, un dépôt attendu et un grand achat.
    const depart = lireHypotheses(bd)
    ecrireHypotheses(bd, verifierHypotheses({ ...depart, etudes: [{ ...depart.etudes[0], coutAn: 9000 }, depart.etudes[1]], rsu: [{ mois: '2027-12', net: 5000 }], achat: { an: 2030, montant: 40_000 }, h: { ...depart.h, retraiteAge: 62 }, regimes: { ...depart.regimes, rrumPartAvant2025: 80 } }), 'test')
    const avant = lireHypotheses(bd)
    const dettesAvant = bd.select().from(s.dette).all()
    for (const e of ETAPES) {
      const b = construireBase(bd, JOUR)!
      const f = form(formulaireEtape(e.cle, b))
      expect(hypothesesDuFormulaire(f, lireHypotheses(bd)), e.cle).toEqual(lireHypotheses(bd))
      if (e.cle === 'dettes') expect(dettesDuFormulaire(f, b.dettes)).toEqual([])
    }
    expect(lireHypotheses(bd)).toEqual(avant)
    expect(bd.select().from(s.dette).all()).toEqual(dettesAvant)
  })

  it('même sur une base sans hypothèses : rien n’est inventé à l’enregistrement, sauf la réduction connue de 4 %', () => {
    const bd = ouvrir()
    bd.delete(s.parametre).where(eq(s.parametre.cle, 'simulateur.hypotheses')).run()
    for (const e of ETAPES) {
      const avant = lireHypotheses(bd)
      const b = construireBase(bd, JOUR)!
      const apres = hypothesesDuFormulaire(form(formulaireEtape(e.cle, b)), avant)
      if (e.cle === 'rentes') expect(apres).toEqual(verifierHypotheses({ ...avant, rentes: { ...avant.rentes, hRed: 4 } }))
      else if (e.cle === 'paies') expect(Object.keys(apres.roles).length).toBeGreaterThan(0) // aucun rôle choisi : la confirmation les écrit
      else expect(apres, e.cle).toEqual(avant)
      ecrireHypotheses(bd, apres, 'test')
    }
    expect(lireHypotheses(bd).h.retraiteAge).toBeUndefined()
    expect(lireHypotheses(bd).achat).toBeUndefined()
  })

  it('lit les lignes au lieu des codes : rente selon l’année de départ, études, dépôts attendus, grand achat', () => {
    const f = form([
      ['lignes:rrum', '1'], ['rrum-an', '2040'], ['rrum-avant', '30 000'], ['rrum-apres', '28000'], ['rrum-an', '2035'], ['rrum-avant', '24000'], ['rrum-apres', ''],
      ['lignes:etude', '1'], ['etude-nom', 'Aînée'], ['etude-debut', '2025'], ['etude-annees', '4'], ['etude-cout', '7000'], ['etude-cout-propose', '7000'],
      ['etude-nom', 'Cadette'], ['etude-debut', '2027'], ['etude-annees', '3'], ['etude-cout', '8000'], ['etude-cout-propose', '7000'],
      ['lignes:rsu', '1'], ['rsu-mois', '2027-12'], ['rsu-montant', '5 000,50'],
      ['achatAn', '2030'], ['achatMontant', '40000'], ['hRetraiteAge', '62'],
    ])
    const h = hypothesesDuFormulaire(f, HYPOTHESES_VIDES)
    expect(h.rentes.hecPre).toEqual([[2035, 24_000], [2040, 30_000]])
    expect(h.rentes.hecPost).toEqual([[2040, 28_000]])
    // Le coût proposé laissé tel quel suit les relevés ; changé, il est fixé.
    expect(h.etudes).toEqual([{ nom: 'Aînée', debut: 2025, annees: 4 }, { nom: 'Cadette', debut: 2027, annees: 3, coutAn: 8000 }])
    expect(h.rsu).toEqual([{ mois: '2027-12', net: 5000.5 }])
    expect(h.achat).toEqual({ an: 2030, montant: 40_000 })
    expect(h.h.retraiteAge).toBe(62)
    // Une liste vidée (toutes les lignes retirées) est vide ; une liste absente du formulaire ne change pas.
    expect(hypothesesDuFormulaire(form([['lignes:rsu', '1']]), h).rsu).toEqual([])
    expect(hypothesesDuFormulaire(form([]), h)).toEqual(h)
    // Grand achat retiré : null.
    expect(hypothesesDuFormulaire(form([['achatAn', ''], ['achatMontant', '']]), h).achat).toBeNull()
    expect(() => hypothesesDuFormulaire(form([['achatAn', '2030'], ['achatMontant', '']]), h)).toThrow(/Grand achat/)
    expect(() => hypothesesDuFormulaire(form([['lignes:rsu', '1'], ['rsu-mois', ''], ['rsu-montant', '100']]), h)).toThrow(/dépôt exceptionnel/)
    expect(() => hypothesesDuFormulaire(form([['bn65', 'beaucoup']]), h)).toThrow(/illisible/)
    expect(() => hypothesesDuFormulaire(form([['hNaissance', '1975']]), h)).toThrow(/mois et l’année/)
  })

  it('un rôle proposé laissé tel quel reste proposé ; changé ou confirmé d’abord, il est choisi', () => {
    const avant: Hypotheses = { ...HYPOTHESES_VIDES, roles: { DEJA: 'bn' } }
    const f = (x: Champs) => hypothesesDuFormulaire(form(x), avant).roles
    expect(f([['role-propose:A', 'bn'], ['role:A', 'bn']])).toEqual({ DEJA: 'bn' })
    expect(f([['role-propose:A', 'bn'], ['role:A', 'hec']])).toEqual({ DEJA: 'bn', A: 'hec' })
    expect(f([['role-propose:DEJA', 'bn'], ['role:DEJA', 'bn']])).toEqual({ DEJA: 'bn' })
    expect(f([['roles-confirmer', '1'], ['role-propose:A', 'bn'], ['role:A', 'bn']])).toEqual({ DEJA: 'bn', A: 'bn' })
  })

  it('les dettes : un terme daté, « taux variable, sans terme », un paiement entré ; un paiement aux deux semaines ne bouge pas', () => {
    const bd = ouvrir()
    const b = construireBase(bd, JOUR)!
    const chalet = b.dettes.find((d) => d.compteId === 'demo-pret-chalet')!
    const reno = b.dettes.find((d) => d.compteId === 'demo-pret-reno')!
    const ch = dettesDuFormulaire(form([[`terme:${chalet.compteId}`, 'sans'], [`taux:${reno.compteId}`, '12,5'], [`terme:${reno.compteId}`, 'date'], [`finTerme:${reno.compteId}`, '2029-07-01']]), b.dettes)
    expect(ch).toEqual([
      { compteId: chalet.compteId, nom: chalet.nom, changements: { finTerme: null } },
      { compteId: reno.compteId, nom: reno.nom, changements: { taux: 12.5, finTerme: '2029-07-01' } },
    ])
    appliquerChangementsDettes(bd, ch, 'test')
    expect(bd.select().from(s.dette).where(eq(s.dette.compteId, chalet.compteId)).get()).toMatchObject({ finTerme: null, typeTaux: 'variable' })
    expect(() => dettesDuFormulaire(form([[`terme:${reno.compteId}`, 'date'], [`finTerme:${reno.compteId}`, '']]), b.dettes)).toThrow(/incomplète/)
    const auxDeux = { ...reno, paiement: (130_000 * 26) / 12 }
    expect(dettesDuFormulaire(form([[`paiement:${reno.compteId}`, String(Math.round(auxDeux.paiement) / 100)]]), [auxDeux])).toEqual([])
  })
})

describe('l’âge de retraite visé et le grand achat dans la base du simulateur', () => {
  it('présents, ils changent hAge et le grand achat ; absents, rien ne change', () => {
    const bd = ouvrir()
    const sans = construireBase(bd, JOUR)!
    expect(sans.params).toMatchObject({ hAge: 65, achatAn: 0, achatMontant: 0 })
    const h = lireHypotheses(bd)
    ecrireHypotheses(bd, verifierHypotheses({ ...h, h: { ...h.h, retraiteAge: 60 }, achat: { an: 2031, montant: 35_000 } }), 'test')
    const avec = construireBase(bd, JOUR)!
    expect(avec.params).toMatchObject({ hAge: 60, achatAn: 2031, achatMontant: 35_000 })
    expect({ ...avec.params, hAge: 65, achatAn: 0, achatMontant: 0 }).toEqual(sans.params)
    expect(() => verifierHypotheses({ h: { nom: 'X', retraiteAge: 30 } })).toThrow(/retraite/)
    expect(() => verifierHypotheses({ achat: { an: 2031, montant: 0 } })).toThrow(/Grand achat/)
  })
})

describe('où en est la mise en route', () => {
  it('une étape est faite quand elle est confirmée et que rien de ce qu’elle porte ne manque', () => {
    const bd = ouvrir()
    const b = construireBase(bd, JOUR)
    expect(etatMiseEnRoute(bd, b)).toMatchObject({ faites: 0, total: 6 })
    expect(etapesAFaire(bd).find((e) => e.cle === 'mise-en-route')).toMatchObject({ titre: 'Terminer la mise en route (0 sur 6)', fait: false, lien: '/reglages/mise-en-route' })
    expect(etapesAFaire(bd).find((e) => e.cle === 'hypotheses')).toBeUndefined()
    for (const e of ETAPES) confirmerEtape(bd, e.cle, 'test', JOUR)
    expect(confirmerEtape(bd, 'paies', 'test', JOUR)).toBe(false)
    const etat = etatMiseEnRoute(bd, construireBase(bd, JOUR))
    for (const e of etat.etapes) expect(e.fait, e.cle).toBe(e.manques.filter((m) => !m.champ.startsWith('couverture-')).length === 0)
    expect(etapesAFaire(bd).find((e) => e.cle === 'mise-en-route')!.titre).toBe(`Terminer la mise en route (${etat.faites} sur 6)`)
    expect(etapeDuManque('taux-x')).toBe('dettes')
    expect(etapeDuManque('duplex')).toBeNull()
  })
})

describe('ce que la projection suppose', () => {
  it('liste chaque hypothèse en clair, avec sa valeur, sa source et son étape', () => {
    const bd = ouvrir()
    const groupes = lignesSupposees(construireBase(bd, JOUR)!)
    const lignes = groupes.flatMap((g) => g.lignes)
    for (const l of lignes) {
      expect(l.libelle, l.cle).not.toMatch(/\b(bn65|hRed|serviceA65|rrqH|psvH|dRrq|dPsv|hecPre|hecPost|moisBoni|rsu|allocFin|reeeFinAn|anFin|courtageTaux|chaletCout)\b/)
      expect(l.valeur, l.cle).not.toMatch(/[[\]{}]/)
      expect(l.source.length, l.cle).toBeGreaterThan(5)
    }
    // Les hypothèses sorties du code (revue A10) y sont toutes.
    for (const k of ['regimes.bnIndex', 'regimes.bnReductionConjoint', 'rentes.hRed', 'regimes.rrumAvant2025', 'regimes.rrumDepuis2025', 'regimes.rrumPartAvant2025', 'fiscal.gainPart', 'fiscal.gainTaux', 'fiscal.impotRetraite', 'horizon.finAge', 'horizon.esperanceVie']) expect(lignes.some((l) => l.cle === k), k).toBe(true)
    expect(lignes.find((l) => l.cle === 'regimes.rrumPartAvant2025')).toMatchObject({ aConfirmer: true })
    expect(lignes.find((l) => l.cle === 'rentes.hecPre')!.valeur.replace(/\u00a0/g, ' ')).toBe('départ en 2035 : 24 000 $ par an ; départ en 2040 : 30 000 $ par an')
  })

  it('chaque chemin d’hypothèse a un libellé ; un chemin inconnu n’affiche pas son nom', () => {
    for (const k of Object.keys(CHAMPS)) expect(libelleChamp(k)).not.toBe('Autre réglage de la projection')
    expect(libelleChamp('inconnu.x')).toBe('Autre réglage de la projection')
    expect(valeurLisible('h.naissance', '1976-03')).toBe('mars 1976')
    expect(valeurLisible('rsu', [{ mois: '2027-12', net: 5000 }]).replace(/\u00a0/g, ' ')).toBe('décembre 2027 : 5 000 $')
    expect(valeurLisible('achat', null)).toBe('aucun')
    const d = differences(HYPOTHESES_VIDES, { ...HYPOTHESES_VIDES, rentes: { ...HYPOTHESES_VIDES.rentes, bn65: 28_000 }, regimes: { ...HYPOTHESES_VIDES.regimes, rrumPartAvant2025: 80 } })
    expect(d).toEqual([
      { nom: 'Rente de Personne 1 à 65 ans (régime de l’employeur)', avant: '—', apres: '28\u00a0000\u00a0$ par an' },
      { nom: 'Part du service de Personne 2 d’avant 2025', avant: '—', apres: '80 %' },
    ])
  })

  it('l’aperçu d’un lien de pré-remplissage reste en clair, régimes compris, et garde les autres règles', () => {
    const bd = ouvrir()
    const lien = Buffer.from(JSON.stringify({ hypotheses: { h: { serviceA65: 30 }, regimes: { rrumPartAvant2025: 70 }, rsu: [{ mois: '2027-12', net: 1000 }] } })).toString('base64url')
    const a = apercu(bd, lirePreRemplir(lien))
    expect(a.champs.map((c) => c.nom)).toEqual([libelleChamp('h.serviceA65', lireHypotheses(bd)), libelleChamp('regimes.rrumPartAvant2025', lireHypotheses(bd)), libelleChamp('rsu')])
    for (const c of a.champs) expect(`${c.nom} ${c.avant} ${c.apres}`).not.toMatch(/[[\]{}]|serviceA65|rrumPart|rsu\b/)
  })
})
