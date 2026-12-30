#!/bin/sh
cd "$(dirname "$0")"
( sleep 1; (open http://localhost:5173 || xdg-open http://localhost:5173) >/dev/null 2>&1 ) &
node serve.mjs
