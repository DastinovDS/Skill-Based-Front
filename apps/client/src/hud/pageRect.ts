/**
 * `getBoundingClientRect` in the px of the window, in every engine. Under CSS `zoom` (the interface
 * scale) Safari before 26.4 gives the rect in the element's own px: divided by the zoom, position
 * and size. A pointer's `clientX` and `innerWidth` are px of the window in both, so whatever is
 * laid beside them reads a rect through here. Which way the engine counts is measured, once.
 */
export function pageRect(el: Element): DOMRect {
  const rect = el.getBoundingClientRect();
  if (!countsUnscaled()) return rect;
  let zoom = 1;
  for (let node: Element | null = el; node !== null; node = node.parentElement) {
    const own = Number(getComputedStyle(node).zoom);
    if (own > 0) zoom *= own;
  }
  if (zoom === 1) return rect;
  return new DOMRect(rect.x * zoom, rect.y * zoom, rect.width * zoom, rect.height * zoom);
}

let unscaled: boolean | null = null;

function countsUnscaled(): boolean {
  if (unscaled === null) {
    const probe = document.createElement('div');
    probe.style.position = 'absolute';
    probe.style.visibility = 'hidden';
    probe.style.width = '100px';
    probe.style.zoom = '2';
    document.body.append(probe);
    const width = probe.getBoundingClientRect().width;
    probe.remove();
    // 200 where the rect is scaled, 100 where it is not; 0 where nothing is laid out (tests).
    unscaled = width > 0 && width < 150;
  }
  return unscaled;
}
