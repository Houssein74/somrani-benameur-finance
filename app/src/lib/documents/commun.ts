// Outils communs du lot 4 : dates, textes, identifiants, empreintes d'adresses et entités du journal.
import crypto from 'node:crypto'
import * as d from '../db/schema-documents'

export const DATE = /^\d{4}-\d{2}-\d{2}$/
export const dateOk = (x: string | null | undefined): string | null => (x && DATE.test(x) ? x : null)
export const aujourdhuiIso = () => new Date().toISOString().slice(0, 10)

export const plusJours = (date: string, n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
export const ecart = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000)

/** Minuscules, sans accents ni ponctuation ni espaces : « Hydro-Québec » → « hydroquebec ». */
export const compact = (x: string | null | undefined) =>
  (x ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')

/** Le texte d'une opération contient-il ce motif ? Comparaison sans accents, espaces ni ponctuation. */
export const contient = (texte: string | null | undefined, motif: string | null | undefined) => {
  const m = compact(motif)
  return m.length >= 3 && compact(texte).includes(m)
}

export const nouvelId = (prefixe: string) => `${prefixe}-${crypto.randomUUID().slice(0, 12)}`

/**
 * L'empreinte d'une adresse : elle seule est gardée, jamais l'adresse. Numéro civique et rue, sans accents ni
 * casse ; deux factures du même lieu donnent la même empreinte.
 */
export function empreinteAdresse(adresse: string | null | undefined): string | null {
  const a = (adresse ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\b(app|appartement|apt|unite|logement|bureau)\b\.?\s*\S+/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  // Le numéro civique et les deux premiers mots de la rue suffisent à reconnaître le lieu.
  const m = a.match(/^(\d+[a-z]?)\s+(?:(?:rue|ch|chemin|boul|boulevard|av|avenue|rang|route|montee|place|terrasse|du|de|des|la|le)\s+)*([a-z0-9]+(?:\s+[a-z0-9]+)?)/)
  const cle = m ? `${m[1]} ${m[2]}` : a.split(' ').slice(0, 3).join(' ')
  if (cle.length < 4) return null
  return crypto.createHash('sha256').update(`boussole-adresse|${cle}`).digest('hex').slice(0, 24)
}

/** Cents depuis un texte saisi : « 1 234,56 » ou « 1234.56 ». */
export function centsDe(v: FormDataEntryValue | string | null | undefined): number | null {
  const t = String(v ?? '').replace(/[\s  $]/g, '').replace(',', '.')
  if (!/^-?\d+(\.\d{1,2})?$/.test(t)) return null
  return Math.round(Number(t) * 100)
}

/** Les tables du lot 4 modifiées à la main : chaque changement passe par le journal (et s'annule). */
export const ENTITES_DOCUMENTS = {
  fournisseur: { table: d.fournisseur, cle: d.fournisseur.id, champCle: 'id', libelle: 'Fournisseur' },
  adresseBien: { table: d.adresseBien, cle: d.adresseBien.empreinte, champCle: 'empreinte', libelle: 'Lieu d’un bien' },
  facture: { table: d.facture, cle: d.facture.id, champCle: 'id', libelle: 'Facture' },
  police: { table: d.police, cle: d.police.id, champCle: 'id', libelle: 'Police d’assurance' },
  compteTaxes: { table: d.compteTaxes, cle: d.compteTaxes.id, champCle: 'id', libelle: 'Compte de taxes' },
  versementTaxes: { table: d.versementTaxes, cle: d.versementTaxes.id, champCle: 'id', libelle: 'Versement de taxes' },
  achatArticle: { table: d.achatArticle, cle: d.achatArticle.id, champCle: 'id', libelle: 'Article acheté' },
  travaux: { table: d.travaux, cle: d.travaux.id, champCle: 'id', libelle: 'Travaux' },
  pieceJointe: { table: d.pieceJointe, cle: d.pieceJointe.id, champCle: 'id', libelle: 'Pièce justificative' },
  titre: { table: d.titre, cle: d.titre.id, champCle: 'id', libelle: 'Titre' },
}

/** Les types de document du lot 4 : gardés comme « référence », jamais publiés en opérations. */
export const TYPES_PIECE = ['facture', 'travaux', 'police', 'compte_taxes', 'recu', 'achat_detail'] as const

export const NOM_TYPE_PIECE: Record<string, string> = {
  facture: 'Facture',
  travaux: 'Facture de travaux',
  police: 'Police d’assurance',
  compte_taxes: 'Compte de taxes',
  recu: 'Reçu',
  achat_detail: 'Historique de commandes Amazon',
  positions: 'Positions de placement',
}
