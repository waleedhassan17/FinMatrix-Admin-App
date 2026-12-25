// ═══════════════════════════════════════════════════════
// FinMatrix — Admin console UI kit
// ═══════════════════════════════════════════════════════
// The four shapes the SuperAdmin console repeats on every screen. Each was
// hand-rolled per screen before this, which is how the console ended up with
// six headers that differed in padding and two stat cards that differed only
// in their animation constants.
//
//   AdminScreenHeader — the console's screen header: white, hairline-ruled,
//                       title + subtitle, optional left and right slots.
//   KpiStatCard       — icon, value, label, optional sub-line and delta.
//                       KpiRow lays them out two-up.
//   DataTableRow      — the roster row: initials avatar, name, meta, and a
//                       trailing value or status pill.
//   StatusPill        — a status word in its canonical colours.
//
// Relationship to components/reports/ReportUI: that kit serves the operator
// app's navy-header screens and this one serves the console's light-header
// screens. They cover similar roles deliberately — a change to one does not
// reach the other, so header and KPI changes need making in both.

import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Animated,
  TouchableOpacity,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { THEME, statusStyle } from '../../theme';
import { useConnection, useOnReconnect } from '../../hooks/useConnection';
import { retryNow } from '../../services/connectivity';
import { CONNECTION } from '../../config/connectionStrings';
import { OFFLINE_MESSAGE } from '../../networks/network/networkErrors';

const { colors, spacing, radius, shadows, typography } = THEME;

// ── Screen header ─────────────────────────────────────
export const AdminScreenHeader: React.FC<{
  title: string;
  subtitle?: string;
  /** Drawer or back control, rendered before the title. */
  left?: React.ReactNode;
  right?: React.ReactNode;
}> = ({ title, subtitle, left, right }) => (
  <View style={s.header}>
    {left}
    <View style={s.headerCenter}>
      <Text style={s.headerTitle} numberOfLines={1}>{title}</Text>
      {subtitle ? <Text style={s.headerSub} numberOfLines={1}>{subtitle}</Text> : null}
    </View>
    {right}
  </View>
);

/**
 * The back arrow for a screen pushed onto a stack, for the header's `left`.
 * Draws nothing when there is nothing to go back to, so a screen can carry it
 * whether it is opened from a list or is a stack's first screen.
 */
export type AdminBackNav = { canGoBack: () => boolean; goBack: () => void };
export const AdminBackButton: React.FC<{ navigation?: AdminBackNav }> = ({ navigation }) =>
  navigation?.canGoBack() ? (
    <TouchableOpacity
      onPress={() => navigation.goBack()}
      style={s.backBtn}
      hitSlop={spacing.sm}
      accessibilityRole="button"
      accessibilityLabel="Back"
    >
      <Feather name="arrow-left" size={22} color={colors.textPrimary} />
    </TouchableOpacity>
  ) : null;

// ── KPI stat card ─────────────────────────────────────
export const KpiStatCard: React.FC<{
  label: string;
  value: number | string;
  icon: keyof typeof Feather.glyphMap;
  subtitle?: string;
  /** Movement since the last period. */
  delta?: { text: string; positive?: boolean };
  /** Defaults to brand teal; pass a semantic colour where the tile means one. */
  accent?: string;
  /** Staggers the entrance so a row of tiles arrives in sequence. */
  delay?: number;
  style?: StyleProp<ViewStyle>;
}> = ({ label, value, icon, subtitle, delta, accent = colors.primary, delay = 0, style }) => {
  // Lazy initial state rather than `useRef(new Animated.Value()).current`:
  // same "created once" behaviour, without reading a ref during render.
  const [scale] = useState(() => new Animated.Value(0.9));
  const [opacity] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, tension: 58, friction: 9, delay, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 1, duration: 320, delay, useNativeDriver: true }),
    ]).start();
  }, [delay, opacity, scale]);

  return (
    <Animated.View style={[s.kpiCard, { opacity, transform: [{ scale }] }, style]}>
      <View style={[s.kpiIcon, { backgroundColor: `${accent}18` }]}>
        <Feather name={icon} size={16} color={accent} />
      </View>
      <Text style={s.kpiValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {value}
      </Text>
      <Text style={s.kpiLabel} numberOfLines={2}>{label}</Text>
      {subtitle ? <Text style={s.kpiSub} numberOfLines={1}>{subtitle}</Text> : null}
      {delta ? (
        <View style={s.kpiDeltaRow}>
          <Feather
            name={delta.positive ? 'trending-up' : 'trending-down'}
            size={11}
            color={delta.positive ? colors.success : colors.danger}
          />
          <Text style={[s.kpiDelta, { color: delta.positive ? colors.success : colors.danger }]}>
            {delta.text}
          </Text>
        </View>
      ) : null}
    </Animated.View>
  );
};

