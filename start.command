#!/bin/zsh
# Opens AgencyFlow. If auto-start is installed it's already running; otherwise this runs it in this window.
cd "$(dirname "$0")"
if curl -s -o /dev/null http://localhost:4000/api/auth/me; then open http://localhost:4000; exit 0; fi
export PATH="$HOME/.local/node/bin:$PATH"
(sleep 2; open http://localhost:4000) &
node server.js
