#!/usr/bin/env bash
#
# Verifica contra el ingress REAL de Northflank que TRUST_PROXY está bien declarado.
# No toca la base de datos: usa /api/auth/twitch/login, que solo emite un redirect a
# Twitch y tiene el límite más bajo (20 solicitudes por minuto e IP).
#
# Uso:
#   infra/northflank/verify-proxy.sh https://api.runvista.sebamoccagatta.com
#
# Qué demuestra:
#   1. Falsificar X-Forwarded-For / X-Real-IP / Forwarded NO esquiva el límite: con IPs
#      inventadas distintas en cada solicitud, igual aparece un 429. Si nunca aparece,
#      TRUST_PROXY está declarado DE MÁS (un cliente puede elegir su IP): bajar el valor.
#   2. Paso manual: inmediatamente después, desde OTRA red (datos del celular), abrir
#      <API>/api/auth/twitch/login. Debe redirigir a Twitch (302), no responder 429.
#      Si responde 429, todos los clientes comparten la IP de un proxy interno: TRUST_PROXY
#      está declarado DE MENOS (hay más de un salto). Subirlo en 1 y repetir ambos pasos.
#
# Efecto secundario: tu IP queda sin poder iniciar sesión durante hasta 1 minuto.

set -euo pipefail

API_URL="${1:?Uso: $0 https://api.example.com}"
API_URL="${API_URL%/}"
ATTEMPTS=25

echo "Enviando ${ATTEMPTS} solicitudes con direcciones falsificadas distintas..."

got_429=0

for attempt in $(seq 1 "${ATTEMPTS}"); do
  fake="198.51.100.$((attempt % 250 + 1))"

  status="$(curl -s -o /dev/null -w '%{http_code}' \
    -H "X-Forwarded-For: ${fake}" \
    -H "X-Real-IP: ${fake}" \
    -H "Forwarded: for=${fake}" \
    "${API_URL}/api/auth/twitch/login")"

  printf '  #%02d X-Forwarded-For=%-15s -> %s\n' "${attempt}" "${fake}" "${status}"

  if [ "${status}" = "429" ]; then
    got_429=1
    break
  fi
done

if [ "${got_429}" = "1" ]; then
  echo "OK: la falsificación no esquiva el límite (paso 1)."
  echo "Ahora hacé el paso 2 desde otra red antes de que pase un minuto."
  exit 0
fi

echo "FALLA: ninguna respuesta 429. TRUST_PROXY parece declarado de más." >&2
exit 1
