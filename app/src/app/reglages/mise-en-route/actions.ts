'use server'
// Mise en route : chaque étape s'enregistre seule, au journal (donc annulable), puis mène à la suivante.
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { bd } from '@/lib/db'
import { idMembreCourant } from '@/lib/identite'
import { construireBase, ecrireHypotheses, lireHypotheses } from '@/lib/simulateur/base'
import { hypothesesDuFormulaire } from '@/lib/simulateur/hypotheses-io'
import { appliquerChangementsDettes, confirmerEtape, dettesDuFormulaire, estEtape, ETAPES, lienEtape } from '@/lib/mise-en-route'

function retour(chemin: string, o: { ok?: string; erreur?: string }): never {
  const p = new URLSearchParams(Object.entries(o).filter(([, v]) => v) as [string, string][])
  revalidatePath('/', 'layout')
  redirect(`${chemin}?${p}`)
}

export async function enregistrerEtapeAction(f: FormData) {
  const q = await idMembreCourant()
  const etape = String(f.get('etape') ?? '')
  if (!estEtape(etape)) retour('/reglages/mise-en-route', { erreur: 'Étape inconnue.' })
  const lien = lienEtape(etape)
  if (!q) retour(lien, { erreur: 'Membre non reconnu.' })
  const t = bd()
  const i = ETAPES.findIndex((e) => e.cle === etape)
  let changes = 0
  try {
    t.transaction((tx) => {
      const x = tx as unknown as typeof t
      const avant = lireHypotheses(x)
      const apres = hypothesesDuFormulaire(f, avant)
      if (JSON.stringify(apres) !== JSON.stringify(avant)) {
        ecrireHypotheses(x, apres, q!, `Mise en route : « ${ETAPES[i].titre} »`)
        changes++
      }
      if (etape === 'dettes') {
        const b = construireBase(x)
        if (b) changes += appliquerChangementsDettes(x, dettesDuFormulaire(f, b.dettes), q!)
      }
      confirmerEtape(x, etape, q!)
    })
  } catch (e) {
    retour(lien, { erreur: e instanceof Error ? e.message : 'Échec de l’enregistrement.' })
  }
  const suivante = ETAPES[i + 1]
  const ok = changes ? `« ${ETAPES[i].titre} » est enregistrée : la projection en tient compte.` : `« ${ETAPES[i].titre} » est confirmée, rien n’a changé.`
  retour(suivante ? lienEtape(suivante.cle) : '/reglages/mise-en-route', { ok })
}
