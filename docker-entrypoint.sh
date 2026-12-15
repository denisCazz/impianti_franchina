#!/bin/sh
set -e
mkdir -p "${UPLOAD_ROOT:-/data/uploads}"
chown -R nextjs:nodejs "${UPLOAD_ROOT:-/data/uploads}"
exec su-exec nextjs:nodejs node server.js
