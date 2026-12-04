# Image « Bonjour » de l'étape 0 : prouve GHCR, Tailscale, l'identité, /data, la sauvegarde et le MCP.
# Aucune dépendance npm.
FROM node:22-bookworm-slim
WORKDIR /app
COPY docker/bonjour/server.js /app/server.js
ENV HOST=127.0.0.1 PORT=3000 DATA_DIR=/data
CMD ["node", "server.js"]
