FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY tsconfig.json ./
COPY src ./src
COPY skills ./skills
COPY scripts/build-dhl-preview-ui.mjs ./scripts/build-dhl-preview-ui.mjs
RUN npm run build

FROM node:22-alpine AS runtime
ARG SOURCE_COMMIT
ENV SOURCE_COMMIT=${SOURCE_COMMIT}
ENV NODE_ENV=production
WORKDIR /app
RUN apk add --no-cache curl
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/dist ./dist
RUN mkdir -p /data/dhl && chown -R node:node /data
USER node
EXPOSE 8787
CMD ["node", "dist/src/server.js"]
