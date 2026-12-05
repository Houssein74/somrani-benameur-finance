// Ce que les détecteurs d'Aujourd'hui (lot 5) lisent des documents du lot 4 : échéances, factures impayées,
// consommations, prix suivis, retours Amazon sans remboursement. Montants en cents, dates ISO.
// Contrat convenu entre les fils lot 4 et lot 5 ; ce fichier appartient au lot 4.
import { eq } from 'drizzle-orm'
import type { BD } from '../db'
import * as s from '../db/schema'
import { apparierPieces } from '../documents/appariement'
import { retoursSansRemboursement as retoursAmazon } from '../documents/amazon-ecran'
import { aujourdhuiIso, ecart } from '../documents/commun'
import { comptesDeTaxes, consommations as consos, factures, hausse, lignesSuivies, polices } from '../documents/factures'

/** Une date à respecter, venue d'un document : versement de taxes, facture, renouvellement de police, travaux. */
export type EcheanceDocument = {
  cle: string
  genre: 'facture' | 'taxes' | 'police' | 'travaux' | 'autre'
  titre: string
  date: string
  montantCents: number | null
  /** Date du paiement apparié ; null tant qu'il n'est pas trouvé. */
  payeLe: string | null
  lien: string
}

/** Une facture dont l'échéance est passée de 3 jours sans paiement apparié. */
export type FactureImpayee = { cle: string; titre: string; echeance: string; montantCents: number; fraisRetardCents: number | null; lien: string }

/** Une période de consommation lue sur une facture (Hydro-Québec, gaz, eau). */
export type Consommation = { cle: string; compteur: string; debut: string; fin: string; quantite: number; unite: 'kWh' | 'm3'; montantCents: number }

/** Un prix suivi d'une fois à l'autre : ligne Bell, prime d'assurance, compte de taxes, évaluation foncière, facture. */
export type PrixSuivi = { cle: string; nom: string; genre: 'ligne_bell' | 'police' | 'taxes' | 'evaluation' | 'facture'; points: { date: string; montantCents: number }[] }

/** Un article Amazon retourné dont le remboursement n'a pas été trouvé 21 jours après le retour. */
export type RetourSansRemboursement = { cle: string; article: string; dateRetour: string; montantCents: number }

/** Factures, versements de taxes et renouvellements de polices, de 60 jours avant à 120 jours après aujourd'hui. */
export function echeancesDocuments(bd: BD, aujourdhui = aujourdhuiIso()): EcheanceDocument[] {
  apparierPieces(bd, aujourdhui)
  const dans = (d: string) => ecart(aujourdhui, d) >= -60 && ecart(aujourdhui, d) <= 120
  const res: EcheanceDocument[] = []
  for (const f of factures(bd)) {
    const date = f.echeance ?? f.date
    if (!dans(date) || f.statut === 'creditee') continue
    res.push({ cle: `facture:${f.id}`, genre: f.genre === 'travaux' ? 'travaux' : 'facture', titre: `${f.fournisseur}${f.bien ? `, ${f.bien.toLowerCase()}` : ''}`, date, montantCents: f.montantCents, payeLe: f.paiement?.date ?? null, lien: `/transactions/factures#${f.id}` })
  }
  for (const c of comptesDeTaxes(bd))
    for (const v of c.versements)
      if (dans(v.date)) res.push({ cle: `taxes:${v.id}`, genre: 'taxes', titre: `Taxes ${c.type}s${c.bien ? `, ${c.bien.toLowerCase()}` : ''}`, date: v.date, montantCents: v.montantCents, payeLe: v.opDate ?? null, lien: `/transactions/factures#${c.id}` })
  for (const p of polices(bd, aujourdhui))
    if (p.renouvellement && dans(p.renouvellement) && !p.fait)
      res.push({ cle: `police:${p.id}`, genre: 'police', titre: `Renouvellement de l’assurance ${p.type}${p.vehicule ? ` (${p.vehicule})` : ''}, ${p.assureur}`, date: p.renouvellement, montantCents: p.primeCents, payeLe: null, lien: `/transactions/factures#${p.id}` })
  return res.sort((a, b) => a.date.localeCompare(b.date))
}

