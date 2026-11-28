'use client';

import { ConfirmModal } from '@/components/modal';

interface RemoveConfirmModalProps {
  readonly open: boolean;
  readonly productName: string;
  readonly pending: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}

/**
 * Explicit removal confirmation. Removal is always an explicit action —
 * there is no implicit prune when a product loses eligibility.
 */
export function RemoveConfirmModal({
  open,
  productName,
  pending,
  onCancel,
  onConfirm,
}: RemoveConfirmModalProps) {
  return (
    <ConfirmModal
      open={open}
      onCancel={onCancel}
      onConfirm={onConfirm}
      title="Remove from surface"
      message={`Remove "${productName}" from this surface's manual ordering? The product itself is not deleted and can be re-added later.`}
      confirmLabel="Remove"
      cancelLabel="Cancel"
      tone="danger"
      busy={pending}
    />
  );
}
