// Au démarrage du serveur : copie de sécurité, migrations, données de base (et démo si demandée).
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const { preparerBase } = await import('./lib/db/migrer')
  const { cheminBase, modeDemo } = await import('./lib/db')
  const { modeIdentite } = await import('./lib/identite')
  const r = preparerBase()
  console.log(
    `[boussole] base ${cheminBase()}${modeDemo() ? ' (démo, données fictives)' : ''} · ${r.migrations} migration(s) appliquée(s)` +
      (r.copie ? ` · copie avant migration : ${r.copie}` : '') +
      ` · identité : ${modeIdentite()}`,
  )
  const { demarrerFile } = await import('./lib/ingestion/file')
  const { classerAuDemarrage } = await import('./lib/ia/categoriser')
  const { bd } = await import('./lib/db')
  try {
    if (classerAuDemarrage(bd())) console.log('[boussole] des dépenses sans catégorie : classement par Claude mis dans la file')
  } catch (e) {
    console.error('[boussole] classement au démarrage :', e)
  }
  demarrerFile()
  // Les documents gardés jamais lus pour leur pièce ou leurs positions : lus une fois, en arrière-plan.
  const { lireGardesAuDemarrage } = await import('./lib/documents/pieces')
  void lireGardesAuDemarrage(bd())
    .then((r) => r && (r.pieces || r.positions) && console.log(`[boussole] documents gardés lus : ${r.pieces} pièce(s), ${r.positions} relevé(s) de placement`))
    .catch((e) => console.error('[boussole] lecture des documents gardés :', e))
  const { demarrerCours } = await import('./lib/documents/cours')
  demarrerCours() // lot 4 : cours de clôture et change, chaque soir à 18 h
  const { demarrerPlanificateur } = await import('./lib/aujourdhui/planificateur')
  demarrerPlanificateur()
  if (modeIdentite() === 'dev') console.warn(`[boussole] mode développement : chaque requête est faite au nom de « ${process.env.BOUSSOLE_DEV_USER ?? 'houssein'} ». Jamais derrière Tailscale.`)
}
