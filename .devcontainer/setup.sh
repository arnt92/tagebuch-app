#!/usr/bin/env bash
# Läuft einmal beim Anlegen des Codespace: installiert Claude Code, Codex und das Codex-Plugin.
# Anmeldungen passieren danach von Hand. Hier gehören keine Zugangsdaten hinein.
set -euo pipefail

npm install -g @anthropic-ai/claude-code @openai/codex

if claude plugin marketplace add openai/codex-plugin-cc && claude plugin install codex@openai-codex; then
  echo "Fertig. Jetzt anmelden: 'codex login --device-auth', danach 'claude'."
else
  echo "Das Codex-Plugin fehlt noch. In Claude Code eingeben:"
  echo "  /plugin marketplace add openai/codex-plugin-cc"
  echo "  /plugin install codex@openai-codex"
fi
