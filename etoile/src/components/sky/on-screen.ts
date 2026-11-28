// One IntersectionObserver for every picture on the page that moves (a sky's twinkle and
// weather, a figure's breathing ring). A picture that is off screen is told so, and its
// animations are paused (sky.css: `[data-away]`): an endless animation inside an SVG costs the
// main thread a style pass every frame for as long as the page is open, seen or not.
//
//   useEffect(() => watchOnScreen(el, (on) => el.toggleAttribute("data-away", !on)), []);
//
// Browser only. Without IntersectionObserver nothing is ever told it is away, and it runs.

type Listener = (onScreen: boolean) => void;

const listeners = new WeakMap<Element, Listener>();
let observer: IntersectionObserver | null = null;

function shared(): IntersectionObserver | null {
  if (observer || typeof IntersectionObserver === "undefined") return observer;
  observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) listeners.get(entry.target)?.(entry.isIntersecting);
    },
    // a little before it comes into view, so nothing is seen starting up
    { rootMargin: "120px 0px" },
  );
  return observer;
}

/** Calls `listener` with whether `element` is on screen, now and whenever that changes. Returns the way to stop. */
export function watchOnScreen(element: Element | null, listener: Listener): () => void {
  const io = shared();
  if (!element || !io) return () => {};
  listeners.set(element, listener);
  io.observe(element);
  return () => {
    listeners.delete(element);
    io.unobserve(element);
  };
}
