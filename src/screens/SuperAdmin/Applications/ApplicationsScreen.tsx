// ═══════════════════════════════════════════════════════
// FinMatrix Admin (app) — Applications for full access
// ═══════════════════════════════════════════════════════
// Businesses asking to be switched on with no payment gateway: at sign-up, or
// during or after a free trial or a plan. Each row says what the business
// told us (size, volume, who to call), so a real business stands out from a
// tester at a glance. Testers are left out unless chosen. Mirrors the admin
// web console's Applications page.

import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  AdminEmptyState,
  AdminErrorState,
  AdminInlineError,
  AdminScreenHeader,
  FilterChip,
} from '../../../components/admin/AdminUI';
import { LabelPill } from '../../../components/admin/CompanyLabel';
import { planAsked } from '../../../models/companyLabel';
import type { ApplicationsStackParamList } from '../../../navigators/ApplicationsStackNavigator';
import {
  getApplicationCounts,
  listApplications,
  type ApplicationCounts,
  type ApplicationLabelFilter,
  type ApplicationRow,
  type ApplicationStatus,
} from '../../../networks/launch/applicationsNetwork';
import { THEME } from '../../../theme';

const { colors, radius, spacing, typography } = THEME;

const STATUSES: Array<{ value: ApplicationStatus; label: string; count: keyof ApplicationCounts }> = [
  { value: 'submitted', label: 'New', count: 'submitted' },
  { value: 'approved', label: 'Approved', count: 'approved' },
  { value: 'rejected', label: 'Rejected', count: 'rejected' },
];
const LABELS: Array<{ value: ApplicationLabelFilter; label: string; count?: keyof ApplicationCounts }> = [
  { value: 'customers', label: 'All businesses' },
  { value: 'real', label: 'Real businesses', count: 'submittedReal' },
  { value: 'unreviewed', label: 'Not reviewed', count: 'submittedUnreviewed' },
  { value: 'tester', label: 'Testers', count: 'submittedTesters' },
];
const SEARCH_DEBOUNCE_MS = 350;

const fmtDate = (iso: string | null): string =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

const ApplicationsScreen: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<ApplicationsStackParamList>>();
  const [status, setStatus] = useState<ApplicationStatus>('submitted');
  const [label, setLabel] = useState<ApplicationLabelFilter>('customers');
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<ApplicationRow[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<ApplicationCounts | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const next = text.trim();
    if (next === search) return;
    const t = setTimeout(() => setSearch(next), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [text, search]);

  const load = useCallback(async () => {
    try {
      const [list, c] = await Promise.all([
        listApplications({ status, label, search: search || undefined }),
        getApplicationCounts(),
      ]);
      setRows(list.items);
      setTotal(list.pagination?.total ?? list.items.length);
      setCounts(c);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [status, label, search]);

  // On focus as well as on a filter change: a decision on the detail screen
  // moves the row and the counts.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const choose = (next: { status?: ApplicationStatus; label?: ApplicationLabelFilter }) => {
    setLoading(true);
    // The last filter's rows must not stand in for this one's while it loads.
    setRows([]);
    if (next.status) setStatus(next.status);
    if (next.label) setLabel(next.label);
  };

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  };

  const empty = search
    ? `No application matches “${search}”.`
    : status === 'submitted'
      ? label === 'tester'
        ? 'No tester is waiting.'
        : 'No business is waiting for a decision.'
      : `No ${status} applications here yet.`;

  return (
    <SafeAreaView style={S.container} edges={['top']}>
      <AdminScreenHeader
        title="Applications"
        subtitle={status === 'submitted' ? `${total} waiting · testers left out unless chosen` : `${total} ${status}`}
      />

      <View style={S.searchWrap}>
        <Feather name="search" size={16} color={colors.textTertiary} />
        <TextInput
          style={S.searchInput}
          value={text}
          onChangeText={setText}
          placeholder="Business, contact, phone or owner email"
          placeholderTextColor={colors.textTertiary}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          accessibilityLabel="Search applications"
        />
        {text.length > 0 && (
          <TouchableOpacity onPress={() => setText('')} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear search">
            <Feather name="x" size={16} color={colors.textTertiary} />
          </TouchableOpacity>
        )}
      </View>

      <View style={S.filtersRow}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={S.filters}>
          {STATUSES.map(s => (
            <FilterChip
              key={s.value}
              label={s.label}
              active={status === s.value}
              onPress={() => choose({ status: s.value })}
              count={counts?.[s.count]}
            />
          ))}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={S.filters}>
          {LABELS.map(l => (
            <FilterChip
              key={l.value}
              label={l.label}
              active={label === l.value}
              onPress={() => choose({ label: l.value })}
              count={status === 'submitted' && l.count ? counts?.[l.count] : undefined}
            />
          ))}
        </ScrollView>
      </View>

      {loading && rows.length === 0 ? (
        <View style={S.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : error && rows.length === 0 ? (
        <AdminErrorState title="Could not load applications" message={error} onRetry={onRefresh} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={a => a.id}
          contentContainerStyle={S.list}
          ListHeaderComponent={error ? <AdminInlineError message={error} onRetry={onRefresh} /> : null}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
          ListEmptyComponent={<AdminEmptyState icon="clipboard" title="Nothing here" message={empty} />}
          renderItem={({ item: a }) => (
            <TouchableOpacity
              style={S.card}
              onPress={() => navigation.navigate('ApplicationDetail', { id: a.id, name: a.companyName })}
              accessibilityRole="button"
              accessibilityLabel={`Open the application from ${a.companyName}`}
              testID="application-row"
            >
              <View style={S.nameRow}>
                <Text style={S.name} numberOfLines={1}>
                  {a.companyName}
                </Text>
                <LabelPill row={a} />
              </View>
              <Text style={S.meta} numberOfLines={1}>
                {[a.stageLabel, planAsked(a.requestedPlan, a.requestedPlanLabel)].filter(Boolean).join(' · ')}
              </Text>
              <Text style={S.body} numberOfLines={2}>
                {a.detailsGiven
                  ? [a.sizeSummary, a.volumeSummary].filter(Boolean).join(' · ') || 'No size given'
                  : 'Details not given'}
              </Text>
              <View style={S.footRow}>
                <Text style={S.meta} numberOfLines={1}>
                  {[a.contactName ?? a.ownerName, a.contactPhone ?? a.ownerEmail].filter(Boolean).join(' · ') || '—'}
                </Text>
                <Text style={S.date}>{fmtDate(status === 'submitted' ? a.createdAt : (a.decidedAt ?? a.createdAt))}</Text>
              </View>
            </TouchableOpacity>
          )}
        />
      )}
    </SafeAreaView>
  );
};

const S = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.sm,
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  searchInput: { flex: 1, ...typography.bodyMd, color: colors.textPrimary, paddingVertical: spacing.xs },
  filtersRow: { paddingTop: spacing.xs },
  filters: { gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.xxs, alignItems: 'center' },
  list: { padding: spacing.md, gap: spacing.sm, paddingBottom: spacing.xxl },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.xxs,
    borderWidth: 1,
    borderColor: colors.border,
  },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  name: { ...typography.labelLg, color: colors.textPrimary, flexShrink: 1 },
  meta: { ...typography.bodySm, color: colors.textSecondary, flexShrink: 1 },
  body: { ...typography.bodySm, color: colors.textPrimary },
  footRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  date: { ...typography.caption, color: colors.textTertiary },
});

export default ApplicationsScreen;
