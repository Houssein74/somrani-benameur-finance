// Classement des dépenses par marchand avec Claude. Chaque marchand inconnu est demandé une seule fois, par lots ;
// la réponse devient la catégorie du marchand (une règle) : ses opérations, et celles des relevés suivants, sont
// classées sans rappeler Claude. Vos choix et ceux du classeur passent toujours avant, et chaque règle se corrige
// dans l'écran « Classer ».
import crypto from 'node:crypto'
import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { BD } from '../db'
import * as s from '../db/schema'
import { cleMarchand, REGLE_MARCHAND } from '../ingestion/classement'
import { modifier, type Qui } from '../journal'
import { lireCle } from './cle'
import { cout, depenseDuMois, modele, plafond } from './reglages'

export const TACHE_CLASSER = 'classer_marchands'
const LOT = 80
const NATURES_A_CLASSER = ['depense', 'remboursement'] as const

/** Le marchand de cette clé, créé s'il est nouveau (nom lisible tiré de la clé). */
export function marchandDe(t: BD, cle: string): typeof s.marchand.$inferSelect {
  const existant = t.select().from(s.marchand).where(eq(s.marchand.cleNormalisee, cle)).get()
  if (existant) return existant
  const nom = cle.toLowerCase().replace(/(^|\s)\S/g, (x) => x.toUpperCase())
  const m = { id: crypto.createHash('sha256').update(`marchand|${cle}`).digest('hex').slice(0, 20), nom, cleNormalisee: cle, categorieDefaut: null, classePar: null }
  t.insert(s.marchand).values(m).onConflictDoNothing().run()
  return m
}

/** Opérations à classer : actives, sans catégorie, dépense ou crédit d'achat, hors virements appariés. */
const aClasser = () =>
  and(eq(s.operation.statut, 'actif'), isNull(s.operation.categorieId), isNull(s.operation.groupeTransfert), inArray(s.operation.nature, [...NATURES_A_CLASSER]))

/** Rattache à un marchand les opérations à classer qui n'en ont pas encore (d'après leur libellé). */
function rattacher(bd: BD) {
  const ops = bd.select({ id: s.operation.id, d: s.operation.descriptionMasquee }).from(s.operation).where(and(aClasser(), isNull(s.operation.marchandId))).all()
  for (const o of ops) {
    const cle = cleMarchand(o.d)
    if (cle) bd.update(s.operation).set({ marchandId: marchandDe(bd, cle).id }).where(eq(s.operation.id, o.id)).run()
  }
}

/** Nature d'une opération classée dans une catégorie de dépense : un crédit est un remboursement d'achat. */
export const natureDe = (montantCents: number, natureCategorie: s.Nature) => (montantCents > 0 && natureCategorie === 'depense' ? 'remboursement' : natureCategorie)

/** Donne à chaque opération à classer la catégorie de son marchand, quand il en a une de dépense. Renvoie leur nombre. */
export function appliquerMarchands(bd: BD, marchandId?: string): number {
  const ops = bd
    .select({ id: s.operation.id, cents: s.operation.montantCents, cat: s.marchand.categorieDefaut, nature: s.categorie.nature })
    .from(s.operation)
    .innerJoin(s.marchand, eq(s.marchand.id, s.operation.marchandId))
    .innerJoin(s.categorie, eq(s.categorie.id, s.marchand.categorieDefaut))
    .where(
      and(
        // Une opération sans nature (un dépôt que la lecture n'a pas su nommer, comme un remboursement d'assurance)
        // prend la catégorie d'un marchand que vous avez classé vous-même ; jamais celle que Claude a devinée.
        or(aClasser(), and(eq(s.operation.statut, 'actif'), isNull(s.operation.categorieId), isNull(s.operation.groupeTransfert), isNull(s.operation.nature), eq(s.marchand.classePar, 'vous'))),
        inArray(s.categorie.nature, ['depense', 'interets', 'capital']),
        marchandId ? eq(s.marchand.id, marchandId) : undefined,
      ),
    )
    .all()
  bd.transaction((tx) => {
    for (const o of ops) tx.update(s.operation).set({ categorieId: o.cat, nature: natureDe(o.cents, o.nature), regleId: REGLE_MARCHAND }).where(eq(s.operation.id, o.id)).run()
  })
  return ops.length
}

export type MarchandResume = {
  id: string
  nom: string
  categorieId: string | null
  classePar: 'vous' | 'claude' | 'classeur' | null
  n: number
  /** Dépense nette (achats moins crédits), en cents. */
  cents: number
  exemples: string[]
  comptes: string[]
}

/** Les marchands dont des opérations restent à classer, les plus gros d'abord. */
export function marchandsAClasser(bd: BD): MarchandResume[] {
  rattacher(bd)
  return resumer(bd, aClasser())
}

