import { Icone, Retour, Tete } from '@/components/ui'
import { biens, categories, comptes, dernierSolde, membres, motifsDePaiements, paiementsCoupes } from '@/lib/requetes'
import { dateCourte, montant } from '@/lib/format'
import { basculerReleveSansObjet, enregistrerBien, enregistrerCategorie, enregistrerCompte, enregistrerMembre } from '../actions'
import { relevesSansObjet } from '@/lib/couverture'
import { soldeSaisi } from '@/lib/solde-saisi'
import { bd } from '@/lib/db'
import { nomMoisAnnee } from '@/lib/format'
import { Message } from '../Message'

const TYPES: Record<string, string> = {
  cheques: 'Chèques', carte: 'Carte de crédit', marge: 'Marge de crédit', hypotheque: 'Hypothèque', pret: 'Prêt',
  cri: 'CRI', reer: 'REER', reee: 'REEE', celi: 'CELI', courtage: 'Courtage', rente: 'Rente',
}
const DETTES = ['marge', 'hypotheque', 'pret', 'carte']
const pct = (v: number | null | undefined) => (v == null ? '' : String(v).replace('.', ','))
const dollars = (c: number | null | undefined) => (c == null ? '' : (c / 100).toFixed(2).replace('.', ','))

type Ligne = ReturnType<typeof comptes>[number]

function FormCompte({ r, mbs, bs }: { r?: Ligne; mbs: ReturnType<typeof membres>; bs: ReturnType<typeof biens> }) {
  const c = r?.c
  const d = r?.d
  // Le dernier solde dû entré ici (0 compris : prêt remboursé), remontré pour qu'on voie ce qui est enregistré.
  const connu = c ? soldeSaisi(bd(), c.id) : null
  return (
    <form action={enregistrerCompte} className="form">
      <input type="hidden" name="id" value={c?.id ?? ''} />
      <div className="duo">
        <label className="champ"><span>Institution</span><input className="inp" name="institution" defaultValue={c?.institution} required /></label>
        <label className="champ"><span>Nom</span><input className="inp" name="nom" defaultValue={c?.nom} required /></label>
      </div>
      <div className="duo">
        <label className="champ"><span>Type</span>
          <select className="inp" name="type" defaultValue={c?.type ?? 'cheques'}>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
        <label className="champ"><span>4 derniers caractères</span><input className="inp" name="derniers4" defaultValue={c?.derniers4 ?? ''} maxLength={4} pattern="[0-9A-Za-z]{3,4}" /></label>
      </div>
      <div className="duo">
        <label className="champ"><span>Titulaire</span>
          <select className="inp" name="titulaire" defaultValue={c?.titulaire ?? ''}><option value="">Commun</option>{mbs.map((m) => <option key={m.id} value={m.id}>{m.nom}</option>)}</select>
        </label>
        <label className="champ"><span>Bien</span>
          <select className="inp" name="bienId" defaultValue={c?.bienId ?? ''}><option value="">Aucun</option>{bs.map((b) => <option key={b.id} value={b.id}>{b.nom}</option>)}</select>
        </label>
      </div>
      <fieldset className="form" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="note b-muted" style={{ marginBottom: 6 }}>Si c’est une dette (marge, hypothèque, prêt, carte)</legend>
        <div className="duo">
          <label className="champ"><span>Taux (%)</span><input className="inp" name="taux" defaultValue={pct(d?.taux)} inputMode="decimal" /></label>
          <label className="champ"><span>Paiement ($)</span><input className="inp" name="paiementCents" defaultValue={dollars(d?.paiementCents)} inputMode="decimal" /></label>
        </div>
        <div className="duo">
          <label className="champ"><span>Début du prêt</span><input className="inp" type="date" min="1950-01-01" max="2099-12-31" name="debut" defaultValue={d?.debut ?? ''} /></label>
          <label className="champ"><span>Fin du terme</span><input className="inp" type="date" min="1950-01-01" max="2099-12-31" name="finTerme" defaultValue={d?.finTerme ?? ''} aria-describedby={`aide-terme-${c?.id ?? 'nouveau'}`} /><span className="note b-muted" id={`aide-terme-${c?.id ?? 'nouveau'}`}>Laissez vide pour un prêt à taux variable sans terme.</span></label>
        </div>
        <label className="champ">
          <span>Texte de ses paiements, sur le compte qui paie</span>
          <input className="inp" name="motifPaiement" defaultValue={d?.motifPaiement ?? ''} list="motifs-paiements" placeholder="ex. PRET AUTO" />
        </label>
        <div className="duo">
          <label className="champ"><span>Solde dû connu ($)</span><input className="inp" name="soldeDu" inputMode="decimal" placeholder="ex. 10 000" defaultValue={connu ? dollars(connu.duCents) : ''} /></label>
          <label className="champ"><span>à la date du</span><input className="inp" type="date" min="1950-01-01" max="2099-12-31" name="soldeLe" defaultValue={connu?.date ?? ''} /></label>
        </div>
        <p className="note b-muted" style={{ margin: 0 }}>
          Avec le taux, Boussole estime la part capital et la part intérêts de chaque paiement, quand le relevé du prêt ne les donne pas. Il part du solde connu le plus proche : celui d’un relevé, ou celui que vous donnez ici (contrat, appli du prêteur). Un prêt remboursé : entrez 0 $ à la date du remboursement, il sort des dettes et du simulateur. Les paiements d’avant le début du prêt (un ancien prêt au même texte) restent entiers.
        </p>
      </fieldset>
      <label className="corps" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" name="releveAttendu" defaultChecked={c?.releveAttendu ?? true} /> Un relevé est attendu chaque mois</label>
      <label className="corps" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" name="actif" defaultChecked={c?.actif ?? true} /> Compte actif</label>
      <div className="b-actions"><button className="b-btn b-btn--pri" type="submit">{c ? 'Enregistrer' : 'Ajouter le compte'}</button></div>
    </form>
  )
}

