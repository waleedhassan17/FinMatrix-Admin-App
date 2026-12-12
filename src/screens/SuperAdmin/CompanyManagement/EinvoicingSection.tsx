// ═══════════════════════════════════════════════════════
// FinMatrix Admin — One company's e-invoicing
// ═══════════════════════════════════════════════════════
// The admin website's EinvoicingPanel, for the phone: the switch with its
// country, then what waits, what FBR or ZATCA refused, the FBR connection or
// the device certificates, and a retry. Nothing secret is ever shown.

import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Modal, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';

import { AdminInlineError, StatusPill } from '../../../components/admin/AdminUI';
import {
  canRetry,
  certificateState,
  documentName,
  EINV_COUNTRIES,
  einvCounts,
  FBR_STATUS,
  shortStatus,
  stillUnposted,
  WAITING_STATUSES,
  waitedFor,
  type EinvCountry,
  type EinvDocumentRow,
  type EinvSummary,
} from '../../../models/einvoicingModel';
import type { CompanyDetail, FeatureOverrideInput } from '../../../models/superAdminModel';
import {
  getEinvSummaryAPI,
  listEinvDocumentsAPI,
  retryEinvDocumentAPI,
} from '../../../networks/einvoicing/einvoicingAdminNetwork';
import { THEME } from '../../../theme';
import { Alert } from '../../../utils/alert';

const { colors, radius, spacing, typography } = THEME;

