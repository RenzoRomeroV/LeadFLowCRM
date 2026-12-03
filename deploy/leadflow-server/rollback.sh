#!/usr/bin/env bash
# Put LeadFlow viejo back on leadflow.solmitservices.net (undo cutover.sh).
# Run as root on 192.168.0.31:  sudo /opt/leadflow/rollback.sh
#
# Stops CRM-Nuevo's gateway/cron (frees port 10100) and starts the LeadFlow viejo
# containers that cutover.sh stopped. Nothing is deleted; CRM-Nuevo's data stays in
# Supabase. WhatsApp numbers whose webhook was re-pointed by CRM-Nuevo keep their
# LeadFlow URL (/api/v1/comercial/webhooks/...) because the gateway only rewrote it —
# once the old frontend owns port 10100 again those URLs reach LeadFlow viejo as before.
set -uo pipefail
cd "$(dirname "$0")"

echo "== stopping CRM-Nuevo gateway, cron and app"
docker stop crm-gateway crm-cron crm-app crm-landing >/dev/null 2>&1 || true

LIST=.stopped-leadflow-containers
if [ -f "$LIST" ]; then
  mapfile -t START < "$LIST"
else
  START=(
    leadflow-frontend-1 leadflow-comercial_worker-1 leadflow-comercial_autoreply_worker-1
    leadflow-comercial_pipeline_worker-1 leadflow-comercial_automation_timeout_sweeper-1
    leadflow-comercial_appointment_reminder_sweeper-1 leadflow-comercial_flow_sweeper-1
    leadflow-comercial_reminder_sweeper-1 leadflow-comercial_social_post_schedule_sweeper-1
    leadflow-comercial_ad_spend_sweeper-1
  )
fi

echo "== starting LeadFlow viejo containers"
docker start "${START[@]}" >/dev/null
docker start leadflow-backend-1 leadflow-landing-1 leadflow-minio leadflow-redis >/dev/null 2>&1 || true

sleep 5
code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:10100/health || true)
echo "== LeadFlow viejo /health -> HTTP $code"
docker ps --format '{{.Names}}\t{{.Status}}' | grep -E '^leadflow-' | sort
echo "ROLLBACK DONE."
