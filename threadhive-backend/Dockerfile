# ThreadHive backend (Express + Mongoose)
# Env vars are NOT baked in — supply them at runtime, e.g.:
#   docker run --env-file threadhive-backend/.env -p 8080:8080 threadhive-backend
FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=8080

WORKDIR /app

# Install production dependencies only (cached unless package files change)
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# App source (.env, tests, node_modules excluded via .dockerignore)
COPY --chown=node:node . .

USER node

EXPOSE 8080

CMD ["node", "main.js"]
