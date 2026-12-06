# Banc d'essai des écrans

`npm run test:ecrans` (depuis `app/`) lance la démo, ouvre chaque écran sur téléphone et sur ordinateur, et vérifie :
réponse 200, aucune erreur de console, React hydraté, aucun débordement horizontal.

- Il faut Chromium pour Playwright : `npx playwright install chromium` une fois (ou `PW_CHROMIUM=/chemin/vers/chrome`).
- `ECRANS_ROUTES=/,/analyses/flux npm run test:ecrans` pour ne tester que quelques écrans.
- `exceptions.mjs` : les écrans qui débordent encore sur téléphone. On en retire, on n'y ajoute jamais.

## Ajouter les vérifications d'un chantier

Un fichier `scripts/ecrans/<code>.mjs` (par exemple `c5.mjs`), chargé tout seul par le lanceur :

```js
export default [
  {
    nom: 'les trois chiffres restent visibles',
    ecrans: ['telephone'], // facultatif : 'telephone', 'ordinateur' (les deux par défaut)
    async verifier(page, { base, ouvrir, debordement, ecran }) {
      const { statut, erreurs } = await ouvrir(page, `${base}/patrimoine/simulateur`)
      if (statut !== 200 || erreurs.length) throw new Error(erreurs.join(' ; '))
      // … lever une erreur si la vérification échoue
    },
  },
]
```
