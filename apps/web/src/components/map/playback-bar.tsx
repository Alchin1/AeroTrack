"use client";

import { Loader2, Pause, Play, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/primitives";
import { formatUtcTime } from "@/lib/units";

export function PlaybackBar({
  times,
  index,
  onIndexChange,
  onExit,
  loading,
  retentionMinutes,
  mode = "snapshots",
}: {
  times: number[];
  index: number;
  onIndexChange: (index: number) => void;
  onExit: () => void;
  loading: boolean;
  retentionMinutes: number;
  mode?: "snapshots" | "regional";
}) {
  const [playRequested, setPlaying] = useState(false);
  // Playback stops by itself on the last recorded snapshot.
  const playing = playRequested && index < times.length - 1;

  useEffect(() => {
    if (!playing) return;
    const id = setTimeout(() => onIndexChange(index + 1), 1200);
    return () => clearTimeout(id);
  }, [playing, index, onIndexChange]);

  if (times.length === 0) {
    return (
      <div className="pointer-events-auto flex items-center gap-3 rounded-lg border border-border bg-surface/95 px-4 py-3 text-[13px] shadow-panel">
        <span className="text-muted">
          {mode === "regional"
            ? `No positions were recorded in this area during the last ${retentionMinutes} minutes. On this server, playback covers areas viewed on the live map recently — zoom into a busy region, wait a few minutes, then try again.`
            : `No recorded snapshots are available yet. Playback covers the last ${retentionMinutes} minutes collected by this server.`}
        </span>
        <Button size="sm" variant="secondary" onClick={onExit}>
          Close
        </Button>
      </div>
    );
  }

  return (
    <div className="pointer-events-auto flex w-full max-w-2xl items-center gap-3 rounded-lg border border-cyan/40 bg-surface/95 px-4 py-3 shadow-panel backdrop-blur">
      <Button
        size="icon"
        variant="secondary"
        onClick={() => setPlaying(!playing)}
        aria-label={playing ? "Pause playback" : "Play recorded traffic"}
      >
        {playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
      </Button>
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center justify-between text-[12px]">
          <span className="font-medium text-cyan">
            Playback · {mode === "regional" ? "recorded regional traffic" : "recorded traffic"}
          </span>
          <span className="tabular flex items-center gap-1.5 text-fg">
            {loading && <Loader2 className="size-3 animate-spin text-subtle" aria-hidden />}
            {formatUtcTime(times[index])}
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={times.length - 1}
          value={index}
          onChange={(e) => {
            setPlaying(false);
            onIndexChange(Number(e.target.value));
          }}
          className="w-full accent-[var(--cyan)]"
          aria-label="Playback time"
          aria-valuetext={formatUtcTime(times[index])}
        />
        <div className="tabular flex justify-between text-[10px] text-subtle">
          <span>{formatUtcTime(times[0])}</span>
          <span>
            {times.length} {mode === "regional" ? "time steps" : "snapshots"}
          </span>
          <span>{formatUtcTime(times[times.length - 1])}</span>
        </div>
      </div>
      <Button
        size="icon"
        variant="ghost"
        onClick={onExit}
        aria-label="Exit playback and return to live traffic"
      >
        <X className="size-4" aria-hidden />
      </Button>
    </div>
  );
}
