import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useLocation, useNavigationType } from "react-router";

import {
  loadScrollPositions,
  nextScrollAction,
  recordScrollPosition,
  saveScrollPositions,
  type ScrollPositions
} from "./scroll";

function getSessionStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function ScrollManager() {
  const location = useLocation();
  const navigationType = useNavigationType();

  const [initialPositions] = useState<ScrollPositions>(() => {
    const storage = getSessionStorage();
    return storage ? loadScrollPositions(storage) : {};
  });
  const positionsRef = useRef(initialPositions);

  const lastScrollYRef = useRef(window.scrollY);
  const prevKeyRef = useRef<string | null>(null);
  const currentKeyRef = useRef(location.key);

  // Mount: configure manual scroll restoration, live scroll listener, pagehide listener
  useEffect(() => {
    const originalScrollRestoration = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";

    const handleScroll = () => {
      lastScrollYRef.current = window.scrollY;
    };

    const handlePageHide = () => {
      const storage = getSessionStorage();
      if (!storage) return;
      positionsRef.current = recordScrollPosition(
        positionsRef.current,
        currentKeyRef.current,
        window.scrollY
      );
      saveScrollPositions(storage, positionsRef.current);
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("pagehide", handlePageHide);

    return () => {
      window.history.scrollRestoration = originalScrollRestoration;
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, []);

  // Location change: runs after new route's DOM is committed, before paint
  useLayoutEffect(() => {
    const currentKey = location.key;
    const prevKey = prevKeyRef.current;

    if (prevKey !== null && prevKey !== currentKey) {
      positionsRef.current = recordScrollPosition(
        positionsRef.current,
        prevKey,
        lastScrollYRef.current
      );
      const storage = getSessionStorage();
      if (storage) {
        saveScrollPositions(storage, positionsRef.current);
      }
    }
    prevKeyRef.current = currentKey;
    currentKeyRef.current = currentKey;

    const action = nextScrollAction({
      navigationType,
      key: currentKey,
      positions: positionsRef.current
    });

    if (action.type === "top") {
      window.scrollTo(0, 0);
      lastScrollYRef.current = 0;
    } else if (action.type === "restore") {
      window.scrollTo(0, action.y);
      lastScrollYRef.current = action.y;
    }
  }, [location.key, navigationType]);

  return null;
}
