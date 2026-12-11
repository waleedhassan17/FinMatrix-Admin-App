// ═══════════════════════════════════════════════════════
// FinMatrix Admin — Settings → Signed-in devices
// ═══════════════════════════════════════════════════════
// Where this account is signed in: the console on each phone and browser, and
// the FinMatrix app or web if the same login uses them. Any other device signs
// out from here, one at a time or all at once, and is refused on its very next
// request. This phone signs out with Sign Out at the bottom of Settings.
//
// Settings is a tab with no stack of its own, so the list sits in it rather
// than on a screen of its own. Against a server from before the list (404) the
// section does not show.

import React, { useCallback, useReducer, useRef } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';

import { Alert } from '../../../utils/alert';
import { THEME } from '../../../theme';
import { AdminInlineError, StatusPill } from '../../../components/admin/AdminUI';
import type { SignedInDevice } from '../../../models/sessionModel';
import {
  getSessionsAPI,
  SessionsError,
  signOutOtherSessionsAPI,
  signOutSessionAPI,
} from '../../../networks/auth/sessionsNetwork';
import { sessionListSerializer } from '../../../serializers/sessionSerializer';
import { devicesReducer, initialDevicesState } from './devicesReducer';
import { detailLine, deviceIcon, signedInLabel } from './sessionDisplay';

const { colors, radius, spacing, typography } = THEME;

const messageOf = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Please try again.');

const SmallButton: React.FC<{ label: string; onPress: () => void; busy?: boolean; accessibilityLabel?: string }> = ({
  label,
  onPress,
  busy,
  accessibilityLabel,
}) => (
  <TouchableOpacity
    style={[S.button, busy && S.buttonBusy]}
    onPress={onPress}
    disabled={busy}
    activeOpacity={0.7}
    accessibilityRole="button"
    accessibilityLabel={accessibilityLabel ?? label}
    accessibilityState={{ disabled: !!busy, busy: !!busy }}
  >
    {busy ? <ActivityIndicator size="small" color={colors.textPrimary} /> : <Text style={S.buttonText}>{label}</Text>}
  </TouchableOpacity>
);

const DeviceRow: React.FC<{
  session: SignedInDevice;
  isLast: boolean;
  onSignOut?: (s: SignedInDevice) => void;
}> = ({ session, isLast, onSignOut }) => {
  const detail = detailLine(session);
  const since = signedInLabel(session);
  return (
    <View style={[S.row, !isLast && S.rowBorder]}>
      <View style={S.iconWrap}>
        <Feather name={deviceIcon(session)} size={16} color={colors.primary} />
      </View>
      <View style={S.rowText}>
        <View style={S.nameLine}>
          <Text style={S.name}>{session.deviceName}</Text>
          {session.current ? <StatusPill status="active" label="This device" /> : null}
        </View>
        {detail ? <Text style={S.detail}>{detail}</Text> : null}
        {since ? <Text style={S.since}>{since}</Text> : null}
      </View>
      {onSignOut ? (
        <SmallButton
          label="Sign out"
          onPress={() => onSignOut(session)}
          accessibilityLabel={`Sign out of ${session.deviceName}`}
        />
      ) : null}
    </View>
  );
};

