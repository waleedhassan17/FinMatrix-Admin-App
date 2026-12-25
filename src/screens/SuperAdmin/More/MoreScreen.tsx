// ═══════════════════════════════════════════════════════
// FinMatrix Admin (app) — More
// ═══════════════════════════════════════════════════════
// What does not need a tab of its own: users, demo requests and settings (and,
// in a build that sells, payments, revenue and plans). One card of rows divided by
// hairlines; a row says what waits on you, as "3 new".

import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { AdminScreenHeader, StatusPill } from '../../../components/admin/AdminUI';
import { countNewDemoRequests } from '../../../networks/launch/launchNetwork';
import type { MoreStackParamList } from '../../../navigators/MoreStackNavigator';
import { BILLING_DISABLED_BUILD } from '../../../utils/featureFlags';
import { THEME } from '../../../theme';

const { colors, radius, spacing, typography } = THEME;

type Props = NativeStackScreenProps<MoreStackParamList, 'MoreHome'>;
type Destination = Exclude<keyof MoreStackParamList, 'MoreHome'>;

interface Row {
  to: Destination;
  icon: keyof typeof Feather.glyphMap;
  title: string;
  hint: string;
}

const ROWS: Row[] = [
  { to: 'Users', icon: 'users', title: 'Users', hint: 'Suspend or reactivate a login' },
  { to: 'DemoRequests', icon: 'calendar', title: 'Demo requests', hint: 'People who asked for a walkthrough' },
  ...(BILLING_DISABLED_BUILD
    ? []
    : ([
        { to: 'Payments', icon: 'check-square', title: 'Payments', hint: 'Payment proofs to verify' },
        { to: 'Analytics', icon: 'bar-chart-2', title: 'Revenue', hint: 'Revenue by month and plan' },
        { to: 'Plans', icon: 'credit-card', title: 'Plans', hint: 'Plans and their prices' },
      ] satisfies Row[])),
  { to: 'Settings', icon: 'settings', title: 'Settings', hint: 'Platform configuration, devices and sign-out' },
];

const MoreScreen: React.FC<Props> = ({ navigation }) => {
  // Refreshed each time the list comes back into view; a failed count keeps
  // the last one rather than showing nothing.
  const [newDemos, setNewDemos] = useState<number | null>(null);
  useFocusEffect(
    useCallback(() => {
      let live = true;
      countNewDemoRequests()
        .then((n): void => {
          if (live) setNewDemos(n);
        })
        .catch((): void => undefined);
      return () => {
        live = false;
      };
    }, []),
  );

  return (
    <SafeAreaView style={S.container} edges={['top']}>
      <AdminScreenHeader title="More" subtitle="Users, demo requests and settings" />
      <ScrollView contentContainerStyle={S.content}>
        <View style={S.card}>
          {ROWS.map((row, i) => (
            <TouchableOpacity
              key={row.to}
              testID={`more-${row.to}`}
              style={[S.row, i > 0 && S.divided]}
              onPress={() => navigation.navigate(row.to)}
              accessibilityRole="button"
              accessibilityLabel={row.title}
            >
              <Feather name={row.icon} size={20} color={colors.textSecondary} />
              <View style={S.rowText}>
                <Text style={S.title}>{row.title}</Text>
                <Text style={S.hint} numberOfLines={1}>
                  {row.hint}
                </Text>
              </View>
              {row.to === 'DemoRequests' && newDemos ? <StatusPill status="open" label={`${newDemos} new`} /> : null}
              <Feather name="chevron-right" size={20} color={colors.textTertiary} />
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const S = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  row: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  divided: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  rowText: { flex: 1 },
  title: { ...typography.labelMd, color: colors.textPrimary },
  hint: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
});

export default MoreScreen;
