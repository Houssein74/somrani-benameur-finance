'use server'
// Écritures des Réglages. Chacune : identité → validation → journal (donc annulable).
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import path from 'node:path'
import { bd, etatBase, modeDemo } from '@/lib/db'
import { reprendreRejeu, restaurer } from '@/lib/rejeu/reprise'
import { estimerPaiements } from '@/lib/ingestion/estimation'
import { dette, evaluation, solde, TYPES_COMPTE } from '@/lib/db/schema'
import { and, desc, eq, gt, isNull, ne } from 'drizzle-orm'
import { journal as tableJournal } from '@/lib/db/schema'
import { idMembreCourant } from '@/lib/identite'
import { annuler, creer, ErreurJournal, modifier } from '@/lib/journal'
import { headers } from 'next/headers'
import { marquerSansReleve } from '@/lib/couverture'
import { compte as tableCompte } from '@/lib/db/schema'

async function qui(): Promise<string> {
  const id = await idMembreCourant()
  if (!id) throw new Error('Membre non reconnu.')
  return id
}

function retour(chemin: string, o: { ok?: string; erreur?: string }): never {
  revalidatePath('/', 'layout')
  const q = new URLSearchParams(o as Record<string, string>).toString()
  redirect(`${chemin}?${q}`)
}

const texte = z.string().trim()
const optionnel = z.string().trim().transform((v) => (v === '' ? null : v))
/** Une date du calendrier (aaaa-mm-jj) ; vide → null. Un champ date rempli au clavier dans le mauvais ordre donne une année absurde. */
const date = z
  .string()
  .trim()
  .transform((v, ctx) => {
    if (v === '') return null
    const ok = /^(19|20)\d\d-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v)
    if (!ok) {
      ctx.addIssue({ code: 'custom', message: `Date illisible : « ${v} ». Choisissez-la dans le calendrier du champ, ou tapez le jour, puis le mois, puis l’année.` })
      return z.NEVER
    }
    return v
  })
const coche = z.union([z.literal('on'), z.literal('')]).transform((v) => v === 'on')
/** « 1 697,40 » ou « 1697.40 » → 169740 cents ; vide → null. */
const dollars = z
  .string()
  .trim()
  .transform((v, ctx) => {
    if (v === '') return null
    const n = Number(v.replace(/[\s  $]/g, '').replace(',', '.'))
    if (!Number.isFinite(n)) {
      ctx.addIssue({ code: 'custom', message: `Montant illisible : « ${v} »` })
      return z.NEVER
    }
    return Math.round(n * 100)
  })
const pourcent = z
  .string()
  .trim()
  .transform((v, ctx) => {
    if (v === '') return null
    const n = Number(v.replace(',', '.').replace('%', ''))
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      ctx.addIssue({ code: 'custom', message: `Pourcentage illisible : « ${v} »` })
      return z.NEVER
    }
    return n
  })

const SchemaCompte = z.object({
  id: optionnel,
  institution: texte.min(1, 'L’institution est requise.'),
  nom: texte.min(1, 'Le nom est requis.'),
  type: z.enum(TYPES_COMPTE),
  titulaire: optionnel,
  derniers4: z.string().trim().toUpperCase().regex(/^([0-9A-Z]{3,4})?$/, 'Les 4 derniers caractères du numéro seulement.').transform((v) => v || null),
  bienId: optionnel,
  releveAttendu: coche,
  actif: coche,
  taux: pourcent,
  paiementCents: dollars,
  finTerme: date,
  motifPaiement: optionnel,
  debut: date,
  soldeDu: dollars,
  soldeLe: date,
})

const DETTES = ['marge', 'hypotheque', 'pret', 'carte']

function lireForm<T extends z.ZodObject<z.ZodRawShape>>(schema: T, f: FormData): z.infer<T> | string {
  // Un champ absent du formulaire (case décochée, champ masqué) vaut « ».
  const brut = Object.fromEntries(Object.keys(schema.shape).map((k) => [k, f.get(k) ?? '']))
  const r = schema.safeParse(brut)
  return r.success ? r.data : r.error.issues.map((i) => i.message).join(' ')
}

