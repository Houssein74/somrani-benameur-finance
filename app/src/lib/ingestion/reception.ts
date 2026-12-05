// Réception HTTP commune au dépôt dans l'app et au partage Android : chaque fichier est archivé et mis en file.
import { bd } from '../db'
import { reveiller } from './file'
import { recevoir } from './pipeline'

export const TAILLE_MAX = 50 * 1024 * 1024 // par fichier

export type Recu = { nom: string; id?: string; deja?: boolean; erreur?: string }

export async function recevoirFormulaire(form: FormData, deposePar: string, source: 'depot' | 'partage'): Promise<Recu[]> {
  const fichiers = form.getAll('fichiers').filter((f): f is File => f instanceof File && f.size > 0)
  const res: Recu[] = []
  for (const f of fichiers) {
    if (f.size > TAILLE_MAX) {
      res.push({ nom: f.name, erreur: 'Fichier de plus de 50 Mo' })
      continue
    }
    const r = recevoir(bd(), { octets: new Uint8Array(await f.arrayBuffer()), nom: f.name || 'sans-nom', mime: f.type, deposePar, source })
    res.push(r)
  }
  if (res.some((r) => r.id && !r.deja)) reveiller()
  return res
}
