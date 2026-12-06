// Les sommaires des onglets et des réglages, en un seul endroit : les pages de sommaire et la navigation les lisent
// tous deux, pour que le menu et les écrans disent toujours les mêmes mots (revue Fable, B3 et B5).
// Fichier sans import serveur : la navigation (composant client) le lit aussi.

/** [nom de l'écran, question à laquelle il répond, adresse] */
export type EntreeSommaire = [string, string, string]

/** Analyses : huit questions mesurées sur les relevés. */
export const SOMMAIRE_ANALYSES: EntreeSommaire[] = [
  ['Entrées et sorties', 'Où va l’argent ?', '/analyses/flux'],
  ['Vérification des chiffres', 'Les chiffres se tiennent-ils ?', '/analyses/reconciliation'],
  ['Budget', 'Tenons-nous nos budgets ?', '/analyses/budget'],
  ['Notre plan', 'Le plan avance-t-il ?', '/analyses/plan'],
  ['Revenus', 'D’où vient l’argent, et est-il arrivé ?', '/analyses/revenus'],
  ['Les trois prochains mois', 'La marge va-t-elle tenir ?', '/analyses/tresorerie'],
  ['Nos immeubles', 'Le chalet et le logement loué rapportent-ils ?', '/analyses/immeubles'],
  ['Fiscalité', 'Que faut-il préparer pour les impôts ?', '/analyses/fiscalite'],
]

/** Patrimoine en deux groupes : ce qui est mesuré, puis une seule porte « Et si… » (le simulateur et ses questions). */
export const GROUPES_PATRIMOINE: [string, EntreeSommaire[]][] = [
  [
    'Où on en est',
    [
      ['Valeur nette', 'Combien vaut notre patrimoine ?', '/patrimoine/valeur-nette'],
      ['Dettes', 'Quelle dette rembourser en premier ?', '/patrimoine/dettes'],
      ['Placements', 'Nos placements sont-ils trop concentrés ?', '/patrimoine/placements'],
    ],
  ],
  [
    'Et si…',
    [
      ['Simulateur', 'Serons-nous sans dette à la retraite ?', '/patrimoine/simulateur'],
      ['Retraite', 'Aurons-nous assez chaque mois ?', '/patrimoine/simulateur?question=retraite'],
      ['Rentes', 'Quand commencer nos rentes ?', '/patrimoine/simulateur?question=rentes'],
      ['Chalet', 'Garder ou vendre le chalet ?', '/patrimoine/simulateur?question=chalet'],
      ['Renouvellement', 'Quelle offre choisir au renouvellement ?', '/patrimoine/simulateur?question=renouvellement'],
      ['Études', 'Le REEE suffira-t-il pour les études ?', '/patrimoine/simulateur?question=etudes'],
      ['CELI', 'Ouvrir un CELI ou rembourser la marge ?', '/patrimoine/celi'],
    ],
  ],
]

/** Réglages en sept groupes : [groupe, [titre, adresse, note][]]. */
export const GROUPES_REGLAGES: [string, [string, string, string][]][] = [
  ['Comptes et biens', [
    ['Comptes et biens', '/reglages/comptes', 'Comptes, biens, catégories et membres.'],
    ['Règles de calcul', '/reglages/regles', 'Une seule définition de chaque chiffre, pour tous les écrans.'],
  ]],
  ['Mise en route', [
    ['Mise en route', '/reglages/mise-en-route', 'Paies, dettes, rentes, études : ce que la projection doit savoir de vous.'],
    ['À faire une fois', '/reglages/a-faire', 'Clés, documents gardés, adresses, impôt du chalet, valeurs des biens : ce que seule la famille peut régler.'],
  ]],
  ['Projection', [
    ['Ce que la projection suppose', '/patrimoine/hypotheses', 'Chaque valeur utilisée par le simulateur, et d’où elle vient.'],
    ['Paramètres annuels', '/reglages/parametres', 'Plafonds CELI, REER, SCEE et seuil de la PSV, avec leur source.'],
  ]],
  ['Aujourd’hui', [
    ['Ce que l’app surveille', '/reglages/detecteurs', 'Ce qui peut apparaître dans Aujourd’hui, les notifications, et l’essai sur 52 semaines.'],
  ]],
  ['Claude', [
    ['Claude', '/reglages/claude', 'Clé, modèle et coût de la lecture des documents.'],
  ]],
  ['Accès', [
    ['Accès et Claude Desktop', '/reglages/acces', 'Qui entre, et comment Claude Desktop lit vos données.'],
  ]],
  ['Système', [
    ['Système', '/reglages/systeme', 'Base, version, journal des modifications.'],
  ]],
]
