import { Retour, Tete } from '@/components/ui'
import { DEFINITIONS, VERSION_DEFINITIONS } from '@/lib/ledger/definitions'

export default function Regles() {
  return (
    <>
      <Retour href="/reglages" libelle="Réglages" />
      <Tete titre="Les règles de calcul de Boussole" contexte={`Version du ${VERSION_DEFINITIONS}. Chaque écran, chaque alerte d’Aujourd’hui, l’export et Claude Desktop les appliquent depuis le même module.`} />
      <div className="b-card">
        <dl style={{ margin: 0 }}>
          {DEFINITIONS.map((d) => (
            <div key={d.terme} style={{ padding: '10px 0', borderBottom: '1px solid var(--line)' }}>
              <dt className="titre-carte">{d.terme}</dt>
              <dd className="corps" style={{ margin: '4px 0 0' }}>{d.texte}</dd>
            </div>
          ))}
        </dl>
      </div>
    </>
  )
}
