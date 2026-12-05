'use server'
// Analyses : fixer ou retirer un budget, fixer l'objectif net d'un bien. Tout passe par le journal.
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { bd } from '@/lib/db'
import { idMembreCourant } from '@/lib/identite'
import { enregistrerBudget, enregistrerObjectif, retirerBudget } from '@/lib/analyses'

async function qui(): Promise<string> {
  const id = await idMembreCourant()
  if (!id) throw new Error('Membre non reconnu.')
  return id
}

function retour(chemin: string, o: { ok?: string; erreur?: string }): never {
  const p = new URLSearchParams(Object.entries(o).filter(([, v]) => v) as [string, string][])
  revalidatePath('/', 'layout')
  redirect(`${chemin}?${p}`)
}

/** « 2 200 », « 2200,50 », « 2 200 $ » → cents. */
function dollars(v: FormDataEntryValue | null): number | null {
  const t = String(v ?? '').replace(/[\s  $]/g, '').replace(',', '.')
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'Échec de l’enregistrement.')

export async function budgetAction(f: FormData) {
  const q = await qui()
  const categorieId = String(f.get('categorie') ?? '')
  const periode = f.get('periode') === 'an' ? 'an' : 'mois'
  const montantCents = dollars(f.get('montant'))
  const retirer = Boolean(f.get('retirer'))
  try {
    if (retirer) retirerBudget(bd(), categorieId, q)
    else {
      if (montantCents == null || Number.isNaN(montantCents)) throw new Error('Montant illisible.')
      enregistrerBudget(bd(), { categorieId, periode, montantCents }, q)
    }
  } catch (e) {
    retour('/analyses/budget', { erreur: message(e) })
  }
  retour('/analyses/budget', { ok: retirer ? 'Budget retiré.' : 'Budget enregistré.' })
}

export async function objectifAction(f: FormData) {
  const q = await qui()
  const bien = String(f.get('bien') ?? '')
  const chemin = `/analyses/${bien === 'duplex' ? 'duplex' : 'chalet'}`
  const cents = dollars(f.get('montant'))
  if (Number.isNaN(cents)) retour(chemin, { erreur: 'Montant illisible.' })
  try {
    enregistrerObjectif(bd(), bien, cents || null, q)
  } catch (e) {
    retour(chemin, { erreur: message(e) })
  }
  retour(chemin, { ok: cents ? 'Objectif enregistré.' : 'Objectif retiré.' })
}
