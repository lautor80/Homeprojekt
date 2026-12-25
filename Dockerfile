# ---------- Build ----------
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev --no-audit --no-fund
# Texterkennung für Zählerfotos (server/src/lib/bildtext-worker.ts): von onnxruntime-web nur die Node-Fassung behalten (145 → 15 MB)
# und prüfen, dass sie damit noch startet
RUN cd node_modules/onnxruntime-web/dist \
    && find . -type f ! -name 'ort.node.min.mjs' ! -name 'ort-wasm-simd-threaded.mjs' ! -name 'ort-wasm-simd-threaded.wasm' -delete \
    && cd /app && node scripts/bildtext-pruefen.mjs
# Kopia (Sicherung mit Delta-Load, docs/portal/sicherung-kopia.md): feste Version, Prüfsumme der Veröffentlichung geprüft.
# Geladen mit Node (das Image hat weder curl noch wget). Neue Version: beide Werte aus checksums.txt der Veröffentlichung übernehmen.
ARG KOPIA_VERSION=0.23.1
ARG KOPIA_SHA256=416d0f84a3dbb321a8b2d8f0997b1a0a6e915babe79ee76fa6e4d2bd1e1c5178
RUN node -e "const c=require('crypto'),fs=require('fs');fetch(process.argv[1]).then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.arrayBuffer()}).then(a=>{const b=Buffer.from(a),h=c.createHash('sha256').update(b).digest('hex');if(h!==process.argv[2])throw new Error('Pruefsumme stimmt nicht: '+h);fs.writeFileSync('/tmp/kopia.tgz',b)})" \
      "https://github.com/kopia/kopia/releases/download/v${KOPIA_VERSION}/kopia-${KOPIA_VERSION}-linux-x64.tar.gz" "${KOPIA_SHA256}" \
    && mkdir -p /opt/kopia && tar -xzf /tmp/kopia.tgz -C /opt/kopia --strip-components=1 && /opt/kopia/kopia --version

# ---------- Datenbank-Programme (pg_dump, pg_restore, psql) passend zur Datenbank des Stacks (postgres:16) ----------
# Debian bookworm liefert nur Version 15; pg_dump muss mindestens so neu sein wie der Server.
FROM postgres:16-bookworm AS pgclient

# ---------- Laufzeit ----------
FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    APP_ROOT=/app \
    PORT=8080
WORKDIR /app
# Texterkennung für eingefügte Screenshots und PDFs (Euroflex: Kontaktdaten einfügen, #158) – läuft lokal im Container
# dazu: Bibliotheken für pg_dump/pg_restore/psql und Zertifikate für Kopia (HTTPS zur Nextcloud)
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-deu poppler-utils \
      ca-certificates libssl3 libreadline8 libgssapi-krb5-2 libldap-2.5-0 \
    && rm -rf /var/lib/apt/lists/*
COPY --from=pgclient /usr/lib/postgresql/16/bin/pg_dump /usr/lib/postgresql/16/bin/pg_restore /usr/lib/postgresql/16/bin/psql /usr/local/bin/
COPY --from=pgclient /usr/lib/x86_64-linux-gnu/libpq.so.5* /usr/lib/x86_64-linux-gnu/
COPY --from=build /opt/kopia/kopia /usr/local/bin/kopia
# bricht den Bau ab, wenn eines der Programme nicht startet (fehlende Bibliothek) – nicht erst nachts bei der Sicherung
RUN kopia --version && pg_dump --version && pg_restore --version && psql --version
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/web/dist ./web/dist
COPY --from=build /app/server/migrations ./server/migrations
COPY --from=build /app/modules ./modules
# Sicherungsordner der Portal-Sicherung (Volume); nächtliche pg_dump-Sicherungen werden lesend eingebunden
RUN mkdir -p /app/data/sicherungen /app/data/backups && chown -R node:node /app/data
USER node
# aktive Version (Uhrzeit und Kennung des Commits), angezeigt in der Kopfzeile neben dem Logo – setzt die CI bzw. update.sh/install.sh
# (über docker-compose.yml). Steht bewusst am Ende: Die Angaben ändern sich mit jedem Stand, die Schichten davor bleiben im Cache.
ARG BUILD_SHA=
ARG BUILD_ZEIT=
ENV PORTAL_VERSION_SHA=$BUILD_SHA \
    PORTAL_VERSION_ZEIT=$BUILD_ZEIT
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://localhost:8080/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
