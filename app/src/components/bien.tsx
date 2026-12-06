// Un bien loué (chalet, duplex) dans « Nos immeubles » : revenus, dépenses, ce qu'il rapporte (sans compter le capital
// remboursé), au comptant, objectif. L'adresse est /analyses/immeubles?bien=<id>.
import type { ReactNode } from 'react'
import Link from 'next/link'
import { Etiquette, Retour, Tete, Vide } from '@/components/ui'
import { BarresParMois } from '@/components/graphes'
import { Barres, FiabiliteMesure, Kpi, Kpis, moisLong, periodeTexte, Rangees, Section } from '@/components/analyse'
import { compteDeResultat, depotsAClasser, objectifBien, paiementsProposes } from '@/lib/analyses'
import { bd } from '@/lib/db'
import { dateCourte, montant } from '@/lib/format'
import { fraisAction, fraisLotAction, impotAction, objectifAction, paiementsAction, rapportAirbnbAction } from '@/app/analyses/actions'
import { impotBien } from '@/lib/chalet-impot'
import { lireLotFrais } from '@/lib/frais-lien'
import type { LigneFrais, PaiementPropose } from '@/lib/analyses'
import { reponseBien } from '@/lib/reponses'

const SOURCE: Record<string, string> = { evaluation: 'évaluation', estimation: 'votre estimation', role_municipal: 'rôle municipal' }

const adresse = (bienId: string, extra = '') => `/analyses/immeubles?bien=${bienId}${extra}`

