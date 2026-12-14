/**
 * WCAG 2.x contrast for gym brand colours. The same rule, with the same reference values, as the Android and iOS apps
 * (`app.gymrelay.shared.branding.Contrast`), so a colour the dashboard accepts never makes text unreadable in the app.
 */
export interface Rgb {
  red: number;
  green: number;
  blue: number;
}

/** Parses #RRGGBB (either case, with or without the #). Returns null for anything else. */
export function parseHex(text: string): Rgb | null {
  const digits = text.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(digits)) return null;
  return { red: parseInt(digits.slice(0, 2), 16), green: parseInt(digits.slice(2, 4), 16), blue: parseInt(digits.slice(4, 6), 16) };
}

const linear = (channel: number): number => {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = (c: Rgb): number => 0.2126 * linear(c.red) + 0.7152 * linear(c.green) + 0.0722 * linear(c.blue);

/** Contrast ratio from 1 (identical) to 21 (black on white). Order does not matter. */
export function contrastRatio(first: Rgb, second: Rgb): number {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export const AA_NORMAL_TEXT = 4.5;
export const AA_LARGE_OR_COMPONENT = 3;

/** The app's dark background, which the brand colour is drawn on (buttons, rings, accents). */
export const APP_BACKGROUND = "#0B0F14";
const WHITE = "#FFFFFF";

export interface BrandColorCheck {
  ok: boolean;
  /** Against the app background: needs 3:1 so the colour is visible as an accent. */
  onBackground: number;
  /** The better of white and near-black text on the colour: needs 4.5:1 so button labels are readable. */
  bestLabel: number;
  /** Which label colour to use on the brand colour. */
  labelColor: string;
  problems: ("too_dark_for_background" | "label_unreadable")[];
}

export function checkBrandColor(hex: string): BrandColorCheck | null {
  const colour = parseHex(hex);
  const background = parseHex(APP_BACKGROUND);
  const white = parseHex(WHITE);
  if (!colour || !background || !white) return null;
  const onBackground = contrastRatio(colour, background);
  const withWhite = contrastRatio(colour, white);
  const withDark = contrastRatio(colour, background);
  const useWhite = withWhite >= withDark;
  const bestLabel = useWhite ? withWhite : withDark;
  const problems: BrandColorCheck["problems"] = [];
  if (onBackground < AA_LARGE_OR_COMPONENT) problems.push("too_dark_for_background");
  if (bestLabel < AA_NORMAL_TEXT) problems.push("label_unreadable");
  return { ok: problems.length === 0, onBackground, bestLabel, labelColor: useWhite ? WHITE : APP_BACKGROUND, problems };
}
