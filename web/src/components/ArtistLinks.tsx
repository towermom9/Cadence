import { Fragment, memo } from "react";
import { splitArtists } from "@shared/artists";
import type { TrackDTO } from "@shared/types";

interface Props {
  author: string;
  track?: TrackDTO | null;
  onOpenArtist: (artistName: string, seedTrack?: TrackDTO | null) => void;
  className?: string;
}

export const ArtistLinks = memo(function ArtistLinks({
  author,
  track,
  onOpenArtist,
  className = "",
}: Props) {
  const artists = splitArtists(author);
  if (artists.length === 0) {
    return <span>{author || "Unknown Artist"}</span>;
  }

  return (
    <>
      {artists.map((name, idx) => (
        <Fragment key={`${name}-${idx}`}>
          {idx > 0 && <span className="text-zinc-500">, </span>}
          <button
            type="button"
            data-inline-btn="true"
            onClick={(e) => {
              e.stopPropagation();
              onOpenArtist(name, track ?? null);
            }}
            className={`hover:text-white hover:underline ${className}`}
          >
            {name}
          </button>
        </Fragment>
      ))}
    </>
  );
});