/** Les marchands qui ont une catégorie (règle), les plus gros d'abord : pour les revoir et les corriger. */
export function marchandsClasses(bd: BD): MarchandResume[] {
  return resumer(bd, and(eq(s.operation.statut, 'actif'), isNull(s.operation.groupeTransfert), eq(s.operation.categorieId, s.marchand.categorieDefaut))).filter((m) => m.categorieId)
}

function resumer(bd: BD, filtre: ReturnType<typeof and>): MarchandResume[] {
  const rows = bd
    .select({ m: s.marchand, cents: s.operation.montantCents, d: s.operation.descriptionMasquee, type: s.compte.type })
    .from(s.operation)
    .innerJoin(s.marchand, eq(s.marchand.id, s.operation.marchandId))
    .innerJoin(s.compte, eq(s.compte.id, s.operation.compteId))
    .where(filtre)
    .orderBy(asc(s.operation.dateOperation))
    .all()
  const par = new Map<string, MarchandResume>()
  for (const r of rows) {
    const x = par.get(r.m.id) ?? { id: r.m.id, nom: r.m.nom, categorieId: r.m.categorieDefaut, classePar: r.m.classePar, n: 0, cents: 0, exemples: [], comptes: [] }
    x.n++
    x.cents -= r.cents
    if (x.exemples.length < 2 && !x.exemples.includes(r.d)) x.exemples.push(r.d)
    if (!x.comptes.includes(r.type)) x.comptes.push(r.type)
    par.set(r.m.id, x)
  }
  return [...par.values()].sort((a, b) => Math.abs(b.cents) - Math.abs(a.cents))
}

// ——— Claude ———

export type ReponseClassement = { classements: { n: number; categorie: string }[] | null; arret: string | null; modeleServi: string; entree: number; sortie: number }
export type Classer = (r: { modele: string; systeme: string; texte: string; categories: string[] }) => Promise<ReponseClassement>

/** L'appel réel : sortie structurée, la catégorie limitée à la liste (ou « inconnu »). */
export function classerAvecCle(cle: string): Classer {
  const client = new Anthropic({ apiKey: cle, maxRetries: 2 })
  return async ({ modele: m, systeme, texte, categories }) => {
    const Schema = z.object({ classements: z.array(z.object({ n: z.number().int(), categorie: z.enum(['inconnu', ...categories] as [string, ...string[]]) })) })
    const repli = m.startsWith('claude-sonnet') ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}
    const r = await client.beta.messages.parse({
      model: m,
      max_tokens: 8000,
      system: systeme,
      output_config: { effort: 'low', format: betaZodOutputFormat(Schema) },
      messages: [{ role: 'user', content: texte }],
      ...repli,
    })
    return {
      classements: r.parsed_output?.classements ?? null,
      arret: r.stop_reason,
      modeleServi: r.model,
      entree: r.usage.input_tokens + (r.usage.cache_read_input_tokens ?? 0) + (r.usage.cache_creation_input_tokens ?? 0),
      sortie: r.usage.output_tokens,
    }
  }
}

const NOM_COMPTE: Record<string, string> = { carte: 'carte de crédit', cheques: 'compte chèques', marge: 'marge de crédit' }

export function consignes(categories: { id: string; nom: string; description: string | null }[]): string {
  return `Tu classes les marchands des relevés bancaires et de cartes de crédit d'une famille de Montréal (Québec), pour Boussole, son app de finances. Pour chaque marchand numéroté, choisis la catégorie de dépense qui convient le mieux d'après son nom, ses libellés et ses montants. Rends une ligne par marchand, avec son numéro.

Réponds « inconnu » quand le libellé ne dit pas ce qui a été acheté : virement ou Interac à une personne, chèque, paiement sans nom de marchand, libellé illisible. Ne devine pas au hasard : « inconnu » vaut mieux qu'une erreur, la famille classera elle-même.

Repères : achats en ligne (Amazon et autres) dans magasinage ; dépanneurs, boulangeries, cafés et livraison de repas dans restos ; logiciels, applications, abonnements et sport dans loisirs ; Hydro-Québec, télécoms, taxes municipales et scolaires, ménage et entretien dans maison ; essence, stationnement, péages, transport en commun, taxis dans auto ; vols, hôtels, location d'auto et achats faits à l'étranger dans voyages ; pharmacie, soins, dentiste, vétérinaire dans sante ; frais de banque, de change ou d'administration dans frais ; retraits au guichet dans comptant.

Catégories :
${categories.map((c) => `- ${c.id} : ${c.nom}.${c.description ? ` ${c.description}` : ''}`).join('\n')}`
}

