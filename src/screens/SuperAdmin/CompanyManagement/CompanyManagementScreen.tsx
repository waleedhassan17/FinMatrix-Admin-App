// ═══════════════════════════════════════════════════════
// FinMatrix — Company Management Screen (Super Admin)
// ═══════════════════════════════════════════════════════
// Labels: every company is a real business, a tester (from the testing phase)
// or not reviewed yet. The label chips filter on it; Select picks companies
// and a bar at the bottom marks them in one go, after a confirm.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Modal,
  TextInput,
  ActivityIndicator,
  Animated,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  RefreshControl,
} from 'react-native';
import { Alert } from '../../../utils/alert';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { CompaniesStackParamList } from '../../../navigators/CompaniesStackNavigator';

import { useAppDispatch, useAppSelector } from '../../../hooks/useReduxHooks';
import { THEME, statusStyle } from '../../../theme';
import PlanTermsSheet from '../../../components/PlanTermsSheet';
import type { PlanTerms } from '../../../networks/billing/superAdminNetwork';
import { BILLING_DISABLED_BUILD } from '../../../utils/featureFlags';
import {
  companyStage,
  companyStatusLabel,
  deletionHoldsAccount,
  deletionLabel,
  deletionTone,
} from '../../../utils/companyStatus';
import {
  AdminScreenHeader,
  AdminEmptyState,
  AdminErrorState,
  AdminInlineError,
  FilterChip,
} from '../../../components/admin/AdminUI';
import { LabelPill } from '../../../components/admin/CompanyLabel';
import {
  COMPANY_LABEL_TEXT,
  isCompanyLabel,
  labelConfirmText,
  labelOf,
  type CompanyLabel,
} from '../../../models/companyLabel';
import { setCompanyLabels } from '../../../networks/launch/applicationsNetwork';

// Design-system tokens (see src/theme/theme.ts).
const { colors, radius, shadows, spacing, typography } = THEME;
import {
  loadCompanies,
  loadPlatformStats,
  updateCompanyStatusLocal,
  setCompaniesFilter,
  setCompaniesTrial,
  setCompaniesSearch,
  setCompaniesLabel,
  setCompanyLabelsLocal,
  selectCompaniesLabel,
  selectCompanies,
  selectCompaniesTotal,
  selectCompaniesStatus,
  selectCompaniesFilter,
  selectCompaniesTrial,
  selectCompaniesSearch,
  selectCompaniesError,
  selectPlatformStats,
  type CompanyListItem,
} from '../superAdminSlice';

// Labelled for the decision, not the database value — the same words as the
// admin web console.
const FILTERS = [
  { label: 'All', value: 'all' },
  { label: 'Awaiting approval', value: 'pending' },
  { label: 'Active', value: 'active' },
  { label: 'Suspended or inactive', value: 'inactive' },
  { label: 'Rejected', value: 'rejected' },
];

/** Long enough that typing a name is one request, not one per letter. */
const SEARCH_DEBOUNCE_MS = 350;

// The server takes ?isTrial=true|false and ignores anything else; `all` means
// send no param, matching how the status filter treats 'all'.
const TRIAL_FILTERS: { label: string; value: boolean | undefined }[] = [
  { label: 'All', value: undefined },
  { label: 'On trial', value: true },
  { label: 'Never on trial', value: false },
];

// The label chips, most useful first. 'all' sends no label.
const LABEL_FILTERS: { label: string; value: CompanyLabel | 'all' }[] = [
  { label: 'All', value: 'all' },
  { label: 'Real businesses', value: 'real' },
  { label: 'Not reviewed', value: 'unreviewed' },
  { label: 'Testers', value: 'tester' },
];

const REJECT_REASONS = [
  'Incomplete documentation',
  'Invalid business information',
  'Duplicate registration',
  'Policy violation',
  'Suspicious activity',
];

/** Why a company is suspended; each reaches the owner verbatim (as on its page). */
const SUSPEND_REASONS = [
  'Payment overdue',
  'Suspicious activity',
  'Policy violation',
  'Asked by the owner',
  'Under review',
];

type ReviewAction = 'approve' | 'reject' | 'suspend' | 'reactivate' | 'activatePlan';