export async function enregistrerCompte(f: FormData) {
  const q = await qui()
  const v = lireForm(SchemaCompte, f)
  if (typeof v === 'string') retour('/reglages/comptes', { erreur: v })
  const { id, taux, paiementCents, finTerme, motifPaiement, debut, soldeDu, soldeLe, ...c } = v
  if ((soldeDu === null) !== (soldeLe === null)) retour('/reglages/comptes', { erreur: 'Pour un solde connu, donnez le montant dû et sa date.' })
  const base = bd()
  try {
    let compteId = id
    if (!compteId) {
      compteId = `c-${crypto.randomUUID().slice(0, 8)}`
      creer(base, 'compte', { id: compteId, ...c }, q, `Compte ajouté : ${c.nom}`)
    } else modifier(base, 'compte', compteId, c, q, `Compte modifié : ${c.nom}`)
    if (DETTES.includes(c.type) && (taux !== null || paiementCents !== null || finTerme !== null || motifPaiement !== null || debut !== null || base.select().from(dette).where(eq(dette.compteId, compteId)).get())) {
      const existe = base.select().from(dette).where(eq(dette.compteId, compteId)).get()
      const d = { taux, paiementCents, finTerme, motifPaiement, debut }
      if (existe) modifier(base, 'dette', compteId, d, q, `Conditions de la dette modifiées : ${c.nom}`)
      else creer(base, 'dette', { compteId, ...d }, q, `Conditions de la dette ajoutées : ${c.nom}`)
    }
    // Un solde connu sans relevé (contrat, appli du prêteur) : il sert de point de départ aux estimations.
    // Un solde lu sur un relevé, au même jour, l'emporte et n'est pas remplacé.
    if (soldeDu !== null && soldeLe !== null && DETTES.includes(c.type)) {
      const cents = soldeDu === 0 ? 0 : -Math.abs(soldeDu) // 0 : le prêt est remboursé, il sort des dettes
      const deja = base.select().from(solde).where(and(eq(solde.compteId, compteId), eq(solde.date, soldeLe))).get()
      if (!deja) base.insert(solde).values({ compteId, date: soldeLe, soldeCents: cents }).run()
      else if (deja.documentId == null) base.update(solde).set({ soldeCents: cents }).where(and(eq(solde.compteId, compteId), eq(solde.date, soldeLe))).run()
    }
  } catch (e) {
    retour('/reglages/comptes', { erreur: e instanceof Error ? e.message : String(e) })
  }
  // Le taux ou le texte des paiements a pu changer : les estimations de capital et d'intérêts sont refaites.
  const estimes = base.transaction((tx) => estimerPaiements(tx as unknown as typeof base))
  const suite = estimes ? ` ${estimes} paiement(s) de prêts coupés par estimation.` : ''
  retour('/reglages/comptes', { ok: (id ? `« ${c.nom} » est à jour.` : `« ${c.nom} » est ajouté.`) + suite })
}

const SchemaBien = z.object({
  id: texte,
  nom: texte.min(1),
  proRataLocatif: pourcent,
  usageLocatifPct: pourcent,
  coutFiscal: dollars,
  valeur: dollars,
  valeurLe: date,
  valeurSource: z.enum(['evaluation', 'estimation', 'role_municipal', '']).transform((v) => v || 'estimation'),
})

export async function enregistrerBien(f: FormData) {
  const q = await qui()
  const v = lireForm(SchemaBien, f)
  if (typeof v === 'string') retour('/reglages/comptes', { erreur: v })
  if ((v.valeur === null) !== (v.valeurLe === null)) retour('/reglages/comptes', { erreur: 'Pour la valeur d’un bien, donnez le montant et sa date.' })
  modifier(bd(), 'bien', v.id, { nom: v.nom, proRataLocatif: Math.round((v.proRataLocatif ?? 0) * 100), usageLocatifPct: Math.round(v.usageLocatifPct ?? 0), coutFiscal: v.coutFiscal }, q, `Bien modifié : ${v.nom}`)
  // La valeur du bien à une date (évaluation, estimation, rôle municipal) : elle entre dans la valeur nette.
  if (v.valeur !== null && v.valeurLe !== null)
    bd()
      .insert(evaluation)
      .values({ bienId: v.id, date: v.valeurLe, valeurCents: v.valeur, source: v.valeurSource })
      .onConflictDoUpdate({ target: [evaluation.bienId, evaluation.date], set: { valeurCents: v.valeur, source: v.valeurSource } })
      .run()
  retour('/reglages/comptes', { ok: `« ${v.nom} » est à jour.` })
}

const SchemaCategorie = z.object({ id: texte, nom: texte.min(1, 'Le nom est requis.'), description: optionnel })

export async function enregistrerCategorie(f: FormData) {
  const q = await qui()
  const v = lireForm(SchemaCategorie, f)
  if (typeof v === 'string') retour('/reglages/comptes', { erreur: v })
  modifier(bd(), 'categorie', v.id, { nom: v.nom, description: v.description }, q, `Catégorie modifiée : ${v.nom}`)
  retour('/reglages/comptes', { ok: `« ${v.nom} » est à jour.` })
}

const SchemaMembre = z.object({ id: texte, theme: z.enum(['auto', 'clair', 'sombre']), actif: coche })

export async function enregistrerMembre(f: FormData) {
  const q = await qui()
  const v = lireForm(SchemaMembre, f)
  if (typeof v === 'string') retour('/reglages/comptes', { erreur: v })
  if (v.id === q && !v.actif) retour('/reglages/comptes', { erreur: 'Vous ne pouvez pas vous désactiver vous-même.' })
  modifier(bd(), 'membre', v.id, { theme: v.theme, actif: v.actif }, q, `Membre modifié : ${v.id}`)
  retour('/reglages/comptes', { ok: 'Membre à jour.' })
}

