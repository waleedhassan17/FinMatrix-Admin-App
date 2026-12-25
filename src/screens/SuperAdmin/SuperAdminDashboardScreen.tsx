// ═══════════════════════════════════════════════════════
// FinMatrix Admin — Dashboard
// ═══════════════════════════════════════════════════════
// Answers "what do I need to do?" first, then "where do things stand?".
//
//   1. New applications — businesses asking for full access, testers left
//      out; each opens the application with everything needed to decide it.
//   2. Six counts, each opening that slice of the Companies list, and four
//      more: new applications, real businesses, trials starting and held.
//   3. Who signed up most recently, and who to contact.
//
// It used to open with a greeting banner, four stat cards (one about
// subscriptions), a stats bar counting plans, quick actions to "Manage Plans"
// and a drawer that repeated the tab bar underneath it. While plans are
// switched off none of that describes anything an administrator can act on.

import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  StatusBar,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { useAppDispatch, useAppSelector } from '../../hooks/useReduxHooks';
import { THEME } from '../../theme';
import { AdminInlineError, AdminScreenHeader, DataTableRow } from '../../components/admin/AdminUI';
import { LabelPill } from '../../components/admin/CompanyLabel';
import { planAsked } from '../../models/companyLabel';
import { companyStatusLabel } from '../../utils/companyStatus';
import { getAllCompaniesAPI } from '../../networks/billing/superAdminNetwork';
import {
  getApplicationCounts,
  listApplications,
  type ApplicationCounts,
  type ApplicationRow,
} from '../../networks/launch/applicationsNetwork';
import { getTrialCounts, type TrialCounts } from '../../networks/launch/launchNetwork';
import { companyListResponseSerializer } from '../../serializers/superAdminSerializer';
import {
  loadPlatformStats,
  selectPlatformStats,
  selectStatsError,
  selectStatsStatus,
} from './superAdminSlice';

const { colors, radius, spacing, typography, shadows } = THEME;

/** How many waiting applications the dashboard lists before "View all". */
const QUEUE_PREVIEW = 5;

const fmtDate = (iso: string | null | undefined): string =>
  iso
    ? new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
    : '—';

type Queue = {
  items: ApplicationRow[];
  total: number;
  status: 'loading' | 'idle' | 'failed';
  error: string;
};

