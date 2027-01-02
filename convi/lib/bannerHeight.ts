"use client";

import { useEffect } from "react";

// A sticky banner (Open as user, Viewing) publishes its height as --banner-h,
// so the sticky page header sits right under it and both stay visible.
export function useBannerHeight(ref: React.RefObject<HTMLElement | null>, active = true) {
  useEffect(() => {
    const el = ref.current;
    if (!active || !el) return;
    const root = document.documentElement;
    const set = () => root.style.setProperty("--banner-h", `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--banner-h");
    };
  }, [ref, active]);
}