export default async function Comptes({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const sp = await searchParams
  const cs = comptes()
  const mbs = membres()
  const bs = biens()
  const cats = categories()
  const motifs = motifsDePaiements()
  const coupes = paiementsCoupes()
  const sansReleve = relevesSansObjet(bd())
  const GROUPES: [string, (n: string) => boolean][] = [
    ['Dépenses', (n) => n === 'depense' || n === 'interets'],
    ['Revenus', (n) => n === 'revenu'],
    ['Ni revenu ni dépense', (n) => n === 'transfert' || n === 'capital' || n === 'epargne'],
  ]
  return (
    <>
      <Retour href="/reglages" libelle="Réglages" />
      <Tete titre={cs.length ? `${cs.length} comptes, ${bs.length} biens, ${cats.length} catégories` : 'Ajoutez vos comptes, ou laissez le dépôt les créer'} contexte="Chaque changement est inscrit au journal et peut être annulé dans Réglages › Système." />
      <Message {...sp} />

      <h2 className="titre-section sec-h">Comptes</h2>
      <datalist id="motifs-paiements">{motifs.map((m) => <option key={m} value={m} />)}</datalist>
      {(coupes.exacts > 0 || coupes.estimes > 0) && (
        <p className="corps b-muted">
          Paiements de prêts coupés en capital et intérêts : {coupes.exacts} d’après le relevé du prêt, {coupes.estimes} par estimation.
        </p>
      )}
      {coupes.parPret.length > 0 && (
        <ul className="corps b-muted" style={{ margin: 0, paddingLeft: 18 }}>
          {coupes.parPret.map((p) => (
            <li key={p.pret}>
              {p.pret} : {p.paiements} paiement(s) du {dateCourte(p.premier)} au {dateCourte(p.dernier)}, {montant(p.capitalCents, { decimales: true })} de capital et {montant(p.interetsCents, { decimales: true })} d’intérêts (estimés)
            </li>
          ))}
        </ul>
      )}
      <div className="stack">
        {cs.map((r) => {
          const s = dernierSolde(r.c.id)
          return (
            <details key={r.c.id} className="edit">
              <summary className="more">
                <span>
                  <span className="note b-muted" style={{ display: 'block' }}>{r.c.institution} · {TYPES[r.c.type]}{r.c.derniers4 ? ` ·· ${r.c.derniers4}` : ''}{r.c.actif ? '' : ' · inactif'}</span>
                  <span className="titre-carte" style={{ display: 'block' }}>{r.c.nom}</span>
                  <span className="note b-muted" style={{ display: 'block' }}>
                    {s ? `Solde ${montant(s.soldeCents, { decimales: true })} au ${dateCourte(s.date)}` : 'Aucun solde'} · {r.nbOps} opération(s)
                    {DETTES.includes(r.c.type) && r.d?.taux != null ? ` · ${pct(r.d.taux)} %` : ''}
                  </span>
                </span>
                <Icone nom="chevron" />
              </summary>
              <div className="in"><FormCompte r={r} mbs={mbs} bs={bs} /></div>
            </details>
          )
        })}
        <details className="edit">
          <summary className="more"><span className="titre-carte">Ajouter un compte</span><Icone nom="chevron" /></summary>
          <div className="in"><FormCompte mbs={mbs} bs={bs} /></div>
        </details>
      </div>

      <h2 className="titre-section sec-h">Biens</h2>
      <div className="stack">
        {bs.map((b) => (
          <details key={b.id} className="edit">
            <summary className="more">
              <span>
                <span className="titre-carte" style={{ display: 'block' }}>{b.nom}</span>
                <span className="note b-muted" style={{ display: 'block' }}>
                  {b.proRataLocatif ? `Part louée ${pct(b.proRataLocatif / 100)} %` : 'Aucune part louée'}
                  {b.coutFiscal != null ? ` · coût fiscal ${montant(b.coutFiscal)}` : ''}
                  {b.valeur ? ` · vaut ${montant(b.valeur.valeurCents)} au ${dateCourte(b.valeur.date)}` : ' · valeur à entrer'}
                </span>
              </span>
              <Icone nom="chevron" />
            </summary>
            <div className="in">
              <form action={enregistrerBien} className="form">
                <input type="hidden" name="id" value={b.id} />
                <label className="champ"><span>Nom</span><input className="inp" name="nom" defaultValue={b.nom} required /></label>
                <div className="duo">
                  <label className="champ"><span>Part louée des frais communs (%)</span><input className="inp" name="proRataLocatif" defaultValue={pct(b.proRataLocatif / 100)} inputMode="decimal" /></label>
                  <label className="champ"><span>Usage locatif (%)</span><input className="inp" name="usageLocatifPct" defaultValue={pct(b.usageLocatifPct)} inputMode="decimal" /></label>
                </div>
                <label className="champ"><span>Coût fiscal, achat et rénovations ($)</span><input className="inp" name="coutFiscal" defaultValue={dollars(b.coutFiscal)} inputMode="decimal" /></label>
                <div className="duo">
                  <label className="champ"><span>Valeur ($)</span><input className="inp" name="valeur" inputMode="decimal" placeholder={b.valeur ? dollars(b.valeur.valeurCents) : 'ex. 550 000'} /></label>
                  <label className="champ"><span>à la date du</span><input className="inp" type="date" min="1950-01-01" max="2099-12-31" name="valeurLe" /></label>
                </div>
                <label className="champ"><span>Source de la valeur</span>
                  <select className="inp" name="valeurSource" defaultValue="estimation">
                    <option value="evaluation">Évaluation (banque, évaluateur)</option>
                    <option value="estimation">Votre estimation</option>
                    <option value="role_municipal">Rôle municipal</option>
                  </select>
                </label>
                {b.valeur && <p className="note b-muted" style={{ margin: 0 }}>Dernière valeur : {montant(b.valeur.valeurCents)} au {dateCourte(b.valeur.date)}. Une nouvelle date ajoute une valeur ; la même date la remplace.</p>}
                <div className="b-actions"><button className="b-btn b-btn--pri" type="submit">Enregistrer</button></div>
              </form>
            </div>
          </details>
        ))}
      </div>

      <h2 className="titre-section sec-h">Catégories</h2>
      {GROUPES.map(([g, f]) => (
        <div key={g} style={{ marginBottom: 12 }}>
          <p className="note b-muted" style={{ margin: '0 0 6px' }}>{g}</p>
          <div className="stack">
            {cats.filter((c) => f(c.nature)).map((c) => (
              <details key={c.id} className="edit">
                <summary className="more">
                  <span>
                    <span className="titre-carte" style={{ display: 'block' }}>{c.nom}</span>
                    {c.description && <span className="note b-muted" style={{ display: 'block' }}>{c.description}</span>}
                  </span>
                  <Icone nom="chevron" />
                </summary>
                <div className="in">
                  <form action={enregistrerCategorie} className="form">
                    <input type="hidden" name="id" value={c.id} />
                    <label className="champ"><span>Nom</span><input className="inp" name="nom" defaultValue={c.nom} required /></label>
                    <label className="champ"><span>Description</span><input className="inp" name="description" defaultValue={c.description ?? ''} /></label>
                    <div className="b-actions"><button className="b-btn b-btn--pri" type="submit">Enregistrer</button></div>
                  </form>
                </div>
              </details>
            ))}
          </div>
        </div>
      ))}

      {sansReleve.length > 0 && (
        <>
          <h2 className="titre-section sec-h">Relevés marqués inexistants</h2>
          <p className="note b-muted">Mois sans relevé que vous avez dits sans opération : ils ne comptent pas comme manquants.</p>
          <div className="b-card">
            <table className="t">
              <tbody>
                {sansReleve.map((x) => {
                  const c = cs.find((r) => r.c.id === x.compteId)?.c
                  return (
                    <tr key={`${x.compteId}-${x.mois}`}>
                      <td>{c ? `${c.nom}${c.derniers4 ? ` ··${c.derniers4}` : ''}` : 'Compte retiré'}<span className="note b-muted">{nomMoisAnnee(x.mois)}</span></td>
                      <td className="n">
                        <form action={basculerReleveSansObjet}>
                          <input type="hidden" name="compteId" value={x.compteId} />
                          <input type="hidden" name="mois" value={x.mois} />
                          <input type="hidden" name="ici" value="/reglages/comptes" />
                          <button className="b-btn b-btn--quiet" type="submit">Rétablir</button>
                        </form>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h2 className="titre-section sec-h">Membres</h2>
      <div className="stack">
        {mbs.map((m) => (
          <form key={m.id} action={enregistrerMembre} className="b-card form">
            <input type="hidden" name="id" value={m.id} />
            <div>
              <span className="titre-carte">{m.nom}</span>
              <span className="note b-muted" style={{ display: 'block' }}>{m.actif ? 'Actif' : 'Pas encore activé : l’accès s’ouvrira à la fin des essais.'}</span>
            </div>
            <div className="duo">
              <label className="champ"><span>Thème</span>
                <select className="inp" name="theme" defaultValue={m.theme}><option value="auto">Auto</option><option value="clair">Clair</option><option value="sombre">Sombre</option></select>
              </label>
              <label className="corps" style={{ display: 'flex', gap: 8, alignItems: 'center', paddingTop: 22 }}><input type="checkbox" name="actif" defaultChecked={m.actif} /> Actif</label>
            </div>
            <div className="b-actions"><button className="b-btn b-btn--sec" type="submit">Enregistrer</button></div>
          </form>
        ))}
      </div>
    </>
  )
}