export function EcranBien({ bienId, question, sp, selecteur }: { bienId: string; question: string; sp: { ok?: string; erreur?: string; frais?: string; pour?: string; chercher?: string }; selecteur?: ReactNode }) {
  const c = compteDeResultat(bd(), bienId)
  if (!c)
    return (
      <>
        <Retour href="/analyses" libelle="Analyses" />
        {selecteur}
        <Vide titre="Aucune opération encore" texte="Ce que rapporte le bien se calcule dès que vos relevés sont lus." action={<Link className="b-btn b-btn--pri" href="/deposer">Déposer un relevé</Link>} />
      </>
    )
  const objectif = objectifBien(bd(), bienId)
  const aClasser = depotsAClasser(bd())
  const part = c.proRataApplique ? `${Math.round(c.bien.proRata * 1000) / 10} %`.replace('.', ',') : null
  const rien = !c.revenus.length && !c.depenses.length
  const lot = sp.frais ? lireLotFrais(sp.frais) : null
  const nomBien = c.bien.nom.toLowerCase()
  return (
    <>
      <Retour href="/analyses" libelle="Analyses" />
      {selecteur}
      <Tete
        sur={question}
        titre={(bienId === 'chalet' || bienId === 'duplex' ? reponseBien(bd(), bienId)?.titre : undefined) ?? question}
        chiffre={<span className="chiffre b-num">{montant(c.resultat, { signe: true })}</span>}
        contexte={`${periodeTexte(c.periode)} · avant impôt, sans compter le capital remboursé${c.totalDeclare ? ` · dont ${montant(c.totalDeclare)} de frais que vous avez déclarés` : ''}${c.bien.valeur ? ` · valeur ${montant(c.bien.valeur.cents)} (${SOURCE[c.bien.valeur.source]}, ${dateCourte(c.bien.valeur.date)})` : ''}${part ? ` · logement loué : ${part} des frais communs` : ''}.`}
      />
      <FiabiliteMesure m={c.mesure} />
      {sp.ok && <p className="ok-msg" role="status">{sp.ok}</p>}
      {sp.erreur && <p className="err-msg" role="alert">{sp.erreur}</p>}
      {rien && (
        <div className="b-card" style={{ marginBottom: 16, borderLeft: '3px solid var(--watch)' }}>
          <p className="corps" style={{ margin: 0 }}>
            Aucune opération n’est encore rattachée au {c.bien.nom.toLowerCase()}. Une opération l’est par sa catégorie (loyer, location du chalet), par le bien choisi dans <Link href="/transactions">Transactions</Link>, ou par le compte : donnez le bien à son hypothèque dans <Link href="/reglages/comptes">Réglages › Comptes</Link>, et ses intérêts suivront.
          </p>
        </div>
      )}
      <Kpis>
        <Kpi titre="Revenus" valeur={montant(c.totalRevenus)} note={c.mesure.duree} ton="bon" />
        <Kpi titre={part ? `Dépenses attribuées (${part})` : 'Dépenses'} valeur={montant(c.totalDepenses)} note={<>intérêts compris{c.interetsEstimes && <> <Etiquette type="estime" /></>}{c.totalDeclare > 0 && <> · {montant(c.totalDeclare)} déclarés</>}</>} />
        <Kpi titre="Ce qu’il rapporte" valeur={montant(c.resultat, { signe: true })} note="avant impôt, sans compter le capital remboursé" ton={c.resultat < 0 ? 'mauvais' : 'bon'} />
        <Kpi titre="Au comptant" valeur={montant(c.auComptant, { signe: true })} note={`capital compris (${montant(c.capital)})`} ton={c.auComptant < 0 ? 'mauvais' : 'bon'} />
      </Kpis>
      {aClasser.n > 0 && bienId === 'chalet' && (
        <div className="b-card" style={{ marginBottom: 16, borderLeft: '3px solid var(--watch)' }}>
          <p className="corps" style={{ margin: 0 }}>
            {aClasser.n} dépôt{aClasser.n > 1 ? 's' : ''} sans catégorie ({montant(aClasser.cents)}) : s’il s’agit de locations directes, les classer en « Location du chalet » change ce qu’il rapporte. <Link href="/classer">Les classer</Link>
          </p>
        </div>
      )}
      <div className="cote" style={{ marginBottom: 16 }}>
        <Section titre="Dépenses" sous={`${part ? `La part du logement loué (${part}, réglable dans Réglages › Comptes › Biens) s’applique à toutes les dépenses rattachées au ${nomBien}, même à celles qui ne concernent que vos étages : un tel frais doit en sortir. ` : ''}Les intérêts du prêt y sont ; le capital n’y est pas, il est dans « au comptant ». Un frais trouvé dans vos relevés compte pour ce qu’il a coûté ; sinon, son montant déclaré. Touchez une ligne pour voir ses opérations.`}>
          {c.depenses.length ? (
            <Barres
              lignes={c.depenses.map((x) => ({
                cle: x.cle,
                nom: x.nom,
                cents: x.cents,
                note: x.origine === 'declare' ? 'déclaré par vous' : x.origine === 'rapport' ? `d’après le rapport Airbnb (${x.n} réservations)` : x.cle.startsWith('frais-') ? `${x.n} paiement${x.n > 1 ? 's' : ''} dans vos relevés` : 'dans vos relevés',
                lien: x.cle.startsWith('frais-') ? '#frais' : x.cle === 'airbnb-frais' ? '#impot' : x.lien ?? `/transactions?bien=${bienId}`,
              }))}
              max={14}
              parMois
              nbMois={c.mesure.moisMesures}
            />
          ) : (
            <p className="note b-muted" style={{ margin: 0 }}>Aucune dépense rattachée.</p>
          )}
          {part && (
            <p className="note b-muted mesure-sortir">
              Un frais de vos étages seulement (votre assurance, vos réparations) ? Ouvrez-le dans ses opérations et choisissez « Aucun (famille) » comme bien : il sort du {nomBien} et reste une dépense de la famille.
            </p>
          )}
          {c.hors.length > 0 && (
            <div className="mesure-hors">
              <p className="note" style={{ margin: '12px 0 4px' }}><b>Pas comptés ici</b></p>
              <Rangees
                lignes={c.hors.map((h) => ({
                  cle: h.cle,
                  gauche: <>{h.lien ? <Link href={h.lien}>{h.nom}</Link> : h.nom}<span className="note b-muted" style={{ display: 'block' }}>{h.raison}</span></>,
                  droite: montant(h.cents),
                }))}
              />
            </div>
          )}
        </Section>
        <div>
          <Section titre="Revenus" sous="Par source, tels que déposés (une plateforme verse net de ses frais).">
            {c.revenus.length ? <Barres lignes={c.revenus.map((x) => ({ cle: x.cle, nom: x.nom, cents: x.cents, lien: x.lien, note: x.cle === 'airbnb-frais' ? 'reconstitués du rapport Airbnb' : `${x.n} dépôt${x.n > 1 ? 's' : ''}` }))} /> : <p className="note b-muted" style={{ margin: 0 }}>Aucun revenu rattaché.</p>}
          </Section>
          {(bienId === 'chalet' || objectif != null) && <Section titre="Objectif net par an">
            {objectif != null && (
              <Rangees
                lignes={[
                  { cle: 'obj', gauche: 'Objectif', droite: montant(objectif) },
                  { cle: 'res', gauche: `Ce qu’il rapporte, ${c.mesure.duree}`, droite: montant(c.resultat, { signe: true }) },
                ]}
                total={c.resultat - objectif}
                signe
                libelleTotal="Écart avec l’objectif"
              />
            )}
            <form action={objectifAction} className="b-form-ligne" style={{ marginTop: 8 }}>
              <input type="hidden" name="bien" value={bienId} />
              <label className="note">
                {objectif != null ? 'Changer l’objectif ($ par an, vide pour le retirer)' : 'Fixer un objectif ($ par an)'}
                <input className="inp" name="montant" inputMode="decimal" defaultValue={objectif != null ? String(objectif / 100) : ''} style={{ width: 140 }} />
              </label>
              <button className="b-btn" type="submit">Enregistrer</button>
            </form>
          </Section>}
        </div>
      </div>
      {bienId === 'chalet' && <PanneauImpot c={c} />}
      <Section titre={`Frais du ${nomBien}`} id="frais" sous={`Ce que coûte le ${nomBien} en dehors du prêt. Pour chaque frais : son montant connu (au mois ou à l’an), le texte de ses paiements sur vos relevés, ou les deux. Trouvés sur 12 mois, les paiements comptent ; sinon, le montant déclaré. Une facture payée sans le nom du fournisseur (Hydro, déneigement) : ouvrez le frais et cochez ses paiements. Ces frais servent aussi au simulateur (garder ou vendre).`}>
        {lot && (
          <div className="b-card" style={{ marginBottom: 12, borderLeft: '3px solid var(--watch)' }}>
            <p className="corps" style={{ marginTop: 0 }}>{lot.length} frais proposés. Rien n’est enregistré tant que vous ne cliquez pas.</p>
            <Rangees lignes={lot.map((x, i) => ({ cle: String(i), gauche: <>{x.nom}{x.motif && <span className="note b-muted"> · relevés : « {x.motif} »</span>}</>, droite: x.montantCents != null ? `${montant(x.montantCents)} / ${x.periode}` : 'selon les relevés' }))} />
            <form action={fraisLotAction} style={{ marginTop: 8, display: 'flex', gap: 8 }}>
              <input type="hidden" name="bien" value={bienId} />
              <input type="hidden" name="lot" value={sp.frais} />
              <button className="b-btn b-btn--pri" type="submit">Enregistrer ces {lot.length} frais</button>
              <Link className="b-btn" href={adresse(bienId)}>Annuler</Link>
            </form>
          </div>
        )}
        {sp.frais && !lot && <p className="err-msg" role="alert">Le lien de frais est illisible : rien n’a été proposé.</p>}
        {c.frais.map((f) => <LigneFraisForm key={f.id} f={f} bienId={bienId} ouvert={sp.pour === f.id} chercher={sp.pour === f.id ? sp.chercher : undefined} />)}
        <form action={fraisAction} className="b-form-ligne" style={{ marginTop: 12 }}>
          <input type="hidden" name="bien" value={bienId} />
          <ChampsFrais />
          <button className="b-btn" type="submit">Ajouter</button>
        </form>
        <details style={{ marginTop: 12 }}>
          <summary className="note" style={{ cursor: 'pointer' }}>Ajouter plusieurs frais d’un coup (coller une liste)</summary>
          <form action={fraisLotAction} style={{ display: 'grid', gap: 8, marginTop: 8 }}>
            <input type="hidden" name="bien" value={bienId} />
            <label className="note">
              Une ligne par frais : nom | montant | mois ou an | texte sur vos relevés (facultatif)
              <textarea className="inp" name="lot" rows={6} required placeholder={'Taxes | 2500 | an |\nInternet | | an | NOM DU FOURNISSEUR'} style={{ fontFamily: 'var(--font-mono, monospace)' }} />
            </label>
            <button className="b-btn" type="submit" style={{ justifySelf: 'start' }}>Enregistrer la liste</button>
          </form>
        </details>
      </Section>
      <Section titre="Revenus, mois par mois" sous={c.parMois.some((m) => m.cents === 0) ? `Mois sans revenu : ${c.parMois.filter((m) => m.cents === 0).map((m) => moisLong(m.mois)).join(', ')}.` : undefined}>
        <BarresParMois donnees={c.parMois} libelle={`Revenus du ${c.bien.nom.toLowerCase()} chaque mois`} />
      </Section>
    </>
  )
}