const dollars = (cents: number) => `${Math.round(cents / 100).toLocaleString('fr-CA')} $`

function ligne(i: number, m: MarchandResume): string {
  const comptes = m.comptes.map((c) => NOM_COMPTE[c] ?? c).join(', ')
  return `${i}. ${m.nom} — ${m.n} opération${m.n > 1 ? 's' : ''}, ${m.cents >= 0 ? `${dollars(m.cents)} dépensés` : `${dollars(-m.cents)} crédités`} (${comptes}) — libellés : ${m.exemples.map((e) => `« ${e} »`).join(' ; ')}`
}

export type BilanClassement = { demandes: number; classes: number; inconnus: number; operations: number; coutUsd: number; message: string }

/**
 * Applique les règles déjà connues (gratuit), puis demande à Claude les marchands jamais demandés, par lots, les plus
 * gros d'abord. Ne touche jamais un marchand qui a déjà une catégorie (la vôtre ou celle du classeur).
 */
export async function categoriserMarchands(bd: BD, options: { classer?: Classer } = {}): Promise<BilanClassement> {
  rattacher(bd)
  let operations = appliquerMarchands(bd)
  const bilan = { demandes: 0, classes: 0, inconnus: 0, operations, coutUsd: 0 }
  const fin = (raison?: string): BilanClassement => {
    const b = { ...bilan, operations }
    const fait = b.demandes
      ? `Claude a classé ${b.classes} marchand(s) sur ${b.demandes}${b.inconnus ? ` (${b.inconnus} sans réponse sûre, à classer vous-même)` : ''} ; ${b.operations} opération(s) classée(s). Coût : ${b.coutUsd.toFixed(2).replace('.', ',')} $ US.`
      : b.operations
        ? `${b.operations} opération(s) classée(s) par les règles des marchands.`
        : 'Aucun nouveau marchand à classer.'
    return { ...b, message: raison ? `${fait} ${raison}` : fait }
  }
  const cle = lireCle()
  if (!cle && !options.classer) return fin('Sans clé Claude, les autres marchands attendent (Réglages › Claude).')
  const categories = bd.select().from(s.categorie).where(and(eq(s.categorie.nature, 'depense'), eq(s.categorie.actif, true))).orderBy(asc(s.categorie.ordre)).all()
  const ids = categories.map((c) => c.id)
  const systeme = consignes(categories)
  const classer = options.classer ?? classerAvecCle(cle!)
  const nouveaux = marchandsAClasser(bd).filter((m) => !m.classePar && !m.categorieId)
  for (let debut = 0; debut < nouveaux.length; debut += LOT) {
    const max = plafond(bd)
    if (depenseDuMois(bd) >= max) return fin(`Le plafond de Claude pour ce mois (${max} $ US) est atteint : relevez-le dans Réglages › Claude pour classer les autres.`)
    const lot = nouveaux.slice(debut, debut + LOT)
    const m = modele(bd)
    let r: ReponseClassement
    try {
      r = await classer({ modele: m, systeme, categories: ids, texte: `Classe ces ${lot.length} marchands.\n\n${lot.map((x, i) => ligne(i + 1, x)).join('\n')}` })
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
        noter(bd, m, 0, 0, 'erreur')
        return fin('Anthropic a refusé la clé Claude : vérifiez-la dans Réglages › Claude.')
      }
      if (bilan.demandes) return fin(`Arrêté en cours de route (${e instanceof Error ? e.message : String(e)}) : relancez pour finir.`)
      throw e // réseau ou panne avant tout résultat : la file réessaie
    }
    bilan.coutUsd += noter(bd, r.modeleServi, r.entree, r.sortie, r.arret === 'refusal' ? 'refus' : r.classements ? 'ok' : 'erreur') / 1_000_000
    if (!r.classements) return fin('Claude n’a pas rendu de réponse complète : relancez pour finir.')
    const reponses = new Map(r.classements.map((c) => [c.n, c.categorie]))
    bd.transaction((tx) => {
      lot.forEach((x, i) => {
        const c = reponses.get(i + 1)
        if (!c) return // oublié : sera redemandé la prochaine fois
        bilan.demandes++
        const sure = c !== 'inconnu' && ids.includes(c)
        if (sure) bilan.classes++
        else bilan.inconnus++
        // Jamais par-dessus une catégorie déjà choisie (par vous ou le classeur) entre-temps.
        tx.update(s.marchand)
          .set({ categorieDefaut: sure ? c : null, classePar: 'claude' })
          .where(and(eq(s.marchand.id, x.id), isNull(s.marchand.categorieDefaut), or(isNull(s.marchand.classePar), eq(s.marchand.classePar, 'claude'))))
          .run()
      })
    })
    operations += appliquerMarchands(bd)
  }
  return fin()
}

