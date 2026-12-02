import { Trans, useLingui } from "@lingui/react/macro";
import type {
  CompanyAdminState,
  CompanyAssistantModel,
  EvolveAssistant,
  ModelCatalogEntry,
} from "@rakazo/contracts";
import { Badge, NativeSelect, NativeSelectOption, toast } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { thinkingLevelLabel } from "../lib/model-catalog";
import { rpc } from "../lib/rpc";
import { errorText } from "../lib/user-error";

/** Per Evolve assistant, the model its bots run on instead of the company model. */
export function CompanyAssistantModelsSection({
  state,
  onSaved,
}: {
  state: CompanyAdminState;
  onSaved: (next: CompanyAdminState) => Promise<void>;
}) {
  const { t } = useLingui();
  const assistants = useQuery({
    queryKey: ["company-admin", "evolve-assistants"],
    queryFn: () => rpc.bots.evolveAssistants(),
    staleTime: 60_000,
  });
  const catalog = useQuery({
    queryKey: ["company-admin", "catalog"],
    queryFn: () => rpc.models.list(),
    staleTime: 60_000,
  });
  const [busy, setBusy] = useState<string | null>(null);
  const company = state.model;
  const connectedProviders = new Set<string>([
    ...(company ? [company.provider] : []),
    ...(state.providerKeys ?? []).map((item) => item.provider),
  ]);
  const models = (catalog.data ?? []).filter(
    (entry: ModelCatalogEntry) =>
      connectedProviders.has(entry.provider) && entry.auth !== "oauth" && !entry.placeholder,
  );

  async function save(assistantId: string, chosen: CompanyAssistantModel | null) {
    const next = { ...state.assistantModels };
    if (chosen) next[assistantId] = chosen;
    else delete next[assistantId];
    setBusy(assistantId);
    try {
      await onSaved(await rpc.companyAdmin.setTools({ assistantModels: next }));
      toast.success(t`Saved`);
    } catch (err) {
      toast.error(errorText(err, t`Could not save the assistant model`));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-base font-medium">
          <Trans>Evolve assistant models</Trans>
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          <Trans>
            Agents people start from one of these assistants run on the model chosen here, using a
            company provider key. Blank agents, and assistants left on the company model, use the
            company model above.
          </Trans>
        </p>
      </div>
      {connectedProviders.size === 0 ? (
        <p className="text-sm text-muted-foreground">
          <Trans>Save a company model first; assistant models run on its key.</Trans>
        </p>
      ) : assistants.isPending ? (
        <p className="text-sm text-muted-foreground">
          <Trans>Loading assistants…</Trans>
        </p>
      ) : !assistants.data?.length ? (
        <p className="text-sm text-muted-foreground">
          <Trans>No Evolve assistants are available. Check that Evolve is linked.</Trans>
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {assistants.data.map((assistant) => {
            const stored = state.assistantModels[assistant.id];
            return (
              <AssistantModelRow
                key={assistant.id}
                assistant={assistant}
                chosen={stored && connectedProviders.has(stored.provider) ? stored : null}
                companyProvider={company?.provider ?? null}
                companyModelId={company?.modelId ?? null}
                multiProvider={connectedProviders.size > 1}
                models={models}
                busy={busy === assistant.id}
                onSave={(chosen) => void save(assistant.id, chosen)}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}

const assistantOptionValue = (provider: string, modelId: string) => `${provider}\0${modelId}`;

function parseAssistantOptionValue(value: string): { provider: string; modelId: string } | null {
  if (!value) return null;
  const split = value.indexOf("\0");
  if (split < 1) return null;
  return { provider: value.slice(0, split), modelId: value.slice(split + 1) };
}

function AssistantModelRow({
  assistant,
  chosen,
  companyProvider,
  companyModelId,
  multiProvider,
  models,
  busy,
  onSave,
}: {
  assistant: EvolveAssistant;
  chosen: CompanyAssistantModel | null;
  companyProvider: string | null;
  companyModelId: string | null;
  multiProvider: boolean;
  models: ModelCatalogEntry[];
  busy: boolean;
  onSave: (chosen: CompanyAssistantModel | null) => void;
}) {
  const { t } = useLingui();
  const thinkingLevels = (
    models.find((entry) => entry.provider === chosen?.provider && entry.id === chosen?.modelId)
      ?.thinkingLevels ?? []
  ).filter((level) => level !== "off");
  const companyLabel =
    models.find((entry) => entry.provider === companyProvider && entry.id === companyModelId)
      ?.label ??
    companyModelId ??
    t`default`;
  const selectedValue = chosen ? assistantOptionValue(chosen.provider, chosen.modelId) : "";
  const selectable = models.filter(
    (entry) =>
      !(entry.provider === companyProvider && entry.id === companyModelId) ||
      (entry.provider === chosen?.provider && entry.id === chosen?.modelId),
  );
  const grouped = new Map<string, { name: string; entries: ModelCatalogEntry[] }>();
  for (const entry of selectable) {
    const group = grouped.get(entry.provider) ?? {
      name: entry.providerName ?? entry.provider,
      entries: [],
    };
    group.entries.push(entry);
    grouped.set(entry.provider, group);
  }

  return (
    <li className="space-y-2 px-4 py-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-medium">{assistant.name}</span>
          {assistant.knowledge ? (
            <Badge variant="secondary">
              <Trans>Knowledge files</Trans>
            </Badge>
          ) : null}
        </div>
        {assistant.description ? (
          <p className="truncate text-xs text-muted-foreground">{assistant.description}</p>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <NativeSelect
          className="w-80 max-w-full"
          aria-label={t`Model for ${assistant.name}`}
          data-testid={`assistant-model-${assistant.id}`}
          value={selectedValue}
          disabled={busy || !models.length}
          onChange={(event) => {
            const parsed = parseAssistantOptionValue(event.target.value);
            onSave(
              parsed
                ? { provider: parsed.provider, modelId: parsed.modelId, thinkingLevel: null }
                : null,
            );
          }}
        >
          <NativeSelectOption value="">{t`Company model (${companyLabel})`}</NativeSelectOption>
          {multiProvider
            ? [...grouped.entries()].map(([providerId, group]) => (
                <optgroup key={providerId} label={group.name}>
                  {group.entries.map((entry) => (
                    <NativeSelectOption
                      key={assistantOptionValue(entry.provider, entry.id)}
                      value={assistantOptionValue(entry.provider, entry.id)}
                    >
                      {entry.label}
                    </NativeSelectOption>
                  ))}
                </optgroup>
              ))
            : selectable.map((entry) => (
                <NativeSelectOption
                  key={assistantOptionValue(entry.provider, entry.id)}
                  value={assistantOptionValue(entry.provider, entry.id)}
                >
                  {entry.label}
                </NativeSelectOption>
              ))}
        </NativeSelect>
        {chosen && thinkingLevels.length ? (
          <NativeSelect
            className="w-44"
            aria-label={t`Thinking for ${assistant.name}`}
            value={chosen.thinkingLevel ?? ""}
            disabled={busy}
            onChange={(event) =>
              onSave({
                ...chosen,
                thinkingLevel: thinkingLevels.find((level) => level === event.target.value) ?? null,
              })
            }
          >
            <NativeSelectOption value="">{t`Company thinking`}</NativeSelectOption>
            {thinkingLevels.map((level) => (
              <NativeSelectOption key={level} value={level}>
                {thinkingLevelLabel(level)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        ) : null}
      </div>
    </li>
  );
}
