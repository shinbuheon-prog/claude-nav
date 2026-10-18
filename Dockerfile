# syntax=docker/dockerfile:1
# claude-nav 컨테이너 이미지 (ADR-002, 배포는 docs/DEPLOY.md). 한 파일에서 세 가지를 만든다:
#   docker build --target web     -t claude-nav-web .      # Next.js standalone (ECS 웹 서비스)
#   docker build --target worker  -t claude-nav-worker .   # Node + Python 파서 (작업자, 스케줄 작업)
#   docker build --target migrate -t claude-nav-migrate .  # 마이그레이션 실행 전용(배포 앞 단계, 실패하면 배포 중단)
# 이미지에는 비밀·고객 데이터가 없다. 설정은 환경 변수로 주입한다(.env.example). 모든 이미지는 비루트(node) 사용자로 실행한다.
ARG NODE_IMAGE=node:24-bookworm-slim

FROM ${NODE_IMAGE} AS base
ENV NEXT_TELEMETRY_DISABLED=1
# Prisma 엔진이 libssl을, HTTPS 호출이 CA 인증서를 쓴다
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# ───────── 의존성(개발 포함) ─────────
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

# ───────── 빌드 ─────────
FROM deps AS builder
COPY . .
RUN npx prisma generate && npm run build

# ───────── 마이그레이션 ─────────
FROM base AS migrate
# 마이그레이션에는 prisma CLI만 필요하다(버전은 package.json과 같게). 앱 의존성은 넣지 않는다
COPY package.json /tmp/app-package.json
RUN V="$(node -p "require('/tmp/app-package.json').devDependencies.prisma.replace('^','')")" \
    && npm init -y >/dev/null && npm install --no-audit --no-fund "prisma@$V" \
    && rm /tmp/app-package.json && rm -rf /root/.npm
COPY prisma ./prisma
COPY scripts/db ./scripts/db
USER node
CMD ["node", "scripts/db/migrate.mjs"]

# ───────── 웹 ─────────
FROM base AS web
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]

# ───────── 작업자 ─────────
# 파서(PDF·PPTX·DOCX)는 업로드된 고객 파일을 읽으므로 이 이미지에서만 돌린다. 네트워크 차단·자원 제한은 ECS 태스크 정의(B7 IaC)가 한다.
FROM base AS worker
ENV NODE_ENV=production PYTHON_BIN=/opt/venv/bin/python
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv \
    && rm -rf /var/lib/apt/lists/*
COPY scripts/ingest/requirements.txt /tmp/requirements.txt
RUN python3 -m venv /opt/venv && /opt/venv/bin/pip install --no-cache-dir -r /tmp/requirements.txt && rm /tmp/requirements.txt
COPY package.json package-lock.json ./
RUN npm ci --omit=dev \
    # 작업자는 화면을 렌더링하지 않는다: 웹 전용 패키지를 빼 이미지를 줄인다(작업 코드가 이들을 import하면 기동 검증이 잡는다)
    && rm -rf node_modules/next node_modules/@next node_modules/react node_modules/react-dom node_modules/lucide-react node_modules/@base-ui node_modules/@img node_modules/prisma \
    && rm -rf /root/.npm
# 생성된 Prisma 클라이언트(엔진 포함)는 빌드 단계 것을 쓴다 — 운영 의존성에는 prisma CLI가 없다
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
USER node
# 단일 프로세스로 실행해 SIGTERM이 그대로 전달된다(현재 작업을 마치고 종료). 스케줄 작업은 명령을 바꿔 실행한다: node --import tsx scripts/jobs-schedule.mts
CMD ["node", "--import", "tsx", "scripts/worker.mts"]
