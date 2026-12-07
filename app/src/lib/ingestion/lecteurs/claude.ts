// Lecture par Claude : les documents qu'aucun lecteur local ne reconnaît (placements, prêts, retraite,
// captures d'écran, factures…). Claude rend un relevé structuré ; il passe ensuite par les mêmes étapes
// que les autres (masquage, contrôle des soldes, recoupement). Rien n'est inventé : ce qui ne balance pas
// va dans « À vérifier ».
import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { z } from 'zod'
import { ErreurLecture, TYPES_COMPTE_LU, type ReleveLu } from '../types'

export const LECTEUR_CLAUDE = { id: 'claude', nom: 'Lu par Claude' } as const

const Operation = z.object({
  date: z.string().describe('AAAA-MM-JJ'),
  description: z.string(),
  montantCents: z.number().int().describe('négatif = sortie du compte'),
})

const Compte = z.object({
  numero: z.string().describe('numéro du compte tel qu’écrit sur le document, ou chaîne vide ; Boussole n’en garde que les 4 derniers caractères'),
  type: z.enum(TYPES_COMPTE_LU),
  libelle: z.string(),
  debut: z.string().nullable(),
  fin: z.string(),
  ouvertureCents: z.number().int().nullable(),
  clotureCents: z.number().int().nullable(),
  operations: z.array(Operation),
})

export const SchemaLecture = z.object({
  lisible: z.boolean(),
  genre: z.enum(['releve_compte', 'releve_carte', 'releve_pret', 'placement', 'capture', 'reference']),
  institution: z.string().nullable(),
  dateDocument: z.string().nullable(),
  resume: z.string(),
  comptes: z.array(Compte),
  faits: z.array(z.object({ libelle: z.string(), valeur: z.string() })),
})
export type LectureClaude = z.infer<typeof SchemaLecture>

export const CONSIGNES = `Tu lis un document financier d'une famille du Québec pour Boussole, son app de finances. Rends ce que dit le document (PDF, image ou texte d'un CSV), sans rien inventer et sans calculer ce qui n'y est pas écrit.

Montants : en cents, entiers. Négatif = argent qui sort du compte. Sur une carte de crédit, les achats sont négatifs et les paiements reçus positifs. Le solde d'une carte, d'une marge, d'un prêt ou d'une hypothèque est négatif : c'est une dette.
Dates : AAAA-MM-JJ. Si l'année manque à côté d'une opération, déduis-la de la période du document.
Numéros : numero = le numéro du compte recopié tel qu'il est écrit, lettres et suffixe compris (« 123ABC-E ») ; chaîne vide s'il n'est pas visible. Boussole n'en garde que les 4 derniers caractères, dès la réponse reçue. Ailleurs que dans numero, ne recopie jamais un numéro de compte complet ; nulle part une adresse, un numéro d'assurance sociale ni une date de naissance.
institution : nom court (« BN » pour la Banque Nationale et ses filiales, « RBC » pour la Banque Royale et ses filiales, sinon le nom usuel) ; null si inconnu.

genre :
- releve_compte, releve_carte, releve_pret : relevé avec soldes et opérations. Liste toutes les opérations de la période, y compris intérêts et frais, pour que solde d'ouverture + opérations = solde de clôture. Si le document ne permet pas ce calcul, mets ouvertureCents à null.
- placement : valeur de comptes de placement (REER, CELI, REEE, CRI, compte de courtage, rente) à une date. Un compte par compte de placement ; clotureCents = valeur marchande totale à la date du relevé ; fin = cette date ; debut et ouvertureCents = null ; operations = [].
  Un régime d'actions de l'employeur (Shareworks, RAA…) vu dans son enveloppe (« REER ») : un seul compte de ce type (reer), même si la page sépare cotisations salariales et patronales ; clotureCents = valeur totale, liquidités à investir comprises.
- capture : capture d'écran d'une app bancaire qui montre des opérations. Seulement les opérations visibles en entier ; soldes à null sauf s'ils sont affichés.
- reference : tout le reste (régime de retraite, avis de cotisation, rapport de crédit, contrat, facture, police d'assurance). comptes = [].

faits : jusqu'à 12 informations utiles à une famille qui suit ses finances et qui ne sont pas des opérations (rente estimée, taux, paiement, échéance, cote de crédit, droits de cotisation…), libellés courts en français, valeurs telles qu'écrites.
resume : une phrase en français, sans montant.
lisible : false si le document est illisible ou n'est pas un document financier ; le reste peut alors être vide.`

export type Fichier = { octets: Uint8Array; genre: string; mime: string | null; nom: string }

export type Requete = {
  modele: string
  systeme: string
  contenu: Anthropic.Beta.Messages.BetaContentBlockParam[]
}
export type Reponse = { lecture: LectureClaude | null; arret: string | null; modeleServi: string; entree: number; sortie: number }
export type Appeler = (r: Requete) => Promise<Reponse>

const IMAGES: Record<string, 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'> = {
  '89504e47': 'image/png',
  ffd8ff: 'image/jpeg',
  '47494638': 'image/gif',
  '52494646': 'image/webp',
}
const TAILLE_MAX_CLAUDE = 30 * 1024 * 1024 // la requête entière est limitée à 32 Mo
const TAILLE_MAX_CSV = 200 * 1024

