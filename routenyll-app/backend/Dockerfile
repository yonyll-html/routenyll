FROM node:22-bookworm-slim

ENV NODE_ENV=production
ENV PORT=3000

WORKDIR /app/routenyll-app/backend

COPY routenyll-app/backend/package.json routenyll-app/backend/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --chown=999:1000 routenyll-app/backend/server.js ./server.js
COPY --chown=999:1000 routenyll-app/backend/middleware ./middleware
COPY --chown=999:1000 routenyll-app/backend/routes ./routes
COPY --chown=999:1000 routenyll-app/backend/services ./services
COPY --chown=999:1000 routenyll-app/frontend ../frontend

USER 999:1000
EXPOSE 3000
CMD ["node", "server.js"]