const ORIGINE: Record<LigneFrais['origine'], string> = { releves: 'trouvé dans vos relevés', declare: 'montant déclaré', absent: 'pas trouvé dans les relevés, sans montant : compte 0 $' }

function ChampsFrais({ f }: { f?: LigneFrais }) {
  return (
    <>
      <label className="note">
        Frais
        <input className="inp" name="nom" defaultValue={f?.nom} required style={{ width: 180 }} />
      </label>
      <label className="note">
        Montant ($)
        <input className="inp" name="montant" inputMode="decimal" defaultValue={f?.montantCents != null ? String(f.montantCents / 100) : ''} style={{ width: 100 }} />
      </label>
      <label className="note">
        Par
        <select className="inp" name="periode" defaultValue={f?.periode ?? 'an'}>
          <option value="mois">mois</option>
          <option value="an">an</option>
        </select>
      </label>
      <label className="note">
        Texte sur vos relevés (facultatif)
        <input className="inp" name="motif" defaultValue={f?.motif ?? ''} style={{ width: 180 }} />
      </label>
    </>
  )
}

const ETAT: Record<PaiementPropose['etat'], string> = { lie: 'lié par vous', motif: 'reconnu par son texte', semblable: 'comme vos paiements liés', propose: '' }

function LigneFraisForm({ f, bienId, ouvert, chercher }: { f: LigneFrais; bienId: string; ouvert: boolean; chercher?: string }) {
  const liste = paiementsProposes(bd(), f.id, undefined, chercher)
  const comptes = liste.filter((p) => p.etat !== 'propose').length
  const detail = f.origine === 'releves' ? ` (${f.n}${f.lies ? `, dont ${f.lies} lié${f.lies > 1 ? 's' : ''} par vous` : ''}${f.semblables ? `, ${f.semblables} semblable${f.semblables > 1 ? 's' : ''}` : ''})` : ''
  return (
    <details className="b-frais" id={`frais-${f.id}`} open={ouvert || undefined}>
      <summary>
        <span>{f.nom}</span>
        <span className="note b-muted">{ORIGINE[f.origine]}{detail}</span>
        <b className="b-num">{montant(f.cents)}<span className="note b-muted"> / an</span></b>
      </summary>
      <form action={fraisAction} className="b-form-ligne" style={{ padding: '8px 0 12px' }}>
        <input type="hidden" name="bien" value={bienId} />
        <input type="hidden" name="id" value={f.id} />
        <ChampsFrais f={f} />
        <button className="b-btn" type="submit">Enregistrer</button>
        <button className="b-btn" type="submit" name="retirer" value="1" formNoValidate>Retirer</button>
      </form>
      <div className="b-paiements">
        <p className="note" style={{ margin: '0 0 6px' }}>
          <b>Ses paiements dans vos relevés (12 mois).</b> Cochez ceux de ce frais{f.montantCents != null && !chercher ? ` ; proposés : ceux dont le montant va avec ${montant(f.montantCents)} par ${f.periode}` : ''}. Les mois suivants, un paiement du même compte, au même texte et d’un montant proche sera compté de lui-même. Décochez-en un pour l’exclure.
        </p>
        <form method="get" action={`/analyses/immeubles#frais-${f.id}`} className="b-form-ligne" style={{ marginBottom: 8 }}>
          <input type="hidden" name="bien" value={bienId} />
          <input type="hidden" name="pour" value={f.id} />
          <label className="note">
            Chercher un paiement (texte ou montant)
            <input className="inp" name="chercher" defaultValue={chercher ?? ''} placeholder="ex. 142,30" style={{ width: 180 }} />
          </label>
          <button className="b-btn" type="submit">Chercher</button>
          {chercher && <Link className="b-btn" href={adresse(bienId, `&pour=${f.id}#frais-${f.id}`)}>Voir les propositions</Link>}
        </form>
        {liste.length ? (
          <form action={paiementsAction}>
            <input type="hidden" name="bien" value={bienId} />
            <input type="hidden" name="id" value={f.id} />
            <ul className="b-paie-liste">
              {liste.map((p) => (
                <li key={p.id}>
                  <label>
                    <input type="checkbox" name="coche" value={p.id} defaultChecked={p.etat !== 'propose'} />
                    <input type="hidden" name="montre" value={p.id} />
                    <span className="b-num note">{dateCourte(p.date)}</span>
                    <span>
                      {p.description}
                      <span className="note b-muted"> · {p.compte}{ETAT[p.etat] ? ` · ${ETAT[p.etat]}` : ''}{p.ailleurs ? ` · déjà lié à « ${p.ailleurs} »` : ''}{p.fois ? ` · ${p.fois} versements ?` : ''}</span>
                    </span>
                    <b className="b-num">{montant(p.cents, { decimales: true })}</b>
                  </label>
                </li>
              ))}
            </ul>
            <button className="b-btn b-btn--pri" type="submit">Enregistrer ces paiements</button>
            {comptes > 0 && <span className="note b-muted" style={{ marginLeft: 8 }}>{comptes} compté{comptes > 1 ? 's' : ''} aujourd’hui</span>}
          </form>
        ) : (
          <p className="note b-muted" style={{ margin: 0 }}>{chercher ? `Aucun paiement des 12 mois ne contient « ${chercher} ».` : 'Aucun paiement des 12 mois ne va avec ce montant. Cherchez-le par son texte ou son montant.'}</p>
        )}
      </div>
    </details>
  )
}

