"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";

import { SelectDropdown } from "@/common/components/SelectDropdown";
import { FormField } from "@/common/components/FormField";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { changeStaffRole } from "@/features/staff/actions";
import { staffKeys } from "@/features/staff/queries";
import { useLocale } from "@/providers/locale-provider";

type Role = "admin" | "super_admin";

export function ChangeRoleDialog({
  staffMember,
}: {
  staffMember: { id: number; name: string; role: Role };
}) {
  const { dictionary } = useLocale();
  const t = dictionary.staff.role;
  const queryClient = useQueryClient();
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<Role>(staffMember.role);
  const [isPending, setIsPending] = useState(false);
  const pending = useRef(false); // sync guard; state is stale inside handlers
  const [formError, setFormError] = useState("");

  function close(next: boolean) {
    if (pending.current) return;
    setOpen(next);
    // Reopen on the current role, which may have changed since the list refetched.
    setRole(staffMember.role);
    setFormError("");
  }

  async function onSubmit() {
    if (pending.current || role === staffMember.role) return;
    pending.current = true;
    setIsPending(true);
    setFormError("");
    try {
      const result = await changeStaffRole({ userId: staffMember.id, role });
      // Success or not, other pages and this row may be stale.
      void queryClient.invalidateQueries({
        queryKey: staffKeys.all,
        refetchType: "all",
      });
      if (result.ok) {
        pending.current = false;
        setIsPending(false);
        setOpen(false);
        toast.success(t.success.replace("{name}", () => staffMember.name));
        return;
      }
      if (result.error === "notFound" || result.error === "deactivated") {
        // The row unmounts when the list refetches, so report outside the dialog.
        pending.current = false;
        setIsPending(false);
        setOpen(false);
        toast.error(t.errors[result.error]);
        return;
      }
      // Re-read the server's canManage so the manage buttons drop for a demoted caller.
      if (result.error === "forbidden") router.refresh();
      setFormError(t.errors[result.error]);
    } catch {
      setFormError(t.errors.failed);
    }
    pending.current = false;
    setIsPending(false);
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogTrigger asChild>
        <Button size="sm" type="button" variant="outline">
          {t.trigger}
        </Button>
      </DialogTrigger>
      <DialogContent closeLabel={t.close} className="max-w-md">
        <DialogTitle className="pr-6 text-lg font-semibold wrap-anywhere">
          {t.title.replace("{name}", () => staffMember.name)}
        </DialogTitle>
        <DialogDescription className="mt-1 text-sm text-muted-foreground">
          {t.description}
        </DialogDescription>
        <form
          noValidate
          className="mt-5 space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void onSubmit();
          }}
        >
          <fieldset disabled={isPending} className="min-w-0 space-y-4">
            <FormField id={id} label={t.label}>
              <SelectDropdown
                id={id}
                describedBy={id + "-help"}
                value={role}
                onValueChange={(next) => setRole(next as Role)}
                options={[
                  { value: "admin", label: dictionary.sidebar.adminRole },
                  {
                    value: "super_admin",
                    label: dictionary.sidebar.superAdminRole,
                  },
                ]}
              />
            </FormField>
            <p id={id + "-help"} className="text-sm text-muted-foreground">
              {t.help}
            </p>
          </fieldset>
          {formError && (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={isPending}
              onClick={() => close(false)}
            >
              {t.cancel}
            </Button>
            <Button
              type="submit"
              disabled={isPending || role === staffMember.role}
            >
              {isPending && (
                <LoaderCircle className="animate-spin motion-reduce:animate-none" />
              )}
              {isPending ? t.submitting : t.submit}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
