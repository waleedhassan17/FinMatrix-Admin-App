// ═══════════════════════════════════════════════════════
// FinMatrix Admin (app) — Trials & approvals, from a phone
// ═══════════════════════════════════════════════════════
// Four queues: held trials (approve / reject), approval requests (approve
// with a plan and a term, or as a trial / reject), activation requests
// (activate with a plan and a term / reject), and trials ending within 7
// days. Extending or ending a trial, and anything permanent, opens the
// admin console.

import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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

import { AdminErrorState, AdminInlineError, AdminScreenHeader } from '../../../components/admin/AdminUI';
import PlanTermsSheet from '../../../components/PlanTermsSheet';
import type { PlanTerms } from '../../../networks/billing/superAdminNetwork';
import {
  approveCompany,
  approveSubmission,
  getTrialCounts,
  listTrials,
  rejectCompany,
  rejectSubmission,
  type TrialCounts,
  type TrialRow,
} from '../../../networks/launch/launchNetwork';
import { THEME } from '../../../theme';
import { consoleLink, waLink } from '../../../utils/consoleUrl';

const { colors, radius, spacing, typography } = THEME;

type Tab = 'held' | 'approvals' | 'activations' | 'ending';
const TABS: Array<{ key: Tab; label: string; count: keyof TrialCounts }> = [
  { key: 'held', label: 'Held', count: 'heldTrials' },
  { key: 'approvals', label: 'Approvals', count: 'approvalRequests' },
  { key: 'activations', label: 'Activations', count: 'activationRequests' },
  { key: 'ending', label: 'Ending ≤7d', count: 'trialsEndingIn7Days' },
];