const day = (iso: string | null): string => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : '—';
};
const amount = (total: string, currency: string | null): string => {
  const n = Number(total);
  const text = (Number.isFinite(n) ? n : 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${!currency || currency === 'PKR' ? 'Rs' : currency} ${text}`;
};
const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
const errorText = (e: unknown): string => (e instanceof Error && e.message ? e.message : 'Please try again.');

type View_ = 'issues' | 'waiting';

// ── The switch ───────────────────────────────────────
/** Mounted when opened, so a cancelled edit is not staged for the next open. */
const EinvoicingSheet: React.FC<{
  onClose: () => void;
  company: CompanyDetail;
  countries: EinvCountry[];
  countryLocked: boolean;
  onSave: (input: FeatureOverrideInput) => Promise<void>;
}> = ({ onClose, company, countries, countryLocked, onSave }) => {
  const wasOn = !!company.einvoicingEnabled;
  const [country, setCountry] = useState<EinvCountry | null>(
    company.country ?? (countries.length === 1 ? countries[0] : null),
  );
  const [on, setOn] = useState(wasOn || !company.country);
  const [saving, setSaving] = useState(false);

  const books = company.homeCurrency ?? 'PKR';
  const moved = !!country && country !== company.country;
  const wrongCurrency = moved && !!country && EINV_COUNTRIES[country].currency !== books;
  const authority = country ? EINV_COUNTRIES[country].authority : 'the tax authority';
  const blocked = !country || wrongCurrency || (!moved && on === wasOn) || saving;

  const submit = async () => {
    const input: FeatureOverrideInput = {};
    if (country && moved) input.einvCountry = country;
    if (on !== wasOn) input.eInvoicingEnabled = on;
    setSaving(true);
    try {
      await onSave(input);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={S.overlay}>
        <View style={S.sheet}>
          <Text style={S.sheetTitle}>E-invoicing</Text>
          <Text style={S.body}>{company.name} sends its invoices to FBR or ZATCA when this is on.</Text>

          <Text style={S.label}>Country</Text>
          <View style={S.chips}>
            {(countryLocked && company.country ? [company.country] : countries).map(c => (
              <TouchableOpacity
                key={c}
                onPress={() => setCountry(c)}
                disabled={countryLocked}
                style={[S.chip, country === c && S.chipActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: country === c, disabled: countryLocked }}
              >
                <Text style={[S.chipText, country === c && S.chipTextActive]}>
                  {EINV_COUNTRIES[c].label} · {EINV_COUNTRIES[c].authority}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={wrongCurrency ? S.danger : S.muted}>
            {wrongCurrency && country
              ? `This company keeps its books in ${books}; ${EINV_COUNTRIES[country].label} needs ${EINV_COUNTRIES[country].currency}. The owner sets the currency in Settings before the first entry.`
              : countryLocked
                ? 'Fixed: this company has issued e-invoices.'
                : 'Cannot be changed after the first e-invoice.'}
          </Text>

          <View style={S.switchRow}>
            <View style={S.switchText}>
              <Text style={S.name}>Send invoices to {authority}</Text>
              <Text style={S.body}>
                {on
                  ? `New invoices are drafts until ${authority} accepts them. Invoices already made are unchanged. The owner still completes Settings › E-invoicing before the first one is sent.`
                  : 'New invoices are ordinary invoices. E-invoices already issued stay as they are and cannot be edited.'}
              </Text>
            </View>
            <Switch value={on} onValueChange={setOn} accessibilityLabel={`Send invoices to ${authority}`} />
          </View>

          <View style={S.sheetActions}>
            <TouchableOpacity onPress={onClose} style={S.cancel} accessibilityRole="button">
              <Text style={S.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={submit}
              disabled={blocked}
              style={[S.save, blocked && S.disabled]}
              accessibilityRole="button"
              accessibilityState={{ disabled: blocked }}
            >
              {saving ? (
                <ActivityIndicator size="small" color={colors.neutral0} />
              ) : (
                <Text style={S.saveText}>Save</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

// ── The section ──────────────────────────────────────
export const EinvoicingSection: React.FC<{
  company: CompanyDetail;
  /** PATCH feature-override, then the company record is up to date. */
  onChange: (input: FeatureOverrideInput) => Promise<void>;
}> = ({ company, onChange }) => {
  const id = company.id;
  // Undefined from a server without e-invoicing: nothing to show or switch.
  const supported = company.einvoicingEnabled !== undefined && company.einvoicingEnabled !== null;
  const on = company.einvoicingEnabled === true;

  const [summary, setSummary] = useState<EinvSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View_>('issues');
  const [docs, setDocs] = useState<{ rows: EinvDocumentRow[]; total: number } | null>(null);
  const [docsError, setDocsError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [now] = useState(() => Date.now());

  // Bumped to read both again: after a retry, and from "Try again".
  const [round, setRound] = useState(0);
  const reload = useCallback(() => setRound(r => r + 1), []);

  // `on` is a dependency: switching it changes what there is to show.
  useEffect(() => {
    if (!supported) return;
    let current = true;
    getEinvSummaryAPI(id).then(
      s => {
        if (!current) return;
        setSummary(s);
        setError(null);
      },
      e => {
        if (current) setError(errorText(e));
      },
    );
    return () => {
      current = false;
    };
  }, [id, supported, on, round]);

  const counts = summary ? einvCounts(summary) : null;
  const inUse = !!summary && (on || Object.keys(summary.statuses).length > 0);

  useEffect(() => {
    if (!inUse) return;
    let current = true;
    listEinvDocumentsAPI(id, view === 'issues' ? { issues: true } : { status: WAITING_STATUSES }).then(
      d => {
        if (!current) return;
        setDocs(d);
        setDocsError(null);
      },
      e => {
        if (current) setDocsError(errorText(e));
      },
    );
    return () => {
      current = false;
    };
  }, [id, inUse, view, round]);

  const retry = async (d: EinvDocumentRow) => {
    setBusyId(d.id);
    try {
      const r = await retryEinvDocumentAPI(id, d.docType, d.id);
      if (stillUnposted(r)) {
        Alert.alert(`${documentName(d)} is still not in the books`, r.message ?? 'Please try again.');
      } else {
        Alert.alert(documentName(d), `${sentence(r.statusText)}${r.posted ? ', and in the company’s books' : ''}.`);
      }
      reload();
    } catch (e) {
      Alert.alert('Could not retry', errorText(e));
    } finally {
      setBusyId(null);
    }
  };

  if (!supported) return null;

  const authority = company.country ? EINV_COUNTRIES[company.country].authority : null;
  const countries = summary?.availableCountries ?? (company.country ? [company.country] : []);
  const waited = summary ? waitedFor(summary.waiting.oldestSince, now) : null;
  const fbr = summary?.fbrConnection;
  const fbrState = fbr ? (FBR_STATUS[fbr.status] ?? FBR_STATUS.setup) : null;

  return (
    <View style={S.card}>
      <View style={S.head}>
        <Text style={S.title}>E-invoicing</Text>
        <StatusPill status={on ? 'active' : 'inactive'} label={on ? `On · ${authority ?? ''}` : 'Off'} />
      </View>
      <Text style={S.body}>
        {on ? `Invoices go to ${authority} before they count.` : 'Off: this company’s invoices work as they always have.'}
      </Text>
      {on && summary && !summary.effective ? (
        <Text style={S.warning}>Switched on, but not working yet: this server or the company’s plan does not offer it.</Text>
      ) : null}
      {on && summary && !summary.profileConnected ? (
        <Text style={S.warning}>The owner has not completed Settings › E-invoicing, so nothing can be sent yet.</Text>
      ) : null}
      {error ? <AdminInlineError message={error} onRetry={reload} /> : null}

      {inUse && summary && counts ? (
        <>
          <View style={S.figures}>
            <Figure label="Valid" value={counts.valid} color={colors.success} />
            <Figure
              label={waited && summary.waiting.count > 0 ? `Waiting · ${waited}` : 'Waiting'}
              value={summary.waiting.count}
              color={summary.waiting.count > 0 ? colors.warning : undefined}
            />
            <Figure label="Needs a fix" value={counts.needsFix} color={counts.needsFix > 0 ? colors.danger : undefined} />
            <Figure label="Not in books" value={summary.notInBooks} color={summary.notInBooks > 0 ? colors.danger : undefined} />
          </View>

          {company.country === 'PK' && fbr && fbrState ? (
            <View style={S.block}>
              <View style={S.head}>
                <Text style={S.name}>FBR connection</Text>
                <StatusPill status={fbrState.tone} label={fbrState.label} />
              </View>
              <Text style={S.body}>{fbrState.help}</Text>
            </View>
          ) : null}

          {company.country === 'SA' ? (
            <View style={S.block}>
              <Text style={S.name}>Devices and certificates</Text>
              {summary.devices.length === 0 ? (
                <Text style={S.muted}>No device is registered with ZATCA yet.</Text>
              ) : (
                summary.devices.map(d => {
                  const cert = certificateState(d.certNotAfter, now);
                  return (
                    <View key={d.id} style={S.head}>
                      <View style={S.grow}>
                        <Text style={S.name} numberOfLines={1}>{d.name}</Text>
                        <Text style={!cert || cert.tone === 'ok' ? S.body : cert.tone === 'expired' ? S.danger : S.warning}>
                          {!cert
                            ? 'No certificate yet'
                            : cert.tone === 'expired'
                              ? `Certificate expired ${day(d.certNotAfter)}`
                              : cert.tone === 'soon'
                                ? `Certificate ends in ${cert.daysLeft} days`
                                : `Certificate valid to ${day(d.certNotAfter)}`}
                        </Text>
                      </View>
                      <StatusPill status={d.status} />
                    </View>
                  );
                })
              )}
            </View>
          ) : null}

          <View style={S.block}>
            <View style={S.chips}>
              {(['issues', 'waiting'] as const).map(v => (
                <TouchableOpacity
                  key={v}
                  onPress={() => {
                    if (v !== view) setDocs(null);
                    setView(v);
                  }}
                  style={[S.chip, view === v && S.chipActive]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: view === v }}
                >
                  <Text style={[S.chipText, view === v && S.chipTextActive]}>{v === 'issues' ? 'Needs a fix' : 'Waiting'}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {docsError ? (
              <AdminInlineError message={docsError} onRetry={reload} />
            ) : !docs ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : docs.rows.length === 0 ? (
              <Text style={S.muted}>{view === 'issues' ? 'Nothing needs a fix.' : 'Nothing is waiting.'}</Text>
            ) : (
              docs.rows.map(d => (
                <View key={`${d.docType}-${d.id}`} style={S.doc}>
                  <View style={S.head}>
                    <Text style={[S.name, S.grow]}>{documentName(d)}</Text>
                    <StatusPill status={d.einvStatus} label={shortStatus(d.einvStatus)} />
                  </View>
                  <Text style={S.body}>{[d.customerName, amount(d.total, d.currency)].filter(Boolean).join(' · ')}</Text>
                  {d.messages.slice(0, 2).map((m, i) => (
                    <Text key={i} style={S.danger}>{m}</Text>
                  ))}
                  {d.einvStatus === 'uncertain' ? (
                    <Text style={S.body}>Only the company can resolve this: they check IRIS and record what they find.</Text>
                  ) : null}
                  {canRetry(d) ? (
                    <TouchableOpacity
                      onPress={() => retry(d)}
                      disabled={busyId !== null}
                      style={[S.outline, busyId !== null && S.disabled]}
                      accessibilityRole="button"
                    >
                      {busyId === d.id ? (
                        <ActivityIndicator size="small" color={colors.primary} />
                      ) : (
                        <Text style={S.outlineText}>{WAITING_STATUSES.includes(d.einvStatus) ? 'Try again' : 'Post to the books'}</Text>
                      )}
                    </TouchableOpacity>
                  ) : null}
                </View>
              ))
            )}
            {docs && docs.total > docs.rows.length ? (
              <Text style={S.muted}>Showing {docs.rows.length} of {docs.total}. The admin website lists the rest.</Text>
            ) : null}
          </View>
        </>
      ) : null}

      <TouchableOpacity
        onPress={() => setOpen(true)}
        disabled={countries.length === 0}
        style={[S.outline, countries.length === 0 && S.disabled]}
        accessibilityRole="button"
      >
        <Text style={S.outlineText}>{on || company.country ? 'Change e-invoicing' : 'Set up e-invoicing'}</Text>
      </TouchableOpacity>

      {open ? (
        <EinvoicingSheet
          onClose={() => setOpen(false)}
          company={company}
          countries={countries}
          countryLocked={!!counts && counts.valid + counts.needsFix + (summary?.waiting.count ?? 0) > 0}
          onSave={async input => {
            try {
              await onChange(input);
              setOpen(false);
            } catch (e) {
              Alert.alert('Could not change e-invoicing', errorText(e));
            }
          }}
        />
      ) : null}
    </View>
  );
};

const Figure: React.FC<{ label: string; value: number; color?: string }> = ({ label, value, color }) => (
  <View style={S.figure}>
    <Text style={[S.figureValue, color ? { color } : null]}>{value}</Text>
    <Text style={S.figureLabel}>{label}</Text>
  </View>
);

const S = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  grow: { flex: 1, minWidth: 0 },
  title: { ...typography.h4, color: colors.textPrimary },
  name: { ...typography.labelMd, color: colors.textPrimary },
  body: { ...typography.bodySm, color: colors.textSecondary },
  muted: { ...typography.bodySm, color: colors.textTertiary },
  warning: { ...typography.bodySm, color: colors.warning },
  danger: { ...typography.bodySm, color: colors.danger },
  label: { ...typography.labelMd, color: colors.textPrimary, marginTop: spacing.xs },

  figures: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  figure: { flexGrow: 1, flexBasis: '45%', padding: spacing.sm, borderRadius: radius.md, backgroundColor: colors.neutral50 },
  figureValue: { ...typography.h3, color: colors.textPrimary },
  figureLabel: { ...typography.bodySm, color: colors.textSecondary },

  block: { gap: spacing.xs, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  doc: { gap: spacing.xxs, paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },

  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    backgroundColor: colors.neutral100,
  },
  chipActive: { backgroundColor: colors.primary },
  chipText: { ...typography.labelSm, color: colors.textSecondary },
  chipTextActive: { color: colors.neutral0 },

  outline: {
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  outlineText: { ...typography.labelMd, color: colors.primary },
  disabled: { opacity: 0.5 },

  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  sheetTitle: { ...typography.h3, color: colors.textPrimary },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xs },
  switchText: { flex: 1, gap: spacing.xxs },
  sheetActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  cancel: { flex: 1, alignItems: 'center', paddingVertical: spacing.sm },
  cancelText: { ...typography.labelMd, color: colors.textSecondary },
  save: { flex: 1, alignItems: 'center', paddingVertical: spacing.sm, borderRadius: radius.md, backgroundColor: colors.primary },
  saveText: { ...typography.labelMd, color: colors.neutral0 },
});

export default EinvoicingSection;
