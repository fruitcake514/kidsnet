#!/bin/sh
set -eu

PUID="${PUID:-1000}"
PGID="${PGID:-1000}"

# Validate numeric IDs so a typo fails fast and clearly.
case "$PUID" in
  ''|*[!0-9]*)
    echo "[kidsnet] Invalid PUID '$PUID' (expected a numeric user ID)" >&2
    exit 1
    ;;
esac
case "$PGID" in
  ''|*[!0-9]*)
    echo "[kidsnet] Invalid PGID '$PGID' (expected a numeric group ID)" >&2
    exit 1
    ;;
esac

if [ "$(id -u)" = "0" ] && [ "$PUID" != "0" ]; then
  # Reuse an existing group/user for the requested IDs when possible (the
  # official Node image already has uid/gid 1000 named "node").
  GROUP_NAME="$(awk -F: -v gid="$PGID" '$3 == gid { print $1; exit }' /etc/group)"
  if [ -z "$GROUP_NAME" ]; then
    addgroup -S -g "$PGID" kidsnet
    GROUP_NAME="$(awk -F: -v gid="$PGID" '$3 == gid { print $1; exit }' /etc/group)"
  fi

  if ! awk -F: -v uid="$PUID" '$3 == uid { found = 1 } END { exit !found }' /etc/passwd; then
    adduser -S -D -H -u "$PUID" -G "$GROUP_NAME" kidsnet
  fi

  # The DOS cache is the only folder the app needs to write to. Make sure it
  # exists and is owned by the requested user so generated bundles match
  # PUID:PGID on the host. Read-only data mounts are left untouched.
  if [ -n "${DOS_CACHE_DIR:-}" ]; then
    mkdir -p "$DOS_CACHE_DIR" 2>/dev/null || true
    chown -R "$PUID:$PGID" "$DOS_CACHE_DIR" 2>/dev/null || \
      echo "[kidsnet] Warning: could not change ownership of $DOS_CACHE_DIR" >&2
  fi

  echo "[kidsnet] Running as UID:GID ${PUID}:${PGID}"
  exec su-exec "$PUID:$PGID" "$@"
fi

exec "$@"
