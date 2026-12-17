# ---- Web build ----
FROM node:20-alpine AS web
WORKDIR /app/web
COPY web/package.json web/package-lock.json* ./
RUN npm install
COPY web/ ./
RUN npm run build

# ---- Server build ----
FROM node:20-alpine AS server
WORKDIR /app/server
COPY server/package.json server/package-lock.json* ./
RUN npm install
COPY server/ ./
RUN npm run build

# ---- Runtime ----
FROM node:20-alpine
ENV NODE_ENV=production
WORKDIR /app

COPY server/package.json server/package-lock.json* ./server/
RUN cd server && npm install --omit=dev && npm cache clean --force

COPY --from=server /app/server/dist ./server/dist
COPY server/migrations ./server/migrations
COPY --from=web    /app/web/dist    ./web/dist

ENV APP_PORT=5678
EXPOSE 5678
WORKDIR /app/server
CMD ["node", "dist/index.js"]
