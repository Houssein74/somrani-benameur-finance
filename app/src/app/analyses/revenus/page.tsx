import Link from 'next/link'
import { Retour, Tete, Vide } from '@/components/ui'
import { BarresParMois } from '@/components/graphes'
import { Barres, FiabiliteMesure, Kpi, Kpis, moisLong, periodeTexte, Section } from '@/components/analyse'
import { revenus, type Attendu } from '@/lib/analyses'
import { dateCourte, montant } from '@/lib/format'
import { reponseRevenus } from '@/lib/reponses'
import { bd } from '@/lib/db'

export const dynamic = 'force-dynamic'

const STATUT: Record<Attendu['statut'], [string, string]> = {
  en_retard: ['en retard', 'b-chip--bad'],
  a_confirmer: ['au prochain relevé', 'b-chip--watch'],
  a_venir: ['à venir', 'b-chip--good'],
  interrompu: ['interrompu ?', 'b-chip--watch'],
}

export default function Revenus() {
  const r = revenus()
  if (!r)
    return (
      <>
        <Retour href="/analyses" libelle="Analyses" />
        <Vide titre="Aucune opération encore" texte="Les revenus se mesurent dès que vos relevés sont lus." action={<Link className="b-btn b-btn--pri" href="/deposer">Déposer un relevé</Link>} />
      </>
    )
  const enRetard = r.attendus.filter((a) => a.statut === 'en_retard')
  return (
    <>
      <Retour href="/analyses" libelle="Analyses" />
      <Tete
        sur="D’où vient l’argent, et est-il arrivé ?"
        titre={reponseRevenus(bd())?.titre ?? 'D’où vient l’argent, et est-il arrivé ?'}
        chiffre={<span className="chiffre b-num">{montant(r.total)}</span>}
        contexte={`${periodeTexte(r.periode)} · nets, tels que déposés.`}
      />
      <FiabiliteMesure m={r.mesure} />
      <Kpis>
        <Kpi titre="Par mois" valeur={montant(r.parMoisMoyen)} note={`en moyenne sur ${r.mesure.duree}`} />
        <Kpi titre="Locatif" valeur={montant(r.locatif)} note="chalet et duplex" ton="bon" />
        {enRetard.length > 0 && <Kpi titre="En retard" valeur={String(enRetard.length)} note="relevé déposé, revenu absent" ton="mauvais" />}
      </Kpis>
      {r.aClasser.n > 0 && (
        <div className="b-card" style={{ marginBottom: 16, borderLeft: '3px solid var(--watch)' }}>
          <p className="corps" style={{ margin: 0 }}>
            <b>À classer :</b> {r.aClasser.n} dépôt{r.aClasser.n > 1 ? 's' : ''} sans catégorie ({montant(r.aClasser.cents)}). Une location directe du chalet, un remboursement, un virement entre vos comptes ? <Link href="/classer">Les classer</Link> crée la règle pour les suivants.
          </p>
        </div>
      )}
      <div className="cote" style={{ marginBottom: 16 }}>
        <Section titre="Attendus" sous="Chaque revenu qui revient (paie, loyer, plateforme) devient une série. Il passe « en retard » 3 jours ouvrables après sa date, seulement si le relevé de son compte couvre déjà ce jour-là.">
          {r.attendus.length === 0 ? (
            <p className="note b-muted" style={{ margin: 0 }}>Aucune série encore : il faut au moins trois dépôts réguliers.</p>
          ) : (
            <div className="b-rows">
              {r.attendus.map((a) => (
                <div key={a.cle}>
                  <span>
                    {dateCourte(a.prochain)} · {a.nom}
                    <span className="note b-muted" style={{ display: 'block' }}>
                      {a.frequence} · {a.compte} · dernier le {dateCourte(a.dernier)}
                      {a.statut === 'a_confirmer' ? ` · relevés jusqu’au ${dateCourte(a.couvertJusquau)}` : ''}
                    </span>
                  </span>
                  <span className="b-num">
                    {montant(a.montant)} <span className={`b-chip ${STATUT[a.statut][1]}`}>{STATUT[a.statut][0]}</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </Section>
        <Section titre="Par source" sous={`Chaque source reconnue, sur ${r.mesure.duree}. Touchez-en une pour voir ses dépôts.`}>
          <Barres lignes={r.sources.map((x) => ({ cle: x.cle, nom: x.nom, cents: x.cents, lien: x.lien, note: `${x.categorie ?? 'Sans catégorie'} · ${x.n} dépôt${x.n > 1 ? 's' : ''}` }))} max={12} />
        </Section>
      </div>
      <Section titre="Chaque mois" sous={[...r.mesure.incomplets.map((m) => `${moisLong(m)} : incomplet, un relevé manque`), ...r.mesure.vides.map((m) => `${moisLong(m)} : pas de relevé`)].join(' · ') || undefined}>
        <BarresParMois donnees={r.parMois} libelle="Revenus de chaque mois" />
      </Section>
    </>
  )
}
