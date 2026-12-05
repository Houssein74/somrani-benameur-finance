'use server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { bd } from '@/lib/db'
import { idMembreCourant } from '@/lib/identite'
import { changerArticle, marquerRetour, separerSelonArticles } from '@/lib/documents/amazon-ecran'

async function qui(): Promise<string> {
  const id = await idMembreCourant()
  if (!id) throw new Error('Membre non reconnu.')
  return id
}
const message = (e: unknown) => (e instanceof Error ? e.message : 'Échec de l’enregistrement.')
function retour(o: { ok?: string; erreur?: string }, ancre: string): never {
  revalidatePath('/', 'layout')
  redirect(`/transactions/amazon?${new URLSearchParams(Object.entries(o).filter(([, v]) => v) as [string, string][])}#${ancre}`)
}
const ou = (v: FormDataEntryValue | null) => (String(v ?? '') || null)

export async function articleAction(f: FormData) {
  const m = await qui()
  const ancre = String(f.get('ancre') ?? '')
  try {
    const bien = ou(f.get('bien'))
    changerArticle(bd(), String(f.get('id') ?? ''), { categorieId: ou(f.get('categorie')), bienId: bien === 'famille' ? null : bien, etiquetteId: ou(f.get('etiquette')) }, m)
    const retourne = String(f.get('retour') ?? '').trim()
    if (f.has('retour')) marquerRetour(bd(), String(f.get('id') ?? ''), retourne || null, m)
  } catch (e) {
    retour({ erreur: message(e) }, ancre)
  }
  retour({ ok: 'Article enregistré.' }, ancre)
}

export async function separerAction(f: FormData) {
  const m = await qui()
  const ancre = String(f.get('ancre') ?? '')
  let n = 0
  try {
    n = separerSelonArticles(bd(), String(f.get('op') ?? ''), m)
  } catch (e) {
    retour({ erreur: message(e) }, ancre)
  }
  retour({ ok: `Débit séparé en ${n} catégories, selon ses articles.` }, ancre)
}
