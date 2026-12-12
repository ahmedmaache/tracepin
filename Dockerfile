FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm install -g --ignore-scripts pnpm@11.25.0
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=build --chown=node:node /app /app
ENV NODE_ENV=production WEB_HOST=0.0.0.0 API_HOST=127.0.0.1 DATA_DIR=/tmp/tracepin SEED_DEMO=false PORT=8080
USER node
EXPOSE 8080
CMD ["node","scripts/run.mjs","start"]