function noter(bd: BD, m: string, entree: number, sortie: number, resultat: 'ok' | 'refus' | 'erreur'): number {
  const c = cout(m, entree, sortie)
  bd.insert(s.appelIa).values({ quand: new Date().toISOString(), documentId: null, modele: m, entree, sortie, coutMicro: c, resultat }).run()
  return c
}

/** Met le classement dans la file (une seule fois), quand une clé Claude existe. */
export function demanderClassement(bd: BD, sansCle = false): boolean {
  if (!sansCle && !lireCle()) return false
  const deja = bd.select({ id: s.tache.id }).from(s.tache).where(and(eq(s.tache.type, TACHE_CLASSER), inArray(s.tache.etat, ['attente', 'en_cours']))).get()
  if (deja) return false
  bd.insert(s.tache).values({ type: TACHE_CLASSER, creeLe: new Date().toISOString() }).run()
  return true
}

/**
 * Au démarrage : si des dépenses attendent un marchand jamais demandé à Claude (après une reprise du rejeu, par exemple,
 * qui ne passe pas par la publication d'un relevé), le classement est mis dans la file. Sans clé Claude, rien.
 */
export function classerAuDemarrage(bd: BD): boolean {
  if (!lireCle()) return false
  return marchandsAClasser(bd).some((m) => !m.classePar) && demanderClassement(bd)
}

/** Un nom de marchand comparable : sans accents, casse ni ponctuation. */
export const nomComparable = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/**
 * Des propositions reçues par lien (nom du marchand → catégorie), rapprochées des marchands encore à classer.
 * Une proposition dont le marchand n'est plus à classer, ou dont la catégorie n'existe pas, est laissée de côté.
 */
export function rapprocherPropositions(bd: BD, propositions: Record<string, string>) {
  const cats = new Set(bd.select({ id: s.categorie.id }).from(s.categorie).all().map((c) => c.id))
  const voulu = new Map(Object.entries(propositions).filter(([, c]) => cats.has(c)).map(([n, c]) => [nomComparable(n), c]))
  return marchandsAClasser(bd)
    .map((m) => ({ m, categorieId: voulu.get(nomComparable(m.nom)) ?? null }))
    .filter((x) => x.categorieId)
}

/** Le dernier classement demandé : en attente, en cours ou fait (avec son bilan). */
export function dernierClassement(bd: BD) {
  return bd.select().from(s.tache).where(eq(s.tache.type, TACHE_CLASSER)).orderBy(sql`${s.tache.id} desc`).limit(1).get() ?? null
}

/**
 * Votre choix pour un marchand (ou aucun) : il passe avant Claude et le classeur, est inscrit au journal, et vaut pour
 * toutes ses opérations classées par la règle du marchand ou pas encore classées. Renvoie le nombre d'opérations changées.
 */
export function choisirCategorie(bd: BD, marchandId: string, categorieId: string | null, qui: Qui): number {
  const m = bd.select().from(s.marchand).where(eq(s.marchand.id, marchandId)).get()
  if (!m) throw new Error('Marchand introuvable.')
  const cat = categorieId ? bd.select().from(s.categorie).where(eq(s.categorie.id, categorieId)).get() : null
  if (categorieId && !cat) throw new Error('Catégorie inconnue.')
  modifier(bd, 'marchand', marchandId, { categorieDefaut: categorieId, classePar: 'vous' }, qui, `${m.nom} : ${cat ? cat.nom : 'sans catégorie'}`)
  // Les opérations classées par l'ancienne règle de ce marchand (ou par son ancienne habitude, avant les règles).
  const parRegle = bd
    .select({ id: s.operation.id, cents: s.operation.montantCents })
    .from(s.operation)
    .where(
      and(
        eq(s.operation.marchandId, marchandId),
        eq(s.operation.statut, 'actif'),
        isNull(s.operation.groupeTransfert),
        or(eq(s.operation.regleId, REGLE_MARCHAND), m.categorieDefaut ? and(isNull(s.operation.regleId), eq(s.operation.categorieId, m.categorieDefaut)) : undefined),
      ),
    )
    .all()
  bd.transaction((tx) => {
    for (const o of parRegle)
      tx.update(s.operation)
        .set(cat ? { categorieId: cat.id, nature: natureDe(o.cents, cat.nature), regleId: REGLE_MARCHAND } : { categorieId: null, nature: o.cents < 0 ? 'depense' : 'remboursement', regleId: null })
        .where(eq(s.operation.id, o.id))
        .run()
  })
  return parRegle.length + (cat ? appliquerMarchands(bd, marchandId) : 0)
}
