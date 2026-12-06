'use server'
// Écran « Classer » : demander à Claude les marchands inconnus, ou choisir vous-même la catégorie d'un marchand.
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { bd } from '@/lib/db'
import { choisirCategorie, demanderClassement } from '@/lib/ia/categoriser'
import { lireCle } from '@/lib/ia/cle'
import { idMembreCourant } from '@/lib/identite'
import { reveiller } from '@/lib/ingestion/file'

function retour(o: { ok?: string; erreur?: string }, ancre = ''): never {
  revalidatePath('/', 'layout')
  redirect(`/classer?${new URLSearchParams(o as Record<string, string>)}${ancre}`)
}

async function qui(): Promise<string> {
  const id = await idMembreCourant()
  if (!id) throw new Error('Membre non reconnu.')
  return id
}

export async function demanderAClaudeAction() {
  await qui()
  if (!lireCle()) retour({ erreur: 'Ajoutez d’abord la clé Claude dans Réglages › Claude.' })
  demanderClassement(bd())
  reveiller()
  retour({ ok: 'Claude classe les marchands en arrière-plan. Rafraîchissez la page dans une minute ou deux.' })
}

/** Les propositions d'un lien, revues à l'écran : chaque marchand coché prend la catégorie choisie. */
export async function choisirPlusieursAction(f: FormData) {
  const membre = await qui()
  let marchands = 0
  let ops = 0
  try {
    for (const id of f.getAll('marchand').map(String)) {
      const cat = String(f.get(`categorie:${id}`) ?? '')
      if (!cat) continue
      ops += choisirCategorie(bd(), id, cat, membre)
      marchands++
    }
  } catch (e) {
    retour({ erreur: e instanceof Error ? e.message : 'Échec de l’enregistrement.' })
  }
  retour({ ok: `${marchands} marchand(s) classé(s) : ${ops} opération(s) suivent ces choix, et les prochaines aussi.` })
}

export async function choisirAction(f: FormData) {
  const membre = await qui()
  const id = String(f.get('marchand') ?? '')
  const cat = String(f.get('categorie') ?? '')
  let n: number
  try {
    n = choisirCategorie(bd(), id, cat || null, membre)
  } catch (e) {
    retour({ erreur: e instanceof Error ? e.message : 'Échec de l’enregistrement.' })
  }
  retour({ ok: `Enregistré : ${n} opération(s) suivent ce choix, et les prochaines aussi.` }, `#m-${id}`)
}
