// Paramètres annuels : les plafonds et seuils publics qui changent chaque année (CELI, REER, SCEE, PSV), avec leur
// source et la date où ils ont été vérifiés. Des règles publiques, pas des chiffres de la famille : les valeurs de
// départ sont ici, vos corrections vivent dans la table parametre (« parametres-annuels ») et passent par le journal.
import { eq } from 'drizzle-orm'
import type { BD } from './db'
import * as s from './db/schema'
import { creer, modifier, type Qui } from './journal'

export type ParametreAnnuel = { cle: string; libelle: string; valeur: number; unite: '$' | '%'; an: number; source: string; verifieLe: string }

const SOURCE = 'canadian-finance-planner-skill (chiffres 2026), revus pour la spec le 4 déc. 2026'
export const PARAMETRES_DEPART: ParametreAnnuel[] = [
  { cle: 'celi-annuel', libelle: 'CELI : nouveaux droits par an', valeur: 7000, unite: '$', an: 2026, source: SOURCE, verifieLe: '2026-07-11' },
  { cle: 'celi-cumul', libelle: 'CELI : droits cumulés, admissible depuis 2009', valeur: 109000, unite: '$', an: 2026, source: SOURCE, verifieLe: '2026-07-11' },
  { cle: 'reer-plafond', libelle: 'REER : plafond de cotisation', valeur: 33810, unite: '$', an: 2026, source: SOURCE, verifieLe: '2026-07-11' },
  { cle: 'scee-taux', libelle: 'SCEE : subvention sur les cotisations REEE', valeur: 20, unite: '%', an: 2026, source: SOURCE, verifieLe: '2026-07-11' },
  { cle: 'scee-base', libelle: 'SCEE : cotisation annuelle subventionnée', valeur: 2500, unite: '$', an: 2026, source: SOURCE, verifieLe: '2026-07-11' },
  { cle: 'scee-vie', libelle: 'SCEE : maximum à vie par enfant', valeur: 7200, unite: '$', an: 2026, source: SOURCE, verifieLe: '2026-07-11' },
  { cle: 'psv-seuil', libelle: 'PSV : seuil de récupération, par personne', valeur: 95323, unite: '$', an: 2026, source: SOURCE, verifieLe: '2026-07-11' },
  // Facteurs des rentes publiques, lus par le simulateur (rentes()). Le RRQ réduit de 0,5 % à 0,6 % par mois selon le
  // montant de la rente : 0,6 % est le cas d'une rente pleine.
  { cle: 'rrq-reduction-mois', libelle: 'RRQ : réduction par mois avant 65 ans (dès 60 ans)', valeur: 0.6, unite: '%', an: 2026, source: 'Retraite Québec, « À quel âge demander votre rente de retraite » (rrq.gouv.qc.ca)', verifieLe: '2026-12-06' },
  { cle: 'rrq-bonification-mois', libelle: 'RRQ : bonification par mois après 65 ans (jusqu’à 72 ans)', valeur: 0.7, unite: '%', an: 2026, source: 'Retraite Québec, « À quel âge demander votre rente de retraite » (rrq.gouv.qc.ca)', verifieLe: '2026-12-06' },
  { cle: 'psv-bonification-mois', libelle: 'PSV : bonification par mois de report (jusqu’à 70 ans)', valeur: 0.6, unite: '%', an: 2026, source: 'Canada.ca, « Quand commencer votre pension de la Sécurité de la vieillesse »', verifieLe: '2026-12-06' },
  { cle: 'frv-plafond-moins-55', libelle: 'FRV (Québec) : retrait maximal par an avant 55 ans (taux prescrit ; aucun maximum dès 55 ans)', valeur: 6.25, unite: '%', an: 2026, source: 'Retraite Québec, « Taux relatifs aux FRV » et « Caractéristiques du FRV » (retraitequebec.gouv.qc.ca)', verifieLe: '2026-12-06' },
  { cle: 'psv-hausse-75', libelle: 'PSV : hausse permanente à 75 ans', valeur: 10, unite: '%', an: 2026, source: 'Canada.ca, « Montant que vous pourriez recevoir » (Sécurité de la vieillesse)', verifieLe: '2026-12-06' },
]

const CLE = 'parametres-annuels'

export function parametresAnnuels(t: BD): ParametreAnnuel[] {
  const v = (t.select().from(s.parametre).where(eq(s.parametre.cle, CLE)).get()?.valeur ?? {}) as Record<string, Partial<ParametreAnnuel>>
  return PARAMETRES_DEPART.map((p) => ({ ...p, ...v[p.cle], cle: p.cle, libelle: p.libelle, unite: p.unite }))
}

export const parametreAnnuel = (t: BD, cle: string) => parametresAnnuels(t).find((p) => p.cle === cle)!

/** Les valeurs d'une année passée sont à revoir (en janvier, les plafonds changent). */
export function aRevoir(t: BD, aujourdhui = new Date().toISOString().slice(0, 10)): ParametreAnnuel[] {
  const an = Number(aujourdhui.slice(0, 4))
  return parametresAnnuels(t).filter((p) => p.an < an)
}

export function enregistrerParametre(t: BD, cle: string, v: { valeur: number; an: number; source: string; verifieLe: string }, qui: Qui) {
  const p = PARAMETRES_DEPART.find((x) => x.cle === cle)
  if (!p) throw new Error('Paramètre inconnu.')
  if (!(v.valeur >= 0) || !Number.isFinite(v.valeur)) throw new Error('Valeur illisible.')
  if (!(v.an >= 2020 && v.an <= 2100)) throw new Error('Année illisible.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.verifieLe)) throw new Error('Choisissez la date de vérification avec le calendrier.')
  const ligne = t.select().from(s.parametre).where(eq(s.parametre.cle, CLE)).get()
  const tout = { ...((ligne?.valeur ?? {}) as Record<string, unknown>), [cle]: { valeur: v.valeur, an: v.an, source: v.source.trim() || p.source, verifieLe: v.verifieLe } }
  const resume = `${p.libelle} : ${v.valeur} ${p.unite} (${v.an})`
  if (ligne) modifier(t, 'parametre', CLE, { valeur: tout }, qui, resume)
  else creer(t, 'parametre', { cle: CLE, valeur: tout }, qui, resume)
}
