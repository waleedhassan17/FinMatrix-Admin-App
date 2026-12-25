// ═══════════════════════════════════════════════════════
// FinMatrix Admin (app) — Trials, from a phone
// ═══════════════════════════════════════════════════════
// Three queues:
//   Starting soon  trial requests in their review window. Each starts by
//                  itself at the time shown; Start now, Hold for a person,
//                  or Reject. A note says when our checks saw something soft.
//   Held           trials held for a person: approve or reject.
//   Ending ≤7d     running trials about to end; extending opens the console.
// Applications for full access have their own tab. Anything permanent opens
// the admin console.

import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRoute } from '@react-navigation/native';

import { AdminErrorState, AdminInlineError, AdminScreenHeader } from '../../../components/admin/AdminUI';
import { LabelPill } from '../../../components/admin/CompanyLabel';
import { asSentence, startsIn } from '../../../models/companyLabel';
import {
  approveSubmission,
  getTrialCounts,
  holdTrial,
  listTrials,
  rejectSubmission,
  type TrialCounts,
  type TrialRow,
} from '../../../networks/launch/launchNetwork';
import { THEME } from '../../../theme';
// Web-safe: react-native's Alert does nothing in the web build.
import { Alert } from '../../../utils/alert';
import { consoleLink, waLink } from '../../../utils/consoleUrl';

const { colors, radius, spacing, typography } = THEME;

type Tab = 'starting' | 'held' | 'ending';
const TABS: Array<{ key: Tab; label: string; count: keyof TrialCounts }> = [
  { key: 'starting', label: 'Starting soon', count: 'startingTrials' },
  { key: 'held', label: 'Held', count: 'heldTrials' },
  { key: 'ending', label: 'Ending ≤7d', count: 'trialsEndingIn7Days' },
];
const isTab = (v: unknown): v is Tab => TABS.some(t => t.key === v);

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

const fetchTab = (tab: Tab) =>
  Promise.all([
    tab === 'ending' ? listTrials('active', { endingWithinDays: 7 }) : listTrials(tab),
    getTrialCounts(),
  ]);

