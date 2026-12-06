// Les hypothèses du simulateur : ce qui n'est pas dans vos relevés (naissance, rentes, rôle de chaque paie et de chaque dette).
import Link from 'next/link'
import { Retour, Tete } from '@/components/ui'
import { Section } from '@/components/analyse'
import { bd } from '@/lib/db'
import { dateCourte, montant } from '@/lib/format'
import { construireBase, ROLES, ROLES_DETTE } from '@/lib/simulateur/base'
import { comptesVises, ecrireCourbe, ecrireEtudes, ecrireRsu, lireLien } from '@/lib/simulateur/hypotheses-io'
import { hypothesesAction, importerHypothesesAction } from '../actions'

export const dynamic = 'force-dynamic'

const MOIS_NOMS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
const v = (n: number) => (n ? String(n).replace('.', ',') : '')

function Champ({ nom, libelle, valeur, aide, type = 'text', largeur = 140, ...r }: { nom: string; libelle: string; valeur: string | number; aide?: string; type?: string; largeur?: number } & Record<string, unknown>) {
  return (
    <label className="champ">
      <span>{libelle}</span>
      <input className="inp" name={nom} type={type} defaultValue={valeur} inputMode={type === 'text' && typeof valeur === 'number' ? 'decimal' : undefined} style={{ maxWidth: largeur }} {...r} />
      {aide && <small className="note b-muted">{aide}</small>}
    </label>
  )
}

