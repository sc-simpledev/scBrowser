/**
 * Hex equivalents of `--sc-frame` / `--sc-ink` for native surfaces that can't read CSS
 * (the window-controls overlay, the window background before first paint).
 * tokens.test.ts checks them against scstudios.css.
 */
export const NATIVE_THEME = {
  light: { background: '#dfebea', foreground: '#14201f' },
  dark: { background: '#1a2625', foreground: '#eef5f4' }
} as const
