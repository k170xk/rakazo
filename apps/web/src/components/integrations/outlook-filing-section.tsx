import { Trans, useLingui } from "@lingui/react/macro";
import { cn, Switch, toast } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, FolderInput } from "lucide-react";
import { useState } from "react";
import { useSpaceQueries } from "../../lib/query";
import { rpc } from "../../lib/rpc";
import { errorText } from "../../lib/user-error";
import { EmailFilingSettings } from "../EmailFilingSettings";

/**
 * Surfaces Outlook Email Filing inside Tools & Skills so each person can switch it on or off
 * individually and adjust their filing rules (minimum age, confidence, folders, exclusions)
 * alongside Evolve tools and OCSC Tools.
 */
export function OutlookFilingSection() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const options = queries.emailFiling.settings.get.queryOptions({ input: {} });
  const profile = useQuery(options);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const settings = profile.data?.settings;
  const enabled = settings?.enabled ?? false;
  const minAgeHours = settings?.minAgeHours ?? 12;
  const onlyFromDate = settings?.onlyFromDate ?? null;

  async function toggleEnabled(nextEnabled: boolean) {
    setBusy(true);
    try {
      const next = await rpc.emailFiling.settings.set({ enabled: nextEnabled });
      queryClient.setQueryData(options.queryKey, next);
    } catch (err) {
      toast.error(errorText(err, t`Could not save your filing settings`));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section data-testid="outlook-filing-section">
      <div className="mb-3 px-2.5">
        <h3 className="text-[14px] font-medium text-muted-foreground">
          <Trans>Outlook Email Filing</Trans>
        </h3>
        <p className="mt-1 text-[13px] text-muted-foreground">
          <Trans>
            Available to your assistants in 1-to-1 chats and Routines. Unread and flagged emails
            stay in your Inbox until they are read, unflagged, and older than your minimum age.
          </Trans>
        </p>
      </div>
      <div className="space-y-2 px-2.5">
        <div
          data-testid="outlook-filing-card"
          className="overflow-hidden rounded-xl border border-border bg-card"
        >
          <div className="flex w-full items-center gap-3 p-3">
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen((current) => !current)}
              className="flex min-w-0 flex-1 items-center gap-3 text-start hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
            >
              <span className="grid size-9 flex-none place-items-center rounded-lg bg-primary/10 text-primary">
                <FolderInput aria-hidden className="size-[18px]" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-medium text-foreground">
                  <Trans>Outlook Email Filing</Trans>
                </span>
                <span className="block text-[13px] text-muted-foreground">
                  {onlyFromDate && minAgeHours > 0 ? (
                    <Trans>
                      Proposes folders for read, unflagged mail from {onlyFromDate} onward, older
                      than {minAgeHours} hours.
                    </Trans>
                  ) : onlyFromDate ? (
                    <Trans>
                      Proposes folders for read, unflagged mail from {onlyFromDate} onward — moves
                      only on approval.
                    </Trans>
                  ) : minAgeHours > 0 ? (
                    <Trans>
                      Proposes folders for read, unflagged mail older than {minAgeHours} hours —
                      moves only on approval.
                    </Trans>
                  ) : (
                    <Trans>
                      Proposes folders for read, unflagged mail — moves only on approval.
                    </Trans>
                  )}
                </span>
              </span>
              <span className="flex flex-none items-center gap-1 pe-1 text-[12.5px] text-primary">
                <span className="max-sm:sr-only">
                  {open ? <Trans>Less</Trans> : <Trans>Settings</Trans>}
                </span>
                <ChevronDown
                  aria-hidden
                  className={cn("size-4 transition-transform", open && "rotate-180")}
                />
              </span>
            </button>
            <Switch
              aria-label={t`Enable Outlook Email Filing`}
              checked={enabled}
              disabled={busy || profile.isPending || !profile.data}
              onCheckedChange={(checked) => void toggleEnabled(checked)}
            />
          </div>

          {open ? (
            <div className="space-y-4 border-t border-border p-3">
              <ul className="space-y-1.5">
                <li className="flex gap-2 text-[13.5px] text-foreground">
                  <Check className="mt-0.5 size-4 flex-none text-primary" />
                  <span>
                    <Trans>
                      Always skips unread and flagged emails until they are read and unflagged
                    </Trans>
                  </span>
                </li>
                <li className="flex gap-2 text-[13.5px] text-foreground">
                  <Check className="mt-0.5 size-4 flex-none text-primary" />
                  <span>
                    <Trans>
                      Reads your Outlook folders and matches Evolve project datasheets by job number
                    </Trans>
                  </span>
                </li>
                <li className="flex gap-2 text-[13.5px] text-foreground">
                  <Check className="mt-0.5 size-4 flex-none text-primary" />
                  <span>
                    <Trans>
                      Creates missing Evolve project folders and moves mail only when you press File
                    </Trans>
                  </span>
                </li>
                <li className="flex gap-2 text-[13.5px] text-foreground">
                  <Check className="mt-0.5 size-4 flex-none text-primary" />
                  <span>
                    <Trans>
                      Works in 1-to-1 chats and scheduled Routines, with one-click Undo
                    </Trans>
                  </span>
                </li>
              </ul>

              <div className="rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-[13px]">
                <span className="font-medium text-primary">
                  <Trans>Try asking</Trans>
                </span>
                <span className="block text-foreground">
                  “<Trans>File my read emails from the last week</Trans>”
                </span>
              </div>

              <EmailFilingSettings hideMasterSwitch />
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
