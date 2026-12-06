'use server'
// Patrimoine : scénarios du simulateur, hypothèses. Tout passe par le journal.
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { bd } from '@/lib/db'
import { idMembreCourant } from '@/lib/identite'
import { construireBase, ecrireHypotheses, lireHypotheses } from '@/lib/simulateur/base'
import { appliquerDettes, hypothesesDuFormulaire, lireLien, verifierDettes, verifierHypotheses } from '@/lib/simulateur/hypotheses-io'
import { enregistrerScenario, retirerScenario, type Leviers } from '@/lib/simulateur/scenarios'

async function qui(): Promise<string> {
  const id = await idMembreCourant()
  if (!id) throw new Error('Membre non reconnu.')
  return id
}

function retour(chemin: string, o: { ok?: string; erreur?: string }): never {
  const p = new URLSearchParams(Object.entries(o).filter(([, v]) => v) as [string, string][])
  revalidatePath('/', 'layout')
  redirect(`${chemin}${chemin.endsWith('?') || chemin.endsWith('&') ? '' : '?'}${p}`)
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'Échec de l’enregistrement.')

/** Le simulateur, sur la question d'où vient le formulaire. */
const simulateur = (f: FormData) => {
  const question = String(f.get('question') ?? '')
  return /^[a-z]{1,20}$/.test(question) ? `/patrimoine/simulateur?question=${question}&` : '/patrimoine/simulateur?'
}

export async function scenarioAction(f: FormData) {
  const q = await qui()
  const b = construireBase(bd())
  if (!b) retour(simulateur(f), { erreur: 'Aucun relevé : rien à simuler.' })
  try {
    const leviers = JSON.parse(String(f.get('leviers') ?? '')) as Leviers
    if (!leviers || typeof leviers !== 'object' || !leviers.cibles) throw new Error('Leviers illisibles.')
    enregistrerScenario(bd(), b!.base, String(f.get('nom') ?? ''), leviers, q)
  } catch (e) {
    retour(simulateur(f), { erreur: message(e) })
  }
  retour(simulateur(f), { ok: 'Scénario enregistré : il est parmi les scénarios.' })
}

export async function retirerScenarioAction(f: FormData) {
  const q = await qui()
  retirerScenario(bd(), String(f.get('id') ?? ''), q)
  retour(simulateur(f), { ok: 'Scénario retiré.' })
}

export async function hypothesesAction(f: FormData) {
  const q = await qui()
  try {
    ecrireHypotheses(bd(), hypothesesDuFormulaire(f, lireHypotheses(bd())), q)
  } catch (e) {
    retour('/patrimoine/hypotheses', { erreur: message(e) })
  }
  retour('/patrimoine/hypotheses', { ok: 'Hypothèses enregistrées : le simulateur les utilise déjà.' })
}

/** Reprendre des hypothèses d'un fichier collé ou d'un lien (« ?import=… »), après les avoir vues à l'écran. */
export async function importerHypothesesAction(f: FormData) {
  const q = await qui()
  try {
    const lien = String(f.get('lien') ?? '')
    const brut = lien ? lireLien(lien) : (() => {
      const j = JSON.parse(String(f.get('json') ?? ''))
      return { hypotheses: verifierHypotheses(j), dettes: verifierDettes(j?.dettes) }
    })()
    if (!brut) throw new Error('Le lien d’hypothèses est illisible.')
    ecrireHypotheses(bd(), brut.hypotheses, q, 'Hypothèses du simulateur reprises')
    appliquerDettes(bd(), brut.dettes, q)
  } catch (e) {
    retour('/patrimoine/hypotheses', { erreur: e instanceof SyntaxError ? 'Fichier d’hypothèses illisible (JSON).' : message(e) })
  }
  retour('/patrimoine/hypotheses', { ok: 'Hypothèses reprises : relisez-les ci-dessous.' })
}
