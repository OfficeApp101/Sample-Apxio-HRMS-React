import React, { useState } from 'react';
import { Upload, UserCheck } from 'lucide-react';
import type { Associate } from '../../types/hrms.types';
import { getPortalRoutingPolicy, type PortalEntityType } from '../../config/rbac.config';
import { getTodayIso } from '../../config/statutory.config';
import { mintId } from '../../engine/idGenerator';
import { digitsOnly, validateBankAccount, validateIfsc } from '../../engine/validators.engine';
import {
  BANK_COOLDOWN_HOURS,
  getActiveBankChangeCooldown,
  recordBankChangeCooldown,
} from '../../services/bankChangeGuard.service';
import { validateMobile10 } from '../../modules/coreTeam/coreTeamHelpers';
import {
  useInternalStaff,
  type InternalProfileChangeRequest,
} from '../../services/internalStaff.store';
import {
  useProfileChangeRequests,
  type ProfileChangeField,
} from '../../services/approvals.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { StatusPill } from '../ui/StatusPill';
export interface PortalProfileChangePanelProps {
  dark: boolean;
  entityType: PortalEntityType;
  member: Associate;
  onGoToVault?: () => void;
}
export const PortalProfileChangePanel: React.FC<PortalProfileChangePanelProps> = ({
  dark,
  entityType,
  member,
  onGoToVault,
}) => {
  const { raiseFlag, logAudit, toast } = useWorkspace();
  const { profileChangeRequests: coreReqs, updateBundle: updateCoreBundle } = useInternalStaff();
  const { requests: extReqs, submitRequest: submitExtRequest } = useProfileChangeRequests();
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const hasClient = Boolean(member.clientId && member.clientId !== 'INTERNAL');
  const routing = getPortalRoutingPolicy(entityType, hasClient);
  const activeBankCooldown = getActiveBankChangeCooldown(member.id);
  const [form, setForm] = useState<{
    field: ProfileChangeField;
    newValue: string;
    newIfsc: string;
    reason: string;
  }>({ field: 'bankAccount', newValue: '', newIfsc: '', reason: '' });
  const myHistory =
    entityType === 'coreTeam'
      ? coreReqs
          .filter((r) => r.staffId === member.id)
          .map((r) => ({
            id: r.id,
            field: r.field,
            newValue: r.newValue,
            newIfsc: r.newIfsc,
            status: r.status,
            requestedOn: r.requestedOn,
            reviewedBy: r.approvedBy,
          }))
      : extReqs
          .filter((r) => r.entityType === entityType && r.entityId === member.id)
          .map((r) => ({
            id: r.id,
            field: r.field,
            newValue: r.newValue,
            newIfsc: r.newIfsc,
            status: r.status,
            requestedOn: r.requestedOn,
            reviewedBy: r.reviewedBy,
          }));
  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    const val = form.newValue.trim();
    if (!val) {
      toast('Missing Value', 'Enter the updated value before submitting.', 'warning');
      return;
    }
    if (form.field === 'mobileNumber') {
      const mc = validateMobile10(val);
      if (!mc.valid) {
        toast('Invalid Mobile', mc.message || 'Mobile must be 10 digits.', 'warning');
        return;
      }
    }
    if (form.field === 'bankAccount') {
      const bankClean = digitsOnly(val, 18);
      if (!validateBankAccount(bankClean).valid) {
        toast('Invalid Bank Account', 'Bank account number must be 9–18 digits.', 'warning');
        return;
      }
      const ifscClean = form.newIfsc.trim().toUpperCase();
      if (!ifscClean || !validateIfsc(ifscClean).valid) {
        toast('Valid IFSC Required', 'Enter a valid 11-character IFSC (e.g. HDFC0000240) with bank updates.', 'warning');
        return;
      }
    }
    const hasDuplicatePending = myHistory.some(
      (h) => h.status === 'Pending' && h.field === form.field
    );
    if (hasDuplicatePending) {
      toast(
        'Pending Request Exists',
        `You already have a pending ${form.field} request awaiting review.`,
        'warning'
      );
      return;
    }
    const oldVal =
      form.field === 'fullName'
        ? member.fullName
        : form.field === 'mobileNumber'
        ? member.mobileNumber || ''
        : form.field === 'residentialAddress'
        ? member.residentialAddress || ''
        : member.bankAccountNumber || member.bankAccountLast4;
    const cleanNewValue =
      form.field === 'bankAccount'
        ? digitsOnly(val, 18)
        : form.field === 'mobileNumber'
        ? digitsOnly(val, 10)
        : val;
    const cleanIfsc =
      form.field === 'bankAccount' ? form.newIfsc.trim().toUpperCase() || undefined : undefined;
    let cleanReason = form.reason.trim() || 'Self-service update';
    if (form.field === 'bankAccount') {
      const guard = recordBankChangeCooldown({
        memberId: member.id,
        accountNumber: cleanNewValue,
        ifscCode: cleanIfsc || '',
        memberName: member.fullName,
      });
      cleanReason = `${cleanReason} [Penny-Drop Pending • ${BANK_COOLDOWN_HOURS}h Cooling-Off until ${guard.unlocksAtIso.slice(0, 16).replace('T', ' ')} UTC]`;
    }
    if (entityType === 'coreTeam') {
      const req: InternalProfileChangeRequest = {
        id: mintId('cprof'),
        staffId: member.id,
        empCode: member.empCode,
        staffName: member.fullName,
        field: form.field,
        oldValue: oldVal,
        newValue: cleanNewValue,
        newIfsc: cleanIfsc,
        reason: cleanReason,
        status: 'Pending',
        requestedOn: getTodayIso(),
      };
      updateCoreBundle((prev) => ({
        ...prev,
        profileChangeRequests: [req, ...prev.profileChangeRequests],
      }));
      logAudit(`[Core Team ESS] ${member.fullName}`, `Requested ${form.field} update → ${cleanNewValue}`);
    } else {
      submitExtRequest({
        entityType,
        entityId: member.id,
        empCode: member.empCode || member.applicationRef || member.id,
        entityName: member.fullName,
        clientId: hasClient ? member.clientId : undefined,
        clientName: member.clientName || routing.clientFallback,
        assignedToRole: routing.assignedToRole,
        field: form.field,
        oldValue: oldVal,
        newValue: cleanNewValue,
        newIfsc: cleanIfsc,
        reason: cleanReason,
      });
      raiseFlag({
        channel: 'Associate Ticket',
        category: 'Profile / Bank Change Request',
        priority: form.field === 'bankAccount' ? 'High' : 'Normal',
        title: `[${entityType === 'advisor' ? 'Advisor' : 'Associate'}] Profile Update (${form.field}): ${member.fullName}`,
        description: `${oldVal || '—'} → ${cleanNewValue}${cleanIfsc ? ` (IFSC ${cleanIfsc})` : ''} • Reason: ${cleanReason}`,
        assignedToRole: routing.assignedToRole,
        linkedModule: routing.linkedModule,
        linkedEntityRef: member.empCode || member.applicationRef || member.id,
        linkedEntityName: member.fullName,
        clientName: member.clientName || routing.clientFallback,
      });
      logAudit(
        `[${entityType === 'advisor' ? 'Advisor Portal' : 'Associate ESS'}] ${member.fullName}`,
        `Submitted ${form.field} change request → ${cleanNewValue} (Routed: ${routing.approverLabel})`
      );
    }
    toast('Request Submitted', `Routed to ${routing.approverLabel} for verification.`);
    setForm((p) => ({ ...p, newValue: '', newIfsc: '', reason: '' }));
  };
  return (
    <div className={`rounded-2xl border p-4 space-y-3 ${card}`}>
      <h3 className="text-xs font-extrabold flex items-center gap-1.5">
        <UserCheck className="w-4 h-4 text-cyan-400" />
        Profile &amp; Bank Update ({routing.approverLabel})
      </h3>
      {activeBankCooldown && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
          <strong>Bank Change Security Lock ({activeBankCooldown.remainingHours}h remaining):</strong> New A/C ••••{activeBankCooldown.maskedLast4} ({activeBankCooldown.ifscCode}) is in mandatory {BANK_COOLDOWN_HOURS}-hour cooling-off &amp; Penny-Drop verification before payroll NEFT release.
        </div>
      )}
      <form onSubmit={handleSubmit} className="space-y-2.5 text-xs">
        <div className="grid gap-2 sm:grid-cols-2">
          <select
            value={form.field}
            onChange={(e) =>
              setForm({
                ...form,
                field: e.target.value as ProfileChangeField,
                newValue: '',
                newIfsc: '',
              })
            }
            className={`rounded-xl border px-2.5 py-2 ${inp}`}
          >
            <option value="bankAccount">Bank Account &amp; IFSC</option>
            <option value="fullName">Legal Name (As per Aadhaar Card)</option>
            <option value="mobileNumber">Mobile Number</option>
            <option value="residentialAddress">Residential Address</option>
          </select>
          <input
            value={form.newValue}
            maxLength={form.field === 'mobileNumber' ? 10 : form.field === 'bankAccount' ? 18 : 120}
            onChange={(e) =>
              setForm({
                ...form,
                newValue:
                  form.field === 'mobileNumber'
                    ? digitsOnly(e.target.value, 10)
                    : form.field === 'bankAccount'
                    ? digitsOnly(e.target.value, 18)
                    : e.target.value,
              })
            }
            placeholder={
              form.field === 'mobileNumber'
                ? '9876543210'
                : form.field === 'bankAccount'
                ? 'Account number'
                : 'Updated value'
            }
            className={`rounded-xl border px-2.5 py-2 ${
              form.field === 'mobileNumber' || form.field === 'bankAccount' ? 'font-mono' : ''
            } ${inp}`}
          />
          {form.field === 'bankAccount' && (
            <input
              maxLength={11}
              value={form.newIfsc}
              onChange={(e) =>
                setForm({
                  ...form,
                  newIfsc: e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 11),
                })
              }
              placeholder="HDFC0000240"
              className={`rounded-xl border px-2.5 py-2 font-mono uppercase ${inp}`}
            />
          )}
          <input
            value={form.reason}
            onChange={(e) => setForm({ ...form, reason: e.target.value })}
            placeholder="Reason"
            className={`rounded-xl border px-2.5 py-2 ${inp}`}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-bold text-white cursor-pointer"
          >
            Submit Update Request
          </button>
          {form.field === 'bankAccount' && onGoToVault && (
            <button
              type="button"
              onClick={onGoToVault}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${bdr} text-cyan-400 hover:border-cyan-500`}
            >
              <Upload className="w-3.5 h-3.5" /> Upload Bank Proof →
            </button>
          )}
        </div>
      </form>
      <div className="space-y-1.5 max-h-40 overflow-y-auto">
        {myHistory.map((r) => (
          <div key={r.id} className={`rounded-xl border p-2 flex items-center justify-between gap-2 text-xs ${bdr}`}>
            <div className="min-w-0">
              <span className="font-mono text-[10px] text-indigo-400">{r.field}:</span>{' '}
              <strong>{r.newValue}</strong>
              {r.newIfsc ? <span className={`ml-1 font-mono text-[10px] ${muted}`}>({r.newIfsc})</span> : null}
              {r.reviewedBy && <div className={`text-[9px] ${muted}`}>By {r.reviewedBy}</div>}
            </div>
            <StatusPill status={r.status} />
          </div>
        ))}
        {myHistory.length === 0 && (
          <div className={`text-[11px] text-center py-2 ${muted}`}>No update requests yet.</div>
        )}
      </div>
    </div>
  );
};