"use client";

import * as React from "react";
import type { VariantProps } from "class-variance-authority";

import { Button, type buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/**
 * Session-keyed action dialog: the shared skeleton of the payroll one-pick
 * dialogs (复制工资单 / 改车号). The trigger bumps a session number and the
 * form child is keyed by it, so every open mounts fresh picks with no reset
 * effects - the convention both dialogs duplicated verbatim. The trigger is
 * a shadcn Button (muted outline in ledger rows; hosts restyle via props).
 */
export function SessionActionDialog({
  ariaLabel,
  title,
  triggerLabel,
  triggerVariant = "outline",
  triggerSize = "xs",
  triggerClassName,
  children
}: {
  ariaLabel: string;
  title: React.ReactNode;
  triggerLabel: string;
  triggerVariant?: VariantProps<typeof buttonVariants>["variant"];
  triggerSize?: VariantProps<typeof buttonVariants>["size"];
  triggerClassName?: string;
  /** Receives close(); render the form body + footer (keyed remount per open) */
  children: (close: () => void) => React.ReactNode;
}) {
  // null = closed; every open bumps the number so the form remounts fresh
  const [session, setSession] = React.useState<number | null>(null);

  return (
    <>
      <Button
        type="button"
        variant={triggerVariant}
        size={triggerSize}
        className={triggerClassName}
        onClick={() => setSession(s => (s ?? 0) + 1)}
      >
        {triggerLabel}
      </Button>
      <Dialog
        open={session !== null}
        onOpenChange={open => {
          if (!open) setSession(null);
        }}
      >
        <DialogContent aria-label={ariaLabel} className="max-h-[90vh]">
          <DialogHeader className="mb-0 border-b border-dashed border-line px-5 pt-4 pb-3">
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          {session !== null && (
            <React.Fragment key={session}>{children(() => setSession(null))}</React.Fragment>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Standard cancel/confirm row of the action-dialog forms (pending-aware) */
export function DialogFormFooter({
  pending,
  canConfirm,
  confirmLabel,
  pendingLabel,
  onCancel,
  onConfirm
}: {
  pending: boolean;
  canConfirm: boolean;
  confirmLabel: string;
  pendingLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="flex justify-end gap-2">
      <Button type="button" variant="outline" disabled={pending} onClick={onCancel}>
        取消
      </Button>
      <Button
        type="button"
        disabled={!canConfirm || pending}
        onClick={onConfirm}
      >
        {pending ? pendingLabel : confirmLabel}
      </Button>
    </div>
  );
}
