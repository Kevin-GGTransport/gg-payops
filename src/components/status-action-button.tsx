"use client";

import type { VariantProps } from "class-variance-authority";

import { ConfirmAction } from "@/components/confirm-action";
import { Button, type buttonVariants } from "@/components/ui/button";
import { submitWithToast } from "@/lib/submit-action";

/**
 * One-click statement status action (核对 / 司机确认): a confirm dialog guards
 * the misclick, then the server action runs imperatively under the standard
 * toast contract. The trigger is a real shadcn Button - navy (default) as the
 * ledger row's primary verb; hosts restyle via variant/size/className.
 */
export function StatusActionButton({
  statementId,
  action,
  labels,
  variant = "default",
  size = "xs",
  className
}: {
  statementId: string;
  action: (fd: FormData) => Promise<unknown>;
  labels: {
    title: string;
    description: string;
    confirmLabel: string;
    pendingLabel: string;
    trigger: string;
    successToast: string;
    failureToast: string;
  };
  variant?: VariantProps<typeof buttonVariants>["variant"];
  size?: VariantProps<typeof buttonVariants>["size"];
  className?: string;
}) {
  return (
    <ConfirmAction
      title={labels.title}
      description={labels.description}
      confirmLabel={labels.confirmLabel}
      pendingLabel={labels.pendingLabel}
      trigger={props => (
        <Button {...props} variant={variant} size={size} className={className}>
          {labels.trigger}
        </Button>
      )}
      onConfirm={() => {
        const fd = new FormData();
        fd.set("id", statementId);
        fd.set("return_to", window.location.pathname + window.location.search);
        return submitWithToast(fd, action, {
          success: labels.successToast,
          failure: labels.failureToast
        });
      }}
    />
  );
}
