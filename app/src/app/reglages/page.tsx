import { Ligne, Tete } from '@/components/ui'
import { compter } from '@/lib/requetes'
import { bd } from '@/lib/db'
import { aRevoir } from '@/lib/parametres-annuels'
import { etapesAFaire } from '@/lib/a-faire'

export const dynamic = 'force-dynamic'

export default function Reglages() {
  const n = compter()
  const revoir = aRevoir(bd()).length
  const afaire = etapesAFaire(bd()).filter((e) => !e.fait).length
  return (
    <>
      <div className="topline"><span className="note">Réglages</span></div>
      <Tete titre="Réglages" />
      <div className="stack">
        <Ligne href="/reglages/a-faire" titre="À faire une fois" reponse={afaire ? `${afaire} à faire` : 'Tout est fait'} note="Clés, documents gardés, adresses, impôt du chalet, valeurs des biens : ce que seule la famille peut régler." />
        <Ligne href="/reglages/comptes" titre="Comptes et biens" reponse={`${n.comptes} compte(s)`} note="Comptes, biens, catégories et membres." />
        <Ligne href="/reglages/regles" titre="Règles comptables" note="Une seule définition, pour chaque écran." />
        <Ligne href="/reglages/claude" titre="Claude" note="Clé, modèle et coût de la lecture des documents." />
        <Ligne href="/reglages/detecteurs" titre="Détecteurs" note="Ce qui peut apparaître dans Aujourd’hui, notifications, rejeu sur 52 semaines." />
        <Ligne href="/reglages/acces" titre="Accès et MCP" note="Qui entre, et comment Claude Desktop lit vos données." />
        <Ligne href="/reglages/parametres" titre="Paramètres annuels" reponse={revoir ? `${revoir} à revoir` : undefined} note="Plafonds CELI, REER, SCEE et seuil de la PSV, avec leur source." />
        <Ligne href="/reglages/systeme" titre="Système" note="Base, version, journal des modifications." />
      </div>
    </>
  )
}