export const DevicesSection: React.FC = () => {
  const [state, dispatch] = useReducer(devicesReducer, initialDevicesState);
  const alive = useRef(true);

  const load = useCallback(async () => {
    try {
      const items = sessionListSerializer(await getSessionsAPI());
      if (alive.current) dispatch({ type: 'loaded', items });
    } catch (e) {
      if (!alive.current) return;
      const unavailable = e instanceof SessionsError && e.status === 404;
      dispatch({ type: 'failed', error: messageOf(e), unavailable });
    }
  }, []);

  // Every visit shows the list as it is now.
  useFocusEffect(
    useCallback(() => {
      alive.current = true;
      void load();
      return () => {
        alive.current = false;
      };
    }, [load]),
  );

  const signOutOne = useCallback(
    (s: SignedInDevice) => {
      Alert.alert(
        `Sign out of ${s.deviceName}?`,
        'FinMatrix on that device goes back to the sign-in screen straight away.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Sign out',
            style: 'destructive',
            onPress: async () => {
              dispatch({ type: 'signOutStart', id: s.id });
              try {
                await signOutSessionAPI(s.id);
                dispatch({ type: 'signOutDone', id: s.id });
              } catch (e) {
                // Signed out already (another device, a reset): what was asked.
                if (e instanceof SessionsError && e.code === 'SESSION_NOT_FOUND') {
                  dispatch({ type: 'signOutDone', id: s.id });
                  return;
                }
                dispatch({ type: 'signOutFailed', id: s.id });
                Alert.alert(`Couldn't sign out of ${s.deviceName}`, messageOf(e));
              }
            },
          },
        ],
      );
    },
    [],
  );

  const others = state.items.filter(s => !s.current);
  const here = state.items.find(s => s.current);

  const signOutOthers = useCallback(() => {
    Alert.alert(
      'Sign out of all other devices?',
      `FinMatrix signs out on ${others.length} other devices. You stay signed in on this one.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign out others',
          style: 'destructive',
          onPress: async () => {
            dispatch({ type: 'othersStart' });
            try {
              await signOutOtherSessionsAPI();
              dispatch({ type: 'othersDone' });
            } catch (e) {
              dispatch({ type: 'othersFailed' });
              Alert.alert("Couldn't sign out of the other devices", messageOf(e));
            }
          },
        },
      ],
    );
  }, [others.length]);

  if (state.status === 'unavailable') return null;

  let body: React.ReactNode;
  if (state.status === 'loading') {
    body = (
      <View style={S.loading}>
        <ActivityIndicator size="small" color={colors.primary} />
        <Text style={S.detail}>Loading your devices…</Text>
      </View>
    );
  } else if (state.status === 'failed') {
    body = (
      <View style={S.padded}>
        <AdminInlineError message={`Your devices could not be loaded. ${state.error}`} onRetry={() => void load()} />
      </View>
    );
  } else {
    const rows = [...(here ? [here] : []), ...others];
    body = (
      <>
        {rows.map((s, i) => (
          <DeviceRow
            key={s.id}
            session={s}
            isLast={i === rows.length - 1}
            onSignOut={s.current ? undefined : signOutOne}
          />
        ))}
        {others.length === 0 ? (
          <Text style={[S.detail, S.padded, S.footerRow]}>No other devices. You&apos;re only signed in here.</Text>
        ) : null}
        {others.length >= 2 ? (
          <View style={[S.row, S.footerRow]}>
            <Text style={[S.detail, S.footerText]}>Lost a phone, or think someone knows your password?</Text>
            <SmallButton label="Sign out others" onPress={signOutOthers} busy={state.signingOutOthers} />
          </View>
        ) : null}
      </>
    );
  }

  return (
    <View style={S.section}>
      <Text style={S.sectionTitle}>Signed-in devices</Text>
      <View style={S.sectionCard}>{body}</View>
    </View>
  );
};

// Matches AdminSettingsScreen's sections and rows.
const S = StyleSheet.create({
  section: { gap: spacing.xs },
  sectionTitle: {
    ...typography.labelSm,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    paddingLeft: spacing.xxs,
  },
  sectionCard: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: 13,
    gap: spacing.sm,
  },
  rowBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderLight },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryLighter,
    alignSelf: 'flex-start',
  },
  rowText: { flex: 1, minWidth: 0 },
  nameLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.xs },
  name: { ...typography.h5, color: colors.textPrimary, flexShrink: 1 },
  detail: { ...typography.bodySm, color: colors.textSecondary },
  since: { ...typography.caption, color: colors.textTertiary },
  loading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md },
  padded: { padding: spacing.md },
  footerRow: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderLight },
  footerText: { flex: 1 },
  button: {
    minHeight: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonBusy: { opacity: 0.6 },
  buttonText: { ...typography.labelMd, color: colors.textPrimary },
});

export default DevicesSection;
