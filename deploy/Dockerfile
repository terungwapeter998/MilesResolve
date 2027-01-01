# syntax=docker/dockerfile:1
# Two images: "setup" applies migrations and provisions a database; "app" runs the intake or the worker.
FROM postgres:16 AS setup
RUN apt-get update && apt-get install -y --no-install-recommends python3 && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
COPY db db
COPY tools/db tools/db
COPY libs libs
USER postgres

FROM node:24-slim AS app
ENV NODE_ENV=production
WORKDIR /srv
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=optional --ignore-scripts && npm cache clean --force
COPY libs libs
COPY modules modules
COPY apps apps
# the ledger's volume for signed checkpoints takes its ownership from here
RUN mkdir -p /srv/anchors && chown node /srv/anchors
USER node
CMD ["node", "apps/ingest/main.ts"]
