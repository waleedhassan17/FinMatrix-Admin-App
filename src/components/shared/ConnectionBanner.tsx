// ═══════════════════════════════════════════════════════
// FinMatrix — Connection strip (app chrome)
// ═══════════════════════════════════════════════════════
// A slim strip above every screen — sign-in, owner, staff and rider — while
// the phone is offline or FinMatrix isn't answering, then a green "Back
// online" for two seconds when the connection returns. The professional
// pattern (Gmail, WhatsApp, Slack): it never blocks the screen, so what is
// already loaded stays readable, and it stays up for as long as the problem
// does, which a dismissed alert would not.
//
// It sits ABOVE the navigators, so, like TrialBanner, it takes the top
// safe-area inset itself and hands the screens below an inset of 0 while it
// shows, through BelowBanner (which also covers native SafeAreaView screens).
//
// A short debounce before it appears: a phone switching from Wi-Fi to mobile
// data reports "no network" for a moment, and flashing the strip for that
// would be noise.

import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  LayoutAnimation,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import BelowBanner from './BelowBanner';
import { Feather } from '@expo/vector-icons';
import { THEME } from '../../theme';
import { CONNECTION } from '../../config/connectionStrings';
import { useConnection } from '../../hooks/useConnection';
import { retryNow, type Connection } from '../../services/connectivity';

const { colors, spacing, typography, radius } = THEME;

/** Wait this long before showing the strip (network handover blips). */
export const SHOW_DELAY_MS = 800;
/** How long "Back online" stays before the strip slides away. */
export const RESTORED_MS = 2_000;

type Shown = 'hidden' | 'offline' | 'unreachable' | 'restored';

const animate = () => {
  LayoutAnimation.configureNext(LayoutAnimation.create(220, 'easeInEaseOut', 'opacity'));
};

/** What the strip shows for a connection, given what it showed before. */
export const nextShown = (connection: Connection, prev: Shown): Shown => {
  if (connection === 'offline') return 'offline';
  if (connection === 'unreachable') return 'unreachable';
  return prev === 'offline' || prev === 'unreachable' ? 'restored' : prev;
};

interface Props {
  children: React.ReactNode;
  /** The strip's height while it shows (0 when hidden), so toasts sit below it. */
  onHeightChange?: (height: number) => void;
}

const ConnectionBanner: React.FC<Props> = ({ children, onHeightChange }) => {
  const insets = useSafeAreaInsets();
  const connection = useConnection();
  const [shown, setShown] = useState<Shown>('hidden');
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    const prev = shown;
    const next = nextShown(connection, prev);
    if (next === prev) return undefined;
    // Appearing from nothing waits out a blip; every other change is at once.
    const delay = prev === 'hidden' || prev === 'restored' ? SHOW_DELAY_MS : 0;
    const t = setTimeout(() => {
      animate();
      setShown(next);
    }, next === 'restored' ? 0 : delay);
    return () => clearTimeout(t);
  }, [connection, shown]);

  useEffect(() => {
    if (shown !== 'restored') return undefined;
    const t = setTimeout(() => {
      animate();
      setShown('hidden');
    }, RESTORED_MS);
    return () => clearTimeout(t);
  }, [shown]);

  const visible = shown !== 'hidden';

  useEffect(() => {
    if (!visible) onHeightChange?.(0);
  }, [visible, onHeightChange]);

  const onRetry = async () => {
    if (checking) return;
    setChecking(true);
    try {
      await retryNow();
    } finally {
      setChecking(false);
    }
  };

  const restored = shown === 'restored';
  const label =
    shown === 'offline' ? CONNECTION.offline : shown === 'unreachable' ? CONNECTION.unreachable : CONNECTION.restored;
  const icon = shown === 'offline' ? 'wifi-off' : shown === 'unreachable' ? 'cloud-off' : 'wifi';

  return (
    <View style={S.root}>
      {visible && (
        <View
          style={[
            S.bar,
            { backgroundColor: restored ? colors.success : colors.neutral900, paddingTop: insets.top + spacing.xs },
          ]}
          onLayout={e => onHeightChange?.(e.nativeEvent.layout.height)}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          testID="connection-banner"
        >
          <StatusBar barStyle="light-content" />
          <Feather name={icon} size={15} color={colors.textInverse} />
          <Text style={S.text} numberOfLines={1}>
            {label}
          </Text>
          {!restored ? (
            <TouchableOpacity
              style={S.retry}
              onPress={onRetry}
              disabled={checking}
              hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel={checking ? CONNECTION.checking : CONNECTION.tryAgain}
              testID="connection-banner-retry"
            >
              {checking ? (
                <ActivityIndicator size="small" color={colors.textInverse} />
              ) : (
                <Text style={S.retryText}>{CONNECTION.tryAgain}</Text>
              )}
            </TouchableOpacity>
          ) : null}
        </View>
      )}
      <BelowBanner bannerShown={visible} style={S.body}>
        {children}
      </BelowBanner>
    </View>
  );
};

const S = StyleSheet.create({
  root: { flex: 1 },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.xs,
    minHeight: 32,
  },
  text: { ...typography.labelMd, color: colors.textInverse, flex: 1 },
  retry: {
    minWidth: 72,
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  retryText: { ...typography.labelMd, color: colors.textInverse },
  body: { flex: 1 },
});

export default ConnectionBanner;