export const KpiRow: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <View style={s.kpiRow}>{children}</View>
);

// ── Status pill ───────────────────────────────────────
export const StatusPill: React.FC<{ status: string; label?: string }> = ({ status, label }) => {
  const { fg, bg } = statusStyle(status);
  return (
    <View style={[s.pill, { backgroundColor: bg }]}>
      {/* Sentence case: a CSS-style capitalize turned "Not reviewed" into
          "Not Reviewed". A raw status word gets only its first letter raised. */}
      <Text style={[s.pillText, { color: fg }]}>
        {label ?? status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, ' ')}
      </Text>
    </View>
  );
};

// ── Roster row ────────────────────────────────────────
export const DataTableRow: React.FC<{
  title: string;
  /** Secondary line under the title. */
  meta?: string;
  /** Two initials in a tinted circle; omit for a row with no avatar. */
  initials?: string;
  /** Right-hand figure. Rendered tabular so a column of them lines up. */
  value?: string;
  status?: string;
  statusLabel?: string;
  onPress?: () => void;
  /** Hides the divider on the last row of a group. */
  last?: boolean;
}> = ({ title, meta, initials, value, status, statusLabel, onPress, last }) => {
  const body = (
    <>
      {initials ? (
        <View style={s.avatar}>
          <Text style={s.avatarText}>{initials.slice(0, 2).toUpperCase()}</Text>
        </View>
      ) : null}
      <View style={s.rowBody}>
        <Text style={s.rowTitle} numberOfLines={1}>{title}</Text>
        {meta ? <Text style={s.rowMeta} numberOfLines={1}>{meta}</Text> : null}
      </View>
      <View style={s.rowTrailing}>
        {value ? <Text style={s.rowValue}>{value}</Text> : null}
        {status ? <StatusPill status={status} label={statusLabel} /> : null}
      </View>
    </>
  );

  return onPress ? (
    <TouchableOpacity
      style={[s.row, last && s.rowLast]}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
    >
      {body}
    </TouchableOpacity>
  ) : (
    <View style={[s.row, last && s.rowLast]}>{body}</View>
  );
};

