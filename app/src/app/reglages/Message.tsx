// Les messages d'une action (?ok= / ?erreur=) s'affichent désormais dans le bandeau flottant commun
// (components/retours.tsx, audit UI du 7 déc. 2026) : plus rien dans la page, pour qu'aucun message ne pousse le contenu.
// Le composant reste pour ne pas toucher chaque écran ; il ne rend rien.
export function Message(_: { ok?: string; erreur?: string }) {
  return null
}
