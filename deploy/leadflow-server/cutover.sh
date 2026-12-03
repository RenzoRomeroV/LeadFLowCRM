#!/usr/bin/env bash
# Switch leadflow.solmitservices.net from LeadFlow viejo to CRM-Nuevo.
# Run as root on 192.168.0.31 from /opt/leadflow (CRM-Nuevo) AFTER `docker compose up -d app`
# is healthy and the data migration ran. Undo with ./rollback.sh.
#
# LeadFlow viejo containers are STOPPED, never removed; its database (192.168.0.11) and
# MinIO volume are untouched. Kept running: backend (the landing's public API),
# landing, landing_followup_sweeper, minio, redis.
set -euo pipefail
cd "$(dirname "$0")"

STOP=(
  leadflow-frontend-1
  leadflow-comercial_worker-1
  leadflow-comercial_autoreply_worker-1
  leadflow-comercial_pipeline_worker-1
  leadflow-comercial_automation_timeout_sweeper-1
  leadflow-comercial_appointment_reminder_sweeper-1
  leadflow-comercial_flow_sweeper-1
  leadflow-comercial_reminder_sweeper-1
  leadflow-comercial_social_post_schedule_sweeper-1
  leadflow-comercial_ad_spend_sweeper-1
)

echo "== checking CRM-Nuevo app health"
for i in $(seq 1 30); do
  s=$(docker inspect -f '{{.State.Health.Status}}' crm-app 2>/dev/null || echo missing)
  [ "$s" = healthy ] && break
  sleep 2
done
[ "$s" = healthy ] || { echo "crm-app is not healthy ($s) — aborting, nothing changed"; exit 1; }

echo "== stopping LeadFlow viejo (frontend + workers); containers are kept for rollback"
printf '%s\n' "${STOP[@]}" > .stopped-leadflow-containers
docker stop "${STOP[@]}" >/dev/null

echo "== starting gateway (port 10100) and cron"
if ! docker compose --profile live up -d gateway cron; then
  echo "gateway failed to start — rolling back"
  ./rollback.sh
  exit 1
fi

sleep 3
code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:10100/login || true)
echo "== gateway /login -> HTTP $code"
if [ "$code" != 200 ]; then
  echo "unexpected status — rolling back"
  ./rollback.sh
  exit 1
fi
echo "CUTOVER DONE. Undo any time with: sudo /opt/leadflow/rollback.sh"
