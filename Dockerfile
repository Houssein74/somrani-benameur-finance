# syntax=docker/dockerfile:1
# Image de l'app Boussole : Next.js autonome, Node 22, SQLite dans /data.
# Tourne seule en local (docker compose) ; l'image Home Assistant ajoute Tailscale par-dessus (docker/ha/).

# Image Node complète pour compiler better-sqlite3 (python3, make, g++ inclus) ; l'image finale reste « slim ».
FROM node:22-bookworm AS deps
WORKDIR /src
# En-têtes de Node déjà présents dans l'image : node-gyp n'a rien à télécharger.
ENV npm_config_nodedir=/usr/local
COPY app/package.json app/package-lock.json ./
RUN npm ci

FROM node:22-bookworm-slim AS build
WORKDIR /src
# Construction sobre en mémoire (Docker Desktop sous Windows) : deux processus pour Next (next.config.ts) et un
# plafond de mémoire par processus Node.
ENV NEXT_TELEMETRY_DISABLED=1 \
    NODE_OPTIONS=--max-old-space-size=1536
COPY --from=deps /src/node_modules ./node_modules
COPY app/ ./
RUN npm test && npm run build && npm run build:rejeu

FROM node:22-bookworm-slim AS app
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    DATA_DIR=/data \
    HOSTNAME=127.0.0.1 \
    HOST=127.0.0.1 \
    PORT=3000
COPY --from=build /src/.next/standalone ./
COPY --from=build /src/.next/static ./.next/static
COPY --from=build /src/public ./public
# Le rejeu des 12 mois : docker compose --profile rejeu run --build --rm rejeu
COPY --from=build /src/dist/rejeu.mjs ./rejeu.mjs
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
CMD ["node", "server.js"]
