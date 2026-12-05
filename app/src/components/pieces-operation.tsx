// Dans le journal (Transactions), sous une opération : son étiquette fiscale et les pièces qui lui sont attachées
// (facture, versement de taxes, articles Amazon, reçu, travaux).
import Link from 'next/link'
import { bd } from '@/lib/db'
import * as s from '@/lib/db/schema'
import { piecesDeLOperation } from '@/lib/documents/appariement'
import { etiquettesDe } from '@/lib/documents/etiquettes'
import { dateCourte, montant } from '@/lib/format'
import { eq } from 'drizzle-orm'
import { etiquetteAction } from '@/app/transactions/pieces-actions'

const m2 = (c: number) => montant(c, { decimales: true })

export function PiecesOperation({ op, retour }: { op: typeof s.operation.$inferSelect; retour: string }) {
  const t = bd()
  const p = piecesDeLOperation(t, op.id)
  const fiscales = t.select().from(s.etiquette).where(eq(s.etiquette.fiscale, true)).all()
  const actuelle = etiquettesDe(t, op.id)[0]
  const pieces = [
    ...p.factures.map((x) => <li key={x.f.id}><Link href={`/transactions/factures#${x.f.id}`}>Facture {x.fournisseur} du {dateCourte(x.f.date)}</Link> ({m2(x.f.montantCents)})</li>),
    ...p.taxes.map((x) => <li key={x.v.id}><Link href={`/transactions/factures#${x.c.id}`}>Taxes {x.c.type} {x.c.annee}, versement du {dateCourte(x.v.date)}</Link></li>),
    ...p.articles.map((x) => <li key={x.a.id}><Link href={`/transactions/amazon#c-${x.commande.replace(/[^A-Za-z0-9-]/g, '')}`}>{x.a.quantite > 1 ? `${x.a.quantite} × ` : ''}{x.a.article.slice(0, 80)}</Link> ({m2(x.a.prixCents + x.a.taxesCents)})</li>),
    ...p.recus.map((x) => <li key={x.id}>Reçu {x.marchand ?? ''}{x.finGarantie ? `, garantie jusqu’au ${dateCourte(x.finGarantie)}` : ''}{x.documentId ? <> · <Link href={`/deposer/${x.documentId}`}>voir</Link></> : null}</li>),
    ...p.travaux.map((x) => <li key={x.id}><Link href={`/transactions/factures#${x.id}`}>Travaux : {x.description}</Link></li>),
  ]
  return (
    <div style={{ marginTop: 12 }}>
      {pieces.length > 0 && (
        <>
          <h3 className="titre-carte" style={{ margin: '0 0 4px' }}>Pièces attachées</h3>
          <ul className="note" style={{ margin: '0 0 8px', paddingLeft: 18 }}>{pieces}</ul>
        </>
      )}
      {op.statut === 'actif' && (
        <details className="tx-separer">
          <summary className="note">Étiquette fiscale{actuelle ? ` : ${actuelle.nom}${actuelle.parMarchand ? ' (par le marchand)' : ''}` : ''}</summary>
          <form action={etiquetteAction} className="form">
            <input type="hidden" name="id" value={op.id} />
            <input type="hidden" name="retour" value={retour} />
            <select className="inp" name="etiquette" defaultValue={actuelle?.id ?? ''} aria-label="Étiquette fiscale">
              <option value="">Aucune</option>
              {fiscales.map((e) => <option key={e.id} value={e.id}>{e.nom}</option>)}
            </select>
            {op.marchandId && <label className="note"><input type="checkbox" name="marchand" value="1" defaultChecked={actuelle?.parMarchand} /> Toutes les opérations de ce marchand, passées et futures</label>}
            <p className="note b-muted" style={{ margin: 0 }}>Le chalet et le logement loué n’ont pas besoin d’étiquette : choisissez le bien plus haut. Les outils IA et logiciels restent personnels.</p>
            <div className="tx-boutons"><button className="b-btn" type="submit">Enregistrer</button></div>
          </form>
        </details>
      )}
    </div>
  )
}