const SuperAdminDashboardScreen: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigation = useNavigation<NativeStackNavigationProp<any>>();
  const insets = useSafeAreaInsets();
  const stats = useAppSelector(selectPlatformStats);
  const statsStatus = useAppSelector(selectStatsStatus);
  const statsError = useAppSelector(selectStatsError);

  const [queue, setQueue] = useState<Queue>({ items: [], total: 0, status: 'loading', error: '' });
  const [refreshing, setRefreshing] = useState(false);

  // New applications, testers left out, newest first.
  const loadQueue = useCallback(async () => {
    try {
      const res = await listApplications({ status: 'submitted', label: 'customers', limit: QUEUE_PREVIEW });
      setQueue({ items: res.items, total: res.pagination?.total ?? res.items.length, status: 'idle', error: '' });
    } catch (e) {
      setQueue(q => ({
        ...q,
        status: 'failed',
        error: e instanceof Error ? e.message : 'Could not load the applications.',
      }));
    }
  }, []);

  // The launch tiles. Each count loads on its own: one failing shows a dash
  // in its tile, never a zero, and never blanks the others.
  const [launch, setLaunch] = useState<{ apps?: ApplicationCounts; trials?: TrialCounts; real?: number }>({});
  const loadLaunch = useCallback(async () => {
    const [apps, trials, real] = await Promise.allSettled([
      getApplicationCounts(),
      getTrialCounts(),
      getAllCompaniesAPI(1, 1, undefined, undefined, undefined, 'real').then(r => companyListResponseSerializer(r).total),
    ]);
    setLaunch({
      apps: apps.status === 'fulfilled' ? apps.value : undefined,
      trials: trials.status === 'fulfilled' ? trials.value : undefined,
      real: real.status === 'fulfilled' ? real.value : undefined,
    });
  }, []);

  const load = useCallback(async () => {
    await Promise.all([dispatch(loadPlatformStats()), loadQueue(), loadLaunch()]);
  }, [dispatch, loadQueue, loadLaunch]);

  useEffect(() => {
    void load();
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  const openCompanies = (filter?: string) =>
    navigation.navigate('Companies', {
      screen: 'CompanyList',
      params: filter ? { filter } : undefined,
    });

  const openCompany = (c: { id: string; name: string }) =>
    navigation.navigate('Companies', {
      screen: 'CompanyDetail',
      params: { id: c.id, name: c.name },
    });

  const openApplication = (a: ApplicationRow) =>
    navigation.navigate('Applications', {
      screen: 'ApplicationDetail',
      params: { id: a.id, name: a.companyName },
    });

  const launchTiles: { label: string; value: number | undefined; tone?: string; onPress: () => void }[] = [
    {
      label: 'New applications',
      value: launch.apps?.submitted,
      tone: launch.apps?.submitted ? colors.warning : undefined,
      onPress: () => navigation.navigate('Applications', { screen: 'ApplicationList' }),
    },
    {
      label: 'Real businesses',
      value: launch.real,
      tone: colors.success,
      onPress: () => navigation.navigate('Companies', { screen: 'CompanyList', params: { label: 'real' } }),
    },
    {
      label: 'Trials starting soon',
      value: launch.trials?.startingTrials,
      onPress: () => navigation.navigate('Queues', { view: 'starting' }),
    },
    {
      label: 'Held trials',
      value: launch.trials?.heldTrials,
      tone: launch.trials?.heldTrials ? colors.warning : undefined,
      onPress: () => navigation.navigate('Queues', { view: 'held' }),
    },
  ];

  const companies = stats?.companies;
  const counts: { label: string; value: number | undefined; filter?: string; tone?: string }[] = [
    { label: 'Companies', value: companies?.total },
    { label: 'Active', value: companies?.active, filter: 'active', tone: colors.success },
    {
      label: 'Awaiting approval',
      value: companies?.pending,
      filter: 'pending',
      tone: companies?.pending ? colors.warning : undefined,
    },
    { label: 'Suspended', value: companies?.suspended, filter: 'inactive' },
    { label: 'Rejected', value: companies?.rejected, filter: 'rejected' },
    { label: 'New this week', value: companies?.recentWeek },
  ];

  return (
    <SafeAreaView style={S.container} edges={['top']}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.background} />

      <AdminScreenHeader
        title="Dashboard"
        subtitle="Decide applications and see who really uses FinMatrix"
        right={
          <TouchableOpacity
            onPress={onRefresh}
            style={S.iconBtn}
            accessibilityRole="button"
            accessibilityLabel="Refresh"
          >
            <Feather name="refresh-cw" size={18} color={colors.primary} />
          </TouchableOpacity>
        }
      />

      <ScrollView
        contentContainerStyle={[S.content, { paddingBottom: insets.bottom + spacing.lg }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
        }
      >
        {/* 1 ── The queue ─────────────────────────────────────────── */}
        <View style={S.card}>
          <View style={S.cardHead}>
            <View style={S.flex}>
              <Text style={S.cardTitle}>New applications</Text>
              <Text style={S.cardSub}>
                {queue.status === 'loading'
                  ? 'Loading…'
                  : queue.status === 'failed' && queue.items.length === 0
                    ? 'The queue could not be checked'
                    : queue.total > 0
                      ? `${queue.total} ${queue.total === 1 ? 'business is' : 'businesses are'} waiting · testers left out`
                      : 'Nothing is waiting for a decision'}
              </Text>
            </View>
            {queue.total > 0 && (
              <TouchableOpacity
                onPress={() => navigation.navigate('Applications', { screen: 'ApplicationList' })}
                accessibilityRole="button"
              >
                <Text style={S.link}>{queue.total > QUEUE_PREVIEW ? 'View all' : 'Applications'}</Text>
              </TouchableOpacity>
            )}
          </View>

          {queue.status === 'loading' ? (
            <ActivityIndicator color={colors.primary} style={S.loader} />
          ) : queue.status === 'failed' && queue.items.length === 0 ? (
            // Never "All caught up" on a failed load. A refresh that fails
            // keeps the applications already listed.
            <View style={S.inlineError}>
              <AdminInlineError message={queue.error} onRetry={() => void loadQueue()} />
            </View>
          ) : queue.items.length === 0 ? (
            <View style={S.inlineState}>
              <Feather name="check-circle" size={18} color={colors.success} />
              <Text style={S.muted}>
                All caught up. Applications from businesses appear here the moment they are sent.
              </Text>
            </View>
          ) : (
            queue.items.map((a, i) => (
              <TouchableOpacity
                key={a.id}
                style={[S.queueRow, i > 0 && S.divider]}
                onPress={() => openApplication(a)}
                accessibilityRole="button"
                accessibilityLabel={`Open the application from ${a.companyName}`}
              >
                <View style={S.flex}>
                  <View style={S.nameRow}>
                    <Text style={S.queueName} numberOfLines={1}>{a.companyName}</Text>
                    <LabelPill row={a} />
                  </View>
                  <Text style={S.queueMeta} numberOfLines={1}>
                    {[a.stageLabel, planAsked(a.requestedPlan, a.requestedPlanLabel), a.sizeSummary]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                  <Text style={S.queueDate}>
                    {[a.contactName ?? a.ownerName, a.contactPhone].filter(Boolean).join(' · ')}
                    {' · '}Received {fmtDate(a.createdAt)}
                  </Text>
                </View>
                <Feather name="chevron-right" size={18} color={colors.textTertiary} />
              </TouchableOpacity>
            ))
          )}
        </View>

        {/* 2 ── Where things stand ────────────────────────────────── */}
        {statsError && !stats ? (
          <View style={S.card}>
            <View style={S.inlineError}>
              <AdminInlineError message={statsError} onRetry={() => void dispatch(loadPlatformStats())} />
            </View>
          </View>
        ) : (
          <View style={S.countGrid}>
            {counts.map(item => (
              <TouchableOpacity
                key={item.label}
                style={S.countCell}
                onPress={() => openCompanies(item.filter)}
                accessibilityRole="button"
                accessibilityLabel={`${item.label}: ${item.value ?? 0}`}
              >
                <Text style={S.countLabel} numberOfLines={1}>{item.label}</Text>
                {statsStatus === 'loading' && !stats ? (
                  <ActivityIndicator size="small" color={colors.primary} style={S.countLoader} />
                ) : (
                  <Text style={[S.countValue, item.tone ? { color: item.tone } : null]}>
                    {(item.value ?? 0).toLocaleString('en-US')}
                  </Text>
                )}
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* 2b ── Applications and trials ────────────────────────────── */}
        <View style={S.countGrid} testID="launch-tiles">
          {launchTiles.map(t => (
            <TouchableOpacity
              key={t.label}
              style={S.countCell}
              onPress={t.onPress}
              accessibilityRole="button"
              accessibilityLabel={`${t.label}: ${t.value ?? 'not loaded'}`}
            >
              <Text style={S.countLabel} numberOfLines={1}>{t.label}</Text>
              <Text style={[S.countValue, t.tone ? { color: t.tone } : null]}>
                {t.value === undefined ? '—' : t.value.toLocaleString('en-US')}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* 3 ── Recent sign-ups ───────────────────────────────────── */}
        {stats && stats.recentRegistrations.length > 0 && (
          <View style={S.card}>
            <View style={S.cardHead}>
              <Text style={[S.cardTitle, S.flex]}>Recent sign-ups</Text>
              <TouchableOpacity onPress={() => openCompanies()} accessibilityRole="button">
                <Text style={S.link}>All companies</Text>
              </TouchableOpacity>
            </View>
            {stats.recentRegistrations.map((r, i) => (
              <DataTableRow
                key={r.id}
                initials={r.name}
                title={r.name}
                meta={
                  [r.ownerName, r.ownerEmail ?? r.email].filter(Boolean).join(' · ') ||
                  (r.industry ?? '—')
                }
                status={r.status}
                statusLabel={companyStatusLabel(r.status, r)}
                onPress={() => openCompany(r)}
                last={i === stats.recentRegistrations.length - 1}
              />
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const S = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, gap: spacing.md },
  flex: { flex: 1, minWidth: 0 },
  iconBtn: { padding: spacing.xxs },

  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    ...shadows.card,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  cardTitle: { ...typography.labelLg, color: colors.textPrimary },
  cardSub: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  link: { ...typography.labelMd, color: colors.primary },

  loader: { paddingVertical: spacing.lg },
  inlineState: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
  },
  muted: { ...typography.bodySm, color: colors.textSecondary, flex: 1 },
  inlineError: { paddingHorizontal: spacing.md },

  queueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  divider: { borderTopWidth: 1, borderTopColor: colors.borderLight },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  queueName: { ...typography.labelLg, color: colors.textPrimary, flexShrink: 1 },
  queueMeta: { ...typography.bodySm, color: colors.textSecondary, marginTop: 2 },
  queueDate: { ...typography.caption, color: colors.textTertiary, marginTop: 2 },

  countGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  countCell: {
    // Two per row: (100% - one gap) / 2, expressed as a flex basis.
    flexGrow: 1,
    flexBasis: '45%',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    ...shadows.card,
  },
  countLabel: { ...typography.caption, color: colors.textSecondary },
  countValue: {
    ...typography.h2,
    color: colors.textPrimary,
    marginTop: spacing.xxs,
    fontVariant: ['tabular-nums'],
  },
  countLoader: { alignSelf: 'flex-start', marginTop: spacing.xs },
});

export default SuperAdminDashboardScreen;
