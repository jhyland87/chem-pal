import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isEmptyRowSpaceClick } from '../rowClick';

/** The on-screen box given to every text node in these tests. */
const TEXT_RECT = { left: 100, right: 200, top: 10, bottom: 30 };

/** Mounts a one-row table and returns the element with id "target". */
function mount(cellHtml: string): Element {
  document.body.innerHTML = `<table><tbody><tr><td id="cell">${cellHtml}</td></tr></tbody></table>`;
  return document.getElementById('target') ?? (document.getElementById('cell') as Element);
}

describe('isEmptyRowSpaceClick', () => {
  beforeEach(() => {
    // jsdom has no layout, so give every text node the same fixed box.
    Range.prototype.getClientRects = () => [TEXT_RECT] as unknown as DOMRectList;
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('treats the blank area beside a text value as empty space', () => {
    expect(isEmptyRowSpaceClick(mount('Acetone'), 400, 20)).toBe(true);
  });

  it('treats a click on the text itself as a click on the value', () => {
    expect(isEmptyRowSpaceClick(mount('Acetone'), 150, 20)).toBe(false);
  });

  it('sees text through wrapper elements that fill the cell', () => {
    const wrapper = mount('<div id="target"><span>Acetone</span></div>');
    expect(isEmptyRowSpaceClick(wrapper, 150, 20)).toBe(false);
    expect(isEmptyRowSpaceClick(wrapper, 400, 20)).toBe(true);
  });

  it.each([
    ['a link', '<a id="target" href="#">SDS</a>'],
    ['a button', '<button id="target">Retry</button>'],
    ['an icon inside a button', '<button><svg><path id="target" /></svg></button>'],
    ['an image', '<img id="target" alt="" />'],
    ['a checkbox label', '<label id="target"><input type="checkbox" /></label>'],
  ])('never treats %s as empty space', (_name, html) => {
    expect(isEmptyRowSpaceClick(mount(html), 400, 20)).toBe(false);
  });

  it('treats an empty cell as empty space', () => {
    expect(isEmptyRowSpaceClick(mount(''), 150, 20)).toBe(true);
  });

  it('ignores a click that ends a text selection', () => {
    const cell = mount('Acetone');
    vi.spyOn(window, 'getSelection').mockReturnValue({
      toString: () => 'Acet',
    } as unknown as Selection);
    expect(isEmptyRowSpaceClick(cell, 400, 20)).toBe(false);
  });

  it('ignores clicks outside a table cell and non-element targets', () => {
    document.body.innerHTML = '<div id="outside">x</div>';
    expect(isEmptyRowSpaceClick(document.getElementById('outside'), 400, 20)).toBe(false);
    expect(isEmptyRowSpaceClick(null, 400, 20)).toBe(false);
  });
});
