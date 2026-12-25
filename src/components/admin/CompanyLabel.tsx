// ═══════════════════════════════════════════════════════
// FinMatrix Admin (app) — a company's label: the pill and the control
// ═══════════════════════════════════════════════════════
// Real business · Not reviewed · Tester, as one choice. Reversible and audited
// on the server (company_label_set), so it applies on the tap. Mirrors the
// admin web console's CompanyLabelBadge / CompanyLabelControl.

import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { FilterChip, StatusPill } from './AdminUI';
import {
  COMPANY_LABEL_STATUS,
  COMPANY_LABEL_TEXT,
  COMPANY_LABELS,
  labelOf,
  type CompanyLabel,
} from '../../models/companyLabel';
import { setCompanyLabels } from '../../networks/launch/applicationsNetwork';
import { THEME } from '../../theme';
import { Alert } from '../../utils/alert';

const { colors, spacing, typography } = THEME;

const HINT: Record<CompanyLabel, string> = {
  real: 'A business using FinMatrix for real. Shown under Real businesses, never deleted in bulk.',
  unreviewed: 'Nobody has said yet whether this is a real business or a tester.',
  tester: 'From the testing phase. Left out of Applications and the counts, and may be deleted in bulk.',
};

/** The same pill everywhere. In long lists "Not reviewed" on every row is noise. */
export const LabelPill: React.FC<{
  row: { accountLabel?: string | null; isDemo?: boolean | null };
  hideUnreviewed?: boolean;
}> = ({ row, hideUnreviewed }) => {
  const label = labelOf(row);
  if (hideUnreviewed && label === 'unreviewed') return null;
  return <StatusPill status={COMPANY_LABEL_STATUS[label]} label={COMPANY_LABEL_TEXT[label]} />;
};

export const CompanyLabelControl: React.FC<{
  company: { id: string; name: string; accountLabel?: string | null; isDemo?: boolean | null };
  onChanged?: (label: CompanyLabel) => void;
}> = ({ company, onChanged }) => {
  const current = labelOf(company);
  const [pending, setPending] = useState<CompanyLabel | null>(null);
  const shown = pending ?? current;

  const choose = async (l: CompanyLabel) => {
    if (pending || l === current) return;
    setPending(l);
    try {
      await setCompanyLabels([company.id], l);
      onChanged?.(l);
    } catch (e) {
      Alert.alert('Could not change the label', (e as Error).message);
    } finally {
      setPending(null);
    }
  };

  return (
    <View style={S.wrap}>
      <View style={S.row} accessibilityLabel="Account label">
        {COMPANY_LABELS.map(l => (
          <FilterChip key={l} label={COMPANY_LABEL_TEXT[l]} active={shown === l} onPress={() => void choose(l)} />
        ))}
        {pending ? <ActivityIndicator size="small" color={colors.primary} /> : null}
      </View>
      <Text style={S.hint}>{HINT[shown]}</Text>
    </View>
  );
};

const S = StyleSheet.create({
  wrap: { gap: spacing.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
  hint: { ...typography.bodySm, color: colors.textSecondary },
});
