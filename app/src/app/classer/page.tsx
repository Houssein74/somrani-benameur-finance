import Link from 'next/link'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { Retour, Tete } from '@/components/ui'
import { bd } from '@/lib/db'
import * as s from '@/lib/db/schema'
import { dernierClassement, marchandsAClasser, marchandsClasses, type MarchandResume } from '@/lib/ia/categoriser'
import { lireCle } from '@/lib/ia/cle'
import { dateHeure, montant } from '@/lib/format'
import { Message } from '../reglages/Message'
import { choisirAction, demanderAClaudeAction } from './actions'

export const dynamic = 'force-dynamic'

const PAR = { vous: 'votre choix', claude: 'choisi par Claude', classeur: 'd’après le classeur' } as const
const NOM_COMPTE: Record<string, string> = { carte: 'carte', cheques: 'chèques', marge: 'marge' }

function Marchand({ m, categories, noms }: { m: MarchandResume; categories: { id: string; nom: string }[]; noms: Map<string, string> }) {
  const qui = m.classePar ? PAR[m.classePar] : null
  return (
    <div className="cl-row" id={`m-${m.id}`}>
      <span className="x">
        <span className="corps">{m.nom}</span>
        <span className="note b-muted">
          {m.categorieId ? `${noms.get(m.categorieId) ?? m.categorieId} · ${qui}` : m.classePar === 'claude' ? 'Claude n’a pas su' : 'Pas encore demandé'}
          {' · '}{m.n} opération{m.n > 1 ? 's' : ''} · {m.comptes.map((c) => NOM_COMPTE[c] ?? c).join(', ')} · « {m.exemples[0]} »
        </span>
      </span>
      <span className="b-num">{montant(m.cents)}</span>
      <form action={choisirAction}>
        <input type="hidden" name="marchand" value={m.id} />
        <select className="inp" name="categorie" defaultValue={m.categorieId ?? ''} aria-label={`Catégorie de ${m.nom}`}>
          <option value="">{m.categorieId ? 'Sans catégorie' : 'Choisir une catégorie…'}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.nom}</option>
          ))}
        </select>
        <button className="b-btn b-btn--quiet" type="submit">{m.categorieId ? 'Changer' : 'Classer'}</button>
      </form>
    </div>
  )
}

export default async function Classer({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const sp = await searchParams
  const b = bd()
  const categories = b
    .select({ id: s.categorie.id, nom: s.categorie.nom })
    .from(s.categorie)
    .where(and(inArray(s.categorie.nature, ['depense', 'interets']), eq(s.categorie.actif, true)))
    .orderBy(asc(s.categorie.ordre))
    .all()
  const noms = new Map(b.select({ id: s.categorie.id, nom: s.categorie.nom }).from(s.categorie).all().map((c) => [c.id, c.nom]))
  const restants = marchandsAClasser(b)
  const classes = marchandsClasses(b)
  const total = restants.reduce((x, m) => x + Math.max(0, m.cents), 0)
  const jamais = restants.filter((m) => !m.classePar).length
  const tache = dernierClassement(b)
  const enCours = tache && (tache.etat === 'attente' || tache.etat === 'en_cours')
  const cle = !!lireCle()
  return (
    <>
      <Retour href="/ensemble" libelle="Vue d’ensemble" />
      <Tete
        titre={restants.length ? `${restants.length} marchand${restants.length > 1 ? 's' : ''} à classer, ${montant(total)} de dépenses` : 'Toutes les dépenses ont une catégorie'}
        contexte="Chaque marchand a une catégorie qui vaut pour toutes ses opérations, celles d’aujourd’hui et celles des prochains relevés. Votre choix passe toujours avant celui de Claude et du classeur."
      />
      <Message {...sp} />

      <section className="b-card" style={{ padding: 16, marginBottom: 16 }}>
        <h2 className="titre-section" style={{ marginTop: 0 }}>Demander à Claude</h2>
        {enCours ? (
          <p className="corps" style={{ marginBottom: 0 }}>Claude classe les marchands en ce moment. Rafraîchissez la page dans une minute ou deux.</p>
        ) : (
          <>
            <p className="corps" style={{ marginTop: 0 }}>
              {jamais
                ? `${jamais} marchand${jamais > 1 ? 's' : ''} n’${jamais > 1 ? 'ont' : 'a'} jamais été demandé${jamais > 1 ? 's' : ''}. Claude les classe une seule fois, par lots, les plus gros d’abord ; ensuite, leurs opérations se classent sans lui. Ce qu’il ne reconnaît pas reste ici, pour vous.`
                : 'Claude a déjà vu tous les marchands. Les nouveaux lui sont demandés automatiquement à chaque relevé publié.'}
            </p>
            {tache?.message && <p className="note b-muted">Dernier classement, {dateHeure(tache.fin ?? tache.creeLe)} : {tache.message}</p>}
            {cle ? (
              jamais > 0 && (
                <form action={demanderAClaudeAction}>
                  <button className="b-btn b-btn--pri" type="submit">Classer {jamais} marchand{jamais > 1 ? 's' : ''} avec Claude</button>
                </form>
              )
            ) : (
              jamais > 0 && <p className="note">Ajoutez d’abord la clé dans <Link href="/reglages/claude">Réglages › Claude</Link>.</p>
            )}
          </>
        )}
      </section>

      {restants.length > 0 && (
        <section className="b-card" style={{ padding: '4px 16px', marginBottom: 16 }}>
          <h2 className="titre-section">À classer</h2>
          <p className="b-sub note">Les plus gros d’abord{restants.length > 150 ? ` (150 sur ${restants.length})` : ''}. Montants sur toutes les opérations connues.</p>
          {restants.slice(0, 150).map((m) => (
            <Marchand key={m.id} m={m} categories={categories} noms={noms} />
          ))}
        </section>
      )}

      {classes.length > 0 && (
        <details className="b-card" style={{ padding: '4px 16px', marginBottom: 16 }}>
          <summary className="titre-section" style={{ padding: '12px 0', cursor: 'pointer' }}>Déjà classés ({classes.length} marchands) : revoir ou corriger</summary>
          {classes.slice(0, 300).map((m) => (
            <Marchand key={m.id} m={m} categories={categories} noms={noms} />
          ))}
        </details>
      )}
    </>
  )
}
