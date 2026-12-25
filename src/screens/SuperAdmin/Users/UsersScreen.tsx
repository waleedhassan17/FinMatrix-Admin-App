// ═══════════════════════════════════════════════════════
// FinMatrix Admin (app) — Users: suspend and reactivate
// ═══════════════════════════════════════════════════════
// Every login across every company, found by name, email, username, phone or
// company. Suspend asks for a reason (emailed to them) and signs them out
// everywhere at once; they cannot sign in until someone reactivates them.
// Someone scheduled for deletion shows the date and nothing to tap: restoring
// or deleting is done in the admin console, which this screen links to.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Linking,
  Modal,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  AdminBackButton,
  AdminEmptyState,
  AdminErrorState,
  AdminInlineError,
  AdminScreenHeader,
  FilterChip,
  StatusPill,
  type AdminBackNav,
} from '../../../components/admin/AdminUI';
import { reactivateUser, searchUsers, suspendUser, type AdminUser } from '../../../networks/launch/usersNetwork';
import { THEME } from '../../../theme';
// Web-safe: react-native's Alert does nothing in the web build.
import { Alert } from '../../../utils/alert';
import { deletionHoldsAccount, deletionLabel, deletionTone } from '../../../utils/companyStatus';
import { consoleLink } from '../../../utils/consoleUrl';

const { colors, radius, spacing, typography } = THEME;

const PAGE_SIZE = 25;
/** Long enough that typing a name is one request, not one per letter. */
const SEARCH_DEBOUNCE_MS = 350;

export const SUSPEND_REASONS = [
  'Asked by their company',
  'Left the company',
  'Suspicious activity',
  'Policy violation',
  'Shared login',
];

const fmtDate = (iso: string | null): string => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : '—';
};

const contactOf = (u: AdminUser) => u.email ?? u.username ?? u.phone ?? '—';

