"use client";

import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { buttonClasses } from "@/components/ui/primitives";

export const SHORTCUTS: [string, string][] = [
  ["/", "Focus search"],
  ["F", "Toggle filters"],
  ["L", "Toggle layers"],
  ["G", "Switch between 2D map and 3D globe"],
  ["H", "Toggle traffic heatmap"],
  ["P", "Toggle playback"],
  ["+ / −", "Zoom in / out"],
  ["Esc", "Close panel or deselect aircraft"],
  ["?", "Show keyboard shortcuts"],
];

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-labelledby="shortcuts-title"
      className="m-auto w-[min(92vw,420px)] rounded-lg border border-border bg-surface p-0 text-fg shadow-panel backdrop:bg-black/50"
    >
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <h2 id="shortcuts-title" className="text-sm font-semibold">
          Keyboard shortcuts
        </h2>
        <button type="button" onClick={onClose} className={buttonClasses("ghost", "icon")} aria-label="Close">
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <dl className="divide-y divide-border px-4 py-2">
        {SHORTCUTS.map(([key, action]) => (
          <div key={key} className="flex items-center justify-between py-2 text-[13px]">
            <dt className="text-muted">{action}</dt>
            <dd>
              <kbd className="rounded border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-[11px]">
                {key}
              </kbd>
            </dd>
          </div>
        ))}
      </dl>
    </dialog>
  );
}
