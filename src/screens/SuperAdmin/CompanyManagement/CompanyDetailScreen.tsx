// ═══════════════════════════════════════════════════════
// FinMatrix — One company (Super Admin)
// ═══════════════════════════════════════════════════════
// GET /super-admin/companies/:id has been live all along, and
// getCompanyDetailAPI was already written -- nothing called it. The review
// modal showed only the fields that already fit in a list row, so a reviewer
// approved a name and a date.
//
// The endpoint returns the company entity plus its members and its
// subscription history, and it is a pushed screen rather than a modal because
// there is now more here than a modal should hold.
//
// Suspend and Reactivate, in the console's words: Suspend asks for a reason
// (emailed to the owner) and signs everyone out at once; Reactivate lets them
// back in exactly as they were. A company whose plan ended (inactive, not
// suspended) is put back on a plan with "Activate plan". A company scheduled
// for deletion explains itself and offers no status change: it is restored
// in the admin console.

import React, { useCallback, useEffect, useState } from 'react';
import {
  Linking,
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Switch,
  Modal,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { Alert } from '../../../utils/alert';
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
import { consoleLink } from '../../../utils/consoleUrl';
import {
  AdminScreenHeader,
  AdminErrorState,
  StatusPill,
} from '../../../components/admin/AdminUI';
import type { CompaniesStackParamList } from '../../../navigators/CompaniesStackNavigator';
import {
  loadCompanyDetail,
  setCompanyFeatureOverride,
  updateCompanyStatusLocal,
  selectCompanyDetail,
  selectCompanyDetailStatus,
  selectCompanyDetailError,
  selectActionStatus,
} from '../superAdminSlice';
import type { CompanyType } from '../../../models/superAdminModel';
import { CompanyLabelControl, LabelPill } from '../../../components/admin/CompanyLabel';
import { planAsked } from '../../../models/companyLabel';
import {
  getCompanyApplications,
  type CompanyApplication,
} from '../../../networks/launch/applicationsNetwork';

const REJECT_REASONS = [
  'Incomplete documentation',
  'Invalid business information',
  'Duplicate registration',
  'Policy violation',
  'Suspicious activity',
];

/** Why a company is suspended; each reaches the owner verbatim. */
export const SUSPEND_REASONS = [
  'Payment overdue',
  'Suspicious activity',
  'Policy violation',
  'Asked by the owner',
  'Under review',
];

const { colors, radius, spacing, typography } = THEME;

type Props = NativeStackScreenProps<CompaniesStackParamList, 'CompanyDetail'>;

const COMPANY_TYPES: { value: CompanyType; label: string }[] = [
  { value: 'warehouse', label: 'Warehouse' },
  { value: 'small_business', label: 'Small business' },
  { value: 'large_org', label: 'Large organisation' },
];

const fmtDate = (iso: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

// ── A label/value row ─────────────────────────────────
const Row: React.FC<{ label: string; value: string; emphasis?: boolean }> = ({
  label,
  value,
  emphasis,
}) => (
  <View style={S.row}>
    <Text style={S.rowLabel}>{label}</Text>
    <Text style={[S.rowValue, emphasis && S.rowValueEmphasis]} numberOfLines={2}>
      {value}
    </Text>
  </View>
);

// ── Feature override sheet ────────────────────────────
/**
 * allFeaturesUnlocked bypasses the server's FeatureGuard before any plan logic,
 * so a company carrying it sees everything regardless of what it pays for.
 * That is why this confirms, and why the copy names the effect rather than the
 * field.
 */
const FeatureOverrideSheet: React.FC<{
  visible: boolean;
  onClose: () => void;
  initial: {
    companyType: CompanyType | null;
    inventoryEnabled: boolean | null;
    allFeaturesUnlocked: boolean | null;
  };
  onSave: (input: {
    companyType?: CompanyType;
    inventoryEnabled?: boolean;
    allFeaturesUnlocked?: boolean;
  }) => Promise<void>;
}> = ({ visible, onClose, initial, onSave }) => {
  const [type, setType] = useState<CompanyType | null>(initial.companyType);
  const [inventory, setInventory] = useState(!!initial.inventoryEnabled);
  const [unlocked, setUnlocked] = useState(!!initial.allFeaturesUnlocked);
  const [saving, setSaving] = useState(false);

  // Re-seed on open, so a cancelled edit is not staged for the next open.
  useEffect(() => {
    if (!visible) return;
    setType(initial.companyType);
    setInventory(!!initial.inventoryEnabled);
    setUnlocked(!!initial.allFeaturesUnlocked);
    setSaving(false);
  }, [visible, initial]);

  const changed =
    type !== initial.companyType ||
    inventory !== !!initial.inventoryEnabled ||
    unlocked !== !!initial.allFeaturesUnlocked;

  const submit = async () => {
    // Only what changed: the server applies exactly the fields it receives, so
    // resending the rest would clobber anything altered elsewhere meanwhile.
    const input: Parameters<typeof onSave>[0] = {};
    if (type && type !== initial.companyType) input.companyType = type;
    if (inventory !== !!initial.inventoryEnabled) input.inventoryEnabled = inventory;
    if (unlocked !== !!initial.allFeaturesUnlocked) {
      input.allFeaturesUnlocked = unlocked;
    }
    setSaving(true);
    try {
      await onSave(input);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={S.sheetOverlay}>
        <View style={S.sheet}>
          <Text style={S.sheetTitle}>Feature access</Text>
          <Text style={S.sheetBody}>
            These override what this company&apos;s plan would otherwise allow.
          </Text>

          <Text style={S.sheetLabel}>Company type</Text>
          <View style={S.typeRow}>
            {COMPANY_TYPES.map(t => (
              <TouchableOpacity
                key={t.value}
                onPress={() => setType(t.value)}
                style={[S.typeChip, type === t.value && S.typeChipActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: type === t.value }}
              >
                <Text style={[S.typeChipText, type === t.value && S.typeChipTextActive]}>
                  {t.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={S.switchRow}>
            <View style={S.switchText}>
              <Text style={S.switchTitle}>Inventory enabled</Text>
              <Text style={S.switchBody}>Stock, adjustments and transfers.</Text>
            </View>
            <Switch value={inventory} onValueChange={setInventory} />
          </View>

          <View style={S.switchRow}>
            <View style={S.switchText}>
              <Text style={S.switchTitle}>Bypass every feature gate</Text>
              <Text style={S.switchDanger}>
                Sees every feature regardless of the plan it pays for. For
                support and migrations, not as an upgrade.
              </Text>
            </View>
            <Switch value={unlocked} onValueChange={setUnlocked} />
          </View>

          <View style={S.sheetActions}>
            <TouchableOpacity onPress={onClose} style={S.sheetCancel}>
              <Text style={S.sheetCancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={submit}
              disabled={!changed || saving}
              style={[S.sheetSave, (!changed || saving) && S.sheetSaveDisabled]}
            >
              {saving ? (
                <ActivityIndicator size="small" color={colors.neutral0} />
              ) : (
                <Text style={S.sheetSaveText}>Save</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

// ── Screen ────────────────────────────────────────────
const CompanyDetailScreen: React.FC<Props> = ({ route, navigation }) => {
  const { id } = route.params;
  const dispatch = useAppDispatch();

  const company = useAppSelector(selectCompanyDetail);
  const status = useAppSelector(selectCompanyDetailStatus);
  const error = useAppSelector(selectCompanyDetailError);
  const actionStatus = useAppSelector(selectActionStatus);

  const [refreshing, setRefreshing] = useState(false);
  const [overrideOpen, setOverrideOpen] = useState(false);
  // The reason sheet, for a rejection or a suspension.
  const [reasonFor, setReasonFor] = useState<'reject' | 'suspend' | null>(null);
  // Approving needs a plan and an end date (or a trial) — see PlanTermsSheet.
  // So does putting a company whose plan ended back on one.
  const [termsFor, setTermsFor] = useState<'approve' | 'activate' | null>(null);
  const [reason, setReason] = useState('');

  // Its applications for full access; a failure leaves the card saying so
  // rather than "has not applied".
  const [apps, setApps] = useState<CompanyApplication[] | null>(null);
  const [appsError, setAppsError] = useState(false);
  const loadApps = useCallback(() => {
    getCompanyApplications(id)
      .then(a => {
        setApps(a);
        setAppsError(false);
      })
      .catch(() => setAppsError(true));
  }, [id]);

  const load = useCallback(() => {
    loadApps();
    return dispatch(loadCompanyDetail(id));
  }, [dispatch, id, loadApps]);

  useEffect(() => {
    load();
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  const decide = useCallback(
    async (next: string, title: string, body: string, rejectionReason?: string, terms?: PlanTerms) => {
      try {
        await dispatch(
          updateCompanyStatusLocal({ id, status: next, rejectionReason, terms }),
        ).unwrap();
        await load();
        Alert.alert(title, body);
      } catch (e) {
        Alert.alert(
          'Could not update the company',
          e instanceof Error && e.message ? e.message : 'Please try again.',
        );
      }
    },
    [dispatch, id, load],
  );

  const saveOverride = useCallback(
    async (input: Parameters<typeof setCompanyFeatureOverride>[0]['input']) => {
      try {
        await dispatch(setCompanyFeatureOverride({ id, input })).unwrap();
        setOverrideOpen(false);
        Alert.alert('Updated', 'Feature access has been changed.');
      } catch (e) {
        Alert.alert(
          'Could not update feature access',
          e instanceof Error && e.message ? e.message : 'Please try again.',
        );
      }
    },
    [dispatch, id],
  );

  // The server accepts 'suspended' but stores 'inactive'; both read as
  // inactive here so the badge and the available actions agree. A company
  // that was never submitted is 'pending': it needs the same decision.
  const norm = companyStage(company?.status);

  // Every status change is confirmed first. These used to fire on the tap, so
  // a stray touch on "Suspend" locked a whole company out.
  const confirmThen = useCallback(
    (title: string, message: string, confirmLabel: string, run: () => void, destructive = false) =>
      Alert.alert(title, message, [
        { text: 'Cancel', style: 'cancel' },
        { text: confirmLabel, style: destructive ? 'destructive' : 'default', onPress: run },
      ]),
    [],
  );

  const isLoading = status === 'loading' && !company;
  const deletion = company?.deletion ?? null;
  const held = deletionHoldsAccount(deletion);

  return (
    <SafeAreaView style={S.container} edges={['top']}>
      <AdminScreenHeader
        title={company?.name ?? route.params.name ?? 'Company'}
        subtitle={company?.industry ?? 'Company record'}
        left={
          // A pushed screen, so this one genuinely has something to pop.
          <TouchableOpacity onPress={() => navigation.goBack()} style={S.backBtn}>
            <Feather name="arrow-left" size={22} color={colors.textPrimary} />
          </TouchableOpacity>
        }
      />

      {isLoading ? (
        <View style={S.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : !company ? (
        <AdminErrorState
          title="Could not load this company"
          message={error || 'It may have been removed.'}
          onRetry={load}
        />
      ) : (
        <ScrollView
          contentContainerStyle={S.content}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
          }
        >
          <View style={S.statusRow}>
            <StatusPill status={norm} label={companyStatusLabel(company.status, company)} />
            {held && deletion ? <StatusPill status={deletionTone(deletion)} label={deletionLabel(deletion)} /> : null}
            <LabelPill row={company} />
            {!BILLING_DISABLED_BUILD && company.isTrial ? (
              <View style={[S.trialPill, { backgroundColor: statusStyle('pending').bg }]}>
                <Text style={[S.trialPillText, { color: statusStyle('pending').fg }]}>
                  {company.trialConvertedAt ? 'Converted from trial' : 'On free trial'}
                </Text>
              </View>
            ) : null}
          </View>

          {held && deletion ? (
            <View style={S.card} testID="deletion-notice">
              <Text style={S.cardTitle}>
                {deletion.status === 'failed'
                  ? 'Deletion did not finish'
                  : deletion.purgeAfter
                    ? 'Scheduled for deletion'
                    : 'Being deleted'}
              </Text>
              <Text style={S.noticeText}>
                {deletion.status === 'failed'
                  ? `Nothing was deleted, and the company stays locked${deletion.error ? `: ${deletion.error}` : '.'}`
                  : deletion.purgeAfter
                    ? `Everyone is signed out. The company and all of its data will be deleted on ${fmtDate(deletion.purgeAfter)}. Restore it in the admin console any time before then.`
                    : 'This takes a minute.'}
              </Text>
              <Text style={S.muted}>
                Reason: {deletion.reason} · Requested {fmtDate(deletion.requestedAt)}
              </Text>
              <TouchableOpacity
                style={S.consoleBtn}
                onPress={() => Linking.openURL(consoleLink(`/companies/${company.id}`))}
                accessibilityRole="button"
              >
                <Text style={S.consoleBtnText}>Open in admin console</Text>
              </TouchableOpacity>
            </View>
          ) : company.suspendedAt ? (
            <View style={S.card} testID="suspension-notice">
              <Text style={S.cardTitle}>Suspended {fmtDate(company.suspendedAt)}</Text>
              <Text style={S.noticeText}>
                {company.suspensionReason ?? 'No reason was recorded.'} The owner and their team cannot sign in until
                you reactivate it.
              </Text>
            </View>
          ) : null}

          {company.rejectionReason ? (
            <View style={S.rejectionBox}>
              <Text style={S.rejectionLabel}>Rejection reason</Text>
              <Text style={S.rejectionText}>{company.rejectionReason}</Text>
            </View>
          ) : null}

          {/* The person the decision is about, and how to reach them. */}
          <View style={S.card}>
            <Text style={S.cardTitle}>Owner</Text>
            {company.owner ? (
              <>
                <Row label="Name" value={company.owner.displayName ?? '—'} emphasis />
                <Row label="Email" value={company.owner.email ?? '—'} />
                <Row label="Phone" value={company.owner.phone ?? '—'} />
                <Row
                  label="Email confirmed"
                  value={company.owner.isEmailVerified ? 'Yes' : 'Not yet'}
                />
              </>
            ) : (
              <Text style={S.muted}>The owner&rsquo;s details are not available.</Text>
            )}
          </View>

          <View style={S.card}>
            <Text style={S.cardTitle}>Account</Text>
            <Row label="Company email" value={company.email ?? '—'} />
            <Row label="Company phone" value={company.phone ?? '—'} />
            <Row label="Type" value={company.companyType ?? 'Unset'} />
            {/* BILLING-DISABLED BUILD: nothing is sold, so these could only
                ever read "No plan" and "—". */}
            {!BILLING_DISABLED_BUILD && (
              <>
                <Row label="Plan" value={company.subscriptionPlan ?? 'No plan'} emphasis />
                <Row label="Subscription" value={company.subscriptionStatus ?? '—'} />
                <Row label="Expires" value={fmtDate(company.subscriptionExpiryDate)} />
              </>
            )}
            <Row label="Registered" value={fmtDate(company.createdAt)} />
            {!BILLING_DISABLED_BUILD && company.trialStartedAt ? (
              <Row label="Trial started" value={fmtDate(company.trialStartedAt)} />
            ) : null}
            <Row label="Inventory" value={company.inventoryEnabled ? 'Enabled' : 'Disabled'} />
            {/* Only worth a row when it is on: a permanent "No" teaches the
                reader to skip the row. */}
            {company.allFeaturesUnlocked ? (
              <Row label="Feature gates" value="Bypassed" emphasis />
            ) : null}
          </View>

          <View style={S.card} testID="label-card">
            <Text style={S.cardTitle}>Account label</Text>
            <CompanyLabelControl company={company} onChanged={() => void load()} />
          </View>

          <View style={S.card}>
            <Text style={S.cardTitle}>Applications for full access</Text>
            {apps === null && !appsError ? (
              <ActivityIndicator color={colors.primary} />
            ) : appsError && !apps ? (
              <TouchableOpacity onPress={loadApps} accessibilityRole="button">
                <Text style={S.muted}>The applications could not be loaded. Tap to try again.</Text>
              </TouchableOpacity>
            ) : (apps ?? []).length === 0 ? (
              <Text style={S.muted}>This company has not applied for full access.</Text>
            ) : (
              (apps ?? []).map(a => (
                <TouchableOpacity
                  key={a.id}
                  style={S.memberRow}
                  onPress={() =>
                    navigation.getParent()?.navigate('Applications', {
                      screen: 'ApplicationDetail',
                      params: { id: a.id, name: company.name },
                    })
                  }
                  accessibilityRole="button"
                >
                  <View style={S.memberInfo}>
                    <Text style={S.memberName} numberOfLines={1}>
                      {a.stageLabel}
                      {a.requestedPlanLabel ? ` · ${planAsked(null, a.requestedPlanLabel)}` : ''}
                    </Text>
                    <Text style={S.memberMeta} numberOfLines={1}>
                      {fmtDate(a.createdAt)} · {a.detailsGiven ? (a.sizeSummary ?? 'Details given') : 'Details not given'}
                    </Text>
                  </View>
                  <StatusPill
                    status={a.status === 'approved' ? 'active' : a.status}
                    label={a.status === 'submitted' ? 'New' : a.status === 'approved' ? 'Approved' : 'Rejected'}
                  />
                </TouchableOpacity>
              ))
            )}
          </View>

          <TouchableOpacity
            style={S.overrideBtn}
            onPress={() => setOverrideOpen(true)}
            accessibilityRole="button"
          >
            <Feather name="sliders" size={16} color={colors.primary} />
            <Text style={S.overrideBtnText}>Feature access</Text>
          </TouchableOpacity>

          <View style={S.card}>
            <Text style={S.cardTitle}>Members ({company.members.length})</Text>
            {company.members.length === 0 ? (
              <Text style={S.muted}>Nobody has joined this company yet.</Text>
            ) : (
              company.members.map(m => (
                <View key={m.id} style={S.memberRow}>
                  <View style={S.memberInfo}>
                    <Text style={S.memberName} numberOfLines={1}>
                      {m.displayName ?? m.email ?? 'Unnamed member'}
                    </Text>
                    <Text style={S.memberMeta} numberOfLines={1}>
                      {m.email ?? '—'}
                    </Text>
                  </View>
                  <StatusPill status={m.role} />
                </View>
              ))
            )}
          </View>

          {!BILLING_DISABLED_BUILD && (
            <View style={S.card}>
              <Text style={S.cardTitle}>Subscription history</Text>
              {company.subscriptions.length === 0 ? (
                <Text style={S.muted}>No subscription has been assigned.</Text>
              ) : (
                company.subscriptions.map(sub => (
                  <View key={sub.id} style={S.memberRow}>
                    <View style={S.memberInfo}>
                      <Text style={S.memberName}>{sub.plan?.name ?? sub.planId}</Text>
                      <Text style={S.memberMeta}>
                        {fmtDate(sub.startDate)} — {fmtDate(sub.endDate)}
                      </Text>
                    </View>
                    <StatusPill status={sub.status} />
                  </View>
                ))
              )}
            </View>
          )}

          {/* A deletion holds the account: nothing to change here. */}
          {held ? null : (
          <View style={S.actions}>
            {norm === 'pending' ? (
              <>
                <TouchableOpacity
                  style={[S.actionBtn, S.actionDanger]}
                  disabled={actionStatus === 'loading'}
                  onPress={() => {
                    setReason('');
                    setReasonFor('reject');
                  }}
                >
                  <Text style={S.actionDangerText}>Reject</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[S.actionBtn, S.actionPrimary]}
                  disabled={actionStatus === 'loading'}
                  onPress={() => setTermsFor('approve')}
                >
                  <Text style={S.actionPrimaryText}>Approve</Text>
                </TouchableOpacity>
              </>
            ) : norm === 'active' ? (
              <TouchableOpacity
                style={[S.actionBtn, S.actionDanger]}
                disabled={actionStatus === 'loading'}
                onPress={() => {
                  setReason('');
                  setReasonFor('suspend');
                }}
              >
                <Text style={S.actionDangerText}>Suspend</Text>
              </TouchableOpacity>
            ) : norm === 'rejected' ? (
              // A rejection can be reconsidered without the owner registering again.
              <TouchableOpacity
                style={[S.actionBtn, S.actionPrimary]}
                disabled={actionStatus === 'loading'}
                onPress={() => setTermsFor('approve')}
              >
                <Text style={S.actionPrimaryText}>Approve</Text>
              </TouchableOpacity>
            ) : company.suspendedAt ? (
              <TouchableOpacity
                style={[S.actionBtn, S.actionPrimary]}
                disabled={actionStatus === 'loading'}
                onPress={() =>
                  confirmThen(
                    `Reactivate ${company.name}?`,
                    'The owner and their team can sign in again straight away, with all their data as they left it. We email the owner.',
                    'Reactivate',
                    () => decide('active', 'Reactivated', `${company.name} can sign in again. The owner has been emailed.`),
                  )
                }
              >
                <Text style={S.actionPrimaryText}>Reactivate</Text>
              </TouchableOpacity>
            ) : (
              // Not suspended: its plan ended, so it needs a plan (the server
              // refuses a bare "active" for an expired plan).
              <TouchableOpacity
                style={[S.actionBtn, S.actionPrimary]}
                disabled={actionStatus === 'loading'}
                onPress={() => setTermsFor('activate')}
              >
                <Text style={S.actionPrimaryText}>Activate plan</Text>
              </TouchableOpacity>
            )}
          </View>
          )}
        </ScrollView>
      )}

      {company && (
        <PlanTermsSheet
          visible={termsFor !== null}
          title={termsFor === 'activate' ? `Activate a plan for ${company.name}` : `Approve ${company.name}`}
          confirmLabel={termsFor === 'activate' ? 'Activate plan' : 'Approve'}
          allowTrial={termsFor !== 'activate'}
          requestedPlan={(company as { requestedPlan?: string | null }).requestedPlan}
          busy={actionStatus === 'loading'}
          onClose={() => setTermsFor(null)}
          onConfirm={async terms => {
            const mode = termsFor;
            setTermsFor(null);
            await (mode === 'activate'
              ? decide('active', 'Plan activated', `${company.name} is on its new plan. The owner has been emailed.`, undefined, terms)
              : decide('active', 'Approved', `${company.name} has been approved. The owner has been emailed.`, undefined, terms));
          }}
        />
      )}

      {/* A rejection or a suspension. Both reasons reach the owner verbatim
          (the server refuses a rejection without one), so this is a real
          input rather than a confirm. */}
      <Modal
        visible={reasonFor !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setReasonFor(null)}
      >
        <View style={S.sheetOverlay}>
          <View style={S.sheet}>
            <Text style={S.sheetTitle}>
              {reasonFor === 'suspend' ? `Suspend ${company?.name ?? 'this company'}?` : 'Reject this company?'}
            </Text>
            <Text style={S.sheetBody}>
              {reasonFor === 'suspend'
                ? 'The owner and their team are signed out at once and cannot sign in until you reactivate the company. Nothing is deleted. We email the owner this reason.'
                : 'This reason reaches the owner, so write it for them.'}
            </Text>
            <View style={S.typeRow}>
              {(reasonFor === 'suspend' ? SUSPEND_REASONS : REJECT_REASONS).map(r => (
                <TouchableOpacity
                  key={r}
                  onPress={() => setReason(r)}
                  style={[S.typeChip, reason === r && S.typeChipActive]}
                >
                  <Text style={[S.typeChipText, reason === r && S.typeChipTextActive]}>
                    {r}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput
              value={reason}
              onChangeText={setReason}
              placeholder="Pick one above, or write the reason"
              placeholderTextColor={colors.textTertiary}
              multiline
              style={S.reasonInput}
            />
            <View style={S.sheetActions}>
              <TouchableOpacity onPress={() => setReasonFor(null)} style={S.sheetCancel}>
                <Text style={S.sheetCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={reason.trim().length < 3 || actionStatus === 'loading'}
                style={[
                  S.sheetSave,
                  S.sheetSaveDanger,
                  (reason.trim().length < 3 || actionStatus === 'loading') && S.sheetSaveDisabled,
                ]}
                onPress={async () => {
                  const mode = reasonFor;
                  setReasonFor(null);
                  await (mode === 'suspend'
                    ? decide(
                        'inactive',
                        'Suspended',
                        `${company?.name ?? 'The company'} is signed out and cannot sign in until you reactivate it. The owner has been emailed the reason.`,
                        reason.trim(),
                      )
                    : decide(
                        'rejected',
                        'Rejected',
                        `${company?.name ?? 'The company'} has been rejected.`,
                        reason.trim(),
                      ));
                }}
              >
                <Text style={S.sheetSaveText}>{reasonFor === 'suspend' ? 'Suspend' : 'Reject'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {company ? (
        <FeatureOverrideSheet
          visible={overrideOpen}
          onClose={() => setOverrideOpen(false)}
          initial={{
            companyType: company.companyType,
            inventoryEnabled: company.inventoryEnabled,
            allFeaturesUnlocked: company.allFeaturesUnlocked,
          }}
          onSave={saveOverride}
        />
      ) : null}
    </SafeAreaView>
  );
};

const S = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  backBtn: { padding: spacing.xxs },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xxl },

  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  trialPill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radius.full,
  },
  trialPillText: { ...typography.labelSm },

  rejectionBox: {
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.dangerLighter,
    gap: spacing.xxs,
  },
  rejectionLabel: { ...typography.labelSm, color: colors.danger },
  noticeText: { ...typography.bodySm, color: colors.textPrimary },
  consoleBtn: {
    alignSelf: 'flex-start',
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    marginTop: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  consoleBtnText: { ...typography.labelMd, color: colors.textPrimary },
  rejectionText: { ...typography.bodySm, color: colors.textPrimary },

  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.xs,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardTitle: { ...typography.h4, color: colors.textPrimary, marginBottom: spacing.xxs },
  muted: { ...typography.bodySm, color: colors.textTertiary },

  row: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
  rowLabel: { ...typography.bodySm, color: colors.textSecondary },
  rowValue: { ...typography.bodySm, color: colors.textPrimary, flexShrink: 1, textAlign: 'right' },
  rowValueEmphasis: { ...typography.labelMd, color: colors.textPrimary },

  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  memberInfo: { flex: 1, minWidth: 0 },
  memberName: { ...typography.labelMd, color: colors.textPrimary },
  memberMeta: { ...typography.bodySm, color: colors.textSecondary },

  overrideBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  overrideBtnText: { ...typography.labelMd, color: colors.primary },

  actions: { flexDirection: 'row', gap: spacing.sm },
  actionBtn: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
  },
  actionPrimary: { backgroundColor: colors.primary },
  actionPrimaryText: { ...typography.labelMd, color: colors.neutral0 },
  actionDanger: { backgroundColor: colors.dangerLighter },
  actionDangerText: { ...typography.labelMd, color: colors.danger },

  sheetOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  sheetTitle: { ...typography.h3, color: colors.textPrimary },
  sheetBody: { ...typography.bodySm, color: colors.textSecondary },
  sheetLabel: { ...typography.labelMd, color: colors.textPrimary, marginTop: spacing.xs },
  typeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  typeChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    backgroundColor: colors.neutral100,
  },
  typeChipActive: { backgroundColor: colors.primary },
  typeChipText: { ...typography.labelSm, color: colors.textSecondary },
  typeChipTextActive: { color: colors.neutral0 },

  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.xs,
  },
  switchText: { flex: 1, gap: spacing.xxs },
  switchTitle: { ...typography.labelMd, color: colors.textPrimary },
  switchBody: { ...typography.bodySm, color: colors.textSecondary },
  switchDanger: { ...typography.bodySm, color: colors.danger },

  sheetActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  sheetCancel: { flex: 1, alignItems: 'center', paddingVertical: spacing.sm },
  sheetCancelText: { ...typography.labelMd, color: colors.textSecondary },
  sheetSave: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },
  sheetSaveDisabled: { opacity: 0.5 },
  sheetSaveDanger: { backgroundColor: colors.danger },
  reasonInput: {
    ...typography.bodySm,
    color: colors.textPrimary,
    minHeight: 72,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    textAlignVertical: 'top',
  },
  sheetSaveText: { ...typography.labelMd, color: colors.neutral0 },
});

export default CompanyDetailScreen;