const LaunchQueuesScreen: React.FC = () => {
  const route = useRoute<{ key: string; name: string; params?: { view?: Tab } }>();
  const wanted = route.params?.view;
  const [tab, setTab] = useState<Tab>(isTab(wanted) ? wanted : 'starting');
  const [rows, setRows] = useState<TrialRow[]>([]);
  const [counts, setCounts] = useState<TrialCounts | null>(null);
  const [loading, setLoading] = useState(true);
  // Why the last load failed. Said on the screen, not in an alert: with no
  // rows, an alert left "Nothing in this queue." behind it, which read as fact.
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<{ row: TrialRow; kind: 'hold' | 'reject' } | null>(null);
  const [reason, setReason] = useState('');
  const [now, setNow] = useState(() => Date.now());

  const switchTo = (t: Tab) => {
    setLoading(true);
    // The last tab's rows must not stand in for this one's if its load fails:
    // their buttons would act as this tab's decision.
    setRows([]);
    setError('');
    setTab(t);
  };

  // The dashboard opens a queue by name, also when this tab is already
  // mounted: a new `view` param switches to it, adjusted during render rather
  // than in an effect.
  const [seenWanted, setSeenWanted] = useState(wanted);
  if (wanted !== seenWanted) {
    setSeenWanted(wanted);
    if (isTab(wanted) && wanted !== tab) switchTo(wanted);
  }

  const load = useCallback(async () => {
    try {
      const [list, c] = await fetchTab(tab);
      setRows(list.items);
      setCounts(c);
      setNow(Date.now());
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [tab]);

  // On focus and on a tab change; and every 30 s on Starting soon, where
  // trials leave the list by themselves.
  useFocusEffect(
    useCallback(() => {
      void load();
      if (tab !== 'starting') return undefined;
      const t = setInterval(() => void load(), 30_000);
      return () => clearInterval(t);
    }, [load, tab]),
  );

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      Alert.alert(done);
      await load();
    } catch (e) {
      Alert.alert('Could not record the decision', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const start = (r: TrialRow) =>
    Alert.alert(`Start ${r.companyName}'s trial now?`, 'The trial starts now for the full trial length, and the owner is emailed.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: tab === 'starting' ? 'Start now' : 'Approve',
        onPress: (): void => void run(() => approveSubmission(r.submissionId ?? ''), 'Trial started'),
      },
    ]);

  const confirmSheet = () => {
    const s = sheet;
    if (!s) return;
    const why = reason.trim();
    setSheet(null);
    setReason('');
    void (s.kind === 'hold'
      ? run(() => holdTrial(s.row.submissionId ?? '', why || undefined), 'Held for review')
      : run(() => rejectSubmission(s.row.submissionId ?? '', why), 'Rejected'));
  };

  const sheetValid = sheet?.kind === 'hold' || reason.trim().length >= 3;

  return (
    <SafeAreaView style={S.container} edges={['top']}>
      <AdminScreenHeader title="Trials" subtitle="Eligible trials start by themselves after a short review window" />
      {/* Wrapped in a View, like the companies screen's filter chips: on its
          own a horizontal ScrollView sizes oddly on web and clips the chips. */}
      <View style={S.tabsRow}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={S.tabs}>
          {TABS.map(t => (
            <Pressable key={t.key} style={[S.tab, tab === t.key && S.tabOn]} onPress={() => switchTo(t.key)}>
              <Text style={[S.tabText, tab === t.key && S.tabTextOn]}>
                {t.label}
                {counts && counts[t.count] !== undefined ? ` (${counts[t.count]})` : ''}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
      <ScrollView
        contentContainerStyle={S.list}
        refreshControl={
          <RefreshControl
            refreshing={loading && rows.length > 0}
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
            title="Could not load the queue"
            message={error}
            onRetry={() => {
              setLoading(true);
              void load();
            }}
          />
        ) : rows.length === 0 ? (
          <Text style={S.empty}>
            {tab === 'starting'
              ? 'No trial is waiting to start. New ones appear here for a few minutes first.'
              : 'Nothing in this queue.'}
          </Text>
        ) : (
          <>
            {error ? <AdminInlineError message={error} onRetry={() => void load()} /> : null}
            {rows.map(r => (
              <View key={`${r.companyId}-${r.submissionId ?? ''}`} style={S.card} testID="queue-row">
                <View style={S.nameRow}>
                  <Text style={S.name} numberOfLines={1}>
                    {r.companyName}
                  </Text>
                  <LabelPill row={r} hideUnreviewed />
                </View>
                <Text style={S.meta}>
                  {r.ownerName ?? '—'} · {r.ownerEmail ?? '—'}
                </Text>
                {tab === 'starting' && r.startsAt ? (
                  <Text style={S.note}>
                    Starts {timeOf(r.startsAt)} ({startsIn(r.startsAt, now)})
                  </Text>
                ) : null}
                {tab === 'starting' && r.holdReason ? <Text style={S.meta}>Note: {asSentence(r.holdReason)}</Text> : null}
                {tab === 'held' ? <Text style={S.note}>{asSentence(r.holdReason) ?? 'Waiting for a person'}</Text> : null}
                {tab === 'ending' ? (
                  <Text style={S.note}>
                    {r.daysLeft === 0 ? 'Last day' : `${r.daysLeft} days left`}
                    {r.fromDemo ? ' · from a demo' : ''}
                  </Text>
                ) : null}
                <View style={S.actions}>
                  {r.phone ? (
                    <Pressable onPress={() => Linking.openURL(waLink(r.phone ?? ''))} style={S.ghost}>
                      <Text style={S.ghostText}>WhatsApp</Text>
                    </Pressable>
                  ) : null}
                  {tab === 'ending' ? (
                    <Pressable onPress={() => Linking.openURL(consoleLink(`/companies/${r.companyId}`))} style={S.ghost}>
                      <Text style={S.ghostText}>Open in admin console</Text>
                    </Pressable>
                  ) : (
                    <>
                      <Pressable onPress={() => setSheet({ row: r, kind: 'reject' })} style={S.ghost} disabled={busy}>
                        <Text style={[S.ghostText, S.danger]}>Reject</Text>
                      </Pressable>
                      {tab === 'starting' ? (
                        <Pressable onPress={() => setSheet({ row: r, kind: 'hold' })} style={S.ghost} disabled={busy}>
                          <Text style={S.ghostText}>Hold</Text>
                        </Pressable>
                      ) : null}
                      <Pressable onPress={() => start(r)} style={S.primary} disabled={busy}>
                        <Text style={S.primaryText}>{tab === 'starting' ? 'Start now' : 'Approve'}</Text>
                      </Pressable>
                    </>
                  )}
                </View>
              </View>
            ))}
          </>
        )}
      </ScrollView>

      <Modal visible={!!sheet} transparent animationType="fade" onRequestClose={() => setSheet(null)}>
        <View style={S.scrim}>
          <View style={S.sheet}>
            <Text style={S.name}>
              {sheet?.kind === 'hold' ? `Hold ${sheet.row.companyName}'s trial?` : `Reject ${sheet?.row.companyName ?? ''}?`}
            </Text>
            <Text style={S.meta}>
              {sheet?.kind === 'hold'
                ? 'It stops starting by itself and waits under Held for you to approve or reject. The owner is told it is being reviewed.'
                : 'The owner is emailed this reason.'}
            </Text>
            <TextInput
              value={reason}
              onChangeText={setReason}
              placeholder={sheet?.kind === 'hold' ? 'Note for the team (optional)' : 'Reason'}
              multiline
              style={S.input}
              placeholderTextColor={colors.textTertiary}
            />
            <View style={S.actions}>
              <Pressable onPress={() => setSheet(null)} style={S.ghost}>
                <Text style={S.ghostText}>Cancel</Text>
              </Pressable>
              <Pressable onPress={confirmSheet} style={[S.primary, !sheetValid && S.disabled]} disabled={!sheetValid}>
                <Text style={S.primaryText}>{sheet?.kind === 'hold' ? 'Hold' : 'Reject'}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const S = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  tabsRow: { backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  tabs: { gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, alignItems: 'center' },
  tab: { borderWidth: 1, borderColor: colors.neutral200, borderRadius: radius.md, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
  tabOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  tabText: { ...typography.labelMd, color: colors.neutral800 },
  tabTextOn: { color: colors.textInverse },
  list: { padding: spacing.md, gap: spacing.sm },
  empty: { ...typography.bodySm, color: colors.textTertiary, textAlign: 'center', marginTop: spacing.lg },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, gap: spacing.xxs, borderWidth: 1, borderColor: colors.border },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  name: { ...typography.labelLg, color: colors.neutral900, flexShrink: 1 },
  meta: { ...typography.bodySm, color: colors.neutral600 },
  note: { ...typography.bodySm, color: colors.neutral800 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.xs, marginTop: spacing.xs },
  ghost: { minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.sm, borderRadius: radius.md, borderWidth: 1, borderColor: colors.neutral200 },
  ghostText: { ...typography.labelMd, color: colors.neutral800 },
  danger: { color: colors.danger },
  primary: { minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radius.md, backgroundColor: colors.primary },
  primaryText: { ...typography.labelMd, color: colors.textInverse },
  disabled: { opacity: 0.5 },
  scrim: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', padding: spacing.lg },
  sheet: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm },
  input: { minHeight: 80, borderWidth: 1, borderColor: colors.neutral200, borderRadius: radius.md, padding: spacing.sm, ...typography.bodySm, color: colors.neutral900, textAlignVertical: 'top' },
});

export default LaunchQueuesScreen;
