import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { useSpaceQueries } from "../lib/query";
import { openStorageDialog } from "../lib/storage-prompt";
import { InfoTooltip } from "./InfoTooltip";

const RECHECK_MS = 30 * 60_000;

function usageLeft(usedPercent: number) {
  if (usedPercent >= 100) return <Trans>None left</Trans>;
  const left = 100 - usedPercent;
  return <Trans>{left}% left</Trans>;
}

function formatSize(bytes: number) {
  if (bytes <= 0) return "0 KB";
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Agent cache, overall storage and monthly allowance under the to-do list.
 * The allowance is a percentage only; the amount stays in company admin.
 */
export function SidebarMeters({
  mini,
  onOpenStorage,
}: {
  mini: boolean;
  onOpenStorage?: () => void;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const meters = useQuery({
    ...queries.computer.myMeters.queryOptions(),
    staleTime: RECHECK_MS / 2,
    refetchInterval: RECHECK_MS,
  });
  const data = meters.data;
  if (!data) return null;
  const cacheBytes = data.computerBytes ?? 0;
  const storageShare = data.limitBytes > 0 ? Math.min(1, data.usedBytes / data.limitBytes) : 0;
  const storageFull = storageShare >= 0.8;
  const usage = data.usagePercent;
  const open = () => {
    onOpenStorage?.();
    openStorageDialog();
  };

  if (mini) {
    return (
      <div className="flex flex-col items-center gap-1.5 px-2 pt-1">
        <Meter
          label={t`Overall storage (${formatSize(data.usedBytes)} / ${formatSize(data.limitBytes)}) · Agent cache ${formatSize(cacheBytes)}`}
          share={storageShare}
          warn={storageFull}
          onClick={open}
          testId="sidebar-storage"
        />
        {usage === null ? null : (
          <Meter label={t`Usage`} share={usage / 100} warn={usage >= 100} testId="sidebar-usage" />
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-0.5 px-2 pt-0.5 pb-0.5 text-xs text-muted-foreground">
      <div className="flex items-center justify-between gap-2">
        <div
          className="flex min-w-0 items-center gap-1 px-1.5 py-0.5"
          data-testid="sidebar-agent-cache"
        >
          <button
            type="button"
            onClick={open}
            className="flex min-w-0 items-baseline gap-1.5 rounded px-0.5 text-start hover:bg-accent hover:text-foreground"
          >
            <span className="shrink-0">
              <Trans>Agent cache</Trans>
            </span>
            <span className="truncate tabular-nums">{formatSize(cacheBytes)}</span>
          </button>
          <InfoTooltip label={t`Agent cache`}>
            {t`Temporary working files agents create while processing documents. These clear automatically after a few days; your uploaded and attached chat files stay in cloud storage and are re-downloaded automatically if an agent needs them again.`}
          </InfoTooltip>
        </div>
        {usage === null ? null : (
          <div className="flex shrink-0 flex-col gap-1 px-1.5 py-0.5" data-testid="sidebar-usage">
            <span className="flex items-baseline gap-1.5">
              <span>
                <Trans>Usage</Trans>
              </span>
              <span className={`tabular-nums ${usage >= 100 ? "text-destructive" : ""}`}>
                {usageLeft(usage)}
              </span>
            </span>
            <Bar share={usage / 100} warn={usage >= 100} label={t`Usage`} value={usage} thin />
          </div>
        )}
      </div>
      <div
        data-testid="sidebar-storage"
        className="flex min-w-0 flex-col gap-1 rounded-md px-1.5 py-1 hover:bg-accent"
      >
        <div className="flex min-w-0 items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1">
            <button
              type="button"
              onClick={open}
              className="shrink-0 rounded px-0.5 text-start hover:text-foreground"
            >
              <Trans>Overall storage</Trans>
            </button>
            <InfoTooltip label={t`Overall storage`}>
              {t`Your total allowance for files in your chats and agent working folders. Chats aren't meant for permanent storage — download files you want to keep, and click here to clear old ones if you near the limit. Agent cache clears automatically on a daily schedule, while assistants can still pull files back from overall storage whenever they need them again.`}
            </InfoTooltip>
          </div>
          <button
            type="button"
            onClick={open}
            className={`min-w-0 truncate tabular-nums hover:text-foreground ${storageFull ? "text-destructive" : ""}`}
          >
            {formatSize(data.usedBytes)} / {formatSize(data.limitBytes)}
          </button>
        </div>
        <button
          type="button"
          onClick={open}
          aria-label={t`Manage overall storage`}
          className="block w-full text-start"
        >
          <Bar
            share={storageShare}
            warn={storageFull}
            label={t`Overall storage`}
            value={Math.round(storageShare * 100)}
            thin
          />
        </button>
      </div>
    </div>
  );
}

function Meter({
  label,
  share,
  warn,
  onClick,
  testId,
}: {
  label: string;
  share: number;
  warn: boolean;
  onClick?: () => void;
  testId: string;
}) {
  const bar = <Bar share={share} warn={warn} label={label} value={Math.round(share * 100)} />;
  if (!onClick) {
    return (
      <div className="w-full px-1" data-testid={testId} title={label}>
        {bar}
      </div>
    );
  }
  return (
    <button
      type="button"
      className="w-full rounded px-1 py-1 hover:bg-accent"
      aria-label={label}
      title={label}
      data-testid={testId}
      onClick={onClick}
    >
      {bar}
    </button>
  );
}

function Bar({
  share,
  warn,
  label,
  value,
  thin = false,
}: {
  share: number;
  warn: boolean;
  label: string;
  value: number;
  thin?: boolean;
}) {
  return (
    <span
      className={
        thin
          ? "block h-0.5 overflow-hidden rounded-full bg-border"
          : "mt-1 block h-1.5 overflow-hidden rounded-full bg-border"
      }
      role="progressbar"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <span
        className={warn ? "block h-full bg-destructive" : "block h-full bg-primary"}
        style={{ width: `${Math.min(100, Math.max(0, share * 100))}%` }}
      />
    </span>
  );
}
