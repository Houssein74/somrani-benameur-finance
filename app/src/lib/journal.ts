// Toute modification d'une donnée passe par ici : elle est inscrite au journal avec l'état avant et après,
// ce qui rend chaque correction réversible (« Annuler »).
import { and, desc, eq, gt, isNull, ne } from 'drizzle-orm'
import type { SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core'
import type { BD } from './db'
import * as s from './db/schema'
import { publier, retirer } from './ingestion/pipeline'
import { ENTITES_DOCUMENTS } from './documents/commun'

type Entree = { table: SQLiteTable; cle: SQLiteColumn; champCle: string; libelle: string }

export const ENTITES = {
  membre: { table: s.membre, cle: s.membre.id, champCle: 'id', libelle: 'Membre' },
  bien: { table: s.bien, cle: s.bien.id, champCle: 'id', libelle: 'Bien' },
  compte: { table: s.compte, cle: s.compte.id, champCle: 'id', libelle: 'Compte' },
  dette: { table: s.dette, cle: s.dette.compteId, champCle: 'compteId', libelle: 'Dette' },
  categorie: { table: s.categorie, cle: s.categorie.id, champCle: 'id', libelle: 'Catégorie' },
  marchand: { table: s.marchand, cle: s.marchand.id, champCle: 'id', libelle: 'Marchand' },
  operation: { table: s.operation, cle: s.operation.id, champCle: 'id', libelle: 'Opération' },
  etiquette: { table: s.etiquette, cle: s.etiquette.id, champCle: 'id', libelle: 'Étiquette' },
  regle: { table: s.regle, cle: s.regle.id, champCle: 'id', libelle: 'Règle' },
  scenario: { table: s.scenario, cle: s.scenario.id, champCle: 'id', libelle: 'Scénario' },
  abonnement: { table: s.abonnement, cle: s.abonnement.id, champCle: 'id', libelle: 'Abonnement' },
  budget: { table: s.budget, cle: s.budget.categorieId, champCle: 'categorieId', libelle: 'Budget' },
  fraisBien: { table: s.fraisBien, cle: s.fraisBien.id, champCle: 'id', libelle: 'Frais d’un bien' },
  fraisPaiement: { table: s.fraisPaiement, cle: s.fraisPaiement.id, champCle: 'id', libelle: 'Paiement d’un frais' },
  ...ENTITES_DOCUMENTS,
  detection: { table: s.detection, cle: s.detection.id, champCle: 'id', libelle: 'Élément d’Aujourd’hui' },
  reglageDetecteur: { table: s.reglageDetecteur, cle: s.reglageDetecteur.detecteur, champCle: 'detecteur', libelle: 'Réglage d’un détecteur' },
  rappel: { table: s.rappel, cle: s.rappel.id, champCle: 'id', libelle: 'Rappel' },
  parametre: { table: s.parametre, cle: s.parametre.cle, champCle: 'cle', libelle: 'Réglage' },
} satisfies Record<string, Entree>

export type NomEntite = keyof typeof ENTITES
export type Qui = string // id du membre, « mcp » ou « systeme »
type Ligne = Record<string, unknown>

function lire(bd: BD, entite: NomEntite, id: string): Ligne | undefined {
  const e: Entree = ENTITES[entite]
  return bd.select().from(e.table).where(eq(e.cle, id)).get() as Ligne | undefined
}

export function inscrire(bd: BD, v: { qui: Qui; action: string; entite: string; entiteId: string; avant: unknown; apres: unknown; resume: string }) {
  return bd.insert(s.journal).values({ ...v, quand: new Date().toISOString() }).returning({ id: s.journal.id }).get().id
}

export class ErreurJournal extends Error {}

export function creer(bd: BD, entite: NomEntite, valeurs: Ligne, qui: Qui, resume: string): number {
  const e: Entree = ENTITES[entite]
  return bd.transaction((tx) => {
    tx.insert(e.table).values(valeurs as never).run()
    const id = String(valeurs[e.champCle])
    return inscrire(tx as unknown as BD, { qui, action: 'creer', entite, entiteId: id, avant: null, apres: lire(tx as unknown as BD, entite, id), resume })
  })
}

/** Modifie les champs donnés ; ne fait rien (et n'inscrit rien) si rien ne change. */
export function modifier(bd: BD, entite: NomEntite, id: string, changements: Ligne, qui: Qui, resume: string): number | null {
  const e: Entree = ENTITES[entite]
  return bd.transaction((tx) => {
    const t = tx as unknown as BD
    const avant = lire(t, entite, id)
    if (!avant) throw new ErreurJournal(`${e.libelle} introuvable : ${id}`)
    const utiles = Object.fromEntries(Object.entries(changements).filter(([k, v]) => k in avant && JSON.stringify(avant[k]) !== JSON.stringify(v)))
    if (!Object.keys(utiles).length) return null
    t.update(e.table).set(utiles as never).where(eq(e.cle, id)).run()
    return inscrire(t, { qui, action: 'modifier', entite, entiteId: id, avant, apres: lire(t, entite, id), resume })
  })
}

export function supprimer(bd: BD, entite: NomEntite, id: string, qui: Qui, resume: string): number {
  const e: Entree = ENTITES[entite]
  return bd.transaction((tx) => {
    const t = tx as unknown as BD
    const avant = lire(t, entite, id)
    if (!avant) throw new ErreurJournal(`${e.libelle} introuvable : ${id}`)
    t.delete(e.table).where(eq(e.cle, id)).run()
    return inscrire(t, { qui, action: 'supprimer', entite, entiteId: id, avant, apres: null, resume })
  })
}

/**
 * Annule une entrée du journal en remettant l'état d'avant. Refusé si une modification plus récente
 * de la même donnée n'a pas été annulée d'abord : on annule toujours du plus récent au plus ancien.
 */
export function annuler(bd: BD, journalId: number, qui: Qui): number {
  return bd.transaction((tx) => {
    const t = tx as unknown as BD
    const j = t.select().from(s.journal).where(eq(s.journal.id, journalId)).get()
    if (!j) throw new ErreurJournal('Entrée du journal introuvable.')
    if (j.annulePar) throw new ErreurJournal('Cette modification est déjà annulée.')
    if (j.action === 'annuler') throw new ErreurJournal('Une annulation ne s’annule pas : refaites la modification.')
    if (j.action === 'reprendre') throw new ErreurJournal('Une reprise du rejeu se défait en restaurant la sauvegarde d’avant (Réglages › Système › Sauvegardes).')
    const nonAnnulees = t
      .select({ id: s.journal.id })
      .from(s.journal)
      .where(
        and(eq(s.journal.entite, j.entite), eq(s.journal.entiteId, j.entiteId), gt(s.journal.id, j.id), isNull(s.journal.annulePar), ne(s.journal.action, 'annuler')),
      )
      .all()
    if (nonAnnulees.length) throw new ErreurJournal('Une modification plus récente de la même donnée existe : annulez-la d’abord.')
    if (j.entite === 'document') {
      // Publier un document s'annule en le retirant, et inversement.
      if (j.action === 'publier') retirer(t, j.entiteId, qui)
      else if (j.action === 'retirer') publier(t, j.entiteId, qui, { malgreEcart: true })
      const derniere = t.select({ id: s.journal.id }).from(s.journal).where(eq(s.journal.entiteId, j.entiteId)).orderBy(desc(s.journal.id)).get()!
      // L'action inverse vient d'être inscrite : on la marque comme l'annulation de celle-ci.
      t.update(s.journal).set({ action: 'annuler', resume: `Annulé : ${j.resume}` }).where(eq(s.journal.id, derniere.id)).run()
      t.update(s.journal).set({ annulePar: derniere.id }).where(eq(s.journal.id, j.id)).run()
      return derniere.id
    }
    const entite = j.entite as NomEntite
    const e: Entree = ENTITES[entite]
    if (!e) throw new ErreurJournal(`Type inconnu : ${j.entite}`)
    const avant = j.avant as Ligne | null
    try {
      if (j.action === 'creer') t.delete(e.table).where(eq(e.cle, j.entiteId)).run()
      else if (j.action === 'supprimer') t.insert(e.table).values(avant as never).run()
      else if (j.action === 'modifier') t.update(e.table).set(avant as never).where(eq(e.cle, j.entiteId)).run()
    } catch (err) {
      if (String((err as { code?: string }).code).startsWith('SQLITE_CONSTRAINT'))
        throw new ErreurJournal('D’autres données dépendent de celle-ci : annulez d’abord les modifications qui les ont ajoutées (plus haut dans le journal).')
      throw err
    }
    const nouvelle = inscrire(t, { qui, action: 'annuler', entite: j.entite, entiteId: j.entiteId, avant: j.apres, apres: j.avant, resume: `Annulé : ${j.resume}` })
    t.update(s.journal).set({ annulePar: nouvelle }).where(eq(s.journal.id, j.id)).run()
    return nouvelle
  })
}
