FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json ./
COPY packages/shared-contracts/package.json packages/shared-contracts/
COPY apps/web/package.json apps/web/
RUN npm install --workspaces --include-workspace-root
COPY packages/shared-contracts packages/shared-contracts
COPY apps/web apps/web
RUN npm run build --workspace=@brindhavan/shared-contracts
RUN npm run build --workspace=@brindhavan/web

FROM nginx:1.27-alpine
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
