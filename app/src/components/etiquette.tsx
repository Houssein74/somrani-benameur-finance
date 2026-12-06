'use client'
// Les trois étiquettes aux mots fixes (provisoire, estimé, exemple), avec leur explication au toucher (revue B3) :
// l'étiquette est un bouton qui ouvre une petite bulle (attribut HTML popover, sans script). Dans un lien (réponse du
// jour d'un sommaire), `simple` garde l'étiquette seule : un bouton n'a pas sa place dans un lien.
import { useId } from 'react'
import { ICONES } from './icones'

export const TAGS = {
  provisoire: { mot: 'provisoire', icone: 'horloge', aide: 'Provisoire : le mois n’est pas fini, ou un relevé manque encore. Ce chiffre changera.' },
  estime: { mot: 'estimé', icone: 'environ', aide: 'Estimé : calculé par l’app (un échéancier de prêt, une projection), pas lu tel quel sur un relevé.' },
  exemple: { mot: 'exemple', icone: 'exemple', aide: 'Exemple : une valeur de départ ou des données fictives, à remplacer par les vôtres.' },
} as const

const Svg = ({ nom }: { nom: keyof typeof ICONES }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden dangerouslySetInnerHTML={{ __html: ICONES[nom] }} />
)

export function Etiquette({ type, simple }: { type: keyof typeof TAGS; simple?: boolean }) {
  const id = `etq${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const { mot, icone, aide } = TAGS[type]
  if (simple)
    return (
      <span className={`b-tag b-tag--${type}`} title={aide}>
        <Svg nom={icone} />
        {mot}
      </span>
    )
  return (
    <span className="b-tag-aide">
      <button type="button" className={`b-tag b-tag--${type}`} popoverTarget={id} aria-label={`${mot} : pourquoi ?`}>
        <Svg nom={icone} />
        {mot}
      </button>
      <span id={id} popover="auto" role="tooltip" className="b-tag-bulle">{aide}</span>
    </span>
  )
}
