# CapabilityOS API — Cloud Run image (multi-stage)

FROM node:22-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npx tsc

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
# Make AWS SDK credential resolution fail fast (no AWS on GCP) so EventBridge/
# CloudWatch side-effects in the handlers are swallowed by their try/catch.
ENV AWS_EC2_METADATA_DISABLED=true
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
EXPOSE 8080
CMD ["node", "dist/src/server.js"]
