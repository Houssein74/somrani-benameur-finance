// Claude rédige, il ne décide pas (ADR-7). Pour chaque élément affiché, il reçoit le titre, la phrase du gabarit et
// les chiffres du détecteur, et rend une phrase plus naturelle. Si sa phrase contient un nombre qui n'était pas dans ce
// qu'il a reçu, elle est jetée et le gabarit reste. Sans clé, au-delà du plafond ou si l'appel échoue : le gabarit.
import Anthropic from '@anthropic-ai/sdk'
import { eq } from 'drizzle-orm'
import type { BD } from '../db'
import * as s from '../db/schema'
import { lireCle } from '../ia/cle'
import { cout, depenseDuMois, plafond } from '../ia/reglages'
import { empreinte, lireReglages, type Element } from './moteur'

export const MODELE_REDACTION = 'claude-haiku-5-5'

export const CONSIGNES_REDACTION = `Tu reformules un élément de l'écran « Aujourd'hui » de Boussole, l'app de finances d'une famille de Montréal.
Tu reçois un titre, une phrase déjà juste et des chiffres. Rends une ou deux phrases courtes, en français simple, au vouvoiement, qui disent la même chose plus naturellement.
Règles : n'ajoute aucun fait, aucun conseil et aucun chiffre ; recopie les montants et les dates exactement comme ils sont écrits ; pas de formule de politesse, pas d'émoji. Rends seulement les phrases.`

export type Rediger = (r: { modele: string; systeme: string; texte: string }) => Promise<{ texte: string; entree: number; sortie: number }>

export function redigerAvecCle(cle: string): Rediger {
  const client = new Anthropic({ apiKey: cle, maxRetries: 1, timeout: 20_000 })
  return async ({ modele, systeme, texte }) => {
    const r = await client.messages.create({ model: modele, max_tokens: 300, system: systeme, messages: [{ role: 'user', content: texte }] })
    const t = r.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim()
    return { texte: t, entree: r.usage.input_tokens, sortie: r.usage.output_tokens }
  }
}

/** Les nombres d'un texte (« 4 743 », « 3,75 », « 18 ») ; sert à vérifier que Claude n'en invente aucun. */
export function nombres(t: string): string[] {
  return (t.match(/\d[\d\s  ]*(?:[.,]\d+)?/g) ?? []).map((x) => x.replace(/[\s  ]/g, '').replace(',', '.')).filter(Boolean)
}

/** Vrai si chaque nombre de la phrase de Claude figure dans ce qu'il a reçu. */
export function fidele(recu: string, rendu: string): boolean {
  const permis = new Set(nombres(recu))
  return rendu.length > 0 && rendu.length <= 600 && nombres(rendu).every((n) => permis.has(n))
}

let enCours = false

/** Rédige les éléments affichés qui n'ont pas encore de phrase pour leurs chiffres du jour. Rend le nombre rédigé. */
export async function rediger(bd: BD, elements: Element[], o: { appeler?: Rediger } = {}): Promise<number> {
  if (enCours || !lireReglages(bd).redaction) return 0
  const cle = o.appeler ? 'essai' : lireCle()
  if (!cle) return 0
  const aFaire = elements.filter((e) => e.etat?.empreinteTexte !== empreinte(e.c)).slice(0, 5)
  if (!aFaire.length) return 0
  enCours = true
  let n = 0
  try {
    const appeler = o.appeler ?? redigerAvecCle(cle)
    for (const e of aFaire) {
      if (depenseDuMois(bd) >= plafond(bd)) break
      const entree = `Titre : ${e.c.titre}\nPhrase : ${e.c.texte}\nChiffres : ${Object.entries(e.c.donnees ?? {}).map(([k, v]) => `${k} = ${v}`).join(' ; ') || 'aucun autre'}`
      let resultat: 'ok' | 'refus' | 'erreur' = 'erreur'
      let jetons = { entree: 0, sortie: 0 }
      try {
        const r = await appeler({ modele: MODELE_REDACTION, systeme: CONSIGNES_REDACTION, texte: entree })
        jetons = { entree: r.entree, sortie: r.sortie }
        if (fidele(entree, r.texte)) {
          bd.update(s.detection).set({ texte: r.texte, empreinteTexte: empreinte(e.c) }).where(eq(s.detection.id, e.id)).run()
          resultat = 'ok'
          n++
        } else {
          // Un chiffre inventé : on garde le gabarit, et on ne redemande pas pour les mêmes chiffres.
          bd.update(s.detection).set({ texte: null, empreinteTexte: empreinte(e.c) }).where(eq(s.detection.id, e.id)).run()
          resultat = 'refus'
        }
      } catch (err) {
        console.error('[aujourdhui] rédaction par Claude impossible, gabarit gardé :', err instanceof Error ? err.message : err)
      }
      bd.insert(s.appelIa).values({ quand: new Date().toISOString(), documentId: null, modele: MODELE_REDACTION, entree: jetons.entree, sortie: jetons.sortie, coutMicro: cout(MODELE_REDACTION, jetons.entree, jetons.sortie), resultat }).run()
    }
  } finally {
    enCours = false
  }
  return n
}
