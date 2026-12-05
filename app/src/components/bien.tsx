// Compte de résultat d'un bien (chalet, duplex) : revenus, dépenses, résultat, au comptant, objectif.
import Link from 'next/link'
import { Etiquette, Retour, Tete, Vide } from '@/components/ui'
import { BarresParMois } from '@/components/graphes'
import { Barres, Kpi, Kpis, moisLong, periodeTexte, Rangees, Section } from '@/components/analyse'
import { compteDeResultat, depotsAClasser, objectifBien } from '@/lib/analyses'
import { bd } from '@/lib/db'
import { dateCourte, montant } from '@/lib/format'
import { objectifAction } from '@/app/analyses/actions'

const SOURCE: Record<string, string> = { evaluation: 'évaluation', estimation: 'votre estimation', role_municipal: 'rôle municipal' }

export function EcranBien({ bienId, question, sp }: { bienId: string; question: string; sp: { ok?: string; erreur?: string } }) {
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
  return (
    <>
      <Retour href="/analyses" libelle="Analyses" />
      <Tete
        titre={question}
        chiffre={<span className="chiffre b-num">{montant(c.resultat, { signe: true })}</span>}
        contexte={`${periodeTexte(c.periode)} · résultat avant impôt${c.bien.valeur ? ` · valeur ${montant(c.bien.valeur.cents)} (${SOURCE[c.bien.valeur.source]}, ${dateCourte(c.bien.valeur.date)})` : ''}${part ? ` · logement loué : ${part} des frais communs` : ''}.`}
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
        <Kpi titre={part ? `Dépenses attribuées (${part})` : 'Dépenses'} valeur={montant(c.totalDepenses)} note={<>intérêts compris{c.interetsEstimes && <> <Etiquette type="estime" /></>}</>} />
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
        <Section titre="Dépenses" sous={part ? `Frais communs de l’immeuble ramenés à la part du logement loué (${part}, réglable dans Réglages › Comptes › Biens).` : 'Par catégorie. Les intérêts du prêt y sont ; le capital n’y est pas, il est dans « au comptant ».'}>
          {c.depenses.length ? <Barres lignes={c.depenses.map((x) => ({ cle: x.cle, nom: x.nom, cents: x.cents, lien: `/transactions?bien=${bienId}` }))} parMois /> : <p className="note b-muted" style={{ margin: 0 }}>Aucune dépense rattachée.</p>}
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
      <Section titre="Revenus, mois par mois" sous={c.parMois.some((m) => m.cents === 0) ? `Mois sans revenu : ${c.parMois.filter((m) => m.cents === 0).map((m) => moisLong(m.mois)).join(', ')}.` : undefined}>
        <BarresParMois donnees={c.parMois} libelle={`Revenus du ${c.bien.nom.toLowerCase()} chaque mois`} />
      </Section>
    </>
  )
}
