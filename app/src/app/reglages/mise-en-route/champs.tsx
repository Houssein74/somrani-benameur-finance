'use client'
// Champs de la mise en route : des lignes à ajouter ou retirer (jamais de code à taper) et un jour du calendrier en trois
// listes (jamais selon la langue du navigateur).
import { useState } from 'react'
import { ChampMois } from '@/components/ui'
import { MOIS_LONGS } from '@/lib/format'

export type Colonne = {
  cle: string
  libelle: string
  type: 'texte' | 'nombre' | 'mois' | 'choix'
  /** Pour `choix` : les valeurs offertes. */
  options?: { valeur: string; libelle: string }[]
  /** Valeur d'une nouvelle ligne. */
  defaut?: string
  largeur?: number
  aide?: string
}

/**
 * Des lignes de champs : chaque colonne part dans le formulaire sous `<nom>-<colonne>`, répété une fois par ligne, et
 * `lignes:<nom>` dit que la liste est là (même vide). Une ligne retirée n'envoie rien.
 */
export function Lignes({ nom, colonnes, lignes, ajouter, vide, caches = [] }: { nom: string; colonnes: Colonne[]; lignes: Record<string, string>[]; ajouter: string; vide?: string; caches?: { cle: string; defaut?: string }[] }) {
  const [rangs, setRangs] = useState(() => lignes.map((l, i) => ({ id: i, v: l })))
  const [suivant, setSuivant] = useState(lignes.length)
  const neuve = () => Object.fromEntries([...colonnes.map((c) => [c.cle, c.defaut ?? '']), ...caches.map((c) => [c.cle, c.defaut ?? ''])])
  return (
    <div className="mer-lignes">
      <input type="hidden" name={`lignes:${nom}`} value="1" />
      {rangs.length === 0 && vide && <p className="note b-muted" style={{ margin: 0 }}>{vide}</p>}
      {rangs.map((r, i) => (
        <fieldset key={r.id} className="mer-ligne">
          <legend className="mer-ligne-titre">Ligne {i + 1}</legend>
          {caches.map((c) => <input key={c.cle} type="hidden" name={`${nom}-${c.cle}`} value={r.v[c.cle] ?? ''} />)}
          {colonnes.map((c) => (
            <label key={c.cle} className="champ mer-cellule" style={c.largeur ? { maxWidth: c.largeur } : undefined}>
              <span>{c.libelle}</span>
              {c.type === 'mois' ? (
                <ChampMois name={`${nom}-${c.cle}`} defaultValue={r.v[c.cle]} libelle={c.libelle} debut={new Date().getFullYear() - 1} fin={new Date().getFullYear() + 30} />
              ) : c.type === 'choix' ? (
                <select className="inp" name={`${nom}-${c.cle}`} defaultValue={r.v[c.cle]}>
                  <option value="">—</option>
                  {c.options?.map((o) => <option key={o.valeur} value={o.valeur}>{o.libelle}</option>)}
                </select>
              ) : (
                <input className="inp" name={`${nom}-${c.cle}`} defaultValue={r.v[c.cle]} inputMode={c.type === 'nombre' ? 'decimal' : undefined} autoComplete="off" />
              )}
              {c.aide && <small className="note b-muted">{c.aide}</small>}
            </label>
          ))}
          <button type="button" className="b-btn b-btn--sec mer-retirer" onClick={() => setRangs(rangs.filter((x) => x.id !== r.id))}>Retirer</button>
        </fieldset>
      ))}
      <button
        type="button"
        className="b-btn b-btn--sec"
        style={{ justifySelf: 'start' }}
        onClick={() => {
          setRangs([...rangs, { id: suivant, v: neuve() }])
          setSuivant(suivant + 1)
        }}
      >
        {ajouter}
      </button>
    </div>
  )
}

/** Un jour du calendrier (AAAA-MM-JJ) en trois listes : jour, mois, année. La valeur part sous `name`. */
export function ChampJour({ name, defaultValue, debut, fin, libelle = 'Date' }: { name: string; defaultValue?: string | null; debut?: number; fin?: number; libelle?: string }) {
  const an = new Date().getFullYear()
  const [annee, setAnnee] = useState(defaultValue?.slice(0, 4) ?? '')
  const [mois, setMois] = useState(defaultValue?.slice(5, 7) ?? '')
  const [jour, setJour] = useState(defaultValue?.slice(8, 10) ?? '')
  const de = debut ?? an - 5
  const a = fin ?? an + 30
  const annees = Array.from({ length: a - de + 1 }, (_, i) => String(de + i))
  const valeur = annee && mois && jour ? `${annee}-${mois}-${jour}` : ''
  return (
    <span className="b-champ-mois" role="group" aria-label={libelle}>
      <select aria-label={`${libelle} : jour`} value={jour} onChange={(e) => setJour(e.target.value)}>
        <option value="">jour</option>
        {Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, '0')).map((j) => <option key={j} value={j}>{Number(j)}</option>)}
      </select>
      <select aria-label={`${libelle} : mois`} value={mois} onChange={(e) => setMois(e.target.value)}>
        <option value="">mois</option>
        {MOIS_LONGS.map((m, i) => <option key={m} value={String(i + 1).padStart(2, '0')}>{m}</option>)}
      </select>
      <select aria-label={`${libelle} : année`} value={annee} onChange={(e) => setAnnee(e.target.value)}>
        <option value="">année</option>
        {annees.map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
      <input type="hidden" name={name} value={valeur} />
    </span>
  )
}

/** Le terme d'une dette : une date de fin, ou « taux variable, sans terme ». */
export function ChoixTerme({ id, finTerme, sansTerme, nom }: { id: string; finTerme: string | null; sansTerme: boolean; nom: string }) {
  const [choix, setChoix] = useState(finTerme ? 'date' : sansTerme ? 'sans' : '')
  return (
    <fieldset className="mer-terme">
      <legend className="note b-muted">Le terme de {nom}</legend>
      <label className="mer-radio">
        <input type="radio" name={`terme:${id}`} value="date" checked={choix === 'date'} onChange={() => setChoix('date')} />
        Le terme finit le…
      </label>
      {choix === 'date' && <ChampJour name={`finTerme:${id}`} defaultValue={finTerme} libelle={`Fin du terme de ${nom}`} />}
      <label className="mer-radio">
        <input type="radio" name={`terme:${id}`} value="sans" checked={choix === 'sans'} onChange={() => setChoix('sans')} />
        Taux variable, sans terme
      </label>
    </fieldset>
  )
}