const s = StyleSheet.create({
  // ── Header ──
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerCenter: { flex: 1 },
  backBtn: { padding: spacing.xxs },
  headerTitle: { ...typography.h4, color: colors.textPrimary },
  headerSub: { ...typography.caption, color: colors.textSecondary, marginTop: 1 },

  // ── KPI ──
  kpiRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  kpiCard: {
    flexGrow: 1,
    flexBasis: '47%',
    minWidth: 150,
    padding: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.xs,
  },
  kpiIcon: {
    width: 30,
    height: 30,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  // Counts and money both land here, so the digits align down a column.
  kpiValue: { ...typography.h1, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  kpiLabel: { ...typography.caption, color: colors.textSecondary, marginTop: 3 },
  kpiSub: { ...typography.caption, color: colors.textTertiary, marginTop: 2 },
  kpiDeltaRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: spacing.xxs },
  kpiDelta: { ...typography.labelSm, letterSpacing: 0 },

  // ── Status pill ──
  pill: {
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xxs / 2,
    borderRadius: radius.xs,
    alignSelf: 'flex-start',
  },
  pillText: { ...typography.labelSm },

  // ── Roster row ──
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  rowLast: { borderBottomWidth: 0 },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    backgroundColor: colors.primaryLighter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { ...typography.labelMd, color: colors.primary },
  rowBody: { flex: 1 },
  rowTitle: { ...typography.labelLg, color: colors.textPrimary },
  rowMeta: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  rowTrailing: { alignItems: 'flex-end', gap: spacing.xxs },
  rowValue: { ...typography.labelLg, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
});

// ── Filter Chip ───────────────────────────────────────
/**
 * A pill-shaped filter toggle. Three near-copies existed before -- one in
 * CompanyManagement and two inlined in PaymentSubmissions -- and the trial
 * filter would have made a fourth.
 *
 * `count` renders a badge. CompanyManagement declared that prop and rendered
 * the badge but never passed a count, so the badges could not appear; the
 * counts are on PlatformStats and the caller now passes them.
 */
export const FilterChip: React.FC<{
  label: string;
  active: boolean;
  onPress: () => void;
  count?: number;
}> = ({ label, active, onPress, count }) => (
  <TouchableOpacity
    style={[AU.chip, active && AU.chipActive]}
    onPress={onPress}
    activeOpacity={0.7}
    accessibilityRole="button"
    accessibilityState={{ selected: active }}
  >
    <Text style={[AU.chipText, active && AU.chipTextActive]}>{label}</Text>
    {count !== undefined && count > 0 ? (
      <View style={[AU.chipBadge, active && AU.chipBadgeActive]}>
        <Text style={[AU.chipBadgeText, active && AU.chipBadgeTextActive]}>
          {count > 99 ? '99+' : count}
        </Text>
      </View>
    ) : null}
  </TouchableOpacity>
);

// ── Error / empty states ──────────────────────────────
/**
 * A failed load, with a way to try again.
 *
 * Every screen that had one of these wrote it inline, and two screens had no
 * error state at all -- a failure there rendered the empty state, which is
 * indistinguishable from "nothing to review".
 */
/**
 * Which connection problem a failed load is about, if any: the phone is
 * offline, FinMatrix isn't answering, or neither (a real refusal). Read from
 * the live connection and from the message, since the slices keep only the
 * message their network function threw.
 */
export const useConnectionProblem = (message: string | null | undefined): 'offline' | 'unreachable' | null => {
  const connection = useConnection();
  if (!message) return null;
  if (connection === 'offline' || message === OFFLINE_MESSAGE) return 'offline';
  // Both words promise a reload on reconnect, kept only while the connection
  // is down: one call that got no answer while FinMatrix still answers its
  // health check keeps its own message and Try again.
  if (connection === 'unreachable') return 'unreachable';
  return null;
};

/**
 * A load that failed. When the connection is the reason it says so ("You're
 * offline", not a red error), and with `onRetry` it reloads by itself the
 * moment the connection returns: the screen needs no wiring of its own.
 */
export const AdminErrorState: React.FC<{
  title?: string;
  message: string;
  onRetry?: () => void;
}> = ({ title = 'Something went wrong', message, onRetry }) => {
  const problem = useConnectionProblem(message);
  useOnReconnect(() => {
    onRetry?.();
  });
  if (problem) {
    const offline = problem === 'offline';
    return (
      <View style={AU.stateWrap} accessibilityRole="alert" testID="offline-state">
        <Feather name={offline ? 'wifi-off' : 'cloud-off'} size={28} color={THEME.colors.textSecondary} />
        <Text style={AU.stateTitle}>{offline ? CONNECTION.offlineTitle : CONNECTION.unreachableTitle}</Text>
        <Text style={AU.stateBody}>{offline ? CONNECTION.offlineBody : CONNECTION.unreachableBody}</Text>
        {onRetry ? (
          <TouchableOpacity
            onPress={() => {
              void retryNow();
              onRetry();
            }}
            style={AU.stateBtn}
            accessibilityRole="button"
          >
            <Text style={AU.stateBtnText}>{CONNECTION.tryAgain}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }
  return (
    <View style={AU.stateWrap}>
      <Feather name="alert-circle" size={28} color={THEME.colors.danger} />
      <Text style={AU.stateTitle}>{title}</Text>
      <Text style={AU.stateBody}>{message}</Text>
      {onRetry ? (
        <TouchableOpacity onPress={onRetry} style={AU.stateBtn} accessibilityRole="button">
          <Text style={AU.stateBtnText}>{CONNECTION.tryAgain}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

/**
 * A section that could not load, inside a card: one line and Try again. A
 * dropped connection is said as such, not in red, and the section loads by
 * itself when the connection returns.
 */
export const AdminInlineError: React.FC<{ message: string; onRetry: () => void }> = ({ message, onRetry }) => {
  const problem = useConnectionProblem(message);
  useOnReconnect(onRetry);
  return (
    <View style={AU.inline} accessibilityRole={problem ? undefined : 'alert'}>
      {problem ? (
        <Feather name={problem === 'offline' ? 'wifi-off' : 'cloud-off'} size={16} color={THEME.colors.textSecondary} />
      ) : null}
      <Text style={[AU.inlineText, problem ? null : AU.inlineDanger]}>
        {problem === 'offline'
          ? CONNECTION.sectionOffline
          : problem === 'unreachable'
            ? CONNECTION.sectionUnreachable
            : message}
      </Text>
      <TouchableOpacity
        onPress={() => {
          if (problem) void retryNow();
          onRetry();
        }}
        accessibilityRole="button"
        hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
      >
        <Text style={AU.inlineLink}>{CONNECTION.tryAgain}</Text>
      </TouchableOpacity>
    </View>
  );
};

/** Genuinely nothing to show -- distinct from a failure, on purpose. */
export const AdminEmptyState: React.FC<{
  icon?: string;
  title: string;
  message?: string;
}> = ({ icon = 'inbox', title, message }) => (
  <View style={AU.stateWrap}>
    <Feather name={icon as any} size={28} color={THEME.colors.textSecondary} />
    <Text style={AU.stateTitle}>{title}</Text>
    {message ? <Text style={AU.stateBody}>{message}</Text> : null}
  </View>
);

const AU = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.xxs,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.xs,
    borderRadius: THEME.radius.full,
    backgroundColor: THEME.colors.neutral100,
  },
  chipActive: { backgroundColor: THEME.colors.primary },
  chipText: { ...THEME.typography.labelMd, color: THEME.colors.textSecondary },
  chipTextActive: { color: THEME.colors.neutral0 },
  chipBadge: {
    minWidth: 18,
    paddingHorizontal: THEME.spacing.xxs,
    borderRadius: THEME.radius.full,
    backgroundColor: THEME.colors.neutral200,
    alignItems: 'center',
  },
  chipBadgeActive: { backgroundColor: THEME.colors.neutral0 },
  chipBadgeText: { ...THEME.typography.labelSm, color: THEME.colors.textSecondary },
  chipBadgeTextActive: { color: THEME.colors.primary },

  stateWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: THEME.spacing.sm,
    paddingVertical: THEME.spacing.xxl,
    paddingHorizontal: THEME.spacing.xl,
  },
  stateTitle: { ...THEME.typography.h4, color: THEME.colors.textPrimary },
  stateBody: {
    ...THEME.typography.bodySm,
    color: THEME.colors.textSecondary,
    textAlign: 'center',
  },
  stateBtn: {
    marginTop: THEME.spacing.xxs,
    paddingHorizontal: THEME.spacing.lg,
    paddingVertical: THEME.spacing.sm,
    borderRadius: THEME.radius.md,
    backgroundColor: THEME.colors.primary,
  },
  stateBtnText: { ...THEME.typography.labelMd, color: THEME.colors.neutral0 },
  inline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    paddingVertical: THEME.spacing.md,
  },
  inlineText: { ...THEME.typography.bodySm, color: THEME.colors.textSecondary, flex: 1 },
  inlineDanger: { color: THEME.colors.danger },
  inlineLink: { ...THEME.typography.labelMd, color: THEME.colors.primary },
});
