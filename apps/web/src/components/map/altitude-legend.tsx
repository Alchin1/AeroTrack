import { ALTITUDE_COLOR_STOPS } from "@/lib/aircraft";

export function AltitudeLegend() {
  const gradient = `linear-gradient(to right, ${ALTITUDE_COLOR_STOPS.map(([, color], i) => `${color} ${(i / (ALTITUDE_COLOR_STOPS.length - 1)) * 100}%`).join(", ")})`;
  return (
    <div
      className="rounded-md border border-border bg-surface/95 px-3 py-2 shadow-panel backdrop-blur"
      aria-label="Altitude colour legend"
    >
      <div className="mb-1 flex justify-between text-[10px] text-subtle">
        <span>Altitude</span>
        <span className="flex items-center gap-1">
          <span className="inline-block size-2 rounded-full bg-[#8a97ad]" /> ground
          <span className="ml-2 inline-block size-2 rounded-full bg-[#ff4d57]" /> emergency
        </span>
      </div>
      <div className="h-1.5 w-56 rounded-full" style={{ background: gradient }} />
      <div className="tabular mt-1 flex w-56 justify-between text-[10px] text-subtle">
        <span>0</span>
        <span>10k</span>
        <span>20k</span>
        <span>30k</span>
        <span>40k+ ft</span>
      </div>
    </div>
  );
}
