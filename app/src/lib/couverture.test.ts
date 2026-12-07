import { beforeEach, describe, expect, it } from 'vitest'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { ouvrirBase, type BD } from './db'
import { semerBase } from './db/base'
import * as s from './db/schema'
import { couverture, marquerSansReleve, relevesSansObjet, resumeCouverture } from './couverture'

// Tout est fictif.
let bd: BD
let n = 0
beforeEach(() => {
  bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../drizzle') })
  semerBase(bd)
  n = 0
})
function compte(id: string, type: (typeof s.TYPES_COMPTE)[number], nom = id) {
  bd.insert(s.compte).values({ id, institution: 'Banque Exemple', nom, type }).run()
}
function releve(compteId: string, debut: string, fin: string, soldeCents = 10_000, ouvertureCents?: number) {
  const id = `d${++n}`
  bd.insert(s.document).values({ id, sha256: id, nomOriginal: `${id}.pdf`, taille: 1, genre: 'pdf', cheminArchive: `a/${id}`, statut: 'publie', recuLe: fin, periodeDebut: debut, periodeFin: fin }).run()
  bd.insert(s.solde).values({ compteId, date: fin, soldeCents, documentId: id }).run()
  if (ouvertureCents != null) {
    const veille = new Date(debut + 'T12:00:00Z')
    veille.setUTCDate(veille.getUTCDate() - 1)
    bd.insert(s.solde).values({ compteId, date: veille.toISOString().slice(0, 10), soldeCents: ouvertureCents, documentId: id }).run()
  }
}
const MOIS = ['2026-09', '2026-10', '2026-11']
const etats = () => couverture(bd, MOIS, '2026-12-06').map((c) => `${c.mois} ${c.etat}${c.manquants.length ? ' ' + c.manquants.map((m) => m.compteId).join(',') : ''}`)