// ── Review Modal ──────────────────────────────────────
const ReviewModal: React.FC<{
  visible: boolean;
  company: CompanyListItem | null;
  onClose: () => void;
  // These settle when the decision has actually been made, so the modal can
  // stop its spinner even when the parent keeps it open after a failure.
  onApprove: () => Promise<void>;
  onReject: (reason: string) => Promise<void>;
  /** Suspend: everyone signed out at once; the reason is emailed to the owner. */
  onSuspend: (reason: string) => Promise<void>;
  /** A suspended company, back exactly as it was. */
  onReactivate: () => Promise<void>;
  /** A company whose plan ended: opens the plan sheet. */
  onActivatePlan: () => Promise<void>;
}> = ({ visible, company, onClose, onApprove, onReject, onSuspend, onReactivate, onActivatePlan }) => {
  const [tab, setTab] = useState<'info' | 'action'>('info');
  const [action, setAction] = useState<ReviewAction | null>(null);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const scaleAnim = useRef(new Animated.Value(0.9)).current;

  useEffect(() => {
    if (visible) {
      setTab('info');
      setAction(null);
      setReason('');
      setSubmitting(false);
      Animated.spring(scaleAnim, { toValue: 1, tension: 70, friction: 10, useNativeDriver: true }).start();
    } else {
      scaleAnim.setValue(0.9);
    }
  }, [visible]);

  if (!company) return null;

  const cfg = statusStyle(company.status);
  // Normalize status onto the canonical model to pick the available actions.
  // A never-submitted company is 'pending' here: it needs the same decision.
  const norm = companyStage(company.status);
  // Waiting to be deleted (or a deletion that failed): restored in the admin
  // console, and the server refuses any status change meanwhile.
  const held = deletionHoldsAccount(company.deletion);
  const needsReason = action === 'reject' || action === 'suspend';

  const handleSubmit = async () => {
    if (needsReason && reason.trim().length < 3) {
      Alert.alert('Reason needed', 'Give a reason of at least 3 characters. The owner is emailed it.');
      return;
    }
    setSubmitting(true);
    try {
      if (action === 'approve') await onApprove();
      else if (action === 'reject') await onReject(reason.trim());
      else if (action === 'suspend') await onSuspend(reason.trim());
      else if (action === 'reactivate') await onReactivate();
      else if (action === 'activatePlan') await onActivatePlan();
    } finally {
      // On success the parent closes the modal and the `visible` effect resets
      // this anyway. On failure the modal stays open, and without this it stayed
      // open on a spinner that never stopped.
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={S.modalOverlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Animated.View style={[S.modal, { transform: [{ scale: scaleAnim }] }]}>
          {/* Modal Header */}
          <LinearGradient colors={[colors.primary, colors.primaryDark]} style={S.modalHeader}>
            <View style={S.modalAvatar}>
              <Text style={S.modalAvatarText}>{company.name.slice(0, 2).toUpperCase()}</Text>
            </View>
            <View style={S.modalHeaderInfo}>
              <Text style={S.modalCompanyName} numberOfLines={1}>{company.name}</Text>
              <Text style={S.modalIndustry}>{company.industry ?? 'General'}</Text>
            </View>
            <View style={[S.modalStatusBadge, { backgroundColor: cfg.bg }]}>
              <Text style={[S.modalStatusText, { color: cfg.fg }]}>
                {companyStatusLabel(company.status, company)}
              </Text>
            </View>
          </LinearGradient>

          {/* Tabs */}
          <View style={S.modalTabs}>
            {(['info', 'action'] as const).map(t => (
              <TouchableOpacity
                key={t}
                style={[S.modalTab, tab === t && S.modalTabActive]}
                onPress={() => setTab(t)}
              >
                <Text style={[S.modalTabText, tab === t && S.modalTabTextActive]}>
                  {t === 'info' ? 'Company Info' : 'Take Action'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {tab === 'info' ? (
            <ScrollView style={S.modalContent} showsVerticalScrollIndicator={false}>
              {/* The owner first: they are who an administrator calls. */}
              <InfoRow icon="user" label="Owner" value={company.ownerName ?? 'N/A'} />
              <InfoRow
                icon="mail"
                label="Owner email"
                value={company.ownerEmail ?? company.email ?? 'N/A'}
              />
              <InfoRow
                icon="phone"
                label="Phone"
                value={company.ownerPhone ?? company.phone ?? 'N/A'}
              />
              <InfoRow icon="users" label="Team" value={String(company.memberCount)} />
              {!BILLING_DISABLED_BUILD && (
                <InfoRow icon="credit-card" label="Current Plan" value={company.planName ?? 'No Plan'} />
              )}
              <InfoRow
                icon="calendar"
                label="Registered"
                value={new Date(company.createdAt).toLocaleDateString('en-US', {
                  year: 'numeric', month: 'short', day: 'numeric',
                })}
              />
              {company.rejectionReason && (
                <View style={S.rejectionBox}>
                  <Text style={S.rejectionLabel}>Rejection reason</Text>
                  <Text style={S.rejectionText}>{company.rejectionReason}</Text>
                </View>
              )}
            </ScrollView>
          ) : (
            <ScrollView style={S.modalContent} showsVerticalScrollIndicator={false}>
              {held && company.deletion ? (
                <Text style={S.actionPrompt}>
                  {company.deletion.status === 'failed'
                    ? 'Its deletion did not finish, and it stays locked. Restore it or try again in the admin console.'
                    : company.deletion.purgeAfter
                      ? `${deletionLabel(company.deletion)}. Everyone is signed out. Restore it in the admin console any time before then.`
                      : 'It is being deleted now.'}
                </Text>
              ) : (
              <>
              <Text style={S.actionPrompt}>Select an action for this company:</Text>

              {/* Approve — for pending or previously-rejected companies. */}
              {(norm === 'pending' || norm === 'rejected') && (
                <TouchableOpacity
                  style={[S.actionOption, action === 'approve' && S.actionOptionActive]}
                  onPress={() => setAction('approve')}
                >
                  <View style={[S.actionOptionIcon, { backgroundColor: colors.successLighter }]}>
                    <Feather name="check-circle" size={20} color={THEME.colors.success} />
                  </View>
                  <View style={S.actionOptionInfo}>
                    <Text style={S.actionOptionTitle}>{norm === 'rejected' ? 'Re-approve Company' : 'Approve Company'}</Text>
                    <Text style={S.actionOptionDesc}>Grant full access; the owner can log in immediately</Text>
                  </View>
                  {action === 'approve' && <Feather name="check" size={18} color={THEME.colors.secondary} />}
                </TouchableOpacity>
              )}

              {/* Reject — for pending companies. */}
              {norm === 'pending' && (
                <TouchableOpacity
                  style={[S.actionOption, action === 'reject' && S.actionOptionActive]}
                  onPress={() => setAction('reject')}
                >
                  <View style={[S.actionOptionIcon, { backgroundColor: colors.dangerLighter }]}>
                    <Feather name="x-circle" size={20} color={THEME.colors.danger} />
                  </View>
                  <View style={S.actionOptionInfo}>
                    <Text style={S.actionOptionTitle}>Reject Application</Text>
                    <Text style={S.actionOptionDesc}>Deny access with a reason</Text>
                  </View>
                  {action === 'reject' && <Feather name="check" size={18} color={THEME.colors.secondary} />}
                </TouchableOpacity>
              )}

              {/* Suspend — for active companies (signs everyone out at once). */}
              {norm === 'active' && (
                <TouchableOpacity
                  style={[S.actionOption, action === 'suspend' && S.actionOptionActive]}
                  onPress={() => {
                    setReason('');
                    setAction('suspend');
                  }}
                >
                  <View style={[S.actionOptionIcon, { backgroundColor: colors.warningLighter }]}>
                    <Feather name="pause-circle" size={20} color={THEME.colors.warning} />
                  </View>
                  <View style={S.actionOptionInfo}>
                    <Text style={S.actionOptionTitle}>Suspend company</Text>
                    <Text style={S.actionOptionDesc}>Everyone is signed out at once; nothing is deleted</Text>
                  </View>
                  {action === 'suspend' && <Feather name="check" size={18} color={THEME.colors.secondary} />}
                </TouchableOpacity>
              )}

              {/* Inactive: a suspension is reactivated; a plan that ended needs a plan. */}
              {norm === 'inactive' && (
                <TouchableOpacity
                  style={[
                    S.actionOption,
                    (action === 'reactivate' || action === 'activatePlan') && S.actionOptionActive,
                  ]}
                  onPress={() => setAction(company.suspendedAt ? 'reactivate' : 'activatePlan')}
                >
                  <View style={[S.actionOptionIcon, { backgroundColor: colors.successLighter }]}>
                    <Feather name="play-circle" size={20} color={THEME.colors.success} />
                  </View>
                  <View style={S.actionOptionInfo}>
                    <Text style={S.actionOptionTitle}>
                      {company.suspendedAt ? 'Reactivate company' : 'Activate a plan'}
                    </Text>
                    <Text style={S.actionOptionDesc}>
                      {company.suspendedAt
                        ? 'The owner and team can sign in again, as they left it'
                        : 'Its plan ended: put it on a plan with an end date'}
                    </Text>
                  </View>
                  {(action === 'reactivate' || action === 'activatePlan') && (
                    <Feather name="check" size={18} color={THEME.colors.secondary} />
                  )}
                </TouchableOpacity>
              )}

              {needsReason && (
                <View style={S.reasonSection}>
                  <Text style={S.reasonLabel}>
                    {action === 'suspend' ? 'Reason, emailed to the owner *' : 'Rejection reason *'}
                  </Text>
                  <View style={S.quickReasons}>
                    {(action === 'suspend' ? SUSPEND_REASONS : REJECT_REASONS).map(r => (
                      <TouchableOpacity
                        key={r}
                        style={[S.quickReason, reason === r && S.quickReasonActive]}
                        onPress={() => setReason(r)}
                      >
                        <Text style={[S.quickReasonText, reason === r && S.quickReasonTextActive]}>
                          {r}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <TextInput
                    style={S.reasonInput}
                    value={reason}
                    onChangeText={setReason}
                    placeholder="Or type a custom reason..."
                    multiline
                    numberOfLines={3}
                    placeholderTextColor={colors.textTertiary}
                  />
                </View>
              )}
              </>
              )}
            </ScrollView>
          )}

          {/* Modal Footer */}
          <View style={S.modalFooter}>
            <TouchableOpacity style={S.cancelBtn} onPress={onClose}>
              <Text style={S.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>
            {tab === 'action' && action && (
              <TouchableOpacity
                style={[S.submitBtn, action === 'reject' || action === 'suspend' ? S.submitReject : S.submitApprove]}
                onPress={handleSubmit}
                disabled={submitting}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color={colors.neutral0} />
                ) : (
                  <Text style={S.submitBtnText}>
                    {action === 'approve'
                      ? 'Approve'
                      : action === 'reject'
                        ? 'Reject'
                        : action === 'suspend'
                          ? 'Suspend'
                          : action === 'reactivate'
                            ? 'Reactivate'
                            : 'Choose a plan'}
                  </Text>
                )}
              </TouchableOpacity>
            )}
          </View>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const InfoRow: React.FC<{ icon: string; label: string; value: string }> = ({
  icon, label, value,
}) => (
  <View style={S.infoRow}>
    <View style={S.infoIcon}>
      <Feather name={icon as any} size={15} color={colors.primary} />
    </View>
    <Text style={S.infoLabel}>{label}</Text>
    <Text style={S.infoValue} numberOfLines={1}>{value}</Text>
  </View>
);

// ── Company Card ──────────────────────────────────────
const CompanyCard: React.FC<{
  company: CompanyListItem;
  /** Opens the full record. */
  onPress: () => void;
  /** Opens the quick-decision modal, without leaving the queue. */
  onReview: () => void;
  /** In Select mode a tap ticks the row instead of opening it. */
  selecting?: boolean;
  selected?: boolean;
}> = ({ company, onPress, onReview, selecting, selected }) => {
  const cfg = statusStyle(company.status);
  const lead = selecting ? (
    <View style={S.checkWrap}>
      <Feather name={selected ? 'check-square' : 'square'} size={22} color={selected ? colors.primary : colors.textTertiary} />
    </View>
  ) : (
    <View style={S.companyAvatar}>
      <Text style={S.companyAvatarText}>{company.name.slice(0, 2).toUpperCase()}</Text>
    </View>
  );
  const info = (
    <View style={S.companyInfo}>
      <View style={S.companyNameRow}>
        <Text style={S.companyName} numberOfLines={1}>{company.name}</Text>
        <LabelPill row={company} hideUnreviewed />
      </View>
      {/* Who to call about it. */}
      <Text style={S.companyMeta} numberOfLines={1}>
        {[company.ownerName, company.ownerEmail ?? company.email].filter(Boolean).join(' · ') ||
          (company.industry ?? 'General')}
      </Text>
      {!BILLING_DISABLED_BUILD && company.planName && (
        <Text style={S.companyPlan}>{company.planName}</Text>
      )}
      {/* The server has always sent isTrial; nothing rendered it, so a trial
          company looked the same as a paying one. */}
      {!BILLING_DISABLED_BUILD && company.isTrial && (
        <Text style={S.companyTrial}>
          {company.trialConvertedAt ? 'Converted from trial' : 'On free trial'}
        </Text>
      )}
    </View>
  );
  // A phone row has room for one badge: a deletion's date says more than
  // "Suspended", which it implies.
  const held = company.deletion && deletionHoldsAccount(company.deletion) ? company.deletion : null;
  const badge = held ? statusStyle(deletionTone(held)) : cfg;
  const status = (
    <View style={[S.statusBadge, { backgroundColor: badge.bg, borderColor: badge.fg }]}>
      <Text style={[S.statusText, { color: badge.fg }]}>
        {held ? deletionLabel(held) : companyStatusLabel(company.status, company)}
      </Text>
    </View>
  );

  if (selecting) {
    return (
      <TouchableOpacity
        style={[S.companyCard, selected && S.companyCardSelected]}
        onPress={onPress}
        activeOpacity={0.75}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: !!selected }}
        accessibilityLabel={`Select ${company.name}`}
      >
        {lead}
        {info}
        <View style={S.companyRight}>{status}</View>
      </TouchableOpacity>
    );
  }
  // Two buttons side by side, not one inside the other: a button may not hold
  // a button on the web, and a screen reader reads them apart.
  return (
    <View style={S.companyCard}>
      <TouchableOpacity style={S.companyOpen} onPress={onPress} activeOpacity={0.75} accessibilityRole="button">
        {lead}
        {info}
      </TouchableOpacity>
      <View style={S.companyRight}>
        {status}
        <TouchableOpacity
          onPress={onReview}
          style={S.reviewBtn}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`Review ${company.name}`}
        >
          <Text style={S.reviewBtnText}>Review</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

// ── Bulk label bar ────────────────────────────────────
/**
 * The bar Select mode raises once a company is ticked. It offers only the
 * labels the selection can still move to: "Mark as tester" for a selection of
 * testers only would be a button that does nothing.
 */
const BulkLabelBar: React.FC<{
  rows: CompanyListItem[];
  busy: boolean;
  onMark: (label: CompanyLabel) => void;
}> = ({ rows, busy, onMark }) => {
  const canMark = (l: CompanyLabel) => rows.some(c => labelOf(c) !== l);
  return (
    <View style={S.bulkBar} testID="bulk-bar">
      <Text style={S.bulkCount}>{rows.length} selected</Text>
      <View style={S.bulkActions}>
        {canMark('real') && (
          <TouchableOpacity style={[S.bulkBtn, S.bulkPrimary]} onPress={() => onMark('real')} disabled={busy} accessibilityRole="button">
            <Text style={S.bulkPrimaryText}>Real business</Text>
          </TouchableOpacity>
        )}
        {canMark('tester') && (
          <TouchableOpacity style={S.bulkBtn} onPress={() => onMark('tester')} disabled={busy} accessibilityRole="button">
            <Text style={S.bulkText}>Tester</Text>
          </TouchableOpacity>
        )}
        {canMark('unreviewed') && (
          <TouchableOpacity style={S.bulkBtn} onPress={() => onMark('unreviewed')} disabled={busy} accessibilityRole="button">
            <Text style={S.bulkText}>Clear label</Text>
          </TouchableOpacity>
        )}
        {busy && <ActivityIndicator color={colors.primary} />}
      </View>
    </View>
  );
};

// ═══════════════════════════════════════════════════════
// MAIN SCREEN
// ═══════════════════════════════════════════════════════
const CompanyManagementScreen: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigation =
    useNavigation<NativeStackNavigationProp<CompaniesStackParamList>>();
  const route = useRoute<any>();

  const companies = useAppSelector(selectCompanies);
  const total = useAppSelector(selectCompaniesTotal);
  const status = useAppSelector(selectCompaniesStatus);
  const filter = useAppSelector(selectCompaniesFilter);
  const trial = useAppSelector(selectCompaniesTrial);
  const search = useAppSelector(selectCompaniesSearch);
  const label = useAppSelector(selectCompaniesLabel);
  const error = useAppSelector(selectCompaniesError);

  // Select mode: tick companies, then mark them from the bar at the bottom.
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Record<string, CompanyListItem>>({});
  const [marking, setMarking] = useState(false);
  const selectedRows = Object.values(selected);

  // The field updates on every keystroke; the request follows once typing
  // pauses. The store keeps the committed search, so paging and refresh stay
  // within it.
  const [text, setText] = useState(search);
  useEffect(() => {
    const next = text.trim();
    if (next === search) return;
    const t = setTimeout(() => {
      dispatch(setCompaniesSearch(next));
      dispatch(loadCompanies({ page: 1, search: next }));
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [text, search, dispatch]);
  const stats = useAppSelector(selectPlatformStats);

  // The chips declared a count badge and rendered it, but nothing ever passed
  // a number, so it could not appear. These are platform-wide totals from
  // /super-admin/stats -- not a count of the page currently loaded.
  const filterCounts: Record<string, number | undefined> = {
    all: stats?.companies.total,
    pending: stats?.companies.pending,
    active: stats?.companies.active,
    inactive: stats?.companies.suspended,
    rejected: stats?.companies.rejected,
  };

  const [selectedCompany, setSelectedCompany] = useState<CompanyListItem | null>(null);
  const [modalVisible, setModalVisible] = useState(false);

  // The dashboard's Real businesses tile opens this list on a label; it may
  // do so while the tab is already mounted.
  const routeLabel = route.params?.label;
  useEffect(() => {
    if (routeLabel !== 'all' && !isCompanyLabel(routeLabel)) return;
    dispatch(setCompaniesLabel(routeLabel));
    dispatch(loadCompanies({ page: 1, label: routeLabel }));
  }, [routeLabel, dispatch]);

  useEffect(() => {
    const initialFilter = route.params?.filter;
    if (initialFilter) {
      dispatch(setCompaniesFilter(initialFilter));
    }
    if (route.params?.label) return; // loaded by the label effect above
    dispatch(loadCompanies({ page: 1, filter: initialFilter ?? filter }));
    // The chip badges read platform-wide counts, which this screen does not
    // otherwise fetch. Cheap, and it keeps the badges honest when the screen
    // is opened directly rather than through the dashboard.
    dispatch(loadPlatformStats());
  }, []);

  const onFilterChange = useCallback(
    (val: string) => {
      dispatch(setCompaniesFilter(val));
      dispatch(loadCompanies({ page: 1, filter: val }));
    },
    [dispatch],
  );

  const onLabelChange = useCallback(
    (val: CompanyLabel | 'all') => {
      dispatch(setCompaniesLabel(val));
      dispatch(loadCompanies({ page: 1, label: val }));
      setSelected({});
    },
    [dispatch],
  );

  const onTrialChange = useCallback(
    (val: boolean | undefined) => {
      dispatch(setCompaniesTrial(val));
      dispatch(loadCompanies({ page: 1, isTrial: val }));
    },
    [dispatch],
  );

  const openModal = useCallback((company: CompanyListItem) => {
    setSelectedCompany(company);
    setModalVisible(true);
  }, []);

  // One decision path for all four buttons. They differed only in a status
  // string and two strings of copy, and each awaited the dispatch WITHOUT
  // .unwrap() before announcing success -- a rejected thunk still resolves, so
  // a 403 or a 500 told the reviewer "Approved" while nothing had changed on
  // the server. .unwrap() is what makes the failure reachable; the modal stays
  // open on failure so the reason the reviewer typed is not thrown away.
  const decide = useCallback(
    async (
      status: string,
      title: string,
      body: string,
      rejectionReason?: string,
      terms?: PlanTerms,
    ) => {
      if (!selectedCompany) return;
      try {
        await dispatch(
          updateCompanyStatusLocal({
            id: selectedCompany.id,
            status,
            rejectionReason,
            terms,
          }),
        ).unwrap();
        setModalVisible(false);
        Alert.alert(title, body);
      } catch (e) {
        Alert.alert(
          'Could not update the company',
          e instanceof Error && e.message
            ? e.message
            : 'Please check your connection and try again.',
        );
      }
    },
    [dispatch, selectedCompany],
  );

  // Approving needs a plan and an end date, or a trial: the sheet asks. So
  // does putting a company whose plan ended back on a plan.
  const [termsMode, setTermsMode] = useState<'approve' | 'activate' | null>(null);
  const handleApprove = useCallback(async () => {
    setModalVisible(false);
    setTermsMode('approve');
  }, []);

  const handleReject = useCallback(
    (reason: string) =>
      decide(
        'rejected',
        'Rejected',
        `${selectedCompany?.name} has been rejected.`,
        reason,
      ),
    [decide, selectedCompany],
  );

  const handleSuspend = useCallback(
    (reason: string) =>
      decide(
        'inactive',
        'Suspended',
        `${selectedCompany?.name} is signed out and cannot sign in until you reactivate it. The owner has been emailed the reason.`,
        reason,
      ),
    [decide, selectedCompany],
  );

  const handleReactivate = useCallback(
    () =>
      decide(
        'active',
        'Reactivated',
        `${selectedCompany?.name} can sign in again. The owner has been emailed.`,
      ),
    [decide, selectedCompany],
  );

  // A company whose plan ended needs a plan: the server refuses a bare
  // "active" for an expired one.
  const handleActivatePlan = useCallback(async () => {
    setModalVisible(false);
    setTermsMode('activate');
  }, []);

  const loadMore = useCallback(() => {
    if (status === 'loading') return;
    const currentPage = Math.ceil(companies.length / 20);
    if (companies.length < total) {
      dispatch(loadCompanies({ page: currentPage + 1, filter }));
    }
  }, [dispatch, companies.length, total, status, filter]);

  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        dispatch(loadCompanies({ page: 1, filter })),
        dispatch(loadPlatformStats()),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, [dispatch, filter]);

  const isLoading = status === 'loading' && companies.length === 0;

  const stopSelecting = () => {
    setSelecting(false);
    setSelected({});
  };
  const toggle = (c: CompanyListItem) =>
    setSelected(prev => {
      const next = { ...prev };
      if (next[c.id]) delete next[c.id];
      else next[c.id] = c;
      return next;
    });

  const markSelected = (l: CompanyLabel) => {
    const rows = selectedRows;
    const { title, message } = labelConfirmText(l, rows.length);
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: l === 'unreviewed' ? 'Clear label' : `Mark as ${COMPANY_LABEL_TEXT[l].toLowerCase()}`,
        onPress: async () => {
          setMarking(true);
          try {
            const ids = rows.map(c => c.id);
            const r = await setCompanyLabels(ids, l);
            dispatch(setCompanyLabelsLocal({ ids, label: l }));
            // Rows that no longer match the label filter leave the list.
            if (label !== 'all' && label !== l) dispatch(loadCompanies({ page: 1 }));
            dispatch(loadPlatformStats());
            stopSelecting();
            const n = r.updated + r.unchanged;
            Alert.alert('Done', `${n} ${n === 1 ? 'company' : 'companies'} marked as ${r.labelText.toLowerCase()}.`);
          } catch (e) {
            Alert.alert('Could not change the label', e instanceof Error ? e.message : 'Please try again.');
          } finally {
            setMarking(false);
          }
        },
      },
    ]);
  };


  return (
    <SafeAreaView style={S.container} edges={['top']}>
      {/* Header */}
      <AdminScreenHeader
        title={label === 'real' ? 'Real businesses' : 'Companies'}
        subtitle={
          selecting
            ? `${selectedRows.length} selected`
            : `${total} ${search || filter !== 'all' || label !== 'all' ? 'matching' : 'total registered'}`
        }
        // No back arrow: this is a bottom-tab root, so goBack() had nothing
        // to pop and the button was a no-op that still looked pressable.
        right={
          <View style={S.headerActions}>
            <TouchableOpacity
              onPress={() => (selecting ? stopSelecting() : setSelecting(true))}
              style={S.selectBtn}
              accessibilityRole="button"
              accessibilityLabel={selecting ? 'Done selecting' : 'Select companies'}
            >
              <Text style={S.selectBtnText}>{selecting ? 'Done' : 'Select'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={onRefresh}
              style={S.refreshBtn}
              disabled={status === 'loading'}
              accessibilityRole="button"
              accessibilityLabel="Refresh"
            >
              <Feather name="refresh-cw" size={18} color={colors.primary} />
            </TouchableOpacity>
          </View>
        }
      />

      {/* Search: by company, owner or email. */}
      <View style={S.searchWrap}>
        <Feather name="search" size={16} color={colors.textTertiary} />
        <TextInput
          style={S.searchInput}
          value={text}
          onChangeText={setText}
          placeholder="Search company, owner or email"
          placeholderTextColor={colors.textTertiary}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          accessibilityLabel="Search companies"
        />
        {text.length > 0 && (
          <TouchableOpacity
            onPress={() => setText('')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
          >
            <Feather name="x" size={16} color={colors.textTertiary} />
          </TouchableOpacity>
        )}
      </View>

      {/* Filter Chips */}
      <View style={S.filtersRow}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={S.filtersContent}>
          {FILTERS.map(f => (
            <FilterChip
              key={f.value}
              label={f.label}
              active={filter === f.value}
              onPress={() => onFilterChange(f.value)}
              count={filterCounts[f.value]}
            />
          ))}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={S.filtersContent}>
          <Text style={S.filterGroupLabel}>Label</Text>
          {LABEL_FILTERS.map(f => (
            <FilterChip
              key={f.value}
              label={f.label}
              active={label === f.value}
              onPress={() => onLabelChange(f.value)}
            />
          ))}
        </ScrollView>
        {/* BILLING-DISABLED BUILD: nothing is sold, so trial history is not a
            way anyone looks for a company. */}
        {!BILLING_DISABLED_BUILD && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={S.filtersContent}>
            <Text style={S.filterGroupLabel}>Trial</Text>
            {TRIAL_FILTERS.map(f => (
              <FilterChip
                key={String(f.value)}
                label={f.label}
                active={trial === f.value}
                onPress={() => onTrialChange(f.value)}
              />
            ))}
          </ScrollView>
        )}
      </View>

      {isLoading ? (
        <View style={S.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={S.loadingText}>Loading companies...</Text>
        </View>
      ) : error && companies.length === 0 ? (
        <AdminErrorState
          title="Could not load companies"
          message={error}
          onRetry={onRefresh}
        />
      ) : (
        <FlatList
          // A refresh or a next page that failed keeps the companies already
          // listed; it used to replace the whole list with the error.
          ListHeaderComponent={
            error ? <AdminInlineError message={error} onRetry={onRefresh} /> : null
          }
          data={companies}
          keyExtractor={item => item.id}
          renderItem={({ item }) => (
            <CompanyCard
              company={item}
              selecting={selecting}
              selected={!!selected[item.id]}
              // Opens the record. The quick-decision modal is still reachable
              // from the row's own action, so a reviewer working a queue does
              // not have to round-trip through the detail screen.
              onPress={() =>
                selecting
                  ? toggle(item)
                  : navigation.navigate('CompanyDetail', {
                      id: item.id,
                      name: item.name,
                    })
              }
              onReview={() => openModal(item)}
            />
          )}
          contentContainerStyle={[S.listContent, selecting && selectedRows.length > 0 && S.listWithBar]}
          onEndReached={loadMore}
          onEndReachedThreshold={0.3}
          // Pull-to-refresh: the header icon was the only way to reload, which
          // is not where anyone reaches for it on a list.
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.primary}
            />
          }
          ListEmptyComponent={
            <AdminEmptyState
              icon="briefcase"
              title="No companies found"
              message={
                search
                  ? `No company matches “${search}”.`
                  : 'Nothing matches this filter yet.'
              }
            />
          }
          ListFooterComponent={
            status === 'loading' && companies.length > 0 ? (
              <ActivityIndicator color={colors.primary} style={{ padding: spacing.md }} />
            ) : null
          }
        />
      )}

      {selecting && selectedRows.length > 0 && (
        <BulkLabelBar rows={selectedRows} busy={marking} onMark={markSelected} />
      )}

      <ReviewModal
        visible={modalVisible}
        company={selectedCompany}
        onClose={() => setModalVisible(false)}
        onApprove={handleApprove}
        onReject={handleReject}
        onSuspend={handleSuspend}
        onReactivate={handleReactivate}
        onActivatePlan={handleActivatePlan}
      />
      {selectedCompany && (
        <PlanTermsSheet
          visible={termsMode !== null}
          title={termsMode === 'activate' ? `Activate a plan for ${selectedCompany.name}` : `Approve ${selectedCompany.name}`}
          confirmLabel={termsMode === 'activate' ? 'Activate plan' : 'Approve'}
          allowTrial={termsMode !== 'activate'}
          requestedPlan={(selectedCompany as { requestedPlan?: string | null }).requestedPlan}
          onClose={() => setTermsMode(null)}
          onConfirm={async terms => {
            const mode = termsMode;
            setTermsMode(null);
            await (mode === 'activate'
              ? decide('active', 'Plan activated', `${selectedCompany.name} is on its new plan. The owner has been emailed.`, undefined, terms)
              : decide('active', 'Approved', `${selectedCompany.name} has been approved.`, undefined, terms));
          }}
        />
      )}
    </SafeAreaView>
  );
};

const S = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  backBtn: { padding: spacing.xxs },
  refreshBtn: { padding: 6 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  selectBtn: { minHeight: 40, justifyContent: 'center', paddingHorizontal: spacing.sm },
  selectBtnText: { ...typography.labelMd, color: colors.primary },
  listWithBar: { paddingBottom: 140 },
  bulkBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    gap: spacing.xs,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  bulkCount: { ...typography.labelMd, color: colors.textPrimary },
  bulkActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
  bulkBtn: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  bulkText: { ...typography.labelMd, color: colors.textPrimary },
  bulkPrimary: { backgroundColor: colors.primary, borderColor: colors.primary },
  bulkPrimaryText: { ...typography.labelMd, color: colors.textInverse },
  checkWrap: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center' },
  companyCardSelected: { borderColor: colors.primary },
  companyNameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },

  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.sm,
    height: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  searchInput: {
    ...typography.bodyMd,
    flex: 1,
    color: colors.textPrimary,
    paddingVertical: 0,
  },
  filtersRow: {
    backgroundColor: colors.surface,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  filterGroupLabel: { ...typography.labelSm, color: colors.textTertiary, alignSelf: 'center' },
  filtersContent: { paddingHorizontal: spacing.md, paddingVertical: 10, gap: spacing.xs },
  listContent: { padding: spacing.md, gap: 10, paddingBottom: 30 },
  companyCard: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: colors.surface, borderRadius: radius.lg,
    padding: 14, gap: spacing.sm,
    borderWidth: 1, borderColor: colors.border,
    shadowColor: colors.neutral900, shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04, shadowRadius: 3, elevation: 1,
  },
  companyAvatar: {
    width: 46, height: 46, borderRadius: 23,
    backgroundColor: colors.primaryLighter,
    alignItems: 'center', justifyContent: 'center',
  },
  companyAvatarText: { ...typography.h4, color: colors.primary },
  companyOpen: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  companyInfo: { flex: 1 },
  companyName: { ...typography.h5, color: colors.textPrimary, flexShrink: 1 },
  companyMeta: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  companyTrial: { ...typography.labelSm, color: colors.warning },
  reviewBtn: { marginTop: spacing.xxs, paddingHorizontal: spacing.xs, paddingVertical: spacing.xxs },
  reviewBtnText: { ...typography.labelSm, color: colors.primary },
  companyPlan: {
    ...typography.labelSm, color: colors.primary,
    marginTop: 3, backgroundColor: colors.primaryLighter,
    alignSelf: 'flex-start', paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.xs,
  },
  companyRight: { alignItems: 'flex-end', gap: spacing.xxs },
  statusBadge: {
    paddingHorizontal: spacing.xs, paddingVertical: 3,
    borderRadius: radius.md, borderWidth: 1,
  },
  // Sentence case: data, not a heading, so not the uppercase overline.
  statusText: { ...typography.labelSm },

  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  loadingText: { ...typography.bodySm, color: colors.textSecondary },

  // Modal
  modalOverlay: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modal: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20, borderTopRightRadius: 20,
    maxHeight: '90%', overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row', alignItems: 'center',
    padding: spacing.md, gap: spacing.sm,
  },
  modalAvatar: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.25)',
    alignItems: 'center', justifyContent: 'center',
  },
  modalAvatarText: { ...typography.h4, color: colors.neutral0 },
  modalHeaderInfo: { flex: 1 },
  modalCompanyName: { ...typography.h4, color: colors.neutral0 },
  modalIndustry: { ...typography.caption, color: 'rgba(255,255,255,0.75)' },
  modalStatusBadge: { paddingHorizontal: spacing.xs, paddingVertical: spacing.xxs, borderRadius: radius.md },
  modalStatusText: { ...typography.labelSm },
  modalTabs: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border },
  modalTab: { flex: 1, paddingVertical: spacing.sm, alignItems: 'center' },
  modalTabActive: { borderBottomWidth: 2, borderBottomColor: colors.primary },
  modalTabText: { ...typography.labelMd, color: colors.textSecondary },
  modalTabTextActive: { color: colors.primary },
  modalContent: { maxHeight: 340, padding: spacing.md },
  modalFooter: {
    flexDirection: 'row', padding: spacing.md, gap: 10,
    borderTopWidth: 1, borderTopColor: colors.border,
  },
  cancelBtn: {
    flex: 1, paddingVertical: spacing.sm, borderRadius: radius.md,
    backgroundColor: colors.neutral100, alignItems: 'center',
  },
  cancelBtnText: { ...typography.h5, color: colors.textSecondary },
  submitBtn: { flex: 2, paddingVertical: spacing.sm, borderRadius: radius.md, alignItems: 'center' },
  submitApprove: { backgroundColor: colors.success },
  submitReject: { backgroundColor: colors.danger },
  submitBtnText: { ...typography.h5, color: colors.neutral0 },

  infoRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.neutral100,
  },
  infoIcon: {
    width: 32, height: 32, borderRadius: radius.sm,
    backgroundColor: colors.primaryLighter, alignItems: 'center', justifyContent: 'center',
  },
  infoLabel: { width: 80, ...typography.caption, color: colors.textSecondary },
  infoValue: { flex: 1, ...typography.bodySm, color: colors.textPrimary, fontWeight: typography.labelLg.fontWeight },
  rejectionBox: {
    marginTop: spacing.sm, padding: spacing.sm,
    // No coloured stripe: the tint and the label say it is a rejection.
    backgroundColor: colors.dangerLighter, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.dangerLight,
  },
  rejectionLabel: { ...typography.labelSm, color: colors.danger, marginBottom: spacing.xxs },
  rejectionText: { ...typography.caption, color: colors.danger },

  actionPrompt: { ...typography.bodySm, color: colors.textSecondary, marginBottom: spacing.sm },
  actionOption: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    padding: 14, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    marginBottom: spacing.xs, backgroundColor: colors.neutral25,
  },
  actionOptionActive: {
    borderColor: colors.primary, backgroundColor: colors.primaryLighter,
  },
  actionOptionIcon: { width: 40, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  actionOptionInfo: { flex: 1 },
  actionOptionTitle: { ...typography.labelMd, color: colors.textPrimary },
  actionOptionDesc: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },

  reasonSection: { marginTop: spacing.xs },
  reasonLabel: { ...typography.caption, color: colors.textPrimary, marginBottom: spacing.xs },
  quickReasons: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  quickReason: {
    paddingHorizontal: 10, paddingVertical: 5,
    borderRadius: radius.xl, backgroundColor: colors.neutral100,
    borderWidth: 1, borderColor: colors.border,
  },
  quickReasonActive: { backgroundColor: colors.primaryLighter, borderColor: colors.primary },
  quickReasonText: { ...typography.caption, color: colors.textSecondary },
  quickReasonTextActive: { color: colors.primary, fontWeight: typography.labelLg.fontWeight },
  reasonInput: {
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.md,
    padding: spacing.sm, ...typography.bodySm, color: colors.textPrimary,
    textAlignVertical: 'top', minHeight: 80, backgroundColor: colors.neutral25,
  },
});

export default CompanyManagementScreen;
