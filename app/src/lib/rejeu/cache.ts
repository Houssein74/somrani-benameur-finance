// Cache des lectures de Claude pour le rejeu : un document déjà lu n'est jamais renvoyé à Claude.
// Rejouer coûte donc 0 $ la deuxième fois et donne exactement le même résultat (idempotence).
// Le cache vit dans le dossier des données du rejeu, jamais dans le dépôt.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { cout } from '../ia/reglages'
import type { Appeler, Reponse } from '../ingestion/lecteurs/claude'

/** appels : envoyés à Claude pendant ce rejeu ; coutMicro : leur coût, en millionièmes de dollar US. */
export type Compteurs = { appels: number; depuisCache: number; coutMicro: number }

export function avecCache(appeler: Appeler, dossier: string): { appeler: Appeler; compteurs: Compteurs } {
  const compteurs: Compteurs = { appels: 0, depuisCache: 0, coutMicro: 0 }
  fs.mkdirSync(dossier, { recursive: true })
  const avec: Appeler = async (r) => {
    const cle = crypto.createHash('sha256').update(JSON.stringify(r)).digest('hex')
    const f = path.join(dossier, `${cle}.json`)
    if (fs.existsSync(f)) {
      compteurs.depuisCache++
      return JSON.parse(fs.readFileSync(f, 'utf8')) as Reponse
    }
    const rep = await appeler(r)
    compteurs.appels++
    compteurs.coutMicro += cout(rep.modeleServi, rep.entree, rep.sortie)
    // Seules les réponses complètes sont gardées : un refus ou une coupure sera retenté au prochain rejeu.
    if (rep.lecture && rep.arret !== 'refusal' && rep.arret !== 'max_tokens') fs.writeFileSync(f, JSON.stringify(rep), { mode: 0o600 })
    return rep
  }
  return { appeler: avec, compteurs }
}
