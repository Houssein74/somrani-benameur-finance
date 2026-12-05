// File de tâches : chaque document déposé est lu en arrière-plan, un à la fois, dans le serveur lui-même ;
// le classement des nouveaux marchands par Claude passe par la même file.
// La file vit dans SQLite : un redémarrage reprend les tâches là où elles étaient.
import { and, asc, eq } from 'drizzle-orm'
import { bd as base, type BD } from '../db'
import * as s from '../db/schema'
import { traiterDocument } from './pipeline'
import { categoriserMarchands, TACHE_CLASSER } from '../ia/categoriser'

const ESSAIS_MAX = 3
type Etat = { minuterie: ReturnType<typeof setInterval> | null; occupe: boolean }
const g = globalThis as { __boussoleFile?: Etat }
const etat = (g.__boussoleFile ??= { minuterie: null, occupe: false })

/** Traite les tâches en attente jusqu'à ce qu'il n'en reste plus. Renvoie le nombre traité. */
export async function viderFile(bd: BD = base()): Promise<number> {
  if (etat.occupe) return 0
  etat.occupe = true
  let n = 0
  try {
    for (;;) {
      const t = bd.select().from(s.tache).where(eq(s.tache.etat, 'attente')).orderBy(asc(s.tache.id)).get()
      if (!t) return n
      // Une lecture n'a lieu que pour un document qui l'attend (reçu, ou relancé après une erreur) : jamais pour un
      // document déjà lu, publié ou disparu, ce qui repaierait Claude pour rien.
      const doc = t.type === 'lire_document' && t.documentId ? bd.select({ statut: s.document.statut }).from(s.document).where(eq(s.document.id, t.documentId)).get() : null
      if (t.type === 'lire_document' && (!doc || !['recu', 'en_lecture'].includes(doc.statut))) {
        bd.update(s.tache).set({ etat: 'faite', fin: new Date().toISOString(), message: doc ? `Ignorée : document déjà ${doc.statut}` : 'Ignorée : document introuvable' }).where(eq(s.tache.id, t.id)).run()
        continue
      }
      bd.update(s.tache).set({ etat: 'en_cours', debut: new Date().toISOString(), essais: t.essais + 1 }).where(eq(s.tache.id, t.id)).run()
      try {
        let message: string | null = null
        if (t.type === 'lire_document' && t.documentId) await traiterDocument(bd, t.documentId)
        if (t.type === TACHE_CLASSER) message = (await categoriserMarchands(bd)).message
        bd.update(s.tache).set({ etat: 'faite', fin: new Date().toISOString(), message }).where(eq(s.tache.id, t.id)).run()
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e)
        console.error(`[boussole] tâche ${t.id} : ${message}`)
        const encore = t.essais + 1 < ESSAIS_MAX
        bd.update(s.tache).set({ etat: encore ? 'attente' : 'erreur', fin: new Date().toISOString(), message }).where(eq(s.tache.id, t.id)).run()
        if (!encore && t.documentId) bd.update(s.document).set({ statut: 'echec', raison: `Erreur technique : ${message}` }).where(eq(s.document.id, t.documentId)).run()
      }
      n++
    }
  } finally {
    etat.occupe = false
  }
}

/** Démarre la file (au démarrage du serveur) : remet en attente ce qui était en cours, puis vérifie toutes les 3 s. */
export function demarrerFile() {
  if (etat.minuterie) return
  const bd = base()
  bd.update(s.tache).set({ etat: 'attente' }).where(eq(s.tache.etat, 'en_cours')).run()
  bd.update(s.document).set({ statut: 'recu' }).where(and(eq(s.document.statut, 'en_lecture'))).run()
  etat.minuterie = setInterval(() => void viderFile(bd), 3000)
  etat.minuterie.unref?.()
}

/** Réveille la file tout de suite (après un dépôt), sans attendre la prochaine vérification. */
export const reveiller = () => void viderFile()
