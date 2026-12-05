import { Ligne, Tete } from '@/components/ui'
import { compter } from '@/lib/requetes'

export default function Reglages() {
  const n = compter()
  return (
    <>
      <div className="topline"><span className="note">Réglages</span></div>
      <Tete titre="Réglages" />
      <div className="stack">
        <Ligne href="/reglages/comptes" titre="Comptes et biens" reponse={`${n.comptes} compte(s)`} note="Comptes, biens, catégories et membres." />
        <Ligne href="/reglages/regles" titre="Règles comptables" note="Une seule définition, pour chaque écran." />
        <Ligne href="/reglages/claude" titre="Claude" note="Clé, modèle et coût de la lecture des documents." />
        <Ligne titre="Détecteurs" note="Étape 5" desactivee />
        <Ligne titre="Accès et MCP" note="Étape 5" desactivee />
        <Ligne href="/reglages/systeme" titre="Système" note="Base, version, journal des modifications." />
      </div>
    </>
  )
}
