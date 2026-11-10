#!/usr/bin/env bash
set -euo pipefail

FORCE=false
for arg in "$@"; do
  if [ "$arg" = "--force" ]; then
    FORCE=true
  fi
done

OUT_DIR="${CHRONIGRAM_TLS_DIR:-data}"
CERT="$OUT_DIR/dev-tls.crt"
KEY="$OUT_DIR/dev-tls.key"

if [ "$FORCE" = false ] && [ -f "$CERT" ] && [ -f "$KEY" ]; then
  if openssl x509 -checkend 2592000 -noout -in "$CERT" >/dev/null 2>&1; then
    echo "Certificate $CERT is still valid, use --force to regenerate"
    exit 0
  fi
fi

mkdir -p "$OUT_DIR"

# Collect IPs
RAW_IPS=$(hostname -I 2>/dev/null || true)
IPS=()
FIRST_LAN_IP=""
for ip in $RAW_IPS; do
  if [[ "$ip" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] && [[ "$ip" != 127.* ]]; then
    seen=false
    if [ ${#IPS[@]} -gt 0 ]; then
      for existing in "${IPS[@]}"; do
        if [ "$existing" = "$ip" ]; then
          seen=true
          break
        fi
      done
    fi
    if [ "$seen" = false ]; then
      IPS+=("$ip")
      if [ -z "$FIRST_LAN_IP" ]; then
        FIRST_LAN_IP="$ip"
      fi
    fi
  fi
done

# Collect Hostnames
RAW_HOSTS=$(hostname -A 2>/dev/null || true)
HOSTS=()
for h in $RAW_HOSTS; do
  h=$(echo "$h" | xargs)
  if [ -n "$h" ] && [ "$h" != "localhost" ]; then
    seen=false
    if [ ${#HOSTS[@]} -gt 0 ]; then
      for existing in "${HOSTS[@]}"; do
        if [ "$existing" = "$h" ]; then
          seen=true
          break
        fi
      done
    fi
    if [ "$seen" = false ]; then
      HOSTS+=("$h")
    fi
  fi
done

# Build SAN list
SAN_ENTRIES=("DNS:localhost")
if [ ${#HOSTS[@]} -gt 0 ]; then
  for h in "${HOSTS[@]}"; do
    SAN_ENTRIES+=("DNS:$h")
  done
fi

SAN_ENTRIES+=("IP:127.0.0.1")
if [ ${#IPS[@]} -gt 0 ]; then
  for ip in "${IPS[@]}"; do
    SAN_ENTRIES+=("IP:$ip")
  done
fi

SAN_STR=$(IFS=,; echo "${SAN_ENTRIES[*]}")

openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
  -subj "/CN=chronigram-dev" \
  -keyout "$KEY" \
  -out "$CERT" \
  -addext "subjectAltName=$SAN_STR" \
  -addext "extendedKeyUsage=serverAuth" >/dev/null 2>&1

echo "Generated dev TLS certificate at $CERT and key at $KEY"
echo "SANs: $SAN_STR"
PORT="${PORT:-3000}"
HINT_HOST="${FIRST_LAN_IP:-localhost}"
echo "LAN URL hint: https://$HINT_HOST:$PORT"

