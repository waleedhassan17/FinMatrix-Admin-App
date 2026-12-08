// ═══════════════════════════════════════════════════════
// FinMatrix — the screens under an app-wide banner
// ═══════════════════════════════════════════════════════
// A banner above the navigators (the connection strip, the trial banner)
// takes the status-bar inset itself, so the screens below it must take none.
// Handing them `top: 0` through the insets context reached only the screens
// that read useSafeAreaInsets. A native SafeAreaView measures the nearest
// SafeAreaProvider, not itself, and the app's only provider sits at the top of
// the window: under a banner, the 30 screens built on SafeAreaView kept the
// full status-bar inset and showed an empty band above their header.
//
// So the screens get their own provider, placed below the banner: it measures
// 0 at the top while a banner shows and the full inset when none does, for
// native SafeAreaViews. The context override inside it answers the hooks in
// the same frame the banner appears, rather than one native measurement later.
// Always rendered, banner or not, so a banner coming and going never remounts
// the screens (and never loses a half-filled form).

import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { SafeAreaInsetsContext, SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

interface Props {
  /** Whether the banner above is showing (and so has taken the top inset). */
  bannerShown: boolean;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

const BelowBanner: React.FC<Props> = ({ bannerShown, style, children }) => {
  const insets = useSafeAreaInsets();
  return (
    <SafeAreaProvider style={style}>
      <SafeAreaInsetsContext.Provider value={bannerShown ? { ...insets, top: 0 } : insets}>
        {children}
      </SafeAreaInsetsContext.Provider>
    </SafeAreaProvider>
  );
};

export default BelowBanner;
