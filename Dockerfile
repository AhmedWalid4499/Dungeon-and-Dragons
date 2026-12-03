# Desperate Housewives D&D: one Node server that serves the API, real-time events and the built web app.

FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY server ./server
COPY shared ./shared
# The SRD lists, so the server can suggest monsters when planning sessions.
COPY client/src/data ./client/src/data
# Railway sets PORT automatically. Without DATABASE_URL the app falls back to an
# embedded database in /app/data (mount a volume there to keep it).
EXPOSE 3001
CMD ["node", "--disable-warning=ExperimentalWarning", "--import", "tsx", "server/index.ts"]