/** Le bloc à envoyer, ou la raison pour laquelle Claude ne peut pas le lire. */
export function bloc(f: Fichier): Anthropic.Beta.Messages.BetaContentBlockParam | string {
  if (f.octets.length > TAILLE_MAX_CLAUDE) return 'Fichier trop gros pour être lu par Claude (30 Mo au plus).'
  const data = Buffer.from(f.octets).toString('base64')
  if (f.genre === 'pdf') return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } }
  if (f.genre === 'image') {
    const tete = Buffer.from(f.octets.slice(0, 4)).toString('hex')
    const type = Object.entries(IMAGES).find(([k]) => tete.startsWith(k))?.[1]
    if (!type) return 'Format d’image non lu (HEIC…) : faites une capture d’écran ou enregistrez-la en JPEG ou PNG.'
    return { type: 'image', source: { type: 'base64', media_type: type, data } }
  }
  if (f.genre === 'csv') {
    // Un CSV qu'aucun lecteur ne reconnaît (historique de paiements d'un prêt…) : Claude le lit comme du texte.
    if (f.octets.length > TAILLE_MAX_CSV) return 'Fichier CSV trop gros pour être lu par Claude (200 Ko au plus).'
    return { type: 'text', text: `Contenu du fichier CSV « ${f.nom} » :\n${new TextDecoder().decode(f.octets)}` }
  }
  return 'Claude ne lit que les PDF, les images et les CSV.'
}

/** L'appel réel à l'API : sortie structurée (validée par le schéma) ; repli automatique si Sonnet refuse. */
export function appelerAvecCle(cle: string): Appeler {
  const client = new Anthropic({ apiKey: cle, maxRetries: 2 })
  return async ({ modele, systeme, contenu }) => {
    const repli = modele.startsWith('claude-sonnet') ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}
    const r = await client.beta.messages.parse({
      model: modele,
      max_tokens: 16000,
      system: systeme,
      output_config: { effort: 'medium', format: betaZodOutputFormat(SchemaLecture) },
      messages: [{ role: 'user', content: contenu }],
      ...repli,
    })
    // Le numéro complet ne sort pas d'ici : seuls ses 4 derniers caractères sont gardés (et mis en cache).
    const l = r.parsed_output
    const lecture = l ? { ...l, comptes: l.comptes.map((c) => ({ ...c, numero: suffixe(c.numero) })) } : null
    return { lecture, arret: r.stop_reason, modeleServi: r.model, entree: r.usage.input_tokens + (r.usage.cache_read_input_tokens ?? 0) + (r.usage.cache_creation_input_tokens ?? 0), sortie: r.usage.output_tokens }
  }
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** De la réponse de Claude à un relevé lu : dates vérifiées, ce qui ne tient pas devient un avertissement. */
/** Les 4 derniers caractères d'un numéro de compte : chiffres, ou lettres pour les comptes de courtage (« ABCE »). */
export const suffixe = (n: string) => {
  const x = n.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(-4)
  return x.length >= 3 ? x : ''
}

export function versReleve(l: LectureClaude, dateParDefaut?: string): ReleveLu {
  if (!l.lisible) throw new ErreurLecture('Claude n’y a pas trouvé de document financier lisible')
  const avertissements: string[] = []
  const comptes = l.genre === 'reference' ? [] : l.comptes
  const lus = comptes.map((c) => {
    // Un relevé sans date de fin ne se contrôle pas. Une capture ou un placement sans date (l'app d'un prêteur) :
    // sa dernière opération, la date du document, sinon le jour où il a été reçu.
    const souple = l.genre === 'capture' || l.genre === 'placement' || (l.genre === 'releve_pret' && !c.operations.length)
    const dateOps = c.operations.map((o) => o.date).filter((d) => DATE.test(d)).sort().pop()
    const fin = DATE.test(c.fin) ? c.fin : souple ? (dateOps ?? (l.dateDocument && DATE.test(l.dateDocument) ? l.dateDocument : dateParDefaut)) : undefined
    if (!fin) throw new ErreurLecture(`Date de fin illisible pour le compte ··${suffixe(c.numero) || '?'}`)
    c = { ...c, fin }
    const operations = c.operations.filter((o) => {
      const ok = DATE.test(o.date)
      if (!ok) avertissements.push(`Opération sans date lisible ignorée : ${o.description}`)
      return ok
    })
    // Une opération écartée fausse le contrôle : on ne prétend pas qu'il balance. Sans aucune opération
    // (relevé annuel d'un prêt, placement), le document donne des soldes, pas un relevé à contrôler.
    const ouverture = operations.length === c.operations.length && operations.length > 0 ? c.ouvertureCents : null
    const debut = c.debut && DATE.test(c.debut) ? c.debut : operations.map((o) => o.date).sort()[0] ?? c.fin
    return {
      derniers4: suffixe(c.numero),
      type: c.type,
      libelle: c.libelle,
      periode: { debut, fin: c.fin },
      soldeOuvertureCents: ouverture,
      soldeClotureCents: c.clotureCents,
      operations: operations.map((o) => ({ dateOperation: o.date, description: o.description, montantCents: o.montantCents })),
    }
  })
  // Une capture d'écran sans date ni solde daté (l'app d'un prêteur) : le jour où elle a été reçue.
  const date = l.dateDocument && DATE.test(l.dateDocument) ? l.dateDocument : (lus.map((c) => c.periode.fin).sort().pop() ?? (lus.length ? null : (dateParDefaut ?? null)))
  if (!date) throw new ErreurLecture('Date du document illisible')
  return {
    lecteur: LECTEUR_CLAUDE.id,
    institution: l.institution ?? '',
    typeDocument: l.genre,
    dateReleve: date,
    comptes: lus,
    avertissements,
    resume: l.resume,
    faits: l.faits.slice(0, 12),
  }
}
