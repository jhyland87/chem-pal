/** Elements that are a cell's value or control, wherever in them the click lands. */
const CONTENT_SELECTOR =
  'a, button, input, select, textarea, label, img, svg, canvas, [role="button"]';

/**
 * Whether a viewport point lies on any rendered text inside an element.
 * @param root - The element whose text to test.
 * @param x - Viewport x coordinate.
 * @param y - Viewport y coordinate.
 * @returns `true` if the point is over a text node's rendered box.
 * @source
 */
function isPointOnText(root: Element, x: number, y: number): boolean {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.nodeValue?.trim()) continue;
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) {
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return true;
    }
  }
  return false;
}

/**
 * Decides whether a click inside a results-table row landed on empty space
 * rather than on a column's value. Empty space is the cell padding and the blank
 * area beside or below a value; a click on text, a link, a button, an icon, or
 * an image is on the value. A click that ends a text selection never counts.
 * @category Components
 * @param target - The element the click hit.
 * @param x - The click's viewport x coordinate.
 * @param y - The click's viewport y coordinate.
 * @returns `true` if the click was on empty row space.
 * @example
 * ```typescript
 * // <td>Acetone</td>, clicking to the right of the word:
 * isEmptyRowSpaceClick(cell, 480, 212); // true
 * // clicking on the word itself, or on a link in the cell:
 * isEmptyRowSpaceClick(cell, 310, 212); // false
 * ```
 * @source
 */
export function isEmptyRowSpaceClick(target: EventTarget | null, x: number, y: number): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest(CONTENT_SELECTOR)) return false;
  if (window.getSelection()?.toString()) return false;
  const cell = target.closest('td');
  if (!cell) return false;
  return !isPointOnText(cell, x, y);
}