export default async function Hypotheses({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string; import?: string }> }) {
  const sp = await searchParams
  const b = construireBase(bd())
  if (!b) return <><Retour href="/patrimoine/simulateur" libelle="Simulateur" /><p className="corps">Déposez d’abord un relevé : les hypothèses complètent vos 12 derniers mois.</p></>
  const h = b.hypotheses
  const H = h.h.nom
  const D = h.d.nom
  const r = h.rentes
  const lien = sp.import ? lireLien(sp.import) : null
  const proposees = lien?.hypotheses ?? null
  const vises = lien ? comptesVises(bd(), lien.dettes) : []
  return (
    <>
      <Retour href="/patrimoine/simulateur" libelle="Simulateur" />
      <Tete titre="Hypothèses du simulateur" contexte="Ce que vos relevés ne disent pas : dates, rentes de retraite, à qui va chaque paie, le rôle de chaque dette. Entré une fois, modifiable à tout moment, gardé dans l’app (jamais dans le code)." />
      {sp.ok && <p className="ok-msg" role="status">{sp.ok}</p>}
      {sp.erreur && <p className="err-msg" role="alert">{sp.erreur}</p>}
      {sp.import && (
        <div className="b-card" style={{ marginBottom: 16, borderLeft: '3px solid var(--watch)' }}>
          {proposees ? (
            <>
              <p className="corps" style={{ marginTop: 0 }}>Un lien propose des hypothèses : {proposees.h.nom} né en {proposees.h.naissance || '?'}, {proposees.d.nom} part en {proposees.rentes.dDep || '?'}, {Object.keys(proposees.roles).length + proposees.rolesParMotif.length} rôle{Object.keys(proposees.roles).length + proposees.rolesParMotif.length > 1 ? 's' : ''} de paie, {proposees.rsu.length} versement{proposees.rsu.length > 1 ? 's' : ''} d’unités d’actions. Rien n’est enregistré tant que vous ne cliquez pas ; vous pourrez tout revoir ci-dessous.</p>
              {vises.length > 0 && (
                <>
                  <p className="corps">Il pose aussi les conditions de vos dettes (Réglages › Comptes) :</p>
                  <ul className="corps">
                    {vises.map(({ d, comptes }, i) => (
                      <li key={i}>
                        {comptes.length ? comptes.map((c) => c.nom).join(', ') : <span className="b-muted">« {d.compte} » : aucun compte trouvé, ignoré</span>}
                        {comptes.length > 0 && ` : ${[d.taux != null && `taux ${String(d.taux).replace('.', ',')} %${d.typeTaux ? ` (${d.typeTaux})` : ''}`, d.paiement != null && `paiement ${montant(Math.round(d.paiement * 100), { decimales: true })}${d.frequence && d.frequence !== 'mensuel' ? ' aux deux semaines' : ' par mois'}`, d.finTerme && `fin du terme ${dateCourte(d.finTerme)}`].filter(Boolean).join(', ')}`}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <form action={importerHypothesesAction} style={{ display: 'flex', gap: 8 }}>
                <input type="hidden" name="lien" value={sp.import} />
                <button className="b-btn b-btn--pri" type="submit">Enregistrer ces hypothèses</button>
                <Link className="b-btn" href="/patrimoine/hypotheses">Annuler</Link>
              </form>
            </>
          ) : (
            <p className="err-msg" role="alert" style={{ margin: 0 }}>Le lien d’hypothèses est illisible : rien n’a été proposé.</p>
          )}
        </div>
      )}
      {b.manques.length > 0 && (
        <div className="b-card" style={{ marginBottom: 16, borderLeft: '3px solid var(--watch)' }}>
          <p className="corps" style={{ marginTop: 0 }}>Il manque encore :</p>
          <ul className="corps" style={{ margin: 0 }}>{b.manques.map((m) => <li key={m.champ}>{m.texte}</li>)}</ul>
        </div>
      )}
      <form action={hypothesesAction} className="form">
        <Section titre="Vous deux" sous="Ce qui fixe vos retraites. Les prénoms s’affichent partout dans le simulateur.">
          <div className="duo" style={{ alignItems: 'start' }}>
            <div className="stack">
              <Champ nom="hNom" libelle="Prénom" valeur={H} largeur={220} />
              <Champ nom="hNaissance" libelle={`Mois de naissance de ${H}`} valeur={h.h.naissance} type="month" placeholder="AAAA-MM" aide="Fixe l’année de ses 65 ans." largeur={200} />
              <Champ nom="serviceA65" libelle={`Années cotisées au régime de retraite de ${H}, à 65 ans`} valeur={v(h.h.serviceA65)} aide="Sur son relevé de rente. Sert à réduire sa rente s’il part avant 65 ans : chaque année de moins compte en moins." />
            </div>
            <div className="stack">
              <Champ nom="dNom" libelle="Prénom de votre conjoint ou conjointe" valeur={D} largeur={220} />
              <Champ nom="dNaissance" libelle={`Mois de naissance de ${D}`} valeur={h.d.naissance ?? ''} type="month" placeholder="AAAA-MM" aide={`Fixe l’année de ses 65 ans${r.d65 ? ` (${r.d65})` : ''}.`} largeur={200} />
              <Champ nom="dDep" libelle={`Année où ${D} quitte son emploi`} valeur={r.dDep || ''} inputMode="numeric" aide="Ses rentes ci-dessous dépendent de cette année." />
            </div>
          </div>
        </Section>
        <Section titre="À qui va chaque dépôt" sous="Les sources de revenus de vos 12 derniers mois. Un dépôt isolé (boni, unités d’actions) est mis à part ; « Ne pas compter » écarte un dépôt exceptionnel.">
          <div className="b-table">
            <table>
              <thead><tr><th>Source</th><th className="n">12 mois</th><th className="n">Régulier</th><th>Rôle</th></tr></thead>
              <tbody>
                {b.sources.map((x) => (
                  <tr key={x.cle}>
                    <td style={{ whiteSpace: 'normal' }}>{x.nom}{x.categorie && <span className="note b-muted"> · {x.categorie}</span>}{x.exceptionnels.length > 0 && <div className="note b-muted">Isolés : {x.exceptionnels.map((e) => `${dateCourte(e.date)} ${montant(e.cents)}`).join(', ')}</div>}</td>
                    <td className="n">{montant(x.total)}</td>
                    <td className="n">{montant(x.regulier)}</td>
                    <td>
                      <select className="inp" name={`role:${x.cle}`} defaultValue={x.role} aria-label={`Rôle de ${x.nom}`}>
                        {Object.entries(ROLES).map(([k, l]) => <option key={k} value={k}>{l.replace(/de la personne 1/, `de ${H}`).replace(/de la personne 2/, `de ${D}`)}</option>)}
                      </select>
                      {!x.choisi && <div className="note b-muted">proposé</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="duo" style={{ marginTop: 12 }}>
            <label className="champ"><span>Mois du boni de {H}</span>
              <select className="inp" name="moisBoni" defaultValue={h.moisBoni} style={{ maxWidth: 200 }}>{MOIS_NOMS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
            </label>
            <Champ nom="rsu" libelle="Unités d’actions à venir (net)" valeur={ecrireRsu(h.rsu)} placeholder="AAAA-MM:montant; …" aide="Une ligne par versement connu, en dollars nets. Vide : aucun." largeur={320} />
          </div>
          <div className="duo">
            <Champ nom="allocFin" libelle="Fin des allocations familiales (mois)" valeur={h.allocFin} type="month" placeholder="AAAA-MM" largeur={200} />
            <Champ nom="reeeFinAn" libelle="Dernière année de cotisation au REEE" valeur={h.reeeFinAn || ''} inputMode="numeric" />
          </div>
          <Champ nom="etudes" libelle="Études à venir (pour l’écran Études)" valeur={ecrireEtudes(h.etudes ?? [])} placeholder="Prénom:première année:nombre d’années; …" aide="Une ligne par enfant : l’année de la première rentrée (septembre) et le nombre d’années." largeur={420} />
        </Section>
        <Section titre="Le rôle de chaque dette" sous="Lu de Réglages › Comptes (solde, taux, paiement, fin du terme) ; ici, seulement ce que chaque dette représente pour la projection.">
          <div className="b-table">
            <table>
              <thead><tr><th>Dette</th><th className="n">Solde</th><th className="n">Paiement / mois</th><th className="n">Taux</th><th>Rôle</th></tr></thead>
              <tbody>
                {b.dettes.map((d) => (
                  <tr key={d.compteId}>
                    <td style={{ whiteSpace: 'normal' }}>{d.nom}{d.finTerme && <span className="note b-muted"> · terme {dateCourte(d.finTerme)}</span>}</td>
                    <td className="n">{montant(d.solde)}</td>
                    <td className="n">{d.paiement ? montant(d.paiement) : '—'}</td>
                    <td className="n">{d.taux != null ? `${String(d.taux).replace('.', ',')} %` : d.type === 'carte' ? '—' : <Link href="/reglages/comptes">à entrer</Link>}</td>
                    <td>
                      <select className="inp" name={`roleDette:${d.compteId}`} defaultValue={d.role} aria-label={`Rôle de ${d.nom}`}>
                        {Object.entries(ROLES_DETTE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="duo" style={{ marginTop: 12 }}>
            <Champ nom="courtageTaux" libelle="Taux d’une marge de courtage sans taux connu (%)" valeur={v(h.courtageTaux)} />
            <Champ nom="chaletCout" libelle="Coût fiscal du chalet ($, pour l’impôt à la vente)" valeur={h.chaletCout ?? ''} aide="Vide : celui de Réglages › Biens, sinon sa valeur." largeur={180} />
          </div>
        </Section>
        <Section titre="Rentes de retraite" sous="En dollars d’aujourd’hui, par an. Vos relevés de rente, de Retraite Québec et de Service Canada les donnent.">
          <div className="duo">
            <Champ nom="bn65" libelle={`Rente de ${H} à 65 ans (régime de l’employeur)`} valeur={v(r.bn65)} />
            <Champ nom="hRed" libelle={`Réduction par année de retraite avant 65 ans (%)`} valeur={v(r.hRed)} />
          </div>
          <div className="duo">
            <Champ nom="rrqH" libelle={`RRQ de ${H} à 65 ans`} valeur={v(r.rrqH)} />
            <Champ nom="psvH" libelle={`PSV de ${H}`} valeur={v(r.psvH)} />
          </div>
          <div className="duo">
            <Champ nom="dRrq" libelle={`RRQ de ${D} à 65 ans`} valeur={v(r.dRrq)} />
            <Champ nom="dPsv" libelle={`PSV de ${D}`} valeur={v(r.dPsv)} />
          </div>
          <Champ nom="hecPre" libelle={`Rente de ${D} avant 65 ans, selon l’année de départ`} valeur={ecrireCourbe(r.hecPre)} placeholder="année:montant; année:montant" aide="Des points de son relevé de rente ; le simulateur interpole entre eux." largeur={480} />
          <Champ nom="hecPost" libelle={`Rente de ${D} après 65 ans, selon l’année de départ`} valeur={ecrireCourbe(r.hecPost)} placeholder="année:montant; année:montant" largeur={480} />
          <Champ nom="anFin" libelle="Projection jusqu’en" valeur={h.anFin} inputMode="numeric" />
        </Section>
        <button className="b-btn b-btn--pri" type="submit">Enregistrer les hypothèses</button>
      </form>
      <Section titre="Sauvegarder ou reprendre ces hypothèses">
        <p className="note" style={{ marginTop: 0 }}><a href="/patrimoine/hypotheses/export" download>Télécharger le fichier des hypothèses</a> (JSON), à garder avec vos documents.</p>
        <form action={importerHypothesesAction} style={{ display: 'grid', gap: 8 }}>
          <label className="note">Reprendre un fichier d’hypothèses (coller son contenu)
            <textarea className="inp" name="json" rows={4} required style={{ fontFamily: 'var(--font-mono, monospace)' }} />
          </label>
          <button className="b-btn" type="submit" style={{ justifySelf: 'start' }}>Reprendre</button>
        </form>
      </Section>
    </>
  )
}
