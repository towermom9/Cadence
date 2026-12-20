#!/bin/sh
set -e

mkdir -p /opt/Lavalink/plugins /opt/Lavalink/logs

if [ -f /opt/Lavalink/plugin-defaults.env ]; then
  # shellcheck disable=SC1091
  . /opt/Lavalink/plugin-defaults.env
fi

fetch_latest_maven_version() {
  url="$1"
  fallback="$2"
  ver=$(curl -fsSL --max-time 5 "$url" 2>/dev/null | sed -n 's/.*<latest>\([^<]*\)<\/latest>.*/\1/p' | head -n 1)
  if [ -n "$ver" ]; then
    echo "$ver"
  else
    echo "$fallback"
  fi
}

if [ -z "$YT_PLUGIN_VERSION" ]; then
  YT_PLUGIN_VERSION=$(fetch_latest_maven_version \
    "https://maven.lavalink.dev/snapshots/dev/lavalink/youtube/youtube-plugin/maven-metadata.xml" \
    "${BAKED_YT_PLUGIN_VERSION:-aec0f81f607d3a1a74065255d8b2e5557854cbe0}")
  export YT_PLUGIN_VERSION
fi

if [ -z "$LAVASRC_PLUGIN_VERSION" ]; then
  LAVASRC_PLUGIN_VERSION=$(fetch_latest_maven_version \
    "https://maven.lavalink.dev/snapshots/com/github/topi314/lavasrc/lavasrc-plugin/maven-metadata.xml" \
    "${BAKED_LAVASRC_PLUGIN_VERSION:-d169a9f}")
  export LAVASRC_PLUGIN_VERSION
fi

if [ -z "$LAVALYRICS_PLUGIN_VERSION" ]; then
  LAVALYRICS_PLUGIN_VERSION=$(fetch_latest_maven_version \
    "https://maven.lavalink.dev/releases/com/github/topi314/lavalyrics/lavalyrics-plugin/maven-metadata.xml" \
    "${BAKED_LAVALYRICS_PLUGIN_VERSION:-1.1.0}")
  export LAVALYRICS_PLUGIN_VERSION
fi

# Clean up older/mismatched plugin JARs and seed a baked JAR only when its version matches
sync_plugin_jar() {
  prefix="$1"
  version="$2"
  target_name="${prefix}-${version}.jar"
  target_path="/opt/Lavalink/plugins/${target_name}"
  bundled_path="/opt/Lavalink/bundled-plugins/${target_name}"

  for existing in /opt/Lavalink/plugins/"${prefix}"-*.jar; do
    if [ -f "$existing" ] && [ "$(basename "$existing")" != "$target_name" ]; then
      rm -f "$existing" 2>/dev/null || true
    fi
  done

  if [ ! -f "$target_path" ] && [ -f "$bundled_path" ]; then
    cp -f "$bundled_path" "$target_path" 2>/dev/null || true
  fi
}

sync_plugin_jar "youtube-plugin" "$YT_PLUGIN_VERSION"
sync_plugin_jar "lavasrc-plugin" "$LAVASRC_PLUGIN_VERSION"
sync_plugin_jar "lavalyrics-plugin" "$LAVALYRICS_PLUGIN_VERSION"

echo "[Cadence-Lavalink] Plugin versions: youtube-plugin=${YT_PLUGIN_VERSION} (beta/snapshot), lavasrc-plugin=${LAVASRC_PLUGIN_VERSION} (snapshot), lavalyrics-plugin=${LAVALYRICS_PLUGIN_VERSION}"

exec java -jar Lavalink.jar "$@"
