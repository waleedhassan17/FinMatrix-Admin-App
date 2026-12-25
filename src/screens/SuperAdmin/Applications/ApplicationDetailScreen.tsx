// ═══════════════════════════════════════════════════════
// FinMatrix Admin (app) — One application for full access
// ═══════════════════════════════════════════════════════
// Everything needed to decide it, on one screen: the answers (contact, with
// call, WhatsApp and email; business; size; volume and current system; the
// owner's note), the account (its label, set here; trial or plan; real use;
// what it has entered) and earlier applications. Approve and Reject sit in a
// bar at the bottom and go through the decision the server names: a sign-up
// on the company, an activation on its review-queue submission. Mirrors the
// admin web console's application page.

import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { AdminErrorState, FilterChip, StatusPill } from '../../../components/admin/AdminUI';
import { AdminScreenHeader } from '../../../components/admin/AdminUI';
import { CompanyLabelControl, LabelPill } from '../../../components/admin/CompanyLabel';
import PlanTermsSheet from '../../../components/PlanTermsSheet';
import { planAsked } from '../../../models/companyLabel';
import type { ApplicationsStackParamList } from '../../../navigators/ApplicationsStackNavigator';
import type { PlanTerms } from '../../../networks/billing/superAdminNetwork';
import { getApplication, type ApplicationDetail } from '../../../networks/launch/applicationsNetwork';
import {
  approveCompany,
  approveSubmission,
  rejectCompany,
  rejectSubmission,
} from '../../../networks/launch/launchNetwork';
import { THEME } from '../../../theme';
import { Alert } from '../../../utils/alert';
import { waLink } from '../../../utils/consoleUrl';

const { colors, radius, spacing, typography } = THEME;

type Props = NativeStackScreenProps<ApplicationsStackParamList, 'ApplicationDetail'>;

const STATUS_TEXT = { submitted: 'New', approved: 'Approved', rejected: 'Rejected' } as const;
const STATUS_PILL = { submitted: 'submitted', approved: 'active', rejected: 'rejected' } as const;
const REJECT_REASONS = [
  'Incomplete documentation',
  'Invalid business information',
  'Duplicate registration',
  'Policy violation',
  'Suspicious activity',
];

const fmtDate = (iso: string | null | undefined): string =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const fmtDateTime = (iso: string | null | undefined): string =>
  iso
    ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '—';

/** One hairline-divided label/value row. A blank answer reads "Not given". */
const Row: React.FC<{ label: string; value: string | null | undefined; first?: boolean }> = ({ label, value, first }) => (
  <View style={[S.row, !first && S.rowDivider]}>
    <Text style={S.rowLabel}>{label}</Text>
    <Text style={[S.rowValue, !value && S.rowEmpty]} numberOfLines={3}>
      {value || 'Not given'}
    </Text>
  </View>
);

const Card: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <View style={S.card}>
    <Text style={S.cardTitle}>{title}</Text>
    {children}
  </View>
);

