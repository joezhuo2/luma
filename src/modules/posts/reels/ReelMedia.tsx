import { useState } from "react";
import { Clapperboard, FolderOpen, ImageIcon, Loader2, Play } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { useMedia, type Opening } from "./files";

export function ReelMedia({ dir, opening, seconds, title, version, onShow }: { dir: string; opening: Opening; seconds: number | null; title: string; version: number; onShow: (path: string) => void }) {
  const [playing, setPlaying] = useState(false);
  const cover = useMedia(dir, opening.cover, version);
  const video = useMedia(dir, playing ? opening.video : null, version);
  return (
    <div className="w-40 shrink-0 space-y-2">
      <div className="relative aspect-[9/16] w-full overflow-hidden rounded-lg border border-border/50 bg-background/40">
        {cover.url ? (
          <img src={cover.url} alt={`Cover of ${title}`} decoding="async" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center">
            <Clapperboard className="h-8 w-8 text-muted-foreground" aria-hidden />
          </div>
        )}
        {video.url ? (
          <video src={video.url} controls autoPlay loop playsInline aria-label={title} className="absolute inset-0 h-full w-full bg-black object-contain" />
        ) : (
          <button
            type="button"
            aria-label={`Play ${title}`}
            aria-busy={playing && !video.error}
            onClick={() => setPlaying(true)}
            className="group absolute inset-0 flex items-center justify-center rounded-lg transition-colors hover:bg-black/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white transition-transform motion-safe:group-hover:scale-105 motion-safe:group-active:scale-95">
              {playing && !video.error ? <Loader2 className="h-5 w-5 motion-safe:animate-spin" aria-hidden /> : <Play className="h-5 w-5 translate-x-px" aria-hidden />}
            </span>
            {seconds !== null && <span className="absolute bottom-2 right-2 rounded bg-black/60 px-1.5 py-0.5 text-xs tabular-nums text-white">{Math.round(seconds)} s</span>}
          </button>
        )}
      </div>
      {(video.error || cover.error) && (
        <p role="alert" className="text-xs text-destructive">
          {video.error ?? cover.error}
        </p>
      )}
      <div className="flex justify-center gap-1.5">
        <IconButton icon={FolderOpen} label="Show the video in Luna Files" hint={opening.video} variant="ghost" onClick={() => onShow(opening.video)} />
        {opening.cover && <IconButton icon={ImageIcon} label="Show the cover in Luna Files" hint={opening.cover} variant="ghost" onClick={() => onShow(opening.cover!)} />}
      </div>
    </div>
  );
}
