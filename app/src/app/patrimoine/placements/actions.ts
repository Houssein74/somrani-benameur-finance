'use server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { bd } from '@/lib/db'
import { idMembreCourant } from '@/lib/identite'
import { effacerCleCours, enregistrerCleCours, mettreAJourCours } from '@/lib/documents/cours'

function retour(o: { ok?: string; erreur?: string }): never {
  revalidatePath('/', 'layout')
  redirect(`/patrimoine/placements?${new URLSearchParams(Object.entries(o).filter(([, v]) => v) as [string, string][])}`)
}
async function membre() {
  if (!(await idMembreCourant())) throw new Error('Membre non reconnu.')
}

export async function cleCoursAction(f: FormData) {
  await membre()
  if (f.get('effacer')) {
    effacerCleCours()
    retour({ ok: 'Clé Twelve Data effacée : les titres gardent la valeur de leur dernier relevé.' })
  }
  try {
    enregistrerCleCours(String(f.get('cle') ?? ''))
  } catch (e) {
    retour({ erreur: e instanceof Error ? e.message : 'Clé refusée.' })
  }
  retour({ ok: 'Clé enregistrée. Les cours seront mis à jour ce soir à 18 h, ou maintenant avec le bouton.' })
}

export async function coursAction() {
  await membre()
  // Au-delà de 8 titres, la mise à jour attend une minute entre deux paquets : elle se fait alors ce soir.
  const e = await mettreAJourCours(bd(), { pause: 0 })
  retour(e.ok ? { ok: `Cours à jour : ${e.message}.` } : { erreur: `Mise à jour incomplète : ${e.message}.` })
}
