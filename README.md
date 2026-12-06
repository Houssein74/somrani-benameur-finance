# Boussole

App de finances familiales, module Home Assistant sur le Beelink, accessible par Tailscale seulement.
Spec : v3.3, revue Fable du 6 décembre appliquée (artifact privé). Aucune donnée dans ce dépôt.

- `app/` : l'app (piste B). Essayer en local : `docker compose up --build`, voir [app/README.md](app/README.md).
- `Dockerfile`, `docker-compose.yml` : image de l'app et lancement local, sans Tailscale ni Home Assistant.
- `docker/ha/`, `docker/tailscale/` : couche Home Assistant + Tailscale ajoutée à l'image de l'app.
- `docker/bonjour/` : module vide de l'étape 0.
- `.github/workflows/` : construction et publication privée sur GHCR.
