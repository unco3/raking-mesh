#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
if [[ -f .server.pid ]]; then
  pid=$(cat .server.pid)
  if [[ "$pid" =~ ^[0-9]+$ ]] && [[ "$(ps -p "$pid" -o args=)" == *"$PWD/live.py --host 0.0.0.0 --port 8137"* ]]; then kill "$pid"; fi
fi