/** Échéance passée de 3 jours sans paiement apparié (factures et versements de taxes). */
export function facturesImpayees(bd: BD, aujourdhui = aujourdhuiIso()): FactureImpayee[] {
  apparierPieces(bd, aujourdhui)
  const res: FactureImpayee[] = factures(bd)
    .filter((f) => f.statut === 'en_retard' && f.echeance)
    .map((f) => {
      const x = bd.select({ r: s.facture.fraisRetardCents }).from(s.facture).where(eq(s.facture.id, f.id)).get()
      return { cle: `facture:${f.id}`, titre: `${f.fournisseur}${f.bien ? `, ${f.bien.toLowerCase()}` : ''}`, echeance: f.echeance!, montantCents: f.montantCents, fraisRetardCents: x?.r ?? null, lien: `/transactions/factures#${f.id}` }
    })
  for (const c of comptesDeTaxes(bd))
    for (const v of c.versements.filter((x) => x.statut === 'en_retard'))
      res.push({ cle: `taxes:${v.id}`, titre: `Taxes ${c.type}s${c.bien ? `, ${c.bien.toLowerCase()}` : ''}`, echeance: v.date, montantCents: v.montantCents, fraisRetardCents: null, lien: `/transactions/factures#${c.id}` })
  return res
}

/** Une ligne par période de chaque compteur (électricité en kWh, eau ou gaz en m³). */
export function consommations(bd: BD): Consommation[] {
  return consos(bd)
    .filter((c) => c.unite === 'kWh' || c.unite === 'm3')
    .flatMap((c) => c.periodes.map((p) => ({ cle: `${c.cle}|${p.fin}`, compteur: c.compteur, debut: p.debut, fin: p.fin, quantite: p.quantite, unite: c.unite as 'kWh' | 'm3', montantCents: p.montantCents })))
}

/** L'historique de ce qui peut monter : lignes Bell, primes, comptes de taxes, évaluation foncière, factures récurrentes. */
export function prixSuivis(bd: BD): PrixSuivi[] {
  const res: PrixSuivi[] = lignesSuivies(bd).map((l) => ({ cle: `ligne:${l.cle}`, nom: `${l.fournisseur} : ${l.nom}`, genre: 'ligne_bell' as const, points: l.points }))
  const pol = new Map<string, PrixSuivi>()
  for (const p of polices(bd)) {
    if (!p.primeCents || !p.debut) continue
    const k = `police:${p.type}|${p.bienId ?? ''}|${p.vehicule ?? ''}`
    const x = pol.get(k) ?? { cle: k, nom: `Assurance ${p.type}${p.bien ? `, ${p.bien.toLowerCase()}` : ''}`, genre: 'police' as const, points: [] }
    x.points.push({ date: p.debut, montantCents: p.primeCents })
    pol.set(k, x)
  }
  const tax = new Map<string, PrixSuivi>()
  const ev = new Map<string, PrixSuivi>()
  for (const c of comptesDeTaxes(bd)) {
    const k = `${c.bienId ?? c.organisme}|${c.type}`
    const x = tax.get(k) ?? { cle: `taxes:${k}`, nom: `Taxes ${c.type}s${c.bien ? `, ${c.bien.toLowerCase()}` : ''}`, genre: 'taxes' as const, points: [] }
    x.points.push({ date: `${c.annee}-01-01`, montantCents: c.totalCents })
    tax.set(k, x)
    if (c.evalTotalCents && c.type === 'municipale') {
      const e = ev.get(k) ?? { cle: `evaluation:${k}`, nom: `Évaluation foncière${c.bien ? `, ${c.bien.toLowerCase()}` : ''}`, genre: 'evaluation' as const, points: [] }
      e.points.push({ date: `${c.annee}-01-01`, montantCents: c.evalTotalCents })
      ev.set(k, e)
    }
  }
  // Factures récurrentes sans lignes : par fournisseur et lieu, montant de chaque facture.
  const fac = new Map<string, PrixSuivi>()
  for (const f of factures(bd).filter((x) => x.genre === 'service' && !x.lignes.length && x.consommation == null)) {
    const k = `facture:${f.fournisseurId}|${f.bienId ?? ''}`
    const x = fac.get(k) ?? { cle: k, nom: `${f.fournisseur}${f.bien ? `, ${f.bien.toLowerCase()}` : ''}`, genre: 'facture' as const, points: [] }
    x.points.push({ date: f.date, montantCents: f.montantCents })
    fac.set(k, x)
  }
  const tri = (x: PrixSuivi) => ({ ...x, points: [...x.points].sort((a, b) => a.date.localeCompare(b.date)) })
  return [...res, ...pol.values(), ...tax.values(), ...ev.values(), ...[...fac.values()].filter((x) => x.points.length >= 2)].map(tri)
}

export function retoursSansRemboursement(bd: BD, aujourdhui = aujourdhuiIso()): RetourSansRemboursement[] {
  return retoursAmazon(bd, aujourdhui).map((r) => ({ cle: `amazon:${r.id}`, article: r.article, dateRetour: r.dateRetour, montantCents: r.montantCents }))
}

/** Pour les détecteurs : la règle « + 5 % et + 2 $ » déjà appliquée aux lignes. */
export const hausseSur3 = hausse
