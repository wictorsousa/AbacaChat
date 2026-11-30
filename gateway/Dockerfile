FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci && npm cache clean --force
RUN mkdir -p public/swagger-ui && cp -R node_modules/swagger-ui-dist/. public/swagger-ui/

COPY src ./src

ENV NODE_ENV=production
EXPOSE 3030

CMD ["node", "--import", "tsx", "./src/gateway.ts"]
