#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
if [[ -f .server.pid ]]; then
  pid=$(cat .server.pid)
  if [[ "$pid" =~ ^[0-9]+$ && "$(ps -p "$pid" -o args=)" == *"$PWD/live.py --host 0.0.0.0 --port 8137"* ]]; then exit 0; fi
fi
runtime=${PYTHON:-.venv/bin/python}
"$runtime" "$PWD/live.py" --host 0.0.0.0 --port 8137 "$@" &
pid=$!
echo "$pid" > .server.pid
trap 'kill "$pid" 2>/dev/null || true' TERM INT
wait "$pid"
