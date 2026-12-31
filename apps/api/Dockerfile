# Production Dockerfile for NestJS API + C++20 code_engine_cli
FROM node:22-bookworm-slim AS builder

RUN apt-get update && apt-get install -y --no-install-recommends \
    cmake g++ git python3 make ca-certificates && \
    rm -rf /var/lib/apt/lists/* && \
    corepack enable && corepack prepare pnpm@10.33.0 --activate

WORKDIR /app
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/contracts/package.json packages/contracts/
COPY packages/database/package.json packages/database/
COPY packages/code-engine-sdk/package.json packages/code-engine-sdk/
COPY services/workers/package.json services/workers/

RUN pnpm install --frozen-lockfile --filter @reposneaker/api...

COPY packages ./packages
COPY services/code-engine ./services/code-engine
COPY services/workers ./services/workers
COPY apps/api ./apps/api

RUN cmake -S services/code-engine \
    -B services/code-engine/build \
    -DCMAKE_BUILD_TYPE=Release \
    -DCODE_ENGINE_BUILD_TESTS=OFF && \
    cmake --build services/code-engine/build \
    --target code_engine_cli -j2

RUN pnpm --filter @reposneaker/shared-types \
         --filter @reposneaker/contracts \
         --filter @reposneaker/database \
         --filter @reposneaker/code-engine-sdk \
         --filter @reposneaker/workers \
         --filter @reposneaker/api run build

FROM node:22-bookworm-slim AS runner

RUN apt-get update && apt-get install -y --no-install-recommends \
    git ca-certificates libstdc++6 && \
    rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production

WORKDIR /app

COPY --from=builder /app /app

RUN mkdir -p /var/reposneaker/workspaces && \
    chown node:node /var/reposneaker/workspaces

USER node

EXPOSE 4000

CMD ["node", "apps/api/dist/main.js"]