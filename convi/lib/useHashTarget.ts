"use client";

import { useEffect, useRef, useState } from "react";

// Reads "#<prefix>-<id>" (default "#place-<id>") from the URL once the list is loaded: opens that card,
// scrolls to it and highlights it briefly. Also reacts to later hash changes.
export function useHashTarget(ready: boolean, ids: string[], open: (id: string) => void, prefix = "place") {
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const known = ids.join(",");
  const handled = useRef(""); // don't jump again when the list reloads after an edit

  useEffect(() => {
    if (!ready) return;
    let clear: ReturnType<typeof setTimeout> | undefined;

    const apply = (force: boolean) => {
      const hash = window.location.hash;
      if (!force && hash === handled.current) return;
      const m = hash.startsWith(`#${prefix}-`) ? [hash, hash.slice(prefix.length + 2)] : null;
      if (!m || !known.split(",").includes(m[1])) return;
      handled.current = hash;
      const id = m[1];
      open(id);
      setHighlightId(id);
      requestAnimationFrame(() =>
        document.getElementById(`${prefix}-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" })
      );
      clearTimeout(clear);
      clear = setTimeout(() => setHighlightId(null), 2200);
    };

    const onHash = () => apply(true);
    apply(false);
    window.addEventListener("hashchange", onHash);
    return () => {
      window.removeEventListener("hashchange", onHash);
      if (clear) {
        clearTimeout(clear);
        setHighlightId(null);
      }
    };
    // `open` is a state setter wrapper; re-running only when the data changes is intended
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, known, prefix]);

  return highlightId;
}
