#!/bin/bash
# Screen time sync: reads ActivityWatch on this Mac and sends hourly summaries
# to your tracker. Runs every 5 minutes via launchd. Only summaries leave this
# computer (time per app, per website and top window titles per hour).
# Works with macOS's built-in bash 3.2 and curl. No other dependencies.

DIR="$HOME/.screentime"
# shellcheck source=/dev/null
. "$DIR/config" || exit 1
AW="${AW_URL:-http://localhost:5600}"
LOG="$DIR/sync.log"

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*" >> "$LOG"; }

# Keep the log small.
if [ -f "$LOG" ] && [ "$(wc -l < "$LOG")" -gt 2000 ]; then
  tail -n 500 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
fi

# ISO time for an epoch second (BSD date on macOS, GNU date elsewhere).
iso() { date -u -r "$1" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "@$1" +%Y-%m-%dT%H:%M:%SZ; }

if ! curl -s -m 5 "$AW/api/0/info" > /dev/null; then
  log "ActivityWatch is not running at $AW, skipped"
  exit 0
fi

BROWSERS='[\"Safari\", \"Safari Technology Preview\", \"Google Chrome\", \"Google Chrome Beta\", \"Google Chrome Canary\", \"Brave Browser\", \"Arc\", \"Microsoft Edge\", \"Firefox\", \"Opera\", \"Vivaldi\", \"Chromium\", \"Orion\", \"Zen Browser\", \"Dia\"]'
BASE='"afk = flood(query_bucket(find_bucket(\"aw-watcher-afk_\")));", "win = flood(query_bucket(find_bucket(\"aw-watcher-window_\")));", "active = filter_keyvals(afk, \"status\", [\"not-afk\"]);", "win = filter_period_intersect(win, active);"'
Q_ACTIVE='"RETURN = merge_events_by_keys(active, [\"status\"]);"'
Q_APPS='"RETURN = sort_by_duration(merge_events_by_keys(win, [\"app\"]));"'
Q_DOMAINS="\"browser = filter_keyvals(win, \\\"app\\\", $BROWSERS);\", \"RETURN = sort_by_duration(merge_events_by_keys(split_url_events(browser), [\\\"\$domain\\\"]));\""
Q_TITLES='"RETURN = limit_events(sort_by_duration(merge_events_by_keys(win, [\"app\", \"title\"])), 25);"'

aw_query() { # $1 = periods JSON array, $2 = query lines
  curl -s -m 120 -X POST "$AW/api/0/query/" -H 'Content-Type: application/json' \
    -d "{\"timeperiods\": $1, \"query\": [$BASE, $2]}"
}

# Send hours [from, to) in one batch.
sync_range() {
  local from=$1 to=$2 periods="" t
  t=$from
  while [ "$t" -lt "$to" ]; do
    [ -n "$periods" ] && periods="$periods,"
    periods="$periods\"$(iso "$t")/$(iso $((t + 3600)))\""
    t=$((t + 3600))
  done
  periods="[$periods]"

  local active apps domains titles
  active=$(aw_query "$periods" "$Q_ACTIVE")
  apps=$(aw_query "$periods" "$Q_APPS")
  domains=$(aw_query "$periods" "$Q_DOMAINS")
  titles=$(aw_query "$periods" "$Q_TITLES")
  for r in "$active" "$apps" "$domains" "$titles"; do
    case "$r" in
      \[*) ;;
      *) log "ActivityWatch query failed: $(echo "$r" | head -c 300)"; return 1 ;;
    esac
  done

  local body="{\"p_key\": \"$SYNC_KEY\", \"p_periods\": $periods, \"p_active\": $active, \"p_apps\": $apps, \"p_domains\": $domains, \"p_titles\": $titles}"
  local res code
  res=$(printf '%s' "$body" | curl -s -m 60 -w '\n%{http_code}' -X POST "$SUPABASE_URL/rest/v1/rpc/ingest_screen_time" \
    -H "apikey: $SUPABASE_ANON_KEY" -H "Authorization: Bearer $SUPABASE_ANON_KEY" \
    -H 'Content-Type: application/json' --data-binary @-)
  code=$(echo "$res" | tail -n 1)
  if [ "$code" != "200" ]; then
    log "Upload failed ($code): $(echo "$res" | head -n 1 | head -c 300)"
    return 1
  fi
  log "Synced $(iso "$from") to $(iso "$to"): $(echo "$res" | head -n 1) hours with activity"
}

NOW=$(date +%s)
HOUR=$((NOW - NOW % 3600))

# First run: backfill the last 7 days, a day at a time.
if [ ! -f "$DIR/backfilled" ]; then
  ok=1
  for d in 7 6 5 4 3 2 1; do
    s=$((HOUR - d * 86400))
    sync_range "$s" $((s + 86400)) || ok=0
  done
  [ $ok = 1 ] && touch "$DIR/backfilled"
fi

# Every run: the previous hour (to finish it) and the current one.
sync_range $((HOUR - 3600)) $((HOUR + 3600))
