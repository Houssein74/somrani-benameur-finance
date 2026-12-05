// Compte de résultat d'un bien (chalet, duplex) : revenus, dépenses, résultat, au comptant, objectif.
import Link from 'next/link'
import { Etiquette, Retour, Tete, Vide } from '@/components/ui'
import { BarresParMois } from '@/components/graphes'
import { Barres, Kpi, Kpis, moisLong, periodeTexte, Rangees, Section } from '@/components/analyse'
import { compteDeResultat, depotsAClasser, objectifBien } from '@/lib/analyses'
import { bd } from '@/lib/db'
import { dateCourte, montant } from '@/lib/format'
import { fraisAction, fraisLotAction, objectifAction } from '@/app/analyses/actions'
import { lireLotFrais } from '@/lib/frais-lien'
import type { LigneFrais } from '@/lib/analyses'

const SOURCE: Record<string, string> = { evaluation: 'évaluation', estimation: 'votre estimation', role_municipal: 'rôle municipal' }

export function EcranBien({ bienId, question, sp }: { bienId: string; question: string; sp: { ok?: string; erreur?: string; frais?: string } }) {
  const c = compteDeResultat(bd(), bienId)
  if (!c)
    return (
      <>
        <Retour href="/analyses" libelle="Analyses" />
        <Vide titre="Aucune opération encore" texte="Le compte de résultat se fait dès que vos relevés sont lus." action={<Link className="b-btn b-btn--pri" href="/deposer">Déposer un relevé</Link>} />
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
      <Tete
        titre={question}
        chiffre={<span className="chiffre b-num">{montant(c.resultat, { signe: true })}</span>}
        contexte={`${periodeTexte(c.periode)} · résultat avant impôt${c.totalDeclare ? ` · dont ${montant(c.totalDeclare)} de frais que vous avez déclarés` : ''}${c.bien.valeur ? ` · valeur ${montant(c.bien.valeur.cents)} (${SOURCE[c.bien.valeur.source]}, ${dateCourte(c.bien.valeur.date)})` : ''}${part ? ` · logement loué : ${part} des frais communs` : ''}.`}
      />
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
        <Kpi titre="Revenus" valeur={montant(c.totalRevenus)} note="12 mois" ton="bon" />
        <Kpi titre={part ? `Dépenses attribuées (${part})` : 'Dépenses'} valeur={montant(c.totalDepenses)} note={<>intérêts compris{c.interetsEstimes && <> <Etiquette type="estime" /></>}{c.totalDeclare > 0 && <> · {montant(c.totalDeclare)} déclarés</>}</>} />
        <Kpi titre="Résultat" valeur={montant(c.resultat, { signe: true })} note="avant impôt" ton={c.resultat < 0 ? 'mauvais' : 'bon'} />
        <Kpi titre="Au comptant" valeur={montant(c.auComptant, { signe: true })} note={`capital compris (${montant(c.capital)})`} ton={c.auComptant < 0 ? 'mauvais' : 'bon'} />
      </Kpis>
      {aClasser.n > 0 && bienId === 'chalet' && (
        <div className="b-card" style={{ marginBottom: 16, borderLeft: '3px solid var(--watch)' }}>
          <p className="corps" style={{ margin: 0 }}>
            {aClasser.n} dépôt{aClasser.n > 1 ? 's' : ''} sans catégorie ({montant(aClasser.cents)}) : s’il s’agit de locations directes, les classer en « Location du chalet » change ce résultat. <Link href="/classer">Les classer</Link>
          </p>
        </div>
      )}
      <div className="cote" style={{ marginBottom: 16 }}>
        <Section titre="Dépenses" sous={`${part ? `Frais communs de l’immeuble ramenés à la part du logement loué (${part}, réglable dans Réglages › Comptes › Biens). ` : ''}Les intérêts du prêt y sont ; le capital n’y est pas, il est dans « au comptant ». Un frais trouvé dans vos relevés compte pour ce qu’il a coûté ; sinon, son montant déclaré.`}>
          {c.depenses.length ? (
            <Barres
              lignes={c.depenses.map((x) => ({
                cle: x.cle,
                nom: x.nom,
                cents: x.cents,
                note: x.origine === 'declare' ? 'déclaré par vous' : x.cle.startsWith('frais-') ? `${x.n} paiement${x.n > 1 ? 's' : ''} dans vos relevés` : 'dans vos relevés',
                lien: x.cle.startsWith('frais-') ? '#frais' : `/transactions?bien=${bienId}`,
              }))}
              max={14}
              parMois
            />
          ) : (
            <p className="note b-muted" style={{ margin: 0 }}>Aucune dépense rattachée.</p>
          )}
        </Section>
        <div>
          <Section titre="Revenus" sous="Par source, tels que déposés (une plateforme verse net de ses frais).">
            {c.revenus.length ? <Barres lignes={c.revenus.map((x) => ({ cle: x.cle, nom: x.nom, cents: x.cents, note: `${x.n} dépôt${x.n > 1 ? 's' : ''}` }))} /> : <p className="note b-muted" style={{ margin: 0 }}>Aucun revenu rattaché.</p>}
          </Section>
          {(bienId === 'chalet' || objectif != null) && <Section titre="Objectif net par an">
            {objectif != null && (
              <Rangees
                lignes={[
                  { cle: 'obj', gauche: 'Objectif', droite: montant(objectif) },
                  { cle: 'res', gauche: 'Résultat des 12 mois', droite: montant(c.resultat, { signe: true }) },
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
      <Section titre={`Frais du ${nomBien}`} id="frais" sous={`Ce que coûte le ${nomBien} en dehors du prêt. Pour chaque frais : son montant connu (au mois ou à l’an), le texte de ses paiements sur vos relevés, ou les deux. Trouvés sur 12 mois, les paiements comptent ; sinon, le montant déclaré. Ces frais servent aussi au simulateur (garder ou vendre).`}>
        {lot && (
          <div className="b-card" style={{ marginBottom: 12, borderLeft: '3px solid var(--watch)' }}>
            <p className="corps" style={{ marginTop: 0 }}>{lot.length} frais proposés. Rien n’est enregistré tant que vous ne cliquez pas.</p>
            <Rangees lignes={lot.map((x, i) => ({ cle: String(i), gauche: <>{x.nom}{x.motif && <span className="note b-muted"> · relevés : « {x.motif} »</span>}</>, droite: x.montantCents != null ? `${montant(x.montantCents)} / ${x.periode}` : 'selon les relevés' }))} />
            <form action={fraisLotAction} style={{ marginTop: 8, display: 'flex', gap: 8 }}>
              <input type="hidden" name="bien" value={bienId} />
              <input type="hidden" name="lot" value={sp.frais} />
              <button className="b-btn b-btn--pri" type="submit">Enregistrer ces {lot.length} frais</button>
              <Link className="b-btn" href={`/analyses/${bienId}`}>Annuler</Link>
            </form>
          </div>
        )}
        {sp.frais && !lot && <p className="err-msg" role="alert">Le lien de frais est illisible : rien n’a été proposé.</p>}
        {c.frais.map((f) => <LigneFraisForm key={f.id} f={f} bienId={bienId} />)}
        <form action={fraisAction} className="b-form-ligne" style={{ marginTop: 12 }}>
          <input type="hidden" name="bien" value={bienId} />
          <ChampsFrais />
          <button className="b-btn" type="submit">Ajouter</button>
        </form>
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

function LigneFraisForm({ f, bienId }: { f: LigneFrais; bienId: string }) {
  return (
    <details className="b-frais">
      <summary>
        <span>{f.nom}</span>
        <span className="note b-muted">{ORIGINE[f.origine]}{f.origine === 'releves' ? ` (${f.n})` : ''}</span>
        <b className="b-num">{montant(f.cents)}<span className="note b-muted"> / an</span></b>
      </summary>
      <form action={fraisAction} className="b-form-ligne" style={{ padding: '8px 0 12px' }}>
        <input type="hidden" name="bien" value={bienId} />
        <input type="hidden" name="id" value={f.id} />
        <ChampsFrais f={f} />
        <button className="b-btn" type="submit">Enregistrer</button>
        <button className="b-btn" type="submit" name="retirer" value="1" formNoValidate>Retirer</button>
      </form>
    </details>
  )
}
