// ═══════════════════════════════════════════════════════
// FinMatrix Admin (app) — approve with a plan and an end date
// ═══════════════════════════════════════════════════════
// Approving (or activating on request) needs a plan and an end date — or a
// free trial. Plans come from the server; the end date is a preset term from
// today (1, 3, 6 or 12 months), which covers what a reviewer sets on a phone.
// The console offers exact dates.

import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { PlanTerms } from '../networks/billing/superAdminNetwork';
import { getOfferedPlans, type OfferedPlan } from '../networks/launch/launchNetwork';
import { THEME } from '../theme';
import { addMonths, pktDate } from '../utils/consoleUrl';
import { AdminInlineError } from './admin/AdminUI';

const { colors, radius, spacing, typography } = THEME;

export const TERM_PRESETS = [
  { label: '1 month', months: 1 },
  { label: '3 months', months: 3 },
  { label: '6 months', months: 6 },
  { label: '1 year', months: 12 },
] as const;

/** The body to send, from the sheet's choices (pure, so tests can pin it). */
export const termsFor = (
  choice: { asTrial: boolean; plan: string; months: number },
  today: string = pktDate(),
): PlanTerms | null => {
  if (choice.asTrial) return { asTrial: true };
  if (!choice.plan || choice.plan === 'free' || choice.months < 1) return null;
  return { plan: choice.plan, startDate: today, endDate: addMonths(today, choice.months) };
};

interface Props {
  visible: boolean;
  title: string;
  confirmLabel: string;
  allowTrial?: boolean;
  requestedPlan?: string | null;
  busy?: boolean;
  onClose: () => void;
  onConfirm: (terms: PlanTerms) => void;
}

const PlanTermsSheet: React.FC<Props> = ({ visible, title, confirmLabel, allowTrial, requestedPlan, busy, onClose, onConfirm }) => {
  const [plans, setPlans] = useState<OfferedPlan[]>([]);
  // Why the plans did not load, and a counter Try again bumps to ask again.
  // A failure used to leave the spinner turning for good.
  const [plansError, setPlansError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [asTrial, setAsTrial] = useState(false);
  const [plan, setPlan] = useState('');
  const [months, setMonths] = useState(12);

  useEffect(() => {
    if (!visible) return;
    getOfferedPlans()
      .then(list => {
        setPlans(list);
        setPlansError('');
        setPlan(prev => prev || (requestedPlan && list.some(p => p.key === requestedPlan) ? requestedPlan : ''));
      })
      .catch((e: unknown) => setPlansError(e instanceof Error && e.message ? e.message : 'The plans could not be loaded.'));
  }, [visible, requestedPlan, attempt]);

  const terms = termsFor({ asTrial, plan, months });
  const chip = (active: boolean) => [S.chip, active && S.chipOn];

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={S.scrim}>
        <View style={S.sheet}>
          <Text style={S.title}>{title}</Text>
          <ScrollView style={S.body} contentContainerStyle={{ gap: spacing.sm }}>
            {allowTrial && (
              <View style={S.row}>
                <Pressable style={chip(!asTrial)} onPress={() => setAsTrial(false)} accessibilityRole="radio">
                  <Text style={[S.chipText, !asTrial && S.chipTextOn]}>On a plan</Text>
                </Pressable>
                <Pressable style={chip(asTrial)} onPress={() => setAsTrial(true)} accessibilityRole="radio" testID="terms-as-trial">
                  <Text style={[S.chipText, asTrial && S.chipTextOn]}>As a free trial</Text>
                </Pressable>
              </View>
            )}
            {asTrial ? (
              <Text style={S.hint}>Runs the one-trial-per-account checks; refused if this account had one.</Text>
            ) : (
              <>
                <Text style={S.label}>Plan</Text>
                {plans.length === 0 && plansError ? (
                  <AdminInlineError message={plansError} onRetry={() => setAttempt(n => n + 1)} />
                ) : plans.length === 0 ? (
                  <ActivityIndicator color={colors.primary} />
                ) : (
                  plans.map(p => (
                    <Pressable key={p.key} style={chip(plan === p.key)} onPress={() => setPlan(p.key)} accessibilityRole="radio">
                      <Text style={[S.chipText, plan === p.key && S.chipTextOn]}>{p.label}</Text>
                    </Pressable>
                  ))
                )}
                <Text style={S.label}>Term (from today)</Text>
                <View style={S.row}>
                  {TERM_PRESETS.map(t => (
                    <Pressable key={t.label} style={chip(months === t.months)} onPress={() => setMonths(t.months)}>
                      <Text style={[S.chipText, months === t.months && S.chipTextOn]}>{t.label}</Text>
                    </Pressable>
                  ))}
                </View>
                {terms && 'endDate' in terms && <Text style={S.hint}>Ends {terms.endDate}</Text>}
              </>
            )}
          </ScrollView>
          <View style={S.actions}>
            <Pressable onPress={onClose} style={S.cancel} disabled={busy}>
              <Text style={S.cancelText}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={() => terms && onConfirm(terms)}
              disabled={!terms || busy}
              style={[S.confirm, (!terms || busy) && S.disabled]}
              testID="terms-confirm"
            >
              {busy ? <ActivityIndicator color={colors.textInverse} /> : <Text style={S.confirmText}>{confirmLabel}</Text>}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const S = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', padding: spacing.lg },
  sheet: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, maxHeight: '85%' },
  title: { ...typography.h4, color: colors.neutral900, marginBottom: spacing.sm },
  body: { flexGrow: 0 },
  label: { ...typography.labelSm, color: colors.neutral600, marginTop: spacing.xs },
  hint: { ...typography.bodySm, color: colors.neutral600 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: { borderWidth: 1, borderColor: colors.neutral200, borderRadius: radius.md, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
  chipOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  chipText: { ...typography.labelMd, color: colors.neutral800 },
  chipTextOn: { color: colors.textInverse },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.md },
  cancel: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.md, borderWidth: 1, borderColor: colors.neutral200 },
  cancelText: { ...typography.labelMd, color: colors.neutral800 },
  confirm: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.md, backgroundColor: colors.primary, minWidth: 120, alignItems: 'center' },
  confirmText: { ...typography.labelMd, color: colors.textInverse },
  disabled: { opacity: 0.5 },
});

export default PlanTermsSheet;
