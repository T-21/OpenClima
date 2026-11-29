# OpenClima: one image for Docker, Docker Compose and the Home Assistant add-on.
# Multi-arch (linux/amd64, linux/arm64). No native modules: SQLite comes from Node itself.

FROM node:24-bookworm-slim AS build
WORKDIR /src
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY packages/adapter-heishamon/package.json packages/adapter-heishamon/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY tools/simulator/package.json tools/simulator/
RUN pnpm install --frozen-lockfile
COPY packages packages
COPY apps apps
RUN pnpm --filter @openclima/web build && pnpm --filter @openclima/server build
# Runtime package.json: only the third-party dependencies of the server.
RUN node -e "const p=require('./apps/server/package.json');const d={};for(const[k,v]of Object.entries(p.dependencies))if(!v.startsWith('workspace:'))d[k]=v;require('fs').mkdirSync('/out',{recursive:true});require('fs').writeFileSync('/out/package.json',JSON.stringify({name:'openclima',version:p.version,type:'module',private:true,dependencies:d},null,2))"

FROM node:24-bookworm-slim
ARG VERSION=dev
ENV NODE_ENV=production \
    OPENCLIMA_VERSION=${VERSION} \
    OPENCLIMA_DATA=/data \
    OPENCLIMA_WEB=/app/web \
    PORT=8099
WORKDIR /app
COPY --from=build /out/package.json ./package.json
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /src/apps/server/dist ./dist
COPY --from=build /src/apps/web/dist ./web
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8099
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8099)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--no-warnings=ExperimentalWarning", "dist/main.js"]

LABEL org.opencontainers.image.title="OpenClima" \
      org.opencontainers.image.description="Open source heat pump control. First adapter: Panasonic Aquarea via HeishaMon." \
      org.opencontainers.image.source="https://github.com/T-21/OpenClima" \
      org.opencontainers.image.licenses="AGPL-3.0-only" \
      org.opencontainers.image.authors="Toine Pel"
