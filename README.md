# Boussole

App de finances familiales, module Home Assistant sur le Beelink, accessible par Tailscale seulement.
Spec : v3.1 (artifact privé). Aucune donnée dans ce dépôt.

- `app/` : l'app (piste B).
- `docker/ha/`, `docker/tailscale/` : couche Home Assistant + Tailscale ajoutée à l'image de l'app.
- `docker/bonjour/` : module vide de l'étape 0.
- `.github/workflows/` : construction et publication privée sur GHCR.