const LaunchQueuesScreen: React.FC = () => {
  const [tab, setTab] = useState<Tab>('held');
  const [rows, setRows] = useState<TrialRow[]>([]);
  const [counts, setCounts] = useState<TrialCounts | null>(null);
  const [loading, setLoading] = useState(true);
  // Why the last load failed. Said on the screen, not in an alert: with no
  // rows, an alert left "Nothing in this queue." behind it, which read as fact.
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [terms, setTerms] = useState<TrialRow | null>(null);
  const [rejecting, setRejecting] = useState<TrialRow | null>(null);
  const [reason, setReason] = useState('');

  // State is set only after the request settles (the spinner is switched
  // on by whoever asks for a reload), so the effect below sets nothing
  // synchronously.
  const load = useCallback(async () => {
    try {
      const view = tab === 'ending' ? 'active' : tab;
      const [list, c] = await Promise.all([
        listTrials(view, tab === 'ending' ? { endingWithinDays: 7 } : {}),
        getTrialCounts(),
      ]);
      setRows(list.items);
      setCounts(c);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useEffect(() => {
    let live = true;
    const view = tab === 'ending' ? 'active' : tab;
    Promise.all([listTrials(view, tab === 'ending' ? { endingWithinDays: 7 } : {}), getTrialCounts()])
      .then(([list, c]) => {
        if (!live) return;
        setRows(list.items);
        setCounts(c);
        setError('');
      })
      .catch(e => live && setError((e as Error).message))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [tab]);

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

  const approve = (r: TrialRow) => {
    if (tab === 'held') {
      Alert.alert(`Start ${r.companyName}'s trial?`, 'It starts now, and the owner is emailed.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Approve', onPress: (): void => void run(() => approveSubmission(r.submissionId ?? ''), 'Trial started') },
      ]);
    } else {
      setTerms(r);
    }
  };

  const confirmTerms = (r: TrialRow, t: PlanTerms) => {
    setTerms(null);
    void run(
      () => (tab === 'activations' ? approveSubmission(r.submissionId ?? '', t) : approveCompany(r.companyId, t)),
      tab === 'activations' ? 'Plan activated' : 'Company approved',
    );
  };

  const confirmReject = () => {
    const r = rejecting;
    if (!r) return;
    setRejecting(null);
    const why = reason.trim();
    setReason('');
    void run(() => (tab === 'approvals' ? rejectCompany(r.companyId, why) : rejectSubmission(r.submissionId ?? '', why)), 'Rejected');
  };

  return (
    <SafeAreaView style={S.container} edges={['top']}>
      <AdminScreenHeader title="Trials & approvals" subtitle="Nothing is paid online — plans are switched on here" />
      {/* Wrapped in a View, like the companies screen's filter chips: on its
          own a horizontal ScrollView sizes oddly on web and clips the chips. */}
      <View style={S.tabsRow}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={S.tabs}>
          {TABS.map(t => (
            <Pressable
            key={t.key}
            style={[S.tab, tab === t.key && S.tabOn]}
            onPress={() => {
              setLoading(true);
              // The last tab's rows must not stand in for this one's if its
              // load fails: their buttons would act as this tab's decision.
              setRows([]);
              setError('');
              setTab(t.key);
            }}
          >
              <Text style={[S.tabText, tab === t.key && S.tabTextOn]}>
                {t.label}
                {counts ? ` (${counts[t.count]})` : ''}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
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
            title="Could not load the queue"
            message={error}
            onRetry={() => {
              setLoading(true);
              void load();
            }}
          />
        ) : rows.length === 0 ? (
          <Text style={S.empty}>Nothing in this queue.</Text>
        ) : (
          <>
          {error ? <AdminInlineError message={error} onRetry={() => void load()} /> : null}
          {rows.map(r => (
            <View key={`${r.companyId}-${r.submissionId ?? ''}`} style={S.card} testID="queue-row">
              <Text style={S.name}>{r.companyName}</Text>
              <Text style={S.meta}>
                {r.ownerName ?? '—'} · {r.ownerEmail ?? '—'}
              </Text>
              {tab === 'held' && r.holdReason ? <Text style={S.note}>Held: {r.holdReason}</Text> : null}
              {tab === 'approvals' ? (
                <Text style={S.note}>
                  Plan asked for: {r.requestedPlanLabel ?? '—'}
                  {r.approvalNote ? ` · “${r.approvalNote}”` : ''}
                </Text>
              ) : null}
              {tab === 'activations' ? (
                <Text style={S.note}>
                  Wants: {r.activationRequestedPlanLabel ?? '—'}
                  {r.activationNote ? ` · “${r.activationNote}”` : ''}
                </Text>
              ) : null}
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
                    <Pressable onPress={() => setRejecting(r)} style={S.ghost} disabled={busy}>
                      <Text style={[S.ghostText, S.danger]}>Reject</Text>
                    </Pressable>
                    <Pressable onPress={() => approve(r)} style={S.primary} disabled={busy}>
                      <Text style={S.primaryText}>{tab === 'activations' ? 'Activate' : 'Approve'}</Text>
                    </Pressable>
                  </>
                )}
              </View>
            </View>
          ))}
          </>
        )}
      </ScrollView>

      {terms && (
        <PlanTermsSheet
          visible
          title={`${tab === 'activations' ? 'Activate' : 'Approve'} ${terms.companyName}`}
          confirmLabel={tab === 'activations' ? 'Activate' : 'Approve'}
          allowTrial={tab === 'approvals'}
          requestedPlan={tab === 'activations' ? terms.activationRequestedPlan : terms.requestedPlan}
          busy={busy}
          onClose={() => setTerms(null)}
          onConfirm={t => confirmTerms(terms, t)}
        />
      )}

      <Modal visible={!!rejecting} transparent animationType="fade" onRequestClose={() => setRejecting(null)}>
        <View style={S.scrim}>
          <View style={S.sheet}>
            <Text style={S.name}>Reject {rejecting?.companyName}?</Text>
            <Text style={S.meta}>The owner is emailed this reason.</Text>
            <TextInput
              value={reason}
              onChangeText={setReason}
              placeholder="Reason"
              multiline
              style={S.input}
              placeholderTextColor={colors.textTertiary}
            />
            <View style={S.actions}>
              <Pressable onPress={() => setRejecting(null)} style={S.ghost}>
                <Text style={S.ghostText}>Cancel</Text>
              </Pressable>
              <Pressable onPress={confirmReject} style={[S.primary, reason.trim().length < 3 && S.disabled]} disabled={reason.trim().length < 3}>
                <Text style={S.primaryText}>Reject</Text>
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
  name: { ...typography.labelLg, color: colors.neutral900 },
  meta: { ...typography.bodySm, color: colors.neutral600 },
  note: { ...typography.bodySm, color: colors.neutral800 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.xs, marginTop: spacing.xs },
  ghost: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.md, borderWidth: 1, borderColor: colors.neutral200 },
  ghostText: { ...typography.labelMd, color: colors.neutral800 },
  danger: { color: colors.danger },
  primary: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radius.md, backgroundColor: colors.primary },
  primaryText: { ...typography.labelMd, color: colors.textInverse },
  disabled: { opacity: 0.5 },
  scrim: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', padding: spacing.lg },
  sheet: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm },
  input: { minHeight: 80, borderWidth: 1, borderColor: colors.neutral200, borderRadius: radius.md, padding: spacing.sm, ...typography.bodySm, color: colors.neutral900, textAlignVertical: 'top' },
});

export default LaunchQueuesScreen;
