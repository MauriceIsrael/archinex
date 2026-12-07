# ── Stage 1a: Dependencies (cached unless package*.json changes) ─────────────
FROM node:22-alpine AS deps
WORKDIR /app
RUN apk add --no-cache python3 make g++
COPY package*.json ./
COPY scripts/patch-adapter-node.mjs ./scripts/
RUN npm ci --legacy-peer-deps

# ── Stage 1b: Production Dependencies (cached independently of src/) ─────────
FROM deps AS prod-deps
RUN npm prune --omit=dev --legacy-peer-deps

# ── Stage 1c: Build ───────────────────────────────────────────────────────────
FROM deps AS builder
COPY . .
ENV DATABASE_URL="file:/app/prisma/dev.db"
RUN ./node_modules/.bin/svelte-kit sync && ./node_modules/.bin/prisma generate
RUN npm run build

# ── Stage 2: Production Runner ────────────────────────────────────────────────
FROM node:22-alpine AS runner

WORKDIR /app

RUN apk add --no-cache dumb-init libstdc++ chromium nss freetype harfbuzz ttf-freefont

COPY --from=openpolicyagent/opa:1.21.4-static /opa /usr/local/bin/opa

ENV NODE_ENV=production
ENV PORT=8080
ENV HOST=0.0.0.0
ENV DATABASE_URL="file:/app/prisma/dev.db"
ENV CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium-browser

COPY --from=builder /app/package*.json ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/prisma.config.ts ./
COPY --from=builder /app/src/generated ./src/generated
COPY --from=builder /app/src/lib/server/dbUrl.ts /app/src/lib/server/prismaFactory.ts ./src/lib/server/
COPY --from=builder /app/build ./build
COPY --from=builder /app/edp/policies ./edp/policies
COPY docker-entrypoint.sh ./

RUN chmod +x docker-entrypoint.sh

EXPOSE 8080

ENTRYPOINT ["/usr/bin/dumb-init", "--"]
CMD ["./docker-entrypoint.sh"]
