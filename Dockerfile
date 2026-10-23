# ResumeForge AI — web edition (self-hosted website, Gemini with your API key).
# The Windows desktop app is built separately (npm run dist:win).
FROM node:22-slim

WORKDIR /app
# the desktop workspace's Electron package is not needed on a server
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1 \
    npm_config_fund=false \
    npm_config_audit=false

COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
COPY desktop/package.json desktop/
RUN npm ci

COPY tsconfig.base.json ./
COPY shared shared
COPY server server
COPY client client
RUN npm run build -w client && npm run build -w server && npm prune --omit=dev

ENV NODE_ENV=production \
    RF_EDITION=web \
    PORT=8080 \
    RF_DATA_DIR=/data \
    RF_STATIC_DIR=/app/client/dist
# Required at runtime: RF_ACCESS_CODE (8+ characters). Optional: GEMINI_API_KEY, RF_PUBLIC_HOSTS.
RUN mkdir -p /data && chown node:node /data
VOLUME ["/data"]
EXPOSE 8080
USER node
CMD ["node", "server/dist/index.js"]
