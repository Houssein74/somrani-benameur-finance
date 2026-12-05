'use server'
// Réglages › Accès : créer (affiché une fois) ou révoquer le jeton MCP.
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { idMembreCourant } from '@/lib/identite'
import { creerJeton, revoquerJeton } from '@/lib/mcp/jeton'

export type EtatNouveauJeton = { jeton?: string; erreur?: string }

export async function nouveauJetonAction(_avant: EtatNouveauJeton): Promise<EtatNouveauJeton> {
  const m = await idMembreCourant()
  if (!m) return { erreur: 'Membre non reconnu.' }
  try {
    const jeton = creerJeton(m)
    console.log(`[mcp] nouveau jeton créé par ${m}`)
    revalidatePath('/reglages/acces')
    return { jeton }
  } catch (e) {
    return { erreur: `Le jeton n’a pas pu être créé : ${e instanceof Error ? e.message : 'erreur inconnue'}` }
  }
}

export async function revoquerJetonAction() {
  const m = await idMembreCourant()
  if (!m) throw new Error('Membre non reconnu.')
  revoquerJeton()
  console.log(`[mcp] jeton révoqué par ${m}`)
  revalidatePath('/reglages/acces')
  redirect(`/reglages/acces?ok=${encodeURIComponent('Jeton révoqué : Claude Desktop ne peut plus lire Boussole.')}`)
}
