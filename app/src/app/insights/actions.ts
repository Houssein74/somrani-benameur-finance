'use server'
// Gestes sur les éléments d'Aujourd'hui et d'Insights : c'est fait, ne plus montrer ce genre de chose, rouvrir ;
// rappels datés. Chaque geste passe par le journal et s'annule dans Réglages › Système.
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { bd } from '@/lib/db'
import { idMembreCourant } from '@/lib/identite'
import { ignorerGenre, marquerFait, rouvrir } from '@/lib/aujourdhui/moteur'
import { ajouterRappel, lireLotRappels, retirerRappel } from '@/lib/rappels/rappels'

async function qui(): Promise<string> {
  const id = await idMembreCourant()
  if (!id) throw new Error('Membre non reconnu.')
  return id
}
const message = (e: unknown) => (e instanceof Error ? e.message : 'Échec de l’enregistrement.')

/** Revient à l'écran d'où vient le geste (Aujourd'hui ou Insights), avec un message. */
function retour(f: FormData, o: { ok?: string; erreur?: string }): never {
  const r = String(f.get('retour') ?? '/')
  const chemin = r === '/' || r.startsWith('/insights') ? r.split('?')[0] : '/'
  const q = new URLSearchParams(r.includes('?') ? r.split('?')[1] : '')
  q.delete('ok')
  q.delete('erreur')
  for (const [k, v] of Object.entries(o)) if (v) q.set(k, v)
  revalidatePath('/', 'layout')
  redirect(`${chemin}${q.size ? `?${q}` : ''}`)
}

export async function faitAction(f: FormData) {
  const m = await qui()
  try {
    marquerFait(bd(), String(f.get('id') ?? ''), m)
  } catch (e) {
    retour(f, { erreur: message(e) })
  }
  retour(f, { ok: 'C’est noté. Vous pouvez l’annuler dans Réglages › Système.' })
}

export async function ignorerAction(f: FormData) {
  const m = await qui()
  try {
    ignorerGenre(bd(), String(f.get('id') ?? ''), m)
  } catch (e) {
    retour(f, { erreur: message(e) })
  }
  retour(f, { ok: 'Compris : ce genre d’élément comptera moitié moins. Réglable dans Réglages › Détecteurs.' })
}

export async function rouvrirAction(f: FormData) {
  const m = await qui()
  try {
    rouvrir(bd(), String(f.get('id') ?? ''), m)
  } catch (e) {
    retour(f, { erreur: message(e) })
  }
  retour(f, { ok: 'Rouvert.' })
}

const cents = (v: FormDataEntryValue | null) => {
  const t = String(v ?? '').replace(/[\s  $]/g, '').replace(',', '.')
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) ? Math.round(n * 100) : NaN
}

export async function ajouterRappelAction(f: FormData) {
  const m = await qui()
  try {
    ajouterRappel(bd(), { titre: String(f.get('titre') ?? ''), date: String(f.get('date') ?? ''), montantCents: cents(f.get('montant')), note: String(f.get('note') ?? '') || null }, m)
  } catch (e) {
    retour(f, { erreur: message(e) })
  }
  retour(f, { ok: 'Rappel ajouté : il apparaîtra dans Aujourd’hui 30 jours avant sa date.' })
}

/** Le lot venu d'un lien « ?rappels=… », après votre clic. */
export async function ajouterLotRappelsAction(f: FormData) {
  const m = await qui()
  const lot = lireLotRappels(String(f.get('lot') ?? ''))
  if (!lot) retour(f, { erreur: 'Le lien de rappels est illisible.' })
  try {
    for (const r of lot!) ajouterRappel(bd(), r, m)
  } catch (e) {
    retour(f, { erreur: message(e) })
  }
  retour(f, { ok: `${lot!.length} rappel(s) ajouté(s).` })
}

export async function retirerRappelAction(f: FormData) {
  const m = await qui()
  try {
    retirerRappel(bd(), String(f.get('id') ?? ''), m)
  } catch (e) {
    retour(f, { erreur: message(e) })
  }
  retour(f, { ok: 'Rappel retiré.' })
}