const pctTexte = (v: number) => `${String(Math.round(v * 100) / 100).replace('.', ',')} %`

/** Le chalet devant l'impôt : revenu net locatif et impôt estimé ; frais Airbnb reconstitués par son rapport. */
function PanneauImpot({ c }: { c: NonNullable<ReturnType<typeof compteDeResultat>> }) {
  const i = impotBien(bd(), c.bien.id, c)
  const a = c.airbnb
  return (
    <Section titre={i.impot == null ? 'Impôt : il manque un réglage' : i.impot > 0 ? `Impôt estimé : ${montant(i.impot)} sur 12 mois` : `La perte réduirait votre impôt d’environ ${montant(-i.impot)}`} id="impot" sous="Revenu net locatif = revenus bruts moins les dépenses du chalet au prorata de son usage locatif (le capital n’y est pas). Une estimation au taux marginal, à valider avec votre fiscaliste : l’app ne remplit aucun formulaire.">
      <Rangees
        lignes={[
          { cle: 'rev', gauche: <>Revenus{a && a.fraisCents > 0 ? ' bruts (frais Airbnb compris)' : ''}</>, droite: montant(i.revenus) },
          { cle: 'dep', gauche: 'Dépenses du chalet', droite: montant(-i.depenses) },
          { cle: 'usage', gauche: 'Usage locatif', droite: i.usagePct != null ? pctTexte(i.usagePct) : <span className="b-muted">à régler</span> },
          ...(i.deductibles != null ? [{ cle: 'ded', gauche: 'Dépenses déductibles', droite: montant(-i.deductibles) }] : []),
          ...(i.net != null ? [{ cle: 'net', gauche: <b>Revenu net locatif</b>, droite: <b>{montant(i.net, { signe: true })}</b> }] : []),
          { cle: 'taux', gauche: 'Taux marginal (fédéral et Québec)', droite: i.taux != null ? pctTexte(i.taux) : <span className="b-muted">à entrer</span> },
        ]}
      />
      {i.impot != null && i.net != null && (
        <p className="note" style={{ marginTop: 8 }}>
          {i.net > 0 ? `${montant(i.net)} de revenu net × ${pctTexte(i.taux!)} = ${montant(i.impot)} d’impôt, `
            : `Une perte de ${montant(-i.net)} × ${pctTexte(i.taux!)} : environ ${montant(-i.impot)} d’impôt en moins sur vos autres revenus, si la perte est admise (location à profit attendu) ; `}
          <Etiquette type="estime" />
          {i.declares > 0 && <> Dont {montant(i.declares)} de frais déclarés sans pièce : gardez les factures.</>}
        </p>
      )}
      <form action={impotAction} className="b-form-ligne" style={{ marginTop: 8 }}>
        <input type="hidden" name="bien" value={c.bien.id} />
        <label className="note">
          Usage locatif (%)
          <input className="inp" name="usage" inputMode="decimal" defaultValue={i.usagePct != null ? String(i.usagePct) : ''} placeholder="ex. 80" style={{ width: 90 }} />
        </label>
        <label className="note">
          Taux marginal (%)
          <input className="inp" name="taux" inputMode="decimal" defaultValue={i.taux != null ? String(i.taux).replace('.', ',') : ''} placeholder="ex. 45,71" style={{ width: 90 }} />
        </label>
        <button className="b-btn" type="submit">Enregistrer</button>
      </form>
      <p className="note b-muted" style={{ marginBottom: 4 }}>L’usage locatif est la part de l’année où le chalet est offert en location, à confirmer avec votre fiscaliste. Le taux marginal est celui de votre dernier dollar gagné (avis de cotisation ou votre fiscaliste).</p>
      <h3 className="titre-carte" style={{ margin: '16px 0 4px' }}>Frais Airbnb</h3>
      <p className="note" style={{ marginTop: 0 }}>
        {a && a.fraisCents > 0
          ? <>D’après le rapport Airbnb ({dateCourte(a.couvre.de)} au {dateCourte(a.couvre.a)}, ajouté le {dateCourte(a.importeLe)}) : {a.n} réservations sur ces 12 mois, {montant(a.fraisCents)} de frais de service. Ils sont ajoutés aux revenus (Airbnb verse net) et comptés en dépense : ce que rapporte le chalet ne change pas, le revenu brut à déclarer, oui.</>
          : a
            ? <>Le rapport ajouté le {dateCourte(a.importeLe)} couvre {dateCourte(a.couvre.de)} au {dateCourte(a.couvre.a)} : aucune réservation dans ces 12 mois. Ajoutez un rapport plus récent.</>
            : <>Airbnb verse net de ses frais : vos revenus du chalet sont donc sous-estimés d’autant, et ses frais n’apparaissent nulle part. Dans Airbnb : Menu › Revenus › Rapport des transactions › Exporter en CSV (12 derniers mois), puis ajoutez le fichier ici. Seuls le code, la date et les montants sont gardés.</>}
      </p>
      <form action={rapportAirbnbAction} className="b-form-ligne">
        <input className="inp" type="file" name="fichier" accept=".csv,text/csv" required aria-label="Rapport des transactions Airbnb (fichier CSV)" />
        <button className="b-btn" type="submit">{a ? 'Ajouter un rapport' : 'Ajouter le rapport'}</button>
      </form>
    </Section>
  )
}
