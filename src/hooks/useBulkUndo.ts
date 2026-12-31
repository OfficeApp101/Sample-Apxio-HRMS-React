import { useCallback, useState } from 'react';
import type { BulkMutationReceipt } from '../types/contracts.types';
import { mintId } from '../engine/idGenerator';

/**
 * Provides optimistic bulk mutation receipts ("142 updated, 3 skipped")
 * paired with 1-click Undo/Rollback of the prior state snapshot.
 */
export function useBulkUndo<TSnapshot>() {
  const [lastReceipt, setLastReceipt] = useState<BulkMutationReceipt<TSnapshot> | null>(null);

  const recordReceipt = useCallback(
    (params: {
      actionLabel: string;
      updatedCount: number;
      skippedCount: number;
      skippedReasons?: string[];
      undoSnapshot?: TSnapshot;
    }): BulkMutationReceipt<TSnapshot> => {
      const receipt: BulkMutationReceipt<TSnapshot> = {
        id: mintId('rcpt'),
        actionLabel: params.actionLabel,
        updatedCount: params.updatedCount,
        skippedCount: params.skippedCount,
        skippedReasons: params.skippedReasons ?? [],
        occurredAtIso: new Date().toISOString(),
        undoSnapshot: params.undoSnapshot,
      };
      setLastReceipt(receipt);
      return receipt;
    },
    []
  );

  const executeUndo = useCallback(
    (applyRestore: (snapshot: TSnapshot) => void): boolean => {
      if (!lastReceipt?.undoSnapshot) return false;
      applyRestore(lastReceipt.undoSnapshot);
      setLastReceipt(null);
      return true;
    },
    [lastReceipt]
  );

  const dismissReceipt = useCallback(() => setLastReceipt(null), []);

  return { lastReceipt, recordReceipt, executeUndo, dismissReceipt };
}
