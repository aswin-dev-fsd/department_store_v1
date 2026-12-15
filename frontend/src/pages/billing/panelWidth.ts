// How wide the counter's total panel is. It can only be made narrower than its normal width, to give
// the bill's lines more room. The choice belongs to the PC, not the person: it is kept in this
// browser, so it is still there after a reload or another login.

/** The normal width in pixels, and the widest. */
export const PANEL_MAX = 348;
/** The narrowest: the mobile number box and the Pay button still fit. */
export const PANEL_MIN = 280;
/** How far one press of an arrow key moves the edge. */
export const PANEL_STEP = 8;

const STORAGE_KEY = 'ds.billing.totalPanelWidth';

type WidthStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** A whole number of pixels between the narrowest and the normal width. */
export function clampPanelWidth(width: number): number {
  return Math.round(Math.min(PANEL_MAX, Math.max(PANEL_MIN, width)));
}

/** The width kept in this browser; the normal one if there is none, or it makes no sense. */
export function readPanelWidth(store: () => WidthStore = () => window.localStorage): number {
  try {
    const kept = Number.parseFloat(store().getItem(STORAGE_KEY) ?? '');
    return Number.isFinite(kept) ? clampPanelWidth(kept) : PANEL_MAX;
  } catch {
    // Storage can be switched off in the browser; the counter works the same without it
    return PANEL_MAX;
  }
}

/** Keep the width in this browser. The normal width is kept as nothing, so it stays the default. */
export function keepPanelWidth(
  width: number,
  store: () => WidthStore = () => window.localStorage,
): void {
  try {
    if (width === PANEL_MAX) store().removeItem(STORAGE_KEY);
    else store().setItem(STORAGE_KEY, String(width));
  } catch {
    // Not kept: the width still applies until the page is reloaded
  }
}