const ApplicationDetailScreen: React.FC<Props> = ({ navigation, route }) => {
  const insets = useSafeAreaInsets();
  const { id } = route.params;
  const [data, setData] = useState<ApplicationDetail | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [approving, setApproving] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    try {
      setData(await getApplication(id));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);

  // The first load sets state only when the request settles, and not after
  // the screen has gone.
  useEffect(() => {
    let live = true;
    getApplication(id)
      .then(d => {
        if (!live) return;
        setData(d);
        setError('');
      })
      .catch(e => live && setError((e as Error).message));
    return () => {
      live = false;
    };
  }, [id]);

  const decide = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      Alert.alert(done, data?.company.name);
      await load();
    } catch (e) {
      Alert.alert('Could not record the decision', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const confirmApprove = (terms: PlanTerms) => {
    setApproving(false);
    const d = data?.decision;
    if (!d) return;
    void decide(() => (d.kind === 'company' ? approveCompany(d.id, terms) : approveSubmission(d.id, terms)), 'Approved');
  };

  const confirmReject = () => {
    const d = data?.decision;
    const why = reason.trim();
    setRejecting(false);
    setReason('');
    if (!d) return;
    void decide(() => (d.kind === 'company' ? rejectCompany(d.id, why) : rejectSubmission(d.id, why)), 'Rejected');
  };

  const header = (
    <AdminScreenHeader
      title={data?.company.name ?? route.params.name ?? 'Application'}
      subtitle={data ? `${data.application.stageLabel} · received ${fmtDate(data.application.createdAt)}` : 'Application'}
      left={
        <TouchableOpacity onPress={() => navigation.goBack()} style={S.backBtn} accessibilityRole="button" accessibilityLabel="Back">
          <Feather name="arrow-left" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
      }
    />
  );

  if (!data) {
    return (
      <SafeAreaView style={S.container} edges={['top']}>
        {header}
        {error ? (
          <AdminErrorState title="Could not load the application" message={error} onRetry={() => void load()} />
        ) : (
          <View style={S.centered}>
            <ActivityIndicator size="large" color={colors.primary} />
          </View>
        )}
      </SafeAreaView>
    );
  }

  const a = data.application;
  const c = data.company;
  const e = data.evidence;
  const open = a.status === 'submitted' && !!data.decision;
  const lines = (key: string) => a.sections.find(s => s.key === key)?.lines ?? [];
  const phone = a.contact.phone ?? c.owner.phone;
  const email = a.contact.email ?? c.owner.email;
  const plan = planAsked(a.requestedPlan, a.requestedPlanLabel);

  const trialText = e.trial
    ? e.trial.running
      ? `Running, ends ${fmtDate(e.trial.endsAt)}`
      : e.trial.convertedAt
        ? `Converted ${fmtDate(e.trial.convertedAt)}`
        : 'Ended'
    : 'Never had one';
  const usage =
    e.activeDaysLast30 > 0
      ? `${e.activeDaysLast30} day${e.activeDaysLast30 === 1 ? '' : 's'}, ${e.activeMinutesLast30} min in the last 30 days`
      : 'Not used in the last 30 days';

  return (
    <SafeAreaView style={S.container} edges={['top']}>
      {header}
      <ScrollView contentContainerStyle={[S.content, open && { paddingBottom: 96 + insets.bottom }]}>
        <View style={S.pills}>
          <StatusPill status={STATUS_PILL[a.status]} label={STATUS_TEXT[a.status]} />
          <LabelPill row={c} />
          {plan ? <Text style={S.planAsked}>Plan asked for: {plan}</Text> : null}
        </View>

        {!a.detailsGiven ? (
          <View style={S.notice}>
            <Text style={S.noticeText}>
              Sent from an older version of the app, so the business gave no details. The contact below comes from the
              owner’s account. A call is the quickest way to find out more.
            </Text>
          </View>
        ) : null}
        {a.status !== 'submitted' ? (
          <View style={S.notice}>
            <Text style={S.noticeText}>
              {STATUS_TEXT[a.status]} {fmtDateTime(a.decidedAt)}
              {a.decisionNote ? ` — ${a.decisionNote}` : ''}
            </Text>
          </View>
        ) : null}

        <Card title="Contact">
          {lines('contact').map((l, i) => (
            <Row key={l.label} label={l.label} value={l.value} first={i === 0} />
          ))}
          <View style={S.contactActions}>
            {phone ? (
              <TouchableOpacity style={S.secondaryBtn} onPress={() => Linking.openURL(`tel:${phone}`)} accessibilityRole="button">
                <Feather name="phone" size={16} color={colors.textPrimary} />
                <Text style={S.secondaryText}>Call</Text>
              </TouchableOpacity>
            ) : null}
            {phone ? (
              <TouchableOpacity style={S.secondaryBtn} onPress={() => Linking.openURL(waLink(phone))} accessibilityRole="button">
                <Feather name="message-circle" size={16} color={colors.textPrimary} />
                <Text style={S.secondaryText}>WhatsApp</Text>
              </TouchableOpacity>
            ) : null}
            {email ? (
              <TouchableOpacity style={S.secondaryBtn} onPress={() => Linking.openURL(`mailto:${email}`)} accessibilityRole="button">
                <Feather name="mail" size={16} color={colors.textPrimary} />
                <Text style={S.secondaryText}>Email</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </Card>

        {(['business', 'size', 'volume'] as const).map(key => {
          const section = a.sections.find(s => s.key === key);
          if (!section) return null;
          return (
            <Card key={key} title={section.title}>
              {section.lines.map((l, i) => (
                <Row key={l.label} label={l.label} value={l.value} first={i === 0} />
              ))}
            </Card>
          );
        })}

        {a.note ? (
          <Card title="Their note">
            <Text style={S.note}>{a.note}</Text>
          </Card>
        ) : null}

        <Card title="Account">
          <CompanyLabelControl company={c} onChanged={() => void load()} />
          <View style={S.spacer} />
          <Row first label="Signed up" value={`${fmtDate(c.createdAt)} (${e.daysSinceSignup} days ago)`} />
          <Row label="Owner" value={c.owner.name} />
          <Row label="Owner email" value={c.owner.email ? `${c.owner.email}${c.owner.emailVerified ? '' : ' (not confirmed)'}` : null} />
          <Row label="Free trial" value={trialText} />
          {e.plan ? <Row label="Plan" value={`${e.plan.label}${e.plan.endsAt ? `, ends ${fmtDate(e.plan.endsAt)}` : ''}`} /> : null}
          <Row label="Use" value={usage} />
          <Row label="Last active" value={e.lastActiveAt ? fmtDateTime(e.lastActiveAt) : 'Never'} />
          <Row label="Team" value={`${e.members} ${e.members === 1 ? 'person' : 'people'}`} />
          <Row label="Entered" value={`${e.invoices} invoices · ${e.customers} customers · ${e.items} items`} />
          {e.fromDemo ? <Row label="From a demo" value="Yes" /> : null}
          {c.suspended ? <Row label="Suspended" value="Yes" /> : null}
          {open && data.trialEligibility ? (
            <Text style={S.hint}>
              {data.trialEligibility.eligible
                ? 'It can also be approved as a free trial.'
                : `A free trial is not possible: ${data.trialEligibility.message ?? 'not eligible'}`}
            </Text>
          ) : null}
          <TouchableOpacity
            style={S.linkRow}
            onPress={() =>
              navigation.getParent()?.navigate('Companies', { screen: 'CompanyDetail', params: { id: c.id, name: c.name } })
            }
            accessibilityRole="button"
          >
            <Text style={S.link}>Open company</Text>
            <Feather name="chevron-right" size={16} color={colors.primary} />
          </TouchableOpacity>
        </Card>

        {data.history.length > 0 ? (
          <Card title="Earlier applications">
            {data.history.map((h, i) => (
              <TouchableOpacity
                key={h.id}
                style={[S.historyRow, i > 0 && S.rowDivider]}
                onPress={() => navigation.push('ApplicationDetail', { id: h.id, name: c.name })}
                accessibilityRole="button"
              >
                <Text style={S.historyTitle}>
                  {h.stageLabel} · {STATUS_TEXT[h.status]}
                </Text>
                <Text style={S.hint}>
                  {fmtDate(h.createdAt)}
                  {h.decisionNote ? ` — ${h.decisionNote}` : ''}
                </Text>
              </TouchableOpacity>
            ))}
          </Card>
        ) : null}
      </ScrollView>

      {open ? (
        <View style={[S.actionBar, { paddingBottom: spacing.sm + insets.bottom }]}>
          <TouchableOpacity
            style={[S.barBtn, S.barSecondary]}
            onPress={() => setRejecting(true)}
            disabled={busy}
            accessibilityRole="button"
          >
            <Text style={S.barSecondaryText}>Reject</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[S.barBtn, S.barPrimary]}
            onPress={() => setApproving(true)}
            disabled={busy}
            accessibilityRole="button"
          >
            {busy ? <ActivityIndicator color={colors.neutral0} /> : <Text style={S.barPrimaryText}>Approve</Text>}
          </TouchableOpacity>
        </View>
      ) : null}

      {approving ? (
        <PlanTermsSheet
          visible
          title={`Approve ${c.name}`}
          confirmLabel="Approve"
          allowTrial={data.decision?.kind === 'company' && data.trialEligibility?.eligible === true}
          requestedPlan={a.requestedPlan}
          busy={busy}
          onClose={() => setApproving(false)}
          onConfirm={confirmApprove}
        />
      ) : null}

      <Modal visible={rejecting} transparent animationType="fade" onRequestClose={() => setRejecting(false)}>
        <View style={S.scrim}>
          <View style={S.sheet}>
            <Text style={S.cardTitle}>Reject {c.name}?</Text>
            <Text style={S.hint}>The owner is emailed this reason.</Text>
            <View style={S.reasons}>
              {REJECT_REASONS.map(r => (
                <FilterChip key={r} label={r} active={reason === r} onPress={() => setReason(r)} />
              ))}
            </View>
            <TextInput
              value={reason}
              onChangeText={setReason}
              placeholder="Reason"
              multiline
              style={S.input}
              placeholderTextColor={colors.textTertiary}
              accessibilityLabel="Reason"
            />
            <View style={S.sheetActions}>
              <TouchableOpacity style={[S.barBtn, S.barSecondary]} onPress={() => setRejecting(false)} accessibilityRole="button">
                <Text style={S.barSecondaryText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[S.barBtn, S.barDanger, reason.trim().length < 3 && S.disabled]}
                onPress={confirmReject}
                disabled={reason.trim().length < 3}
                accessibilityRole="button"
              >
                <Text style={S.barPrimaryText}>Reject</Text>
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
  backBtn: { padding: spacing.xxs },
  content: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xxl },
  pills: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
  planAsked: { ...typography.bodySm, color: colors.textSecondary },
  notice: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: colors.border },
  noticeText: { ...typography.bodySm, color: colors.textSecondary },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardTitle: { ...typography.h4, color: colors.textPrimary, marginBottom: spacing.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, paddingVertical: spacing.xs },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  rowLabel: { ...typography.bodySm, color: colors.textSecondary },
  rowValue: { ...typography.bodySm, color: colors.textPrimary, flexShrink: 1, textAlign: 'right' },
  rowEmpty: { color: colors.textTertiary },
  contactActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  secondaryText: { ...typography.labelMd, color: colors.textPrimary },
  note: { ...typography.bodyMd, color: colors.textPrimary },
  spacer: { height: spacing.sm },
  hint: { ...typography.bodySm, color: colors.textSecondary, marginTop: spacing.xxs },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xxs, minHeight: 48 },
  link: { ...typography.labelMd, color: colors.primary },
  historyRow: { paddingVertical: spacing.xs, minHeight: 48, justifyContent: 'center' },
  historyTitle: { ...typography.labelMd, color: colors.textPrimary },
  actionBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  barBtn: { flex: 1, minHeight: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  barPrimary: { backgroundColor: colors.primary },
  barPrimaryText: { ...typography.labelLg, color: colors.textInverse },
  barSecondary: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  barSecondaryText: { ...typography.labelLg, color: colors.textPrimary },
  barDanger: { backgroundColor: colors.danger },
  disabled: { opacity: 0.5 },
  scrim: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', padding: spacing.lg },
  sheet: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm },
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

export default ApplicationDetailScreen;
