import React from 'react';
import { getEpfoCeiling } from '../../config/statutory.config';
import { inr } from '../../engine/formatters';
import { useWorkspace } from '../../store/WorkspaceContext';
import { Modal } from './Modal';
import { SalaryCalculatorPanel } from './SalaryCalculatorPanel';

interface QuickSalaryCalculatorModalProps {
  dark: boolean;
  onClose: () => void;
  lockedClientId?: string;
}

export const QuickSalaryCalculatorModal: React.FC<QuickSalaryCalculatorModalProps> = ({
  dark,
  onClose,
  lockedClientId,
}) => {
  const { activeCycle, effectivePermissions } = useWorkspace();
  const epfCeiling = getEpfoCeiling(activeCycle);
  const canSeeMargins = effectivePermissions.viewCommercialMargins;

  return (
    <Modal
      title="2026 Staffing Salary Structure Calculator"
      subtitle={`Full Statutory Mode • EPF Cap ${inr(epfCeiling)} • ≥51% CTC Basic • Manual Component Edit • ${canSeeMargins ? 'Full Margin View' : 'Candidate-Safe Mode'}`}
      onClose={onClose}
      dark={dark}
      maxW="max-w-6xl"
    >
      <SalaryCalculatorPanel dark={dark} lockedClientId={lockedClientId} />
    </Modal>
  );
};
