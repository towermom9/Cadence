import type { RadioStationDTO } from "./types";

export const RADIO_STATIONS: RadioStationDTO[] = [
  {
    id: "groove-salad",
    name: "Groove Salad",
    genre: "Ambient / Downtempo",
    description: "A nicely chilled plate of ambient and downtempo beats and grooves.",
    streamUrl: "https://ice1.somafm.com/groovesalad-128-mp3",
    homepage: "https://somafm.com/groovesalad/",
  },
  {
    id: "drone-zone",
    name: "Drone Zone",
    genre: "Atmospheric / Ambient",
    description: "Served best chilled, safe with most medications. Atmospheric textures with minimal beats.",
    streamUrl: "https://ice1.somafm.com/dronezone-128-mp3",
    homepage: "https://somafm.com/dronezone/",
  },
  {
    id: "defcon",
    name: "DEF CON Radio",
    genre: "Electronic / Hacker",
    description: "Music for hacking. The DEF CON year-round channel featuring electronic and ambient sets.",
    streamUrl: "https://ice1.somafm.com/defcon-128-mp3",
    homepage: "https://somafm.com/defcon/",
  },
  {
    id: "lush",
    name: "Lush",
    genre: "Electronic / Vocal",
    description: "Sensuous and mellow female vocals, many with an electronic influence.",
    streamUrl: "https://ice1.somafm.com/lush-128-mp3",
    homepage: "https://somafm.com/lush/",
  },
  {
    id: "space-station",
    name: "Space Station Soma",
    genre: "Space / Midtempo",
    description: "Tune in, turn on, space out. Spaced-out ambient and midtempo electronica.",
    streamUrl: "https://ice1.somafm.com/spacestation-128-mp3",
    homepage: "https://somafm.com/spacestation/",
  },
  {
    id: "indie-pop-rocks",
    name: "Indie Pop Rocks!",
    genre: "Indie / Alternative",
    description: "New and classic favorite indie pop tracks curated by SomaFM.",
    streamUrl: "https://ice1.somafm.com/indiepop-128-mp3",
    homepage: "https://somafm.com/indiepop/",
  },
  {
    id: "secret-agent",
    name: "Secret Agent",
    genre: "Lounge / Downtempo",
    description: "The soundtrack for your stylish, mysterious, dangerous life. Spy jazz and lounge.",
    streamUrl: "https://ice1.somafm.com/secretagent-128-mp3",
    homepage: "https://somafm.com/secretagent/",
  },
  {
    id: "deep-space-one",
    name: "Deep Space One",
    genre: "Deep Ambient",
    description: "Deep ambient electronic, experimental, and space music for focus and exploration.",
    streamUrl: "https://ice1.somafm.com/deepspaceone-128-mp3",
    homepage: "https://somafm.com/deepspaceone/",
  },
  {
    id: "beat-blender",
    name: "Beat Blender",
    genre: "House / Downtempo",
    description: "A late-night blend of deep-house and downtempo chill.",
    streamUrl: "https://ice1.somafm.com/beatblender-128-mp3",
    homepage: "https://somafm.com/beatblender/",
  },
  {
    id: "sonic-universe",
    name: "Sonic Universe",
    genre: "Nu-Jazz / Fusion",
    description: "Transcending the world of jazz with eclectic, avant-garde takes on tradition.",
    streamUrl: "https://ice1.somafm.com/sonicuniverse-128-mp3",
    homepage: "https://somafm.com/sonicuniverse/",
  },
];

function normalizeKey(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
}

export function findRadioStation(idOrQuery: string): RadioStationDTO | null {
  const raw = idOrQuery.trim().toLowerCase();
  if (!raw) return null;

  const exactId = RADIO_STATIONS.find((s) => s.id.toLowerCase() === raw);
  if (exactId) return exactId;

  const exactName = RADIO_STATIONS.find((s) => s.name.toLowerCase() === raw);
  if (exactName) return exactName;

  const norm = normalizeKey(raw);
  if (norm) {
    const slugMatch = RADIO_STATIONS.find(
      (s) => normalizeKey(s.id) === norm || normalizeKey(s.name) === norm
    );
    if (slugMatch) return slugMatch;
  }

  return (
    RADIO_STATIONS.find(
      (s) =>
        s.id.toLowerCase().includes(raw) ||
        s.name.toLowerCase().includes(raw) ||
        s.genre.toLowerCase().includes(raw) ||
        (norm.length > 0 &&
          (normalizeKey(s.id).includes(norm) || normalizeKey(s.name).includes(norm)))
    ) ?? null
  );
}
