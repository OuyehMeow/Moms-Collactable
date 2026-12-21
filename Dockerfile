FROM node:22-alpine

WORKDIR /app

# Ensure /data mount exists and is owned by non-root node user (UID 1000 / GID 1000)
RUN mkdir -p /data/media /data/cache && chown -R 1000:1000 /app /data

COPY --chown=1000:1000 package.json collection.example.json ./
COPY --chown=1000:1000 src ./src
COPY --chown=1000:1000 public ./public
COPY --chown=1000:1000 scripts ./scripts

ENV NODE_ENV=production \
    PORT=8000 \
    HOST=0.0.0.0 \
    MOMS_COLLECTIBLE_DATA_DIR=/data

USER 1000:1000

VOLUME ["/data"]
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "src/server/index.mjs"]