describe('couverture des relevés', () => {
  it('mois complet : chaque compte du flux a son relevé, même décalé du 26 au 25', () => {
    compte('cheques', 'cheques')
    compte('visa', 'carte')
    for (const [d, f] of [['2026-08-26', '2026-09-25'], ['2026-09-26', '2026-10-25'], ['2026-10-26', '2026-11-25'], ['2026-11-26', '2026-12-25']]) {
      releve('cheques', d, f)
      releve('visa', d, f)
    }
    expect(etats()).toEqual(['2026-09 complet', '2026-10 complet', '2026-11 complet'])
    const r = resumeCouverture(couverture(bd, MOIS, '2026-12-06'))
    expect(r).toMatchObject({ complets: 3, mesures: 3, total: 3, phrase: 'complet' })
  })

  it('mois avec un relevé de carte manquant : incomplet, et le résumé nomme la carte et le mois', () => {
    compte('cheques', 'cheques')
    compte('visa', 'carte', 'Visa familiale')
    for (const m of MOIS) releve('cheques', `${m}-01`, `${m}-${m === '2026-09' ? '30' : m === '2026-10' ? '31' : '30'}`)
    releve('visa', '2026-09-01', '2026-09-30')
    releve('visa', '2026-11-01', '2026-11-30')
    expect(etats()).toEqual(['2026-09 complet', '2026-10 incomplet visa', '2026-11 complet'])
    expect(resumeCouverture(couverture(bd, MOIS, '2026-12-06')).phrase).toBe('il manque Visa familiale de octobre 2026')
  })

  it('cycle pas fini : le relevé de fin novembre n’est pas encore dû, il est en attente, pas manquant (6 déc. 2026)', () => {
    compte('cheques', 'cheques', 'Chèques')
    compte('visa', 'carte', 'Visa')
    for (const [d, f] of [['2026-08-21', '2026-09-20'], ['2026-09-21', '2026-10-20'], ['2026-10-21', '2026-11-20']]) {
      releve('cheques', d, f)
      releve('visa', d, f)
    }
    const c = couverture(bd, MOIS, '2026-12-06')
    expect(c[2].etat).toBe('incomplet')
    expect(c[2].manquants.every((m) => m.attendu)).toBe(true)
    const r = resumeCouverture([c[2]])
    expect(r.attendus).toBe(2)
    expect(r.phrase).toBe('2 relevés pas encore arrivés pour novembre 2026 (leur cycle n’est pas fini)')
    // Le 5 janvier, le relevé du 20 décembre aurait dû arriver : il manque, il n'est plus « en attente ».
    expect(couverture(bd, MOIS, '2027-01-05')[2].manquants.some((m) => m.attendu)).toBe(false)
  })

  it('carte peu utilisée : pas de relevé un mois où le relevé suivant s’ouvre au solde du précédent (7 déc. 2026)', () => {
    compte('cheques', 'cheques')
    compte('visa', 'carte', 'Visa')
    for (const m of MOIS) releve('cheques', `${m}-01`, `${m}-${m === '2026-10' ? '31' : '30'}`)
    releve('visa', '2026-09-01', '2026-09-30', -4_500)
    releve('visa', '2026-11-01', '2026-11-30', -9_000, -4_500) // octobre : aucune opération, donc aucun relevé
    expect(etats()).toEqual(['2026-09 complet', '2026-10 complet', '2026-11 complet'])
    // Le solde a bougé entre les deux : un relevé manque vraiment.
    compte('mc', 'carte', 'Mastercard')
    releve('mc', '2026-09-01', '2026-09-30', -4_500)
    releve('mc', '2026-11-01', '2026-11-30', -9_000, -7_000)
    expect(etats()[1]).toBe('2026-10 incomplet mc')
  })

  it('« Ce relevé n’existe pas » : retenu, annulable, et le mois ne manque plus', () => {
    compte('cheques', 'cheques')
    compte('visa', 'carte', 'Visa')
    for (const m of MOIS) releve('cheques', `${m}-01`, `${m}-${m === '2026-10' ? '31' : '30'}`)
    releve('visa', '2026-09-01', '2026-09-30')
    releve('visa', '2026-11-01', '2026-11-30')
    expect(etats()[1]).toBe('2026-10 incomplet visa')
    marquerSansReleve(bd, { compteId: 'visa', mois: '2026-10' }, true, 'systeme', 'Visa')
    expect(relevesSansObjet(bd)).toEqual([{ compteId: 'visa', mois: '2026-10' }])
    expect(etats()[1]).toBe('2026-10 complet')
    marquerSansReleve(bd, { compteId: 'visa', mois: '2026-10' }, false, 'systeme', 'Visa')
    expect(etats()[1]).toBe('2026-10 incomplet visa')
  })

  it('les relevés pas encore dus ne comptent pas parmi ceux qui manquent', () => {
    compte('cheques', 'cheques', 'Chèques')
    compte('visa', 'carte', 'Visa')
    for (const [d, f] of [['2026-08-21', '2026-09-20'], ['2026-09-21', '2026-10-20'], ['2026-10-21', '2026-11-20']]) releve('cheques', d, f)
    releve('visa', '2026-08-21', '2026-09-20')
    releve('visa', '2026-10-21', '2026-11-20')
    const r = resumeCouverture(couverture(bd, MOIS, '2026-12-06'))
    // Le relevé de Visa du 21 sept. au 20 oct. manque vraiment (deux mois touchés) ; fin novembre : pas encore dus.
    expect(r.phrase).toBe('il manque Visa de 2 mois, et 2 relevés pas encore dus')
  })

  it('mois vide : aucun relevé d’aucun compte', () => {
    compte('cheques', 'cheques')
    releve('cheques', '2026-08-01', '2026-08-31')
    releve('cheques', '2026-10-01', '2026-10-31')
    releve('cheques', '2026-11-01', '2026-11-30')
    expect(etats()).toEqual(['2026-09 vide', '2026-10 complet', '2026-11 complet'])
    const r = resumeCouverture(couverture(bd, MOIS, '2026-12-06'))
    expect(r.mesures).toBe(2)
    expect(r.phrase).toBe('2 mois mesurés sur 3')
  })

  it('une carte à zéro sans relevé compte comme reçue', () => {
    compte('cheques', 'cheques')
    compte('visa', 'carte')
    for (const m of ['2026-08', ...MOIS]) releve('cheques', `${m}-01`, `${m}-${m === '2026-09' || m === '2026-11' ? '30' : '31'}`)
    releve('visa', '2026-08-01', '2026-08-31', 0)
    expect(etats()).toEqual(['2026-09 complet', '2026-10 complet', '2026-11 complet'])
  })

  it('un compte ouvert en cours de période ne manque pas avant son ouverture', () => {
    compte('cheques', 'cheques')
    compte('marge', 'marge')
    for (const m of MOIS) releve('cheques', `${m}-01`, `${m}-${m === '2026-10' ? '31' : '30'}`)
    releve('marge', '2026-10-01', '2026-10-31')
    releve('marge', '2026-11-01', '2026-11-30')
    expect(etats()).toEqual(['2026-09 complet', '2026-10 complet', '2026-11 complet'])
  })

  it('un compte inactif ou d’un autre type ne compte pas', () => {
    compte('cheques', 'cheques')
    compte('reer', 'reer')
    bd.insert(s.compte).values({ id: 'vieille', institution: 'Banque Exemple', nom: 'vieille', type: 'carte', actif: false }).run()
    releve('vieille', '2026-08-01', '2026-08-31')
    releve('reer', '2026-08-01', '2026-08-31')
    for (const m of MOIS) releve('cheques', `${m}-01`, `${m}-${m === '2026-10' ? '31' : '30'}`)
    expect(etats()).toEqual(['2026-09 complet', '2026-10 complet', '2026-11 complet'])
  })
})
