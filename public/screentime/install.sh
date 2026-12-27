#!/bin/bash
# Installs the screen time sync on this Mac.
# Usage (the app gives you this line with your values filled in):
#   curl -fsSL <app>/screentime/install.sh | bash -s -- <sync key> <supabase url> <anon key> <app url>
set -e

KEY="$1"; SUPA="$2"; ANON="$3"; APP="${4%/}"
if [ -z "$KEY" ] || [ -z "$SUPA" ] || [ -z "$ANON" ] || [ -z "$APP" ]; then
  echo "Missing values. Copy the full command from the Screen time page in the app." >&2
  exit 1
fi

DIR="$HOME/.screentime"
LABEL="com.workouttracker.screentime"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"

mkdir -p "$DIR" "$HOME/Library/LaunchAgents"
curl -fsSL "$APP/screentime/sync.sh" -o "$DIR/sync.sh"
chmod 700 "$DIR/sync.sh"

umask 077
cat > "$DIR/config" <<CFG
SYNC_KEY="$KEY"
SUPABASE_URL="$SUPA"
SUPABASE_ANON_KEY="$ANON"
CFG
rm -f "$DIR/backfilled"

cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array><string>/bin/bash</string><string>$DIR/sync.sh</string></array>
  <key>StartInterval</key><integer>300</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardErrorPath</key><string>$DIR/launchd.err</string>
</dict>
</plist>
PL

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST" 2>/dev/null || launchctl load -w "$PLIST"

if ! curl -s -m 5 http://localhost:5600/api/0/info > /dev/null; then
  echo ""
  echo "Installed, but ActivityWatch isn't running. Open the ActivityWatch app;"
  echo "the sync picks it up automatically within 5 minutes."
  exit 0
fi

echo "Installed. Running the first sync (backfills the last 7 days)..."
/bin/bash "$DIR/sync.sh" || true
tail -n 3 "$DIR/sync.log" 2>/dev/null || true
echo ""
echo "Done. It now syncs every 5 minutes. Check the Screen time page in the app."
echo "To remove it later: launchctl bootout gui/\$(id -u)/$LABEL; rm -rf $DIR $PLIST"
