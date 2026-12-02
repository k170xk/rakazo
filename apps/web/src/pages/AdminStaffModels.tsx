import { Trans, useLingui } from "@lingui/react/macro";
import type { CompanyAdminState, ModelCatalogEntry, StaffLimitsState } from "@rakazo/contracts";
import { allowedModelKey } from "@rakazo/contracts";
import {
  Badge,
  Button,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  NativeSelect,
  NativeSelectOption,
  Spinner,
  Switch,
  toast,
} from "@rakazo/ui-web";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@rakazo/ui-web/components/ui/table";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { Fragment, useMemo, useState } from "react";
import { useSpaceQueries } from "../lib/query";
import { rpc } from "../lib/rpc";
import { errorText } from "../lib/user-error";
import { AllowedModelsPicker } from "./AdminStaffLimits";

type Person = StaffLimitsState["people"][number];
type PeopleFilter = "all" | "choose" | "custom";

function modelLabelMap(models: ModelCatalogEntry[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const entry of models) {
    map.set(allowedModelKey(entry.provider, entry.id), entry.label || entry.id);
  }
  return map;
}

function summarizeAllowedModels(keys: string[], labels: Map<string, string>): string {
  if (!keys.length) return "";
  const names = keys.map((key) => labels.get(key) ?? key.split("/").slice(1).join("/") ?? key);
  if (names.length <= 2) return names.join(", ");
  return `${names.slice(0, 2).join(", ")} +${names.length - 2}`;
}

