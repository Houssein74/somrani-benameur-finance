'use server'
// Analyses : fixer ou retirer un budget, fixer l'objectif net d'un bien, figer le plan. Tout passe par le journal.
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { bd } from '@/lib/db'
import { idMembreCourant } from '@/lib/identite'
import { choisirPaiements, enregistrerBudget, enregistrerFrais, enregistrerObjectif, retirerBudget, retirerFrais, type FraisSaisi } from '@/lib/analyses'
import { lireLotFrais } from '@/lib/frais-lien'
import { enregistrerImpotBien, enregistrerRapportAirbnb, lireRapportAirbnb } from '@/lib/chalet-impot'
import { figerPlan } from '@/lib/aujourdhui/sources-plan'

async function qui(): Promise<string> {
  const id = await idMembreCourant()
  if (!id) throw new Error('Membre non reconnu.')
  return id
}

function retour(chemin: string, o: { ok?: string; erreur?: string; pour?: string }, ancre?: string): never {
  const p = new URLSearchParams(Object.entries(o).filter(([, v]) => v) as [string, string][])
  revalidatePath('/', 'layout')
  redirect(`${chemin}${chemin.includes('?') ? '&' : '?'}${p}${ancre ? `#${ancre}` : ''}`)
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

/** « Proposer des budgets » : chaque catégorie cochée est enregistrée avec son montant et sa période. */
export async function budgetsProposesAction(f: FormData) {
  const q = await qui()
  const cats = f.getAll('cat').map(String)
  let n = 0
  try {
    if (!cats.length) throw new Error('Cochez au moins un budget.')
    bd().transaction((t) => {
      for (const c of cats) {
        const montantCents = dollars(f.get(`montant-${c}`))
        if (montantCents == null || Number.isNaN(montantCents) || montantCents <= 0) throw new Error('Un montant est illisible.')
        enregistrerBudget(t as unknown as ReturnType<typeof bd>, { categorieId: c, periode: f.get(`periode-${c}`) === 'an' ? 'an' : 'mois', montantCents }, q)
        n++
      }
    })
  } catch (e) {
    retour('/analyses/budget', { erreur: message(e) })
  }
  retour('/analyses/budget', { ok: n > 1 ? `${n} budgets enregistrés.` : 'Budget enregistré.' })
}

export async function objectifAction(f: FormData) {
  const q = await qui()
  const bien = String(f.get('bien') ?? '')
  const chemin = cheminBien(bien)
  const cents = dollars(f.get('montant'))
  if (Number.isNaN(cents)) retour(chemin, { erreur: 'Montant illisible.' })
  try {
    enregistrerObjectif(bd(), bien, cents || null, q)
  } catch (e) {
    retour(chemin, { erreur: message(e) })
  }
  retour(chemin, { ok: cents ? 'Objectif enregistré.' : 'Objectif retiré.' })
}

/** « Nos immeubles », ouvert sur le bien. */
const cheminBien = (bien: string) => `/analyses/immeubles?bien=${bien === 'duplex' ? 'duplex' : 'chalet'}`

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

/** Usage locatif et taux marginal, depuis le panneau Impôt d'un bien. */
export async function impotAction(f: FormData) {
  const q = await qui()
  const bien = String(f.get('bien') ?? 'chalet')
  const chemin = cheminBien(bien)
  const pct = (v: FormDataEntryValue | null) => {
    const t = String(v ?? '').replace(/[\s %]/g, '').replace(',', '.')
    return t ? Number(t) : null
  }
  try {
    enregistrerImpotBien(bd(), { bienId: bien, usagePct: pct(f.get('usage')), tauxMarginal: pct(f.get('taux')) }, q)
  } catch (e) {
    retour(chemin, { erreur: message(e) }, 'impot')
  }
  retour(chemin, { ok: 'Enregistré.' }, 'impot')
}

/** Le rapport des transactions d'Airbnb (CSV) : ses frais de service sont reconstitués. */
export async function rapportAirbnbAction(f: FormData) {
  const q = await qui()
  const fichier = f.get('fichier')
  let n = 0
  try {
    if (!(fichier instanceof File) || !fichier.size) throw new Error('Choisissez le fichier CSV du rapport.')
    if (fichier.size > 5_000_000) throw new Error('Ce fichier est trop gros pour un rapport Airbnb.')
    n = enregistrerRapportAirbnb(bd(), lireRapportAirbnb(await fichier.text()), q)
  } catch (e) {
    retour(cheminBien('chalet'), { erreur: message(e) }, 'impot')
  }
  retour(cheminBien('chalet'), { ok: `${n} réservation${n > 1 ? 's' : ''} lue${n > 1 ? 's' : ''} : les frais Airbnb sont reconstitués.` }, 'impot')
}

/** Notre plan (C6) : « Figer le plan » ou « Refaire le plan », journalisés (annulables). */
export async function planAction(f: FormData) {
  const q = await qui()
  const refaire = f.get('mode') === 'refaire'
  try {
    figerPlan(bd(), q)
  } catch (e) {
    retour('/analyses/plan', { erreur: message(e) })
  }
  retour('/analyses/plan', { ok: refaire ? 'Plan refait : les cibles partent des relevés d’aujourd’hui.' : 'Plan figé : chaque mois clos et complet est maintenant comparé à sa cible.' })
}
