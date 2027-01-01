#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
umask 077
mkdir -p data
if [ ! -s data/local.key ]; then
  /usr/bin/openssl rand -hex 32 >data/local.key
fi
export NEXT_DIST_DIR=.next-tap-ting
exec .venv/bin/python scripts/local_service.py
