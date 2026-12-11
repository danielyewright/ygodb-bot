FROM node:24-bookworm-slim

ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts \
    && npm cache clean --force

COPY --chown=node:node index.js logger.js ./
COPY --chown=node:node commands/ ./commands/
COPY --chown=node:node events/ ./events/
COPY --chown=node:node utils/ ./utils/

# Preserve the logger's existing filenames while keeping logs on a named volume.
RUN mkdir -p .cache logs \
    && ln -s logs/error.log error.log \
    && ln -s logs/combined.log combined.log \
    && chown -R node:node .cache logs

USER node
CMD ["node", "index.js"]