export async function annulerModification(f: FormData) {
  const q = await qui()
  const id = Number(f.get('journalId'))
  try {
    annuler(bd(), id, q)
  } catch (e) {
    retour('/reglages/systeme', { erreur: e instanceof ErreurJournal ? e.message : 'Annulation impossible.' })
  }
  retour('/reglages/systeme', { ok: 'Modification annulée.' })
}

/**
 * « Annuler » du bandeau (audit UI, lot 1) : défait ce que la dernière action de ce membre vient d'inscrire au journal,
 * c'est-à-dire ses entrées plus récentes que `depuis` (le journal au moment de l'envoi) et faites dans les 5 secondes
 * de la plus récente. Du plus récent au plus ancien, comme dans Réglages › Système.
 */
export async function annulerDerniereAction(f: FormData) {
  const q = await qui()
  const depuis = Number(f.get('depuis'))
  const brut = String(f.get('retour') ?? '/')
  const chemin = brut.startsWith('/') && !brut.startsWith('//') ? brut : '/'
  const b = bd()
  const entrees = Number.isFinite(depuis)
    ? b
        .select({ id: tableJournal.id, quand: tableJournal.quand })
        .from(tableJournal)
        .where(and(gt(tableJournal.id, depuis), eq(tableJournal.qui, q), isNull(tableJournal.annulePar), ne(tableJournal.action, 'annuler'), ne(tableJournal.action, 'reprendre')))
        .orderBy(desc(tableJournal.id))
        .all()
    : []
  const recentes = entrees.filter((e) => Date.parse(entrees[0].quand) - Date.parse(e.quand) <= 5000)
  if (!recentes.length) retourAnnule(chemin, { erreur: 'Rien à annuler : cette modification est peut-être déjà défaite. Le journal complet est dans Réglages › Système.' })
  try {
    for (const e of recentes) annuler(b, e.id, q)
  } catch (e) {
    retourAnnule(chemin, { erreur: e instanceof ErreurJournal ? e.message : 'Annulation impossible. Le journal complet est dans Réglages › Système.' })
  }
  retourAnnule(chemin, { ok: 'C’est annulé.' })
}

function retourAnnule(chemin: string, o: { ok?: string; erreur?: string }): never {
  revalidatePath('/', 'layout')
  const [base, requete = ''] = chemin.split('?')
  const p = new URLSearchParams(requete)
  for (const [k, v] of Object.entries(o)) if (v) p.set(k, v)
  p.set('annule', '1')
  redirect(`${base}?${p}`)
}

/** Les relevés du rejeu deviennent les données de l'app ; la base d'avant est sauvegardée d'abord. */
export async function reprendreLeRejeu(f: FormData) {
  const q = await qui()
  if (modeDemo()) retour('/reglages/systeme', { erreur: 'Pas en mode démo.' })
  if (f.get('compris') !== 'on') retour('/reglages/systeme', { erreur: 'Cochez la case pour confirmer.' })
  let r: Awaited<ReturnType<typeof reprendreRejeu>> | null = null
  try {
    r = await reprendreRejeu(etatBase().sqlite, q)
  } catch (e) {
    retour('/reglages/systeme', { erreur: e instanceof Error ? e.message : String(e) })
  }
  retour('/reglages/systeme', { ok: `Relevés repris : ${r!.comptes} comptes, ${r!.operations} opérations. Votre base d’avant est sauvegardée (${path.basename(r!.sauvegarde)}).` })
}

/** Remet la base telle qu'elle était dans une sauvegarde ; la base actuelle est sauvegardée aussi. */
export async function restaurerSauvegarde(f: FormData) {
  await qui()
  if (modeDemo()) retour('/reglages/systeme', { erreur: 'Pas en mode démo.' })
  const nom = String(f.get('nom') ?? '')
  try {
    await restaurer(etatBase().sqlite, nom)
  } catch (e) {
    retour('/reglages/systeme', { erreur: e instanceof Error ? e.message : String(e) })
  }
  retour('/reglages/systeme', { ok: `Base restaurée depuis ${nom}. La base d’avant la restauration est sauvegardée elle aussi.` })
}

/** « Ce relevé n'existe pas » (aucune opération ce mois-là) ou, depuis Réglages › Comptes, « Rétablir ». */
export async function basculerReleveSansObjet(f: FormData) {
  const moi = await qui()
  const compteId = String(f.get('compteId') ?? '')
  const mois = String(f.get('mois') ?? '')
  const inexistant = f.get('inexistant') === '1'
  const ref = (await headers()).get('referer')
  const ici = String(f.get('ici') ?? '') || (ref ? new URL(ref).pathname : '/')
  const c = bd().select().from(tableCompte).where(eq(tableCompte.id, compteId)).get()
  if (!c || !/^\d{4}-\d{2}$/.test(mois)) retour(ici, { erreur: 'Relevé introuvable.' })
  marquerSansReleve(bd(), { compteId, mois }, inexistant, moi, `${c!.nom}${c!.derniers4 ? ` ··${c!.derniers4}` : ''}`)
  retour(ici, { ok: inexistant ? 'Noté : ce relevé ne manque plus.' : 'Relevé attendu de nouveau.' })
}
