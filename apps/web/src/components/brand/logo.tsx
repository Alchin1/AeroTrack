import { clsx } from "clsx";

/** Top-down aircraft silhouette, nose up, centred on (0, 0), ~13 units long. */
export const AIRCRAFT_PATH =
  "M0 -6.6c.55 0 .95.7.95 1.6v3.35l5.6 3.05c.2.1.3.3.3.5v.95l-5.9-1.75v3.1l1.55 1.15c.1.08.15.2.15.32v.83L0 6.4l-2.65.8v-.83c0-.12.05-.24.15-.32l1.55-1.15v-3.1l-5.9 1.75v-.95c0-.2.1-.4.3-.5l5.6-3.05V-5c0-.9.4-1.6.95-1.6Z";

export function LogoMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={className}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      {/* Orbit: a globe outline broken where the aircraft crosses it. */}
      <path
        d="M24.9 8.2A12 12 0 1 0 27.6 18.6"
        fill="none"
        stroke="var(--accent)"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M9.2 22.4c3.6-1.2 8.7-4.9 12.4-9.4"
        fill="none"
        stroke="var(--cyan)"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeDasharray="0.1 3.2"
        opacity="0.9"
      />
      <path d={AIRCRAFT_PATH} transform="translate(24.3 9.4) rotate(45) scale(1.05)" fill="var(--text)" />
    </svg>
  );
}

export function Logo({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span className={clsx("inline-flex items-center gap-2", className)}>
      <LogoMark className="size-7 shrink-0" />
      {!compact && (
        <span className="text-[1.05rem] font-semibold tracking-[-0.02em] text-fg">
          Aero<span className="font-normal text-muted">Track</span>
        </span>
      )}
    </span>
  );
}
