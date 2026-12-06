'use server'
// Rejeu d'Aujourd'hui : lance les détecteurs lundi par lundi sur 52 semaines, sur une copie de la base.
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { idMembreCourant } from '@/lib/identite'
import { rejouerEtGarder } from '@/lib/aujourdhui/rejeu'
import { aujourdhuiLocal } from '@/lib/aujourdhui/dates'

export async function rejouerAction() {
  if (!(await idMembreCourant())) throw new Error('Membre non reconnu.')
  let q: string
  try {
    const r = rejouerEtGarder(aujourdhuiLocal())
    q = `ok=${encodeURIComponent(`Rejeu terminé en ${Math.max(1, Math.round(r.dureeMs / 1000))} s.`)}`
  } catch (e) {
    q = `erreur=${encodeURIComponent(`Le rejeu n’a pas abouti : ${e instanceof Error ? e.message : 'erreur inconnue'}`)}`
  }
  revalidatePath('/reglages/detecteurs/rejeu')
  redirect(`/reglages/detecteurs/rejeu?${q}`)
}
