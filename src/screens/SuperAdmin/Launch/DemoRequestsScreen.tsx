// ═══════════════════════════════════════════════════════
// FinMatrix Admin (app) — Demo requests, from a phone
// ═══════════════════════════════════════════════════════
// The Book a Demo pipeline by status, with a call and a WhatsApp button per
// prospect and "Contacted" for a new one. Scheduling (the .ics invite),
// notes and the trial invite open the admin console.

import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  AdminErrorState,
  AdminInlineError,
  AdminScreenHeader,
  AdminBackButton,
  type AdminBackNav,
} from '../../../components/admin/AdminUI';
import { listDemoRequests, setDemoStatus, type DemoRequest, type DemoStatus } from '../../../networks/launch/launchNetwork';
import { THEME } from '../../../theme';
// Web-safe: react-native's Alert does nothing in the web build.
import { Alert } from '../../../utils/alert';
import { consoleLink, waLink } from '../../../utils/consoleUrl';

const { colors, radius, spacing, typography } = THEME;

const FILTERS: Array<{ key: DemoStatus | ''; label: string }> = [
  { key: 'new', label: 'New' },
  { key: 'contacted', label: 'Contacted' },
  { key: 'scheduled', label: 'Scheduled' },
  { key: '', label: 'All' },
];

const pkt = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Karachi', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })
    : '—';

// Opened from More, so it carries a back arrow.
const DemoRequestsScreen: React.FC<{ navigation?: AdminBackNav }> = ({ navigation }) => {
  const [filter, setFilter] = useState<DemoStatus | ''>('new');
  const [rows, setRows] = useState<DemoRequest[]>([]);
  const [counts, setCounts] = useState<Partial<Record<DemoStatus, number>>>({});
  const [loading, setLoading] = useState(true);
  // Why the last load failed. Said on the screen, not in an alert: with no
  // rows, an alert left "No demo requests here." behind it, which read as fact.
  const [error, setError] = useState('');

  // State is set only after the request settles; reloads switch the
  // spinner on themselves, so the effect sets nothing synchronously.
  const load = useCallback(async () => {
    try {
      const r = await listDemoRequests(filter || undefined);
      setRows(r.items);
      setCounts(r.counts);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    let live = true;
    listDemoRequests(filter || undefined)
      .then(r => {
        if (!live) return;
        setRows(r.items);
        setCounts(r.counts);
        setError('');
      })
      .catch(e => live && setError((e as Error).message))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [filter]);

  const contacted = async (d: DemoRequest) => {
    try {
      await setDemoStatus(d.id, 'contacted');
      await load();
    } catch (e) {
      Alert.alert('Could not update', (e as Error).message);
    }
  };

  return (
    <SafeAreaView style={S.container} edges={['top']}>
      <AdminScreenHeader
        left={<AdminBackButton navigation={navigation} />}
        title="Demo requests"
        subtitle="Pakistan time"
      />
      <View style={S.tabs}>
        {FILTERS.map(f => (
          <Pressable
            key={f.label}
            style={[S.tab, filter === f.key && S.tabOn]}
            onPress={() => {
              setLoading(true);
              // The last filter's rows must not stand in for this one's if
              // its load fails.
              setRows([]);
              setError('');
              setFilter(f.key);
            }}
          >
            <Text style={[S.tabText, filter === f.key && S.tabTextOn]}>
              {f.label}
              {f.key && counts[f.key] ? ` (${counts[f.key]})` : ''}
            </Text>
          </Pressable>
        ))}
      </View>
      <ScrollView
        contentContainerStyle={S.list}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={() => {
              setLoading(true);
              void load();
            }}
          />
        }
      >
        {loading && rows.length === 0 ? (
          <ActivityIndicator color={colors.primary} />
        ) : error && rows.length === 0 ? (
          <AdminErrorState
            title="Could not load demo requests"
            message={error}
            onRetry={() => {
              setLoading(true);
              void load();
            }}
          />
        ) : rows.length === 0 ? (
          <Text style={S.empty}>No demo requests here.</Text>
        ) : (
          <>
          {error ? <AdminInlineError message={error} onRetry={() => void load()} /> : null}
          {rows.map(d => (
            <View key={d.id} style={S.card} testID="demo-row">
              <Text style={S.name}>{d.businessName}</Text>
              <Text style={S.meta}>
                {d.fullName} · {d.city}
                {d.currentSystem ? ` · ${d.currentSystem}` : ''}
              </Text>
              <Text style={S.meta}>
                {d.status} · {d.scheduledAt ? `scheduled ${pkt(d.scheduledAt)}` : `asked for ${pkt(d.preferredSlotAt)}`}
              </Text>
              <View style={S.actions}>
                <Pressable style={S.ghost} onPress={() => Linking.openURL(`tel:${d.phone}`)}>
                  <Text style={S.ghostText}>Call</Text>
                </Pressable>
                <Pressable style={S.ghost} onPress={() => Linking.openURL(waLink(d.phone))}>
                  <Text style={S.ghostText}>WhatsApp</Text>
                </Pressable>
                {d.status === 'new' ? (
                  <Pressable style={S.primary} onPress={() => void contacted(d)}>
                    <Text style={S.primaryText}>Contacted</Text>
                  </Pressable>
                ) : null}
                <Pressable style={S.ghost} onPress={() => Linking.openURL(consoleLink(`/demo-requests?q=${encodeURIComponent(d.email)}`))}>
                  <Text style={S.ghostText}>Open in admin console</Text>
                </Pressable>
              </View>
            </View>
          ))}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const S = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  tab: { borderWidth: 1, borderColor: colors.neutral200, borderRadius: radius.md, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
  tabOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  tabText: { ...typography.labelMd, color: colors.neutral800 },
  tabTextOn: { color: colors.textInverse },
  list: { padding: spacing.md, gap: spacing.sm },
  empty: { ...typography.bodySm, color: colors.textTertiary, textAlign: 'center', marginTop: spacing.lg },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, gap: spacing.xxs, borderWidth: 1, borderColor: colors.border },
  name: { ...typography.labelLg, color: colors.neutral900 },
  meta: { ...typography.bodySm, color: colors.neutral600 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.xs, marginTop: spacing.xs },
  ghost: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.md, borderWidth: 1, borderColor: colors.neutral200 },
  ghostText: { ...typography.labelMd, color: colors.neutral800 },
  primary: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radius.md, backgroundColor: colors.primary },
  primaryText: { ...typography.labelMd, color: colors.textInverse },
});

export default DemoRequestsScreen;
