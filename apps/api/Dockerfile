FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json ./
COPY packages/shared-contracts/package.json packages/shared-contracts/
COPY apps/api/package.json apps/api/
RUN npm install --workspaces --include-workspace-root

COPY packages/shared-contracts packages/shared-contracts
COPY apps/api apps/api
RUN npm run build --workspace=@brindhavan/shared-contracts
RUN npm run prisma:generate --workspace=@brindhavan/api
RUN npm run build --workspace=@brindhavan/api

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared-contracts/dist ./packages/shared-contracts/dist
COPY --from=builder /app/packages/shared-contracts/package.json ./packages/shared-contracts/package.json
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/prisma ./apps/api/prisma
COPY --from=builder /app/apps/api/package.json ./apps/api/package.json

EXPOSE 4000
CMD ["sh", "-c", "npx prisma migrate deploy --schema=apps/api/prisma/schema.prisma && node apps/api/dist/server.js"]
