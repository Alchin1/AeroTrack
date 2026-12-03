"use client";

import { useEffect, useState } from "react";

/** Current unix time in seconds, updated every `intervalMs` (0 before mount). */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const update = () => setNow(Date.now() / 1000);
    update();
    const id = setInterval(update, intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
