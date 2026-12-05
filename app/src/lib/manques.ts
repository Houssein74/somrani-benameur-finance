// « Ce qui manque » : les relevés attendus et pas reçus, compte par compte, selon le rythme réel de chaque type de compte.
// Un compte chèques, une carte ou une marge a un relevé chaque mois ; un placement, au moins chaque trimestre (chaque
// mois s'il y a eu de l'activité) ; un prêt ou une hypothèque, au moins une fois par an. Un relevé de placement ou de
// prêt n'est souvent qu'un solde à une date : on compare donc les dates de fin, pas des périodes qui se touchent.
import { and, asc, eq, isNotNull } from 'drizzle-orm'
import type { BD } from './db'
import * as s from './db/schema'

export type Manque = { compteId: string; compte: string; type: 'trou' | 'attendu' | 'aucun'; du?: string; au?: string; attenduLe?: string }

type Rythme = { pas: number; trou: number; delai: number; nom: string }
/** pas : écart normal entre deux relevés ; trou : écart au-delà duquel un relevé manque ; delai : retard toléré. */
export const RYTHMES: Record<string, Rythme> = {
  mensuel: { pas: 31, trou: 45, delai: 10, nom: 'chaque mois' },
  trimestriel: { pas: 92, trou: 100, delai: 30, nom: 'au moins chaque trimestre' },
  annuel: { pas: 366, trou: 400, delai: 45, nom: 'au moins chaque année' },
}
export function rythmeDe(type: string): Rythme {
  if (type === 'cheques' || type === 'carte' || type === 'marge') return RYTHMES.mensuel
  if (type === 'hypotheque' || type === 'pret') return RYTHMES.annuel
  return RYTHMES.trimestriel
}

function jour(d: string, n: number) {
  const x = new Date(d + 'T12:00:00Z')
  x.setUTCDate(x.getUTCDate() + n)
  return x.toISOString().slice(0, 10)
}
const ecart = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86_400_000)

export function relevesManquants(bd: BD, aujourdhui = new Date().toISOString().slice(0, 10)): Manque[] {
  const cs = bd.select().from(s.compte).where(and(eq(s.compte.actif, true), eq(s.compte.releveAttendu, true))).orderBy(asc(s.compte.institution), asc(s.compte.nom)).all()
  const res: Manque[] = []
  for (const c of cs) {
    const r = rythmeDe(c.type)
    // Un relevé : la fin de sa période et le solde qu'il donne à cette date.
    const releves = bd
      .selectDistinct({ debut: s.document.periodeDebut, fin: s.document.periodeFin, solde: s.solde.soldeCents, date: s.solde.date })
      .from(s.solde)
      .innerJoin(s.document, eq(s.document.id, s.solde.documentId))
      .where(and(eq(s.solde.compteId, c.id), eq(s.document.statut, 'publie'), isNotNull(s.document.periodeFin)))
      .orderBy(asc(s.document.periodeFin))
      .all()
    const fins = [...new Map(releves.map((x) => [x.fin!, x])).values()]
    const nom = `${c.institution} ${c.nom}${c.derniers4 ? ` ··${c.derniers4}` : ''}`
    if (!fins.length) {
      // Un prêt suivi par un solde saisi à la main n'attend aucun relevé ; un compte courant, si.
      const aLaMain = bd.select().from(s.solde).where(eq(s.solde.compteId, c.id)).get()
      if (r === RYTHMES.mensuel && !aLaMain) res.push({ compteId: c.id, compte: nom, type: 'aucun' })
      continue
    }
    // Une carte à zéro ne reçoit pas de relevé tant qu'il n'y a pas d'activité (RBC, par exemple).
    const sansActivite = (x: (typeof fins)[number]) => c.type === 'carte' && x.solde === 0
    for (let i = 1; i < fins.length; i++) {
      const a = fins[i - 1]
      const b = fins[i]
      if (ecart(a.fin!, b.fin!) <= r.trou || sansActivite(a)) continue
      const du = jour(a.fin!, 1)
      const finTrou = b.debut && b.debut > a.fin! ? jour(b.debut, -1) : jour(b.fin!, -r.pas)
      res.push({ compteId: c.id, compte: nom, type: 'trou', du, au: finTrou < du ? du : finTrou })
    }
    const der = fins[fins.length - 1]
    const attenduLe = jour(der.fin!, r.pas)
    if (!sansActivite(der) && jour(attenduLe, r.delai) < aujourdhui) res.push({ compteId: c.id, compte: nom, type: 'attendu', du: jour(der.fin!, 1), attenduLe })
  }
  return res
}
