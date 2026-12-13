#!/bin/zsh
launchctl bootout "gui/$(id -u)/com.agencyflow.app" 2>/dev/null || true
rm -f "$HOME/Library/LaunchAgents/com.agencyflow.app.plist"
echo "AgencyFlow auto-start removed (and the background app stopped)."