/** Per-person model choice and allowed-model controls inside Company admin -> Model. */
export function StaffModelsSection({
  state,
  onSaved,
}: {
  state: CompanyAdminState;
  onSaved: (next: CompanyAdminState) => Promise<void>;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const staffLimits = useQuery(queries.companyAdmin.staffLimits.get.queryOptions());
  const catalog = useQuery({
    queryKey: ["company-admin", "catalog"],
    queryFn: () => rpc.models.list(),
    staleTime: 60_000,
  });
  const [open, setOpen] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [peopleFilter, setPeopleFilter] = useState<PeopleFilter>("all");
  const [togglingDefault, setTogglingDefault] = useState(false);

  const models = useMemo(
    () =>
      (catalog.data ?? []).filter(
        (entry: ModelCatalogEntry) => !entry.placeholder && entry.auth !== "oauth",
      ),
    [catalog.data],
  );
  const labels = useMemo(() => modelLabelMap(models), [models]);

  async function toggleMemberModels(checked: boolean) {
    setTogglingDefault(true);
    try {
      await onSaved(await rpc.companyAdmin.setFeatures({ memberModels: checked }));
    } catch (error) {
      toast.error(errorText(error, t`Could not update the company setting`));
    } finally {
      setTogglingDefault(false);
    }
  }

  function savedPerson(next: StaffLimitsState) {
    queryClient.setQueryData(queries.companyAdmin.staffLimits.get.queryKey(), next);
    void queryClient.invalidateQueries({ queryKey: queries.me.key() });
  }

  const memberModelsDefault = state.features.memberModels;
  const people = staffLimits.data?.people ?? [];

  const counts = useMemo(() => {
    let canChoose = 0;
    let custom = 0;
    for (const person of people) {
      const chooses =
        person.modelAccess === null ? memberModelsDefault : person.modelAccess === "choose";
      if (chooses) canChoose += 1;
      if (person.modelAccess !== null || person.allowedModels.length > 0) custom += 1;
    }
    return { all: people.length, choose: canChoose, custom };
  }, [memberModelsDefault, people]);

  const shown = useMemo(() => {
    const query = search.trim().toLowerCase();
    return people.filter((person) => {
      const chooses =
        person.modelAccess === null ? memberModelsDefault : person.modelAccess === "choose";
      const isCustom = person.modelAccess !== null || person.allowedModels.length > 0;
      if (peopleFilter === "choose" && !chooses) return false;
      if (peopleFilter === "custom" && !isCustom) return false;
      if (!query) return true;
      return `${person.name} ${person.email ?? ""}`.toLowerCase().includes(query);
    });
  }, [memberModelsDefault, people, peopleFilter, search]);

  return (
    <section id="staff-models" className="scroll-mt-6 space-y-4" data-testid="staff-models">
      <div>
        <h2 className="text-base font-medium">
          <Trans>Staff model access</Trans>
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          <Trans>
            Choose whether staff stay on the company model or can pick their own models, and enable
            specific models per person from your connected providers.
          </Trans>
        </p>
      </div>

      <div className="flex items-center gap-4 rounded-xl border border-border px-4 py-3">
        <label htmlFor="staff-models-company-default" className="min-w-0 flex-1 cursor-pointer">
          <span className="block text-sm font-medium">
            <Trans>Members choose models by default</Trans>
          </span>
          <span className="block text-[13px] text-muted-foreground">
            <Trans>
              Off: everyone runs on the company model unless enabled individually below. On:
              everyone can choose models unless restricted below.
            </Trans>
          </span>
        </label>
        <Switch
          id="staff-models-company-default"
          checked={memberModelsDefault}
          disabled={togglingDefault}
          onCheckedChange={(checked) => void toggleMemberModels(checked)}
        />
      </div>

      {staffLimits.isPending ? (
        <div className="grid place-items-center py-6">
          <Spinner className="size-5 text-muted-foreground" aria-label={t`Loading…`} />
        </div>
      ) : staffLimits.isError ? (
        <div role="alert" className="flex items-center gap-3 text-sm text-destructive">
          {errorText(staffLimits.error, t`Couldn't load staff model access`)}
          <Button variant="outline" size="sm" onClick={() => void staffLimits.refetch()}>
            <Trans>Retry</Trans>
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label={t`Search people`}
              placeholder={t`Search people`}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="max-w-xs"
            />
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant={peopleFilter === "all" ? "secondary" : "outline"}
                size="sm"
                onClick={() => setPeopleFilter("all")}
              >
                <Trans>All ({counts.all})</Trans>
              </Button>
              <Button
                type="button"
                variant={peopleFilter === "choose" ? "secondary" : "outline"}
                size="sm"
                onClick={() => setPeopleFilter("choose")}
              >
                <Trans>Can choose ({counts.choose})</Trans>
              </Button>
              <Button
                type="button"
                variant={peopleFilter === "custom" ? "secondary" : "outline"}
                size="sm"
                onClick={() => setPeopleFilter("custom")}
              >
                <Trans>Custom ({counts.custom})</Trans>
              </Button>
            </div>
          </div>

          <div className="rounded-xl border border-border px-2">
            <Table className="text-[13.5px]">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="text-muted-foreground">
                    <Trans>Person</Trans>
                  </TableHead>
                  <TableHead className="text-muted-foreground">
                    <Trans>Models</Trans>
                  </TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={3} className="py-6 text-center text-muted-foreground">
                      <Trans>No matching people.</Trans>
                    </TableCell>
                  </TableRow>
                ) : (
                  shown.map((person) => {
                    const chooses =
                      person.modelAccess === null
                        ? memberModelsDefault
                        : person.modelAccess === "choose";
                    const summary = chooses
                      ? summarizeAllowedModels(person.allowedModels, labels)
                      : "";
                    const expanded = open === person.userId;
                    return (
                      <Fragment key={person.userId}>
                        <TableRow>
                          <TableCell>
                            <span className="block text-foreground">{person.name}</span>
                            {person.email && person.email !== person.name ? (
                              <span className="block text-[12px] text-muted-foreground">
                                {person.email}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell>
                            <div className="space-y-1">
                              {chooses ? (
                                <Badge variant="secondary">
                                  {person.allowedModels.length
                                    ? t`Chooses from ${person.allowedModels.length}`
                                    : t`Chooses`}
                                </Badge>
                              ) : (
                                <Badge variant="outline">{t`Company model`}</Badge>
                              )}
                              {summary ? (
                                <span className="block text-[12px] text-muted-foreground">
                                  {summary}
                                </span>
                              ) : null}
                            </div>
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-expanded={expanded}
                              onClick={() => setOpen(expanded ? null : person.userId)}
                            >
                              {expanded ? <Trans>Close</Trans> : <Trans>Edit</Trans>}
                            </Button>
                          </TableCell>
                        </TableRow>
                        {expanded ? (
                          <TableRow className="bg-muted/40 hover:bg-muted/40">
                            <TableCell colSpan={3} className="p-4">
                              <PersonModelsEditor
                                person={person}
                                memberModelsDefault={memberModelsDefault}
                                models={models}
                                modelsLoading={catalog.isPending}
                                onSaved={(next) => {
                                  savedPerson(next);
                                  setOpen(null);
                                }}
                              />
                            </TableCell>
                          </TableRow>
                        ) : null}
                      </Fragment>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </section>
  );
}

function PersonModelsEditor({
  person,
  memberModelsDefault,
  models,
  modelsLoading,
  onSaved,
}: {
  person: Person;
  memberModelsDefault: boolean;
  models: ModelCatalogEntry[];
  modelsLoading: boolean;
  onSaved: (next: StaffLimitsState) => void;
}) {
  const { t } = useLingui();
  const [modelAccess, setModelAccess] = useState<"company" | "choose" | "fixed">(
    person.modelAccess ?? "company",
  );
  const [allowed, setAllowed] = useState(() => new Set(person.allowedModels));
  const [busy, setBusy] = useState(false);

  const chooses = modelAccess === "company" ? memberModelsDefault : modelAccess === "choose";

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const next = await rpc.companyAdmin.staffLimits.setPerson({
        userId: person.userId,
        modelAccess: modelAccess === "company" ? null : modelAccess,
        allowedModels: [...allowed],
      });
      onSaved(next);
      toast.success(t`Model access saved for ${person.name}`);
    } catch (error) {
      toast.error(errorText(error, t`Could not save model access`));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void save(event)}
      className="space-y-4"
      data-testid="person-models-editor"
    >
      <Field>
        <FieldLabel htmlFor={`staff-model-access-${person.userId}`}>
          <Trans>Model choice</Trans>
        </FieldLabel>
        <NativeSelect
          id={`staff-model-access-${person.userId}`}
          value={modelAccess}
          onChange={(event) => setModelAccess(event.target.value as "company" | "choose" | "fixed")}
        >
          <NativeSelectOption value="company">
            {memberModelsDefault
              ? t`Company setting (may choose)`
              : t`Company setting (company model)`}
          </NativeSelectOption>
          <NativeSelectOption value="choose">{t`May choose models`}</NativeSelectOption>
          <NativeSelectOption value="fixed">{t`Always uses the company model`}</NativeSelectOption>
        </NativeSelect>
        <FieldDescription>
          <Trans>
            Someone who may choose can change their assistants' and routines' models. Anyone else
            runs on the company model.
          </Trans>
        </FieldDescription>
      </Field>
      {chooses ? (
        <AllowedModelsPicker
          models={models}
          loading={modelsLoading}
          allowed={allowed}
          onChange={setAllowed}
          idPrefix={`staff-model-${person.userId}`}
        />
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? <Spinner className="me-1 size-3.5" /> : null}
          <Trans>Save</Trans>
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => {
            setModelAccess("company");
            setAllowed(new Set());
          }}
        >
          <Trans>Use company setting</Trans>
        </Button>
      </div>
    </form>
  );
}