// ── One person ────────────────────────────────────────
const UserCard: React.FC<{
  user: AdminUser;
  busy: boolean;
  onSuspend: () => void;
  onReactivate: () => void;
}> = ({ user, busy, onSuspend, onReactivate }) => {
  const d = user.deletion;
  const held = !!d && deletionHoldsAccount(d);
  const companies = (user.memberships ?? []).map(m => `${m.companyName} (${m.role})`).join(' · ');

  return (
    <View style={S.card} testID="user-row">
      <View style={S.cardTop}>
        <View style={S.cardText}>
          <Text style={S.name} numberOfLines={1}>
            {user.displayName}
          </Text>
          <Text style={S.meta} numberOfLines={1}>
            {contactOf(user)}
          </Text>
        </View>
        {held && d ? (
          <StatusPill status={deletionTone(d)} label={deletionLabel(d)} />
        ) : user.suspendedAt ? (
          <StatusPill status="suspended" label="Suspended" />
        ) : user.isActive ? (
          <StatusPill status="active" label="Active" />
        ) : (
          <StatusPill status="inactive" label="Disabled by owner" />
        )}
      </View>
      {companies ? (
        <Text style={S.meta} numberOfLines={2}>
          {companies}
        </Text>
      ) : null}
      {user.suspendedAt && !held ? (
        <Text style={S.meta} numberOfLines={2}>
          Suspended {fmtDate(user.suspendedAt)}
          {user.suspensionReason ? `: ${user.suspensionReason}` : ''}
        </Text>
      ) : null}

      {held && d ? (
        <>
          <Text style={S.note}>
            {d.status === 'failed'
              ? `The deletion did not finish${d.error ? `: ${d.error}` : '.'} They stay locked until it is restored or tried again.`
              : d.purgeAfter
                ? `Locked and scheduled for deletion on ${fmtDate(d.purgeAfter)}. Restore them in the admin console any time before then.`
                : 'Being deleted now.'}
          </Text>
          <View style={S.actions}>
            <TouchableOpacity
              style={[S.btn, S.btnSecondary]}
              onPress={() => Linking.openURL(consoleLink(`/users?q=${encodeURIComponent(user.email ?? user.username ?? '')}`))}
              accessibilityRole="button"
            >
              <Text style={S.btnSecondaryText}>Open in admin console</Text>
            </TouchableOpacity>
          </View>
        </>
      ) : user.role === 'super_admin' ? null : (
        <View style={S.actions}>
          {user.suspendedAt ? (
            <TouchableOpacity
              style={[S.btn, S.btnPrimary, busy && S.disabled]}
              onPress={onReactivate}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={`Reactivate ${user.displayName}`}
            >
              <Text style={S.btnPrimaryText}>Reactivate</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[S.btn, S.btnSecondary, busy && S.disabled]}
              onPress={onSuspend}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={`Suspend ${user.displayName}`}
            >
              <Text style={S.btnDangerText}>Suspend</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
};

// ── Screen ────────────────────────────────────────────
// Opened from More, so it carries a back arrow.
const UsersScreen: React.FC<{ navigation?: AdminBackNav }> = ({ navigation }) => {
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<AdminUser[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  // Said on the screen, not in an alert: with no rows, an alert left
  // "No users found" behind it, which would read as fact.
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [suspending, setSuspending] = useState<AdminUser | null>(null);
  const [reason, setReason] = useState('');
  // Only the newest search may fill the list: a slow earlier one must not
  // overwrite it.
  const latest = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [text]);

  // State is set only once the request settles, so the effect that runs a
  // new search sets nothing synchronously.
  const load = useCallback(
    (nextPage = 1) => {
      const ticket = ++latest.current;
      return searchUsers({ q: q || undefined, page: nextPage, limit: PAGE_SIZE })
        .then(r => {
          if (ticket !== latest.current) return;
          setRows(prev => (nextPage === 1 ? r.items : [...prev, ...r.items]));
          setPage(nextPage);
          setPages(r.pagination?.pages ?? 1);
          setError('');
        })
        .catch((e: unknown) => {
          if (ticket === latest.current) setError((e as Error).message);
        })
        .finally(() => {
          if (ticket !== latest.current) return;
          setLoading(false);
          setLoadingMore(false);
        });
    },
    [q],
  );

  useEffect(() => {
    void load(1);
  }, [load]);

  const loadMore = () => {
    if (loading || loadingMore || page >= pages) return;
    setLoadingMore(true);
    void load(page + 1);
  };

  const refresh = () => {
    setLoading(true);
    void load(1);
  };

  const suspend = async () => {
    const u = suspending;
    if (!u) return;
    setSuspending(null);
    setBusyId(u.id);
    try {
      await suspendUser(u.id, reason.trim());
      Alert.alert('User suspended', `${u.displayName} is signed out everywhere and cannot sign in until you reactivate them.`);
      await load(1);
    } catch (e) {
      Alert.alert('Could not suspend', (e as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const reactivate = (u: AdminUser) =>
    Alert.alert(`Reactivate ${u.displayName}?`, 'They can sign in again straight away. We email them.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reactivate',
        onPress: async () => {
          setBusyId(u.id);
          try {
            await reactivateUser(u.id);
            Alert.alert('User reactivated', `${u.displayName} can sign in again.`);
            await load(1);
          } catch (e) {
            Alert.alert('Could not reactivate', (e as Error).message);
          } finally {
            setBusyId(null);
          }
        },
      },
    ]);

  const canSuspend = reason.trim().length >= 3;

  return (
    <SafeAreaView style={S.container} edges={['top']}>
      <AdminScreenHeader
        left={<AdminBackButton navigation={navigation} />}
        title="Users"
        subtitle="Suspend or reactivate a login"
      />
      <View style={S.searchWrap}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Name, email, username, phone or company"
          placeholderTextColor={colors.textTertiary}
          autoCapitalize="none"
          autoCorrect={false}
          style={S.search}
          accessibilityLabel="Search users"
        />
      </View>

      {loading && rows.length === 0 ? (
        <View style={S.centered}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : error && rows.length === 0 ? (
        <AdminErrorState title="Could not load users" message={error} onRetry={refresh} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={u => u.id}
          contentContainerStyle={S.list}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} tintColor={colors.primary} />}
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          ListHeaderComponent={error ? <AdminInlineError message={error} onRetry={refresh} /> : null}
          ListEmptyComponent={<AdminEmptyState icon="users" title="No users found" message={q ? 'Try another search.' : undefined} />}
          ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.primary} /> : null}
          renderItem={({ item }) => (
            <UserCard
              user={item}
              busy={busyId === item.id}
              onSuspend={() => {
                setReason('');
                setSuspending(item);
              }}
              onReactivate={() => reactivate(item)}
            />
          )}
        />
      )}

      {/* The reason is emailed to them and audited, so it is a real input. */}
      <Modal visible={!!suspending} transparent animationType="fade" onRequestClose={() => setSuspending(null)}>
        <View style={S.scrim}>
          <View style={S.sheet}>
            <Text style={S.sheetTitle}>Suspend {suspending?.displayName}?</Text>
            <Text style={S.sheetBody}>
              They are signed out everywhere at once and cannot sign in until you reactivate them. Nothing is deleted.
              We email them the reason.
            </Text>
            <View style={S.reasons}>
              {SUSPEND_REASONS.map(r => (
                <FilterChip key={r} label={r} active={reason === r} onPress={() => setReason(r)} />
              ))}
            </View>
            <TextInput
              value={reason}
              onChangeText={setReason}
              placeholder="Pick one above, or write the reason"
              placeholderTextColor={colors.textTertiary}
              multiline
              style={S.input}
              accessibilityLabel="Reason"
            />
            <View style={S.sheetActions}>
              <TouchableOpacity style={[S.btn, S.btnSecondary, S.grow]} onPress={() => setSuspending(null)} accessibilityRole="button">
                <Text style={S.btnSecondaryText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[S.btn, S.btnDanger, S.grow, !canSuspend && S.disabled]}
                onPress={() => void suspend()}
                disabled={!canSuspend}
                accessibilityRole="button"
                accessibilityLabel="Confirm suspend"
              >
                <Text style={S.btnPrimaryText}>Suspend</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const S = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  searchWrap: { paddingHorizontal: spacing.md, paddingTop: spacing.sm },
  search: {
    minHeight: 48,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    ...typography.bodyMd,
    color: colors.textPrimary,
  },
  list: { padding: spacing.md, gap: spacing.sm, paddingBottom: spacing.xxl },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.xxs,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  cardText: { flex: 1, minWidth: 0 },
  name: { ...typography.labelLg, color: colors.textPrimary },
  meta: { ...typography.bodySm, color: colors.textSecondary },
  note: { ...typography.bodySm, color: colors.textPrimary, marginTop: spacing.xs },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.xs, marginTop: spacing.xs },
  btn: { minHeight: 48, paddingHorizontal: spacing.md, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  btnPrimary: { backgroundColor: colors.primary },
  btnPrimaryText: { ...typography.labelLg, color: colors.textInverse },
  btnSecondary: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  btnSecondaryText: { ...typography.labelLg, color: colors.textPrimary },
  btnDanger: { backgroundColor: colors.danger },
  btnDangerText: { ...typography.labelLg, color: colors.danger },
  grow: { flex: 1 },
  disabled: { opacity: 0.5 },
  scrim: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', padding: spacing.lg },
  sheet: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm },
  sheetTitle: { ...typography.h4, color: colors.textPrimary },
  sheetBody: { ...typography.bodySm, color: colors.textSecondary },
  reasons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  input: {
    minHeight: 80,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.sm,
    ...typography.bodySm,
    color: colors.textPrimary,
    textAlignVertical: 'top',
  },
  sheetActions: { flexDirection: 'row', gap: spacing.sm },
});

export default UsersScreen;
