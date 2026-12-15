# Stage 1: Build React + Vite frontend
FROM node:20-alpine AS client-builder
WORKDIR /app/client
COPY client/package*.json ./
RUN npm install --no-audit --no-fund
COPY client/ ./
RUN npm run build

# Stage 2: Production Node.js + Express server
FROM node:20-alpine
RUN apk add --no-cache ghostscript
WORKDIR /app
COPY server/package*.json ./server/
RUN npm --prefix server install --omit=dev --no-audit --no-fund
COPY server/ ./server/
COPY --from=client-builder /app/dist ./dist

ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000

CMD ["node", "server/index.js"]
