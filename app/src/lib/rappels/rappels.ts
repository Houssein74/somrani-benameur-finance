// Les rappels datés que vous ajoutez (cotisation REEE, renouvellement, rendez-vous) : le détecteur Échéance les montre
// 30 jours avant, jusqu'à « C'est fait ». Un lien « ?rappels=Titre|AAAA-MM-JJ|montant|note;… » peut remplir le
// formulaire ; rien n'est enregistré avant votre clic.
import crypto from 'node:crypto'
import { asc, eq, isNull } from 'drizzle-orm'
import type { BD } from '../db'
import * as s from '../db/schema'
import { creer, modifier, supprimer, type Qui } from '../journal'

export type RappelSaisi = { titre: string; date: string; montantCents: number | null; note: string | null; lien?: string | null }

const DATE = /^(19[5-9]\d|20\d\d)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

export function valider(r: RappelSaisi): string | null {
  if (!r.titre.trim() || r.titre.length > 120) return 'Donnez un titre de 120 caractères au plus.'
  if (!DATE.test(r.date)) return 'Choisissez une date avec le calendrier.'
  if (r.montantCents != null && (!Number.isFinite(r.montantCents) || r.montantCents < 0)) return 'Le montant doit être positif.'
  if ((r.note ?? '').length > 300) return 'La note est trop longue (300 caractères au plus).'
  if (r.lien && !r.lien.startsWith('/')) return 'Le lien doit mener à un écran de Boussole.'
  return null
}

export function rappelsOuverts(bd: BD) {
  return bd.select().from(s.rappel).where(isNull(s.rappel.faitLe)).orderBy(asc(s.rappel.date)).all()
}
export function rappelsFaits(bd: BD) {
  return bd.select().from(s.rappel).all().filter((r) => r.faitLe).sort((a, b) => b.faitLe!.localeCompare(a.faitLe!))
}

export function ajouterRappel(bd: BD, r: RappelSaisi, qui: Qui, source: 'vous' | 'mcp' | 'systeme' = 'vous'): string {
  const err = valider(r)
  if (err) throw new Error(err)
  const id = crypto.randomUUID()
  creer(bd, 'rappel', { id, titre: r.titre.trim(), date: r.date, montantCents: r.montantCents, note: r.note?.trim() || null, lien: r.lien ?? null, source, creePar: qui, creeLe: new Date().toISOString() }, qui, `Rappel : ${r.titre.trim()} (${r.date})`)
  return id
}

export function modifierRappel(bd: BD, id: string, r: RappelSaisi, qui: Qui) {
  const err = valider(r)
  if (err) throw new Error(err)
  modifier(bd, 'rappel', id, { titre: r.titre.trim(), date: r.date, montantCents: r.montantCents, note: r.note?.trim() || null }, qui, `Rappel modifié : ${r.titre.trim()}`)
}

export function retirerRappel(bd: BD, id: string, qui: Qui) {
  const r = bd.select().from(s.rappel).where(eq(s.rappel.id, id)).get()
  if (!r) throw new Error('Rappel introuvable.')
  supprimer(bd, 'rappel', id, qui, `Rappel retiré : ${r.titre}`)
}

/** « Cotisation REEE|2026-12-31|2500|note;… » → les rappels lus, ou null si une ligne est illisible. */
export function lireLotRappels(v: string): RappelSaisi[] | null {
  const lignes = v.split(';').map((x) => x.trim()).filter(Boolean)
  if (!lignes.length || lignes.length > 20) return null
  const lot: RappelSaisi[] = []
  for (const l of lignes) {
    const [titre = '', date = '', m = '', note = ''] = l.split('|').map((x) => x.trim())
    const t = m.replace(/[\s  $]/g, '').replace(',', '.')
    const n = t ? Number(t) : null
    const r = { titre, date, montantCents: n == null || !Number.isFinite(n) ? null : Math.round(n * 100), note: note || null }
    if (valider(r) || (t && !Number.isFinite(n))) return null
    lot.push(r)
  }
  return lot
}
