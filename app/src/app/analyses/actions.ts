'use server'
// Analyses : fixer ou retirer un budget, fixer l'objectif net d'un bien. Tout passe par le journal.
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { bd } from '@/lib/db'
import { idMembreCourant } from '@/lib/identite'
import { choisirPaiements, enregistrerBudget, enregistrerFrais, enregistrerObjectif, retirerBudget, retirerFrais, type FraisSaisi } from '@/lib/analyses'
import { lireLotFrais } from '@/lib/frais-lien'

async function qui(): Promise<string> {
  const id = await idMembreCourant()
  if (!id) throw new Error('Membre non reconnu.')
  return id
}

function retour(chemin: string, o: { ok?: string; erreur?: string; pour?: string }, ancre?: string): never {
  const p = new URLSearchParams(Object.entries(o).filter(([, v]) => v) as [string, string][])
  revalidatePath('/', 'layout')
  redirect(`${chemin}?${p}${ancre ? `#${ancre}` : ''}`)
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

const cheminBien = (bien: string) => `/analyses/${bien === 'duplex' ? 'duplex' : 'chalet'}`

/** Ajouter, modifier ou retirer un frais d'un bien. */
export async function fraisAction(f: FormData) {
  const q = await qui()
  const bien = String(f.get('bien') ?? '')
  const id = String(f.get('id') ?? '') || undefined
  const chemin = cheminBien(bien)
  if (f.get('retirer') && id) {
    retirerFrais(bd(), id, q)
    retour(chemin, { ok: 'Frais retiré.' })
  }
  const montantCents = dollars(f.get('montant'))
  if (Number.isNaN(montantCents)) retour(chemin, { erreur: 'Montant illisible.' })
  try {
    enregistrerFrais(bd(), bien, { id, nom: String(f.get('nom') ?? ''), montantCents, periode: f.get('periode') === 'mois' ? 'mois' : 'an', motif: String(f.get('motif') ?? '') || null }, q)
  } catch (e) {
    retour(chemin, { erreur: message(e) })
  }
  retour(chemin, { ok: id ? 'Frais modifié.' : 'Frais ajouté.' })
}

/** Enregistrer d'un coup les frais proposés par un lien (« ?frais=… »), après les avoir vus à l'écran. */
export async function fraisLotAction(f: FormData) {
  const q = await qui()
  const bien = String(f.get('bien') ?? '')
  const chemin = cheminBien(bien)
  const lot: FraisSaisi[] | null = lireLotFrais(String(f.get('lot') ?? ''))
  if (!lot?.length) retour(chemin, { erreur: 'Liste de frais illisible.' })
  try {
    for (const x of lot!) enregistrerFrais(bd(), bien, x, q)
  } catch (e) {
    retour(chemin, { erreur: message(e) })
  }
  retour(chemin, { ok: `${lot!.length} frais enregistrés.` })
}

/** Vos choix de paiements pour un frais : cochés = liés ; décochés = exclus s'ils étaient comptés d'eux-mêmes. */
export async function paiementsAction(f: FormData) {
  const q = await qui()
  const bien = String(f.get('bien') ?? '')
  const id = String(f.get('id') ?? '')
  const chemin = cheminBien(bien)
  const montres = f.getAll('montre').map(String)
  const coches = f.getAll('coche').map(String)
  let n = 0
  try {
    n = choisirPaiements(bd(), id, montres, coches, q)
  } catch (e) {
    retour(chemin, { erreur: message(e), pour: id }, `frais-${id}`)
  }
  retour(chemin, { ok: n ? `${n} choix de paiement enregistré${n > 1 ? 's' : ''}.` : 'Rien n’a changé.', pour: id }, `frais-${id}`)
}
