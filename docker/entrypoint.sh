#!/usr/bin/env bash
# First-start setup inside the container (idempotent), then start the studio.
set -e
mkdir -p /data/jobs /data/secrets

# OpenMontage Python deps in a persistent venv (kept in /data so restarts are fast)
if [ -f /vendor/OpenMontage/requirements.txt ] && [ ! -f /data/venv/.ok ]; then
  echo "[setup] installing OpenMontage Python requirements (first start only)…"
  python3 -m venv /data/venv
  /data/venv/bin/pip install --no-cache-dir -r /vendor/OpenMontage/requirements.txt && touch /data/venv/.ok
fi
export PATH="/data/venv/bin:$PATH"

# Remotion composer node_modules (excluded from upload; installed on the server)
if [ -f /vendor/OpenMontage/remotion-composer/package.json ] && [ ! -d /vendor/OpenMontage/remotion-composer/node_modules ]; then
  echo "[setup] installing remotion-composer packages (first start only)…"
  (cd /vendor/OpenMontage/remotion-composer && npm ci --no-audit --no-fund)
fi

# Claude Code login check (token from `claude setup-token`, or ANTHROPIC_API_KEY)
if [ -z "$CLAUDE_CODE_OAUTH_TOKEN" ] && [ -z "$ANTHROPIC_API_KEY" ]; then
  echo "[warn] No CLAUDE_CODE_OAUTH_TOKEN / ANTHROPIC_API_KEY: only free opencode models will work."
fi
if [ -z "$OWNER_PASSWORD" ]; then echo "[error] OWNER_PASSWORD is not set"; exit 1; fi

exec "$@"
