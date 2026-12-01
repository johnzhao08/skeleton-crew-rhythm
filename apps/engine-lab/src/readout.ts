export interface ReadoutCell {
  text: string;
  /** Digits sit in fixed-width cells; everything else keeps its natural width. */
  digit: boolean;
}

/**
 * Split a readout such as "13.157 s" into cells. The display face has
 * proportional digits only (no tabular figures), so each digit gets a cell of
 * fixed width and the readout stops jittering as the time counts.
 */
export function readoutCells(text: string): ReadoutCell[] {
  const cells: ReadoutCell[] = [];
  for (const ch of text) {
    const digit = ch >= "0" && ch <= "9";
    const last = cells[cells.length - 1];
    if (!digit && last && !last.digit) last.text += ch;
    else cells.push({ text: ch, digit });
  }
  return cells;
}

/** Write a readout into `el`, rebuilding its cells only when the text changed. */
export function setReadout(el: HTMLElement, text: string): void {
  if (el.dataset.text === text) return;
  el.dataset.text = text;
  el.setAttribute("aria-label", text);
  el.replaceChildren(
    ...readoutCells(text).map((c) => {
      const span = document.createElement("span");
      span.textContent = c.text;
      span.className = c.digit ? "d" : "p";
      span.setAttribute("aria-hidden", "true");
      return span;
    }),
  );
}
