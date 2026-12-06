import { Retour, Tete } from '@/components/ui'
import { bd } from '@/lib/db'
import { dateCourte } from '@/lib/format'
import { aRevoir, parametresAnnuels } from '@/lib/parametres-annuels'
import { Message } from '../Message'
import { parametreAction } from './actions'
import { ChampJour } from '../mise-en-route/champs'

export const dynamic = 'force-dynamic'

export default async function Parametres({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const sp = await searchParams
  const b = bd()
  const ps = parametresAnnuels(b)
  const revoir = new Set(aRevoir(b).map((p) => p.cle))
  return (
    <>
      <Retour href="/reglages" libelle="Réglages" />
      <Tete titre="Paramètres annuels" contexte="Les plafonds et seuils publics qui changent chaque année. Chacun garde sa source et la date où il a été vérifié ; en janvier, ceux de l’année passée sont marqués à revoir. Le simulateur lit le seuil de la PSV ici." />
      <Message {...sp} />
      <div className="stack">
        {ps.map((p) => (
          <form key={p.cle} action={parametreAction} className="b-card" style={{ padding: 16, display: 'grid', gap: 8 }}>
            <input type="hidden" name="cle" value={p.cle} />
            <div className="corps" style={{ fontWeight: 600 }}>{p.libelle}{revoir.has(p.cle) ? <span className="note" style={{ color: 'var(--watch)' }}> · à revoir pour cette année</span> : null}</div>
            <div className="b-form-ligne">
              <label className="note">Valeur ({p.unite})<input className="inp" name="valeur" inputMode="decimal" defaultValue={String(p.valeur)} required style={{ width: 120 }} /></label>
              <label className="note">Année<input className="inp" name="an" inputMode="numeric" defaultValue={String(p.an)} required style={{ width: 80 }} /></label>
              <div className="note mer-verifie">Vérifié le<ChampJour name="verifieLe" defaultValue={p.verifieLe} libelle={`Vérification de « ${p.libelle} »`} debut={new Date().getFullYear() - 10} fin={new Date().getFullYear()} /></div>
              <label className="note" style={{ flex: 1, minWidth: 'min(200px, 100%)' }}>Source<input className="inp" name="source" defaultValue={p.source} /></label>
              <button className="b-btn" type="submit">Enregistrer</button>
            </div>
            <span className="note b-muted">Vérifié le {dateCourte(p.verifieLe)}.</span>
          </form>
        ))}
      </div>
    </>
  )
}
