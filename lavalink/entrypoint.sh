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
  xml=$(curl -fsSL --max-time 5 "$url" 2>/dev/null || true)
  ver=$(printf '%s\n' "$xml" | sed -n 's/.*<latest>\([^<]*\)<\/latest>.*/\1/p' | head -n 1)
  if [ -z "$ver" ]; then
    ver=$(printf '%s\n' "$xml" | sed -n 's/.*<release>\([^<]*\)<\/release>.*/\1/p' | head -n 1)
  fi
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

if [ -z "$SPONSORBLOCK_PLUGIN_VERSION" ]; then
  SPONSORBLOCK_PLUGIN_VERSION=$(fetch_latest_maven_version \
    "https://maven.lavalink.dev/releases/com/github/topi314/sponsorblock/sponsorblock-plugin/maven-metadata.xml" \
    "${BAKED_SPONSORBLOCK_PLUGIN_VERSION:-3.0.1}")
  export SPONSORBLOCK_PLUGIN_VERSION
fi

if [ -z "$LAVADSPX_PLUGIN_VERSION" ]; then
  LAVADSPX_PLUGIN_VERSION=$(fetch_latest_maven_version \
    "https://jitpack.io/com/github/devoxin/lavadspx-plugin/maven-metadata.xml" \
    "${BAKED_LAVADSPX_PLUGIN_VERSION:-0.0.5}")
  export LAVADSPX_PLUGIN_VERSION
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
sync_plugin_jar "sponsorblock-plugin" "$SPONSORBLOCK_PLUGIN_VERSION"
sync_plugin_jar "lavadspx-plugin" "$LAVADSPX_PLUGIN_VERSION"

echo "[Cadence-Lavalink] Plugin versions: youtube-plugin=${YT_PLUGIN_VERSION} (beta/snapshot), lavasrc-plugin=${LAVASRC_PLUGIN_VERSION} (snapshot), lavalyrics-plugin=${LAVALYRICS_PLUGIN_VERSION}, sponsorblock-plugin=${SPONSORBLOCK_PLUGIN_VERSION}, lavadspx-plugin=${LAVADSPX_PLUGIN_VERSION}"

# LavaSrc builds its Deezer source at startup and throws when the master key is blank, which crash-loops Lavalink even if Deezer is unused.
# Keep a placeholder so Deezer stays configurable via DEEZER_ENABLED and a real DEEZER_MASTER_KEY still takes precedence.
if [ -z "$DEEZER_MASTER_KEY" ]; then
  DEEZER_MASTER_KEY="00000000000000000000000000000000"
  export DEEZER_MASTER_KEY
fi

exec java -jar Lavalink.jar "$@"
