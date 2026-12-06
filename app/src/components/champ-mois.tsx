'use client'
// Champ de mois (AAAA-MM) en deux listes, mois en français et année : ne dépend pas de la langue du navigateur.
// La valeur part dans le formulaire sous `name`, comme un <input type="month">.
import { useState } from 'react'
import { MOIS_LONGS } from '@/lib/format'

export function ChampMois({ name, defaultValue, debut, fin, requis, libelle = 'Mois', id }: { name: string; defaultValue?: string | null; debut?: number; fin?: number; requis?: boolean; libelle?: string; id?: string }) {
  const an = new Date().getFullYear()
  const [annee, setAnnee] = useState(defaultValue?.slice(0, 4) ?? '')
  const [mois, setMois] = useState(defaultValue?.slice(5, 7) ?? '')
  const de = debut ?? Math.min(an - 70, Number(annee) || an)
  const a = fin ?? Math.max(an + 50, Number(annee) || an)
  const annees = Array.from({ length: a - de + 1 }, (_, i) => String(a - i))
  const valeur = annee && mois ? `${annee}-${mois}` : ''
  return (
    <span className="b-champ-mois" role="group" aria-label={libelle}>
      <select id={id} aria-label={`${libelle} : mois`} value={mois} onChange={(e) => setMois(e.target.value)} required={requis}>
        <option value="">mois</option>
        {MOIS_LONGS.map((m, i) => (
          <option key={m} value={String(i + 1).padStart(2, '0')}>{m}</option>
        ))}
      </select>
      <select aria-label={`${libelle} : année`} value={annee} onChange={(e) => setAnnee(e.target.value)} required={requis}>
        <option value="">année</option>
        {annees.map((x) => (
          <option key={x} value={x}>{x}</option>
        ))}
      </select>
      <input type="hidden" name={name} value={valeur} />
    </span>
  )
}
