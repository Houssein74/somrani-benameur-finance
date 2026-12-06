// Ce que la projection suppose (revue B4, A10) : toutes les hypothèses en lecture, chacune avec sa valeur, sa source et
// « Modifier » vers la bonne étape de la mise en route. Rien ne se saisit ici, sauf la reprise d'un fichier ou d'un lien.
import Link from 'next/link'
import { Retour, Tete } from '@/components/ui'
import { bd } from '@/lib/db'
import { dateCourte, montant } from '@/lib/format'
import { construireBase, lireHypotheses } from '@/lib/simulateur/base'
import { comptesVises, lireLien } from '@/lib/simulateur/hypotheses-io'
import { differences, etatMiseEnRoute, etapeDuManque, lienEtape, lignesSupposees } from '@/lib/mise-en-route'
import { importerHypothesesAction } from '../actions'

export const dynamic = 'force-dynamic'

export default async function CeQueLaProjectionSuppose({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string; import?: string }> }) {
  const sp = await searchParams
  const t = bd()
  const b = construireBase(t)
  const lien = sp.import ? lireLien(sp.import) : null
  if (!b)
    return (
      <>
        <Retour href="/patrimoine/simulateur" libelle="Simulateur" />
        <Tete titre="Ce que la projection suppose" />
        <p className="corps">Déposez d’abord un relevé : la projection part de vos 12 derniers mois.</p>
      </>
    )
  const groupes = lignesSupposees(b)
  const { faites, total } = etatMiseEnRoute(t, b)
  const aConfirmer = groupes.flatMap((g) => g.lignes).filter((l) => l.aConfirmer).length
  const titre = b.manques.length === 0 && aConfirmer === 0 ? 'La projection a tout ce qu’il lui faut' : `${b.manques.length + aConfirmer} chose${b.manques.length + aConfirmer > 1 ? 's' : ''} à confirmer`
  return (
    <>
      <Retour href="/patrimoine/simulateur" libelle="Simulateur" />
      <Tete
        titre={titre}
        contexte={<>Ce que la projection suppose : chaque hypothèse avec sa valeur et d’où elle vient. Pour en changer une, « Modifier » ouvre la bonne étape de la <Link href="/reglages/mise-en-route">mise en route</Link> ({faites} sur {total} faites).</>}
      />
      {sp.ok && <p className="ok-msg" role="status">{sp.ok}</p>}
      {sp.erreur && <p className="err-msg" role="alert">{sp.erreur}</p>}
      {sp.import && (
        <div className="b-card mer-import">
          {lien ? (
            <ApercuLien lien={lien} brut={sp.import} />
          ) : (
            <p className="err-msg" role="alert" style={{ margin: 0 }}>Le lien d’hypothèses est illisible : rien n’a été proposé.</p>
          )}
        </div>
      )}
      {b.manques.length > 0 && (
        <div className="b-card mer-manques">
          <p className="corps" style={{ margin: 0 }}>Il manque encore :</p>
          <ul className="corps" style={{ margin: 0 }}>
            {b.manques.map((m) => {
              const e = etapeDuManque(m.champ)
              return <li key={m.champ}>{m.texte}{e && <> <Link href={lienEtape(e)}>Compléter</Link></>}</li>
            })}
          </ul>
        </div>
      )}
      {groupes.map(({ etape, lignes }) => (
        <section key={etape.cle} className="b-card mer-suppose">
          <div className="mer-suppose-tete">
            <h2 className="titre-section">{etape.titre}</h2>
            <Link className="b-btn b-btn--sec" href={lienEtape(etape.cle)}>Modifier</Link>
          </div>
          <dl className="mer-dl">
            {lignes.map((l) => (
              <div key={l.cle} className="mer-dl-ligne" data-confirmer={l.aConfirmer ? '1' : undefined}>
                <dt>{l.libelle}</dt>
                <dd>
                  <span className="mer-valeur">{l.valeur}</span>
                  <span className="note b-muted">{l.aConfirmer ? 'À confirmer. ' : ''}{l.source}</span>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <section className="b-card mer-suppose">
        <div className="mer-suppose-tete">
          <h2 className="titre-section">L’économie</h2>
          <Link className="b-btn b-btn--sec" href="/patrimoine/simulateur">Modifier</Link>
        </div>
        <p className="note b-muted" style={{ margin: '8px 0 0' }}>Des valeurs de départ prudentes, les mêmes pour tous les scénarios. Le simulateur les fait varier dans « Tous les réglages ».</p>
        <dl className="mer-dl">
          {[
            ['Inflation', `${pct(b.params.infl)} par an`],
            ['Hausse des salaires', `${pct(b.params.croiss)} par an`],
            ['Rendement des placements', `${pct(b.params.rend)} par an`],
            ['Hausse de la valeur des immeubles', `${pct(b.params.immo)} par an`],
            ['Hausse du loyer reçu', `${pct(b.params.loyerH)} par an`],
            ['Dépenses à la retraite', `${pct(b.params.retDep)} de celles d’aujourd’hui`],
          ].map(([l, x]) => (
            <div key={l} className="mer-dl-ligne">
              <dt>{l}</dt>
              <dd><span className="mer-valeur">{x}</span><span className="note b-muted">Valeur de départ du simulateur.</span></dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="b-card">
        <h2 className="titre-section">Garder ou reprendre ces hypothèses</h2>
        <p className="note" style={{ marginTop: 0 }}><a href="/patrimoine/hypotheses/export" download>Télécharger le fichier des hypothèses</a>, à garder avec vos documents.</p>
        <details>
          <summary className="note">Reprendre un fichier d’hypothèses</summary>
          <form action={importerHypothesesAction} style={{ display: 'grid', gap: 8, marginTop: 8 }}>
            <label className="note">Collez le contenu du fichier téléchargé
              <textarea className="inp" name="json" rows={4} required style={{ fontFamily: 'var(--font-mono, monospace)' }} />
            </label>
            <button className="b-btn" type="submit" style={{ justifySelf: 'start' }}>Reprendre</button>
          </form>
        </details>
      </section>
    </>
  )
}

const pct = (n: number) => `${n.toLocaleString('fr-CA', { maximumFractionDigits: 2 })} %`
const FREQ: Record<string, string> = { mensuel: 'par mois', aux_deux_semaines: 'aux deux semaines', hebdomadaire: 'chaque semaine' }

/** L'aperçu d'un lien d'hypothèses : ce qui changerait, en clair, avant tout enregistrement. */
function ApercuLien({ lien, brut }: { lien: NonNullable<ReturnType<typeof lireLien>>; brut: string }) {
  const t = bd()
  const avant = lireHypotheses(t)
  const champs = differences(avant, lien.hypotheses)
  const vises = comptesVises(t, lien.dettes)
  return (
    <>
      <p className="corps" style={{ marginTop: 0 }}>Un lien propose {champs.length ? `${champs.length} changement${champs.length > 1 ? 's' : ''}` : 'aucun changement d’hypothèse'}. Rien n’est enregistré avant votre clic.</p>
      {champs.length > 0 && (
        <ul className="corps mer-diff">
          {champs.map((c) => <li key={c.nom}><strong>{c.nom}</strong> : {c.apres} <span className="b-muted">(avant : {c.avant})</span></li>)}
        </ul>
      )}
      {vises.length > 0 && (
        <>
          <p className="corps">Il pose aussi les conditions de vos dettes :</p>
          <ul className="corps mer-diff">
            {vises.map(({ d, comptes }, i) => (
              <li key={i}>
                {comptes.length ? comptes.map((c) => c.nom).join(', ') : <span className="b-muted">« {d.compte} » : aucun compte trouvé, ignoré</span>}
                {comptes.length > 0 && ` : ${[d.taux != null && `taux ${String(d.taux).replace('.', ',')} %${d.typeTaux ? ` (${d.typeTaux})` : ''}`, d.paiement != null && `paiement ${montant(Math.round(d.paiement * 100), { decimales: true })} ${FREQ[d.frequence ?? 'mensuel']}`, d.finTerme && `fin du terme le ${dateCourte(d.finTerme)}`].filter(Boolean).join(', ')}`}
              </li>
            ))}
          </ul>
        </>
      )}
      <form action={importerHypothesesAction} className="mer-actions">
        <input type="hidden" name="lien" value={brut} />
        <button className="b-btn b-btn--pri" type="submit">Enregistrer</button>
        <Link className="b-btn b-btn--sec" href="/patrimoine/hypotheses">Annuler</Link>
      </form>
    </>
  )
}
