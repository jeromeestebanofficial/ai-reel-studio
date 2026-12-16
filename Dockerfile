# AI Reel Studio: standalone image (office + agents + render tools).
FROM node:22-bookworm

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      ffmpeg python3 python3-venv python3-pip git curl ca-certificates tini \
      fonts-noto fonts-noto-color-emoji fonts-dejavu \
      libnss3 libdbus-1-3 libatk1.0-0 libatk-bridge2.0-0 libgbm1 libasound2 libxrandr2 libxkbcommon0 \
      libxfixes3 libxcomposite1 libxdamage1 libpango-1.0-0 libcairo2 libcups2 libdrm2 libxshmfence1 \
    && rm -rf /var/lib/apt/lists/*

# Agent CLIs: Claude Code (paid fallback / quality stages) with Codex fallback, plus opencode (free models)
RUN npm install -g @anthropic-ai/claude-code @openai/codex opencode-ai && npm cache clean --force

RUN useradd -m -s /bin/bash studio
WORKDIR /app
COPY --chown=studio:studio . /app
RUN rm -rf /app/jobs /app/secrets /app/vendor /app/data && chmod +x /app/docker/entrypoint.sh \
    && mkdir -p /data /vendor /home/studio/.claude /home/studio/.codex && chown -R studio:studio /data /vendor /home/studio/.claude /home/studio/.codex

USER studio
ENV HOST=0.0.0.0 PORT=7777 DATA_DIR=/data PROJECTS_ROOT=/vendor OPENMONTAGE_DIR=/vendor/OpenMontage \
    NODE_ENV=production
EXPOSE 7777
HEALTHCHECK --interval=30s --timeout=5s CMD curl -fs http://127.0.0.1:7777/healthz || exit 1
ENTRYPOINT ["/usr/bin/tini", "--", "/app/docker/entrypoint.sh"]
CMD ["node", "server/server.mjs"]
