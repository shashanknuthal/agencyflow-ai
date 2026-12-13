#!/bin/zsh
# Makes AgencyFlow start automatically when you log in, restart if it crashes,
# and keep the Mac from idle-sleeping while it runs. Undo with uninstall-autostart.command
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
NODE="$HOME/.local/node/bin/node"
PLIST="$HOME/Library/LaunchAgents/com.agencyflow.app.plist"
mkdir -p "$HOME/Library/LaunchAgents" "$DIR/data"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.agencyflow.app</string>
  <key>ProgramArguments</key><array>
    <string>/usr/bin/caffeinate</string><string>-is</string>
    <string>$NODE</string><string>$DIR/server.js</string>
  </array>
  <key>WorkingDirectory</key><string>$DIR</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$DIR/data/server.log</string>
  <key>StandardErrorPath</key><string>$DIR/data/server.log</string>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)/com.agencyflow.app" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "✅ AgencyFlow now runs in the background and starts at login → http://localhost:4000"
