# Couche Home Assistant / Tailscale ajoutée par-dessus l'image de l'app.
# APP_IMAGE = image construite depuis le Dockerfile racine (vraie app) ou docker/bonjour (étape 0).
# Contrat de l'image de l'app : node présent, WORKDIR /app, « node server.js » écoute HOST:PORT.
# Aucun apt : binaires Tailscale statiques et certificats racine copiés de l'image officielle.
# L'init (tini) est celle de Docker : « init: true » dans config.yaml, « --init » avec docker run.
ARG APP_IMAGE=boussole-app:ci
ARG TAILSCALE_VERSION=v1.106.4

FROM tailscale/tailscale:${TAILSCALE_VERSION} AS tailscale

FROM ${APP_IMAGE}
USER root
# npm, npx et corepack ne servent pas à l'exécution : on les retire (moins de surface, moins d'alertes Trivy).
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
COPY --from=tailscale /usr/local/bin/tailscale /usr/local/bin/tailscaled /usr/local/bin/containerboot /usr/local/bin/
COPY --from=tailscale /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY docker/tailscale/demarrer.sh /usr/local/bin/demarrer.sh
COPY docker/tailscale/serve.json /etc/boussole/serve.json

ARG VERSION=0.0.0
ENV NODE_ENV=production DATA_DIR=/data HOST=127.0.0.1 HOSTNAME=127.0.0.1 PORT=3000 BOUSSOLE_VERSION=${VERSION} \
    SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt
LABEL io.hass.version="${VERSION}" \
      io.hass.type="app" \
      io.hass.arch="amd64" \
      org.opencontainers.image.source="https://github.com/Houssein74/somrani-benameur-finance" \
      org.opencontainers.image.title="Boussole" \
      org.opencontainers.image.version="${VERSION}"

ENTRYPOINT ["/usr/local/bin/demarrer.sh"]
# Définir ENTRYPOINT efface le CMD hérité : on le redonne.
CMD ["node", "server.js"]
