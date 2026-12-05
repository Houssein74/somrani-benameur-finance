// Petits morceaux communs des écrans du lot 4 (factures, Amazon, fiscalité, placements).
import '@/styles/documents.css'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { dateCourte } from '@/lib/format'

export function ChoixBien({ biens, valeur, nom = 'bien', famille = true }: { biens: { id: string; nom: string }[]; valeur?: string | null; nom?: string; famille?: boolean }) {
  return (
    <select className="inp" name={nom} defaultValue={valeur ?? (famille ? 'famille' : '')} aria-label="Bien">
      {!famille && <option value="">Choisir…</option>}
      {biens.map((b) => (
        <option key={b.id} value={b.id}>
          {b.id === 'duplex' ? 'Duplex (frais communs, part louée)' : b.nom}
        </option>
      ))}
      {famille && <option value="famille">Famille (aucun bien, ex. vos étages)</option>}
    </select>
  )
}

const STATUTS: Record<string, [string, string]> = {
  a_payer: ['à payer', 'b-chip--watch'],
  a_venir: ['à venir', ''],
  payee: ['payée', 'b-chip--good'],
  en_retard: ['impayée', 'b-chip--bad'],
  creditee: ['créditée', 'b-chip--good'],
}

export function Statut({ statut, feminin = true }: { statut: string; feminin?: boolean }) {
  const [mot, classe] = STATUTS[statut] ?? [statut, '']
  return <span className={`b-chip ${classe}`}>{feminin ? mot : mot.replace(/ée$/, 'é')}</span>
}

export function Panneau({ titre, sous, id, children, action }: { titre: ReactNode; sous?: ReactNode; id?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="b-card doc-panneau" id={id}>
      <div className="doc-panneau-tete">
        <h2 className="titre-section">{titre}</h2>
        {action}
      </div>
      {sous && <p className="note b-muted doc-sous">{sous}</p>}
      {children}
    </section>
  )
}

export const periode = (debut: string | null, fin: string | null) => (debut && fin ? `${dateCourte(debut)} – ${dateCourte(fin)}` : fin ? dateCourte(fin) : '—')

export function LienPaiement({ op, texte }: { op: { id: string; date: string } | null; texte?: string }) {
  if (!op) return null
  return <Link href={`/transactions?op=${encodeURIComponent(op.id)}#op`}>{texte ?? `payée le ${dateCourte(op.date)}`}</Link>
}

export const pct = (x: number) => `${Math.round(x * 100)} %`
