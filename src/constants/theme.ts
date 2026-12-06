/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://reactnativeunistyles.vercel.app), etc.
 */

import '@/global.css';

import { Platform } from 'react-native';

/**
 * Aquarius Solutions brand colors: Uranus pearl gray (primary), gold
 * (secondary) and royal blue (tertiary), on charcoal.
 */
export const Brand = {
  pearl: '#cfe1e3',
  gold: '#d4a537',
  royal: '#2b5fd6',
  charcoal: '#0b0c0f',
} as const;

export const Colors = {
  light: {
    text: '#0b0c0f',
    background: '#f4f8f8',
    backgroundElement: '#e3edee',
    backgroundSelected: '#cfe1e3',
    textSecondary: '#52636a',
    /** Accent surface and accent text/icons (active selectors, primary
     * buttons, links). Pearl would vanish on the pearl-tinted light background,
     * so light mode uses royal blue. Pair surfaces with `onPrimary`. */
    primary: Brand.royal,
    onPrimary: '#ffffff',
    /** Secondary highlight (scores, IQ); a deeper gold for contrast on light. */
    gold: '#9a7414',
  },
  dark: {
    text: '#e8eff0',
    background: Brand.charcoal,
    backgroundElement: '#151a21',
    backgroundSelected: '#1d2842',
    textSecondary: '#9db0b3',
    primary: Brand.pearl,
    onPrimary: Brand.charcoal,
    gold: Brand.gold,
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
