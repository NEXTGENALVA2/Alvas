FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN DATABASE_URL=postgresql://x:x@localhost:5432/x npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev && npm i --no-save prisma@7.10.1
COPY --from=build /app/dist ./dist
COPY prisma ./prisma
COPY prisma.config.ts ./
COPY public ./public
EXPOSE 4000
# Apply migrations, then start the API. The worker service overrides the command.
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/server.js"]
