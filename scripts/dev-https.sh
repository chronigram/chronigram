#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
"$SCRIPT_DIR/generate-dev-tls.sh"

OUT_DIR="${CHRONIGRAM_TLS_DIR:-data}"
CERT="$OUT_DIR/dev-tls.crt"
KEY="$OUT_DIR/dev-tls.key"

PORT="${PORT:-3000}"

# Find first LAN IP
RAW_IPS=$(hostname -I 2>/dev/null || true)
FIRST_LAN_IP=""
for ip in $RAW_IPS; do
  if [[ "$ip" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] && [[ "$ip" != 127.* ]]; then
    FIRST_LAN_IP="$ip"
    break
  fi
done

echo "Starting HTTPS dev server at:"
echo "  https://localhost:$PORT"
if [ -n "$FIRST_LAN_IP" ]; then
  echo "  https://$FIRST_LAN_IP:$PORT"
fi

exec env CHRONIGRAM_TLS_CERT="$CERT" CHRONIGRAM_TLS_KEY="$KEY" bun --hot src/cli/cli.ts "$@"

