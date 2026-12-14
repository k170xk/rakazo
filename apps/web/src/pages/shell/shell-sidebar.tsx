import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot, DocumentFormat, Group, NavLink, PageKind } from "@rakazo/contracts";
import { DOCUMENT_LIST_MAX_LIMIT, PAGE_LIST_MAX_LIMIT } from "@rakazo/contracts";
import { accountDisplay } from "@rakazo/core";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  Sidebar,
} from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import {
  Check,
  ChevronsUpDown,
  LayoutGrid,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  UsersRound,
} from "lucide-react";
import type { CSSProperties, ReactNode, RefObject } from "react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { IconTooltip } from "../../components/IconTooltip";
import { InviteDialog } from "../../components/InviteDialog";
import {
  OFFICE_FORMATS,
  OFFICE_STUDIOS,
  officeStudioReady,
} from "../../components/office/registry";
import { PasskeyOffer } from "../../components/PasskeyOffer";
import { SidebarFooter } from "../../components/SidebarFooter";
import { SidebarMeters } from "../../components/SidebarMeters";
import { useBilling } from "../../components/SubscriptionGate";
import { useTodoBadge } from "../../components/todos/todo-count";
import { formatBillingDate } from "../../lib/billing";
import type { BotsSidebarDensity } from "../../lib/bots-sidebar-density-pref";
import type { Organization } from "../../lib/organizations";
import {
  deleteOrganization,
  renameOrganization,
  switchOrganization,
  useOrganizations,
} from "../../lib/organizations";
import { useQueryUserId, useSpaceQueries } from "../../lib/query";
import type { Panel } from "../../lib/right-panel-state";
import { rpc } from "../../lib/rpc";
import { useSignOut } from "../../lib/sign-out";
import { openStorageDialog } from "../../lib/storage-prompt";
import { ActivityList } from "../ActivityList";
import { DeleteOrganizationDialog } from "../OrganizationSettingsPanel";
import { SpaceSearchResults } from "../SpaceSearch";
import type { SettingsSection, ShellOverlay } from "../shell-overlay";
import { readShellOverlay } from "../shell-overlay";
import { SidebarHeader } from "./sidebar-header";
import { SpaceSwitcher, type SwitcherSpace } from "./space-switcher";
import type { SidebarSearch } from "./use-sidebar-search";

/** Focuses the search box once it renders, its text selected so typing replaces it. */
export function focusSidebarSearch() {
  requestAnimationFrame(() => {
    const input = document.querySelector<HTMLInputElement>('input[name="sidebar-search"]');
    input?.focus();
    input?.select();
  });
}

type User = { name?: string | null; email?: string; image?: string | null };

/** The bots sidebar: a drawer on phones, collapsible to icons elsewhere. */
export function ShellSidebar({
  isMobile,
  mobileOpen,
  setMobileOpen,
  density,
  collapsed,
  mini,
  setCollapsedPref,
  createMenuOpen,
  setCreateMenuOpen,
  search,
  bots,
  groups,
  collapsedSidebarSections,
  toggleSidebarSection,
  setPanel,
  navigate,
  setNewSpaceOpen,
  setCreateBotOpen,
  setCreateWorkSpaceOpen,
  roster,
  archived,
  footerLogos,
  user,
  ticketBoardEnabled,
  navLinks,
  openSettings,
  openIntegrations,
  openAdmin,
  openSkills,
  openTour,
  openTodos,
  openWhiteboards,
  openApps,
  openDocuments,
  openSpaceChat,
  spaces,
  activeSpaceId,
  spaceMenuAnchor,
  setSpaceMenu,
}: {
  isMobile: boolean;
  mobileOpen: boolean;
  setMobileOpen: (open: boolean) => void;
  density: BotsSidebarDensity;
  collapsed: boolean;
  mini: boolean;
  setCollapsedPref: (collapsed: boolean) => void;
  createMenuOpen: boolean;
  setCreateMenuOpen: (open: boolean) => void;
  search: SidebarSearch;
  bots: Bot[];
  groups: Group[];
  collapsedSidebarSections: ReadonlySet<string>;
  toggleSidebarSection: (key: string) => void;
  setPanel: (panel: Panel) => void;
  navigate: (path: string) => void;
  setNewSpaceOpen: (open: boolean) => void;
  setCreateBotOpen: (open: boolean) => void;
  setCreateWorkSpaceOpen: (open: boolean) => void;
  roster: ReactNode;
  archived: ReactNode;
  footerLogos: Array<{ name: string; logo?: string | null }>;
  user: User | undefined;
  ticketBoardEnabled: boolean;
  navLinks: NavLink[];
  openSettings: (section: SettingsSection) => void;
  openIntegrations?: () => void;
  openAdmin?: () => void;
  openSkills: () => void;
  openTour: () => void;
  openTodos: () => void;
  openWhiteboards: () => void;
  openApps: () => void;
  /** Opens the newest Word, PowerPoint or Excel file in its studio. */
  openDocuments: (format: DocumentFormat) => void;
  openSpaceChat: (spaceId: string, path: string) => void;
  spaces: readonly SwitcherSpace[];
  activeSpaceId: string | undefined;
  spaceMenuAnchor: RefObject<HTMLElement | null>;
  setSpaceMenu: (menu: { id: string; position: { x: number; y: number } }) => void;
}) {
  const { t } = useLingui();
  const {
    query,
    setQuery,
    searchOpen,
    setSearchOpen,
    searchHits,
    searchLoading,
    searchError,
    retrySearch,
    showSpaceSearch,
    jumpToSearchHit,
    activityMode,
    toggleActivityMode,
    activityFilters,
    setActivityFilters,
    activityFiltersExpanded,
    setActivityFiltersExpanded,
    activityFiltersId,
    activityFilterCount,
  } = search;
  return (
    <>
      <button
        type="button"
        aria-label={t`Close navigation`}
        aria-hidden={mobileOpen ? undefined : true}
        inert={mobileOpen ? undefined : true}
        tabIndex={mobileOpen ? undefined : -1}
        onClick={() => setMobileOpen(false)}
        className={`fixed inset-y-0 end-0 start-[min(calc(100%-48px),316px)] z-30 bg-overlay transition-opacity duration-150 ease-out motion-reduce:transition-none md:hidden ${
          mobileOpen ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      />
      <Sidebar
        collapsible={isMobile ? "none" : "icon"}
        side={document.documentElement.dir === "rtl" ? "right" : "left"}
        data-testid="bots-sidebar"
        data-space-switch="sidebar"
        inert={isMobile && !mobileOpen ? true : undefined}
        aria-hidden={isMobile && !mobileOpen ? true : undefined}
        data-bots-sidebar-density={density}
        data-collapsed={collapsed ? "true" : "false"}
        className={
          isMobile
            ? `fixed inset-y-0 start-0 z-40 flex w-[calc(100%-48px)] max-w-[316px] shrink-0 flex-col border-e pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] border-sidebar-border bg-sidebar transition-transform duration-200 ease-out motion-reduce:transition-none ${mobileOpen ? "translate-x-0" : "-translate-x-full rtl:translate-x-full"}`
            : "h-full overflow-hidden border-sidebar-border"
        }
      >
        <SidebarHeader
          mini={mini}
          createMenuOpen={createMenuOpen}
          setCreateMenuOpen={setCreateMenuOpen}
          activityMode={activityMode}
          toggleActivityMode={() => {
            if (mini) setCollapsedPref(false);
            toggleActivityMode();
          }}
          searchOpen={searchOpen && !mini}
          onSearch={() => {
            if (searchOpen && !mini) {
              if (activityMode) setActivityFilters({ ...activityFilters, query: "" });
              else setQuery("");
              setSearchOpen(false);
              return;
            }
            if (mini) setCollapsedPref(false);
            setSearchOpen(true);
            focusSidebarSearch();
          }}
          setBotsSidebarCollapsedPref={setCollapsedPref}
          bots={bots}
          setMobileSidebarOpen={setMobileOpen}
          setPanel={setPanel}
          navigate={navigate}
          setNewSpaceOpen={setNewSpaceOpen}
          setCreateBotOpen={setCreateBotOpen}
          setCreateWorkSpaceOpen={setCreateWorkSpaceOpen}
        />
        <SpaceSwitcher
          spaces={spaces}
          activeSpaceId={activeSpaceId}
          mini={mini}
          openSpaceChat={openSpaceChat}
          spaceMenuAnchor={spaceMenuAnchor}
          setSpaceMenu={setSpaceMenu}
        />
        {mini ||
        !(
          searchOpen ||
          query ||
          (activityMode && (activityFilterCount > 0 || activityFiltersExpanded))
        ) ? null : (
          <InputGroup
            data-testid="sidebar-search"
            className="mx-2.5 mb-3 w-auto rounded-xl bg-card dark:bg-input border border-border text-muted-foreground focus-within:border-ring"
          >
            <InputGroupAddon>
              <Search size={16} strokeWidth={1.8} aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              value={activityMode ? activityFilters.query : query}
              onChange={(e) => {
                if (activityMode) setActivityFilters({ ...activityFilters, query: e.target.value });
                else setQuery(e.target.value);
              }}
              onKeyDown={(event) => {
                if (
                  event.key !== "Escape" ||
                  event.nativeEvent.isComposing ||
                  event.keyCode === 229
                )
                  return;
                if (activityMode) setActivityFilters({ ...activityFilters, query: "" });
                else setQuery("");
                setSearchOpen(false);
              }}
              placeholder={activityMode ? t`Search runs` : t`Search`}
              aria-label={activityMode ? t`Search runs` : t`Search`}
              autoComplete="off"
              name="sidebar-search"
            />
            {activityMode ? (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon-sm"
                  aria-label={t`Filters`}
                  aria-expanded={activityFiltersExpanded}
                  aria-controls={activityFiltersId}
                  onClick={() => setActivityFiltersExpanded((expanded) => !expanded)}
                  className="relative rounded-lg"
                >
                  <SlidersHorizontal size={16} aria-hidden="true" />
                  {activityFilterCount > 0 ? (
                    <span
                      data-testid="activity-filter-indicator"
                      aria-hidden="true"
                      className="absolute end-1 top-1 size-1.5 rounded-full bg-primary"
                    />
                  ) : null}
                </InputGroupButton>
              </InputGroupAddon>
            ) : null}
          </InputGroup>
        )}
        <div className="rk-scroll scroll-fade-y scroll-fade-12 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2.5 pb-2.5">
          {showSpaceSearch && !mini ? (
            <SpaceSearchResults
              hits={searchHits}
              loading={searchLoading}
              error={searchError}
              onRetry={retrySearch}
              onSelect={(hit) => jumpToSearchHit(hit)}
            />
          ) : (
            <>
              {activityMode && !mini ? (
                <ActivityList
                  bots={bots}
                  groups={groups}
                  toggledSections={collapsedSidebarSections}
                  onToggleSection={toggleSidebarSection}
                  onOpenBot={(bot) => {
                    setMobileOpen(false);
                    navigate(`/app/${bot.id}`);
                  }}
                  onOpenGroup={(group) => {
                    setMobileOpen(false);
                    navigate(`/app/g/${group.id}`);
                  }}
                  filters={activityFilters}
                  onFiltersChange={setActivityFilters}
                  filtersExpanded={activityFiltersExpanded}
                  filtersId={activityFiltersId}
                  onOpenRun={(run) => {
                    setMobileOpen(false);
                    if (run.groupId) navigate(`/app/g/${run.groupId}`);
                    else navigate(`/app/${run.botId}`);
                  }}
                />
              ) : null}
              {roster}
            </>
          )}
          <div className={mini ? "hidden" : "contents"}>{archived}</div>
        </div>
        <div className={mini ? "hidden" : "contents"}>
          <PasskeyOffer />
        </div>
        <div className={mini ? "pt-2" : "pt-3"}>
          <SidebarPills
            mini={mini}
            onOpenTodos={() => {
              setMobileOpen(false);
              openTodos();
            }}
            onOpenWhiteboards={() => {
              setMobileOpen(false);
              openWhiteboards();
            }}
            onOpenApps={() => {
              setMobileOpen(false);
              openApps();
            }}
            onOpenDocuments={(format) => {
              setMobileOpen(false);
              openDocuments(format);
            }}
          />
        </div>
        <div className={mini ? "flex justify-center px-1 pt-1" : "px-2.5 pt-1"}>
          {mini ? (
            <IconTooltip label={t`Get to know OCSC Intelligence`}>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t`Get to know OCSC Intelligence`}
                data-testid="open-ocsc-tour"
                onClick={() => {
                  setMobileOpen(false);
                  openTour();
                }}
              >
                <Sparkles className="text-primary" />
              </Button>
            </IconTooltip>
          ) : (
            <Button
              variant="outline"
              data-testid="open-ocsc-tour"
              className="h-9 w-full justify-start gap-2.5 border-primary/40 bg-primary/10 font-normal hover:bg-primary/15 dark:hover:bg-primary/15"
              onClick={() => {
                setMobileOpen(false);
                openTour();
              }}
            >
              <Sparkles className="text-primary" />
              <span className="min-w-0 truncate">
                <Trans>Get to know OCSC Intelligence</Trans>
              </span>
            </Button>
          )}
        </div>
        <ShellSidebarFooter
          mini={mini}
          logos={footerLogos}
          user={user}
          ticketBoardEnabled={ticketBoardEnabled}
          navLinks={navLinks}
          closeMobileSidebar={() => setMobileOpen(false)}
          navigate={navigate}
          openSettings={openSettings}
          openIntegrations={openIntegrations}
          openAdmin={openAdmin}
          openSkills={openSkills}
          openSpaceChat={openSpaceChat}
          setCreateWorkSpaceOpen={setCreateWorkSpaceOpen}
        />
        <div className={mini ? "-mt-1 pb-2" : "-mt-2 pb-2"}>
          <SidebarMeters mini={mini} onOpenStorage={() => setMobileOpen(false)} />
        </div>
      </Sidebar>
    </>
  );
}

function ShellSidebarFooter({
  mini,
  logos,
  user,
  ticketBoardEnabled,
  navLinks,
  closeMobileSidebar,
  navigate,
  openSettings,
  openIntegrations,
  openAdmin,
  openSkills,
  openSpaceChat,
  setCreateWorkSpaceOpen,
}: {
  mini: boolean;
  logos: Array<{ name: string; logo?: string | null }>;
  user: User | undefined;
  ticketBoardEnabled: boolean;
  navLinks: NavLink[];
  closeMobileSidebar: () => void;
  navigate: (path: string) => void;
  openSettings: (section: SettingsSection) => void;
  openIntegrations?: () => void;
  openAdmin?: () => void;
  openSkills: () => void;
  openSpaceChat: (spaceId: string, path: string) => void;
  setCreateWorkSpaceOpen: (open: boolean) => void;
}) {
  const { t, i18n } = useLingui();
  const userId = useQueryUserId();
  const { organizations, activeOrganizationId } = useOrganizations();
  const { status: billing, showPlans } = useBilling();
  const freeUntil =
    billing?.funding === "byok" &&
    billing.byokFreeUntil &&
    new Date(billing.byokFreeUntil) > new Date()
      ? billing.byokFreeUntil
      : null;
  const [menuOpen, setMenuOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [deletingOrganization, setDeletingOrganization] = useState<Organization | null>(null);
  const referral = billing?.referral;
  const [logOutError, setLogOutError] = useState<string | null>(null);
  const { signingOut, logOut } = useSignOut("/sign-in", (message) => {
    // A failed sign-out reloads the page: reopen the menu so its error shows.
    setMenuOpen(true);
    setLogOutError(message);
  });
  const { label: userName, initial: initials } = accountDisplay(user ?? {}, t`You`);
  const day = freeUntil ? formatBillingDate(freeUntil, i18n.locale || "en") : "";
  return (
    <>
      {freeUntil && !mini ? (
        <div className="mx-2.5 flex items-center justify-between gap-2 ps-2.5 text-sm text-muted-foreground">
          <span className="min-w-0 truncate">
            <Trans>Free plan ends {day}</Trans>
          </span>
          {billing?.canManage ? (
            <Button variant="outline" size="sm" onClick={showPlans}>
              <Trans>Upgrade</Trans>
            </Button>
          ) : null}
        </div>
      ) : null}
      {mini ? null : <SharedChatsLink />}
      <SidebarFooter
        mini={mini}
        logos={logos}
        name={userName}
        initials={initials}
        image={user?.image}
        email={user?.email}
        open={menuOpen}
        onOpenChange={(open) => {
          setMenuOpen(open);
          if (!open) setLogOutError(null);
        }}
        onIntegrations={
          openIntegrations
            ? () => {
                setMenuOpen(false);
                openIntegrations();
              }
            : undefined
        }
        onAdmin={
          openAdmin
            ? () => {
                setMenuOpen(false);
                closeMobileSidebar();
                openAdmin();
              }
            : undefined
        }
        onSkills={() => {
          setMenuOpen(false);
          openSkills();
        }}
        onBoard={
          ticketBoardEnabled
            ? () => {
                setMenuOpen(false);
                closeMobileSidebar();
                navigate("/app/board");
              }
            : undefined
        }
        links={navLinks}
        onLink={(link) => {
          setMenuOpen(false);
          closeMobileSidebar();
          navigate(`/app/x/${link.id}`);
        }}
        onArtifacts={() => {
          setMenuOpen(false);
          closeMobileSidebar();
          navigate("/app/artifacts");
        }}
        onStorage={() => {
          setMenuOpen(false);
          closeMobileSidebar();
          openStorageDialog();
        }}
        onSettings={() => {
          setMenuOpen(false);
          openSettings("organization");
        }}
        onCreateWorkSpace={() => {
          setMenuOpen(false);
          closeMobileSidebar();
          setCreateWorkSpaceOpen(true);
        }}
        onInvite={
          referral
            ? () => {
                setMenuOpen(false);
                setInviteOpen(true);
              }
            : undefined
        }
        onLogOut={() => {
          setLogOutError(null);
          void logOut();
        }}
        signingOut={signingOut}
        logOutError={logOutError}
        organizations={organizations}
        activeOrganizationId={activeOrganizationId}
        onSwitchOrganization={(organization) => {
          setMenuOpen(false);
          if (organization.id !== activeOrganizationId)
            void switchOrganization(userId, organization, openSpaceChat);
        }}
        onRenameOrganization={(organization, name) =>
          renameOrganization(userId, organization, name)
        }
        onDeleteOrganization={(organization) => {
          setMenuOpen(false);
          setDeletingOrganization(organization);
        }}
      />
      {deletingOrganization ? (
        <DeleteOrganizationDialog
          organization={deletingOrganization}
          onCancel={() => setDeletingOrganization(null)}
          onConfirm={async () => {
            await deleteOrganization(userId, deletingOrganization);
            setDeletingOrganization(null);
          }}
        />
      ) : null}
      {referral ? (
        <InviteDialog referral={referral} open={inviteOpen} onOpenChange={setInviteOpen} />
      ) : null}
    </>
  );
}

type StudioKey = "todos" | "apps" | "whiteboards" | DocumentFormat;

type Studio = {
  key: StudioKey;
  src: string;
  name: string;
  ready: boolean;
  count: string | null;
  testId: string;
  onOpen: () => void;
};

/** Studio: to-do lists, apps, boards, and the studios that join them later, in one menu so the list can grow. */
function SidebarPills({
  mini,
  onOpenTodos,
  onOpenWhiteboards,
  onOpenApps,
  onOpenDocuments,
}: {
  mini: boolean;
  onOpenTodos: () => void;
  onOpenWhiteboards: () => void;
  onOpenApps: () => void;
  onOpenDocuments: (format: DocumentFormat) => void;
}) {
  const { t } = useLingui();
  const { open, arrivals } = useTodoBadge();
  const celebrating = useCelebration(arrivals);
  const appCount = useOwnPageCount("app");
  const boardCount = useOwnPageCount("whiteboard");
  const soon = t`Coming soon`;
  const documentCounts = useOwnDocumentCounts();
  const [searchParams] = useSearchParams();
  const active = activeStudio(readShellOverlay(searchParams));
  const studios: Studio[] = [
    {
      key: "todos",
      src: "/icons/studios/todo.png",
      name: t`To do`,
      ready: true,
      count: open > 0 ? String(open) : null,
      testId: "open-todo-list",
      onOpen: onOpenTodos,
    },
    {
      key: "apps",
      src: "/icons/studios/apps.png",
      name: t`Apps`,
      ready: true,
      count: appCount,
      testId: "open-apps",
      onOpen: onOpenApps,
    },
    {
      key: "whiteboards",
      src: "/icons/studios/board.png",
      name: t`Board`,
      ready: true,
      count: boardCount,
      testId: "open-whiteboards",
      onOpen: onOpenWhiteboards,
    },
    ...OFFICE_FORMATS.map((format) => ({
      key: format,
      src: OFFICE_STUDIOS[format].icon,
      name: OFFICE_STUDIOS[format].label(),
      ready: officeStudioReady(format),
      count: documentCounts[format],
      testId: `open-${format}`,
      onOpen: () => onOpenDocuments(format),
    })),
  ];
  const current = studios.find((studio) => studio.key === active) ?? null;
  const total = totalCount(studios.map((studio) => (studio.ready ? studio.count : null)));
  const studiosLabel = t`Studios`;
  const triggerLabel = current ? `${studiosLabel}, ${current.name}` : studiosLabel;
  const badgeClass =
    "grid min-w-4 shrink-0 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-4 text-primary-foreground";
  const items = studios.map((studio) => {
    const isActive = studio.key === active;
    return (
      <DropdownMenuItem
        key={studio.key}
        data-testid={studio.ready ? studio.testId : undefined}
        aria-current={isActive ? "true" : undefined}
        disabled={!studio.ready}
        onClick={studio.onOpen}
        className={`min-h-8 gap-2 ${isActive ? "bg-primary/10 font-medium" : ""} ${
          studio.ready ? "" : "grayscale"
        }`}
      >
        <img src={studio.src} alt="" className="size-5 shrink-0 object-contain" />
        <span className="min-w-0 flex-1 truncate text-[13px]">{studio.name}</span>
        {studio.ready ? (
          studio.count ? (
            <span className={badgeClass}>{studio.count}</span>
          ) : null
        ) : (
          <span className="shrink-0 text-[11px] text-muted-foreground">{soon}</span>
        )}
        {isActive ? <Check aria-hidden="true" className="size-3.5 text-primary" /> : null}
      </DropdownMenuItem>
    );
  });
  const triggerIcon = (className: string) =>
    current ? (
      <img src={current.src} alt="" className={`${className} shrink-0 object-contain`} />
    ) : (
      <LayoutGrid aria-hidden="true" className="size-4 shrink-0 text-primary" />
    );
  if (mini) {
    return (
      <div className="flex justify-center px-1">
        <DropdownMenu>
          <IconTooltip label={triggerLabel}>
            <DropdownMenuTrigger
              data-testid="studios-menu"
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={triggerLabel}
                  className="relative data-popup-open:bg-accent"
                />
              }
            >
              {triggerIcon("size-7")}
              <CornerCount count={total} />
              {celebrating ? <TodoStars key={arrivals} className="top-1.5 right-1.5" /> : null}
            </DropdownMenuTrigger>
          </IconTooltip>
          <DropdownMenuContent side="inline-end" align="end" sideOffset={8} className="w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel>{studiosLabel}</DropdownMenuLabel>
              {items}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  }
  return (
    <div className="mx-2.5">
      <DropdownMenu>
        <DropdownMenuTrigger
          data-testid="studios-menu"
          className="relative flex h-9 w-full min-w-0 items-center gap-2 rounded-md border border-border bg-background px-2 text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-accent"
        >
          {triggerIcon("size-5")}
          <span className="flex min-w-0 flex-1 items-baseline gap-1.5 text-left text-[13px] leading-tight">
            <span className="shrink-0 font-medium">{studiosLabel}</span>
            {current ? (
              <span className="min-w-0 truncate text-muted-foreground">{current.name}</span>
            ) : null}
          </span>
          {total ? (
            <span key={arrivals} className={`${badgeClass} ${celebrating ? "rk-todo-pop" : ""}`}>
              {total}
            </span>
          ) : null}
          {celebrating ? <TodoStars key={arrivals} className="top-1/2 right-8" /> : null}
          <ChevronsUpDown aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="max-h-[min(var(--available-height),24rem)]">
          <DropdownMenuGroup>{items}</DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** Which studio the URL has open, if any. */
function activeStudio(overlay: ShellOverlay): StudioKey | null {
  if (!overlay) return null;
  if (overlay.kind === "todos" || overlay.kind === "apps" || overlay.kind === "whiteboards") {
    return overlay.kind;
  }
  return overlay.kind === "doc" ? overlay.format : null;
}

/** The studios' counts added up; a capped count keeps its plus. */
function totalCount(counts: (string | null)[]): string | null {
  let sum = 0;
  let capped = false;
  for (const count of counts) {
    if (!count) continue;
    sum += Number.parseInt(count, 10);
    if (count.endsWith("+")) capped = true;
  }
  return sum === 0 ? null : `${sum}${capped ? "+" : ""}`;
}

/** How many apps or boards this person has. The list caps at one page; a fuller list shows that cap with a plus. */
function useOwnPageCount(kind: PageKind): string | null {
  const queries = useSpaceQueries();
  const list = useQuery({
    ...queries.pages.list.queryOptions({ input: { kind, limit: PAGE_LIST_MAX_LIMIT } }),
    staleTime: 60_000,
  });
  const loaded = list.data?.items.length ?? 0;
  if (loaded === 0) return null;
  return list.data?.nextCursor ? `${loaded}+` : String(loaded);
}

/** How many Word, PowerPoint, Excel and PDF files this person has, from one capped list of each. */
function useOwnDocumentCounts(): Record<DocumentFormat, string | null> {
  const queries = useSpaceQueries();
  const read = (format: DocumentFormat) => ({
    ...queries.documents.list.queryOptions({
      input: { format, limit: DOCUMENT_LIST_MAX_LIMIT },
    }),
    staleTime: 60_000,
    enabled: officeStudioReady(format),
  });
  const counts = {
    docx: useQuery(read("docx")).data?.items.length ?? 0,
    pptx: useQuery(read("pptx")).data?.items.length ?? 0,
    xlsx: useQuery(read("xlsx")).data?.items.length ?? 0,
    pdf: useQuery(read("pdf")).data?.items.length ?? 0,
    jantt: useQuery(read("jantt")).data?.items.length ?? 0,
  };
  const shown = (count: number) =>
    count === 0 ? null : count >= DOCUMENT_LIST_MAX_LIMIT ? `${count}+` : String(count);
  return {
    docx: shown(counts.docx),
    pptx: shown(counts.pptx),
    xlsx: shown(counts.xlsx),
    pdf: shown(counts.pdf),
    jantt: shown(counts.jantt),
  };
}

/** The same corner count the To do pill uses, sitting on the pill rather than in its label. */
function CornerCount({ count }: { count: string | null }) {
  if (!count) return null;
  return (
    <span className="pointer-events-none absolute -top-1.5 -right-1 z-10 grid min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-4 text-primary-foreground">
      {count}
    </span>
  );
}

/** True for a moment after `arrivals` goes up. */
function useCelebration(arrivals: number): boolean {
  const [active, setActive] = useState(false);
  useEffect(() => {
    if (arrivals === 0) return;
    setActive(true);
    const timer = setTimeout(() => setActive(false), 1_200);
    return () => clearTimeout(timer);
  }, [arrivals]);
  return active;
}

const STARS = [
  { tx: "-22px", ty: "-20px", color: "text-amber-400", size: "size-3" },
  { tx: "20px", ty: "-24px", color: "text-primary", size: "size-2.5" },
  { tx: "26px", ty: "4px", color: "text-sky-400", size: "size-3" },
  { tx: "-26px", ty: "6px", color: "text-fuchsia-400", size: "size-2.5" },
  { tx: "-6px", ty: "-30px", color: "text-amber-300", size: "size-2" },
  { tx: "10px", ty: "22px", color: "text-primary", size: "size-2" },
];

function TodoStars({ className }: { className: string }) {
  return (
    <span aria-hidden="true" className={`pointer-events-none absolute ${className}`}>
      {STARS.map((star) => (
        <Star
          key={`${star.tx}${star.ty}`}
          className={`rk-todo-star absolute top-0 left-0 fill-current ${star.color} ${star.size}`}
          style={{ "--tx": star.tx, "--ty": star.ty } as CSSProperties}
        />
      ))}
    </span>
  );
}

/** Shown once someone has added you to their group chat. */
function SharedChatsLink() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let cancelled = false;
    rpc.groups
      .shared(undefined, { context: { spaceId: null } })
      .then((shared) => {
        if (!cancelled) setCount(shared.length);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  if (count === 0) return null;
  return (
    <Link
      to="/shared"
      className="mx-2.5 flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-foreground hover:bg-accent"
    >
      <UsersRound size={16} className="text-muted-foreground" aria-hidden="true" />
      <span className="flex-1">
        <Trans>Shared with you</Trans>
      </span>
      <span className="text-xs text-muted-foreground">{count}</span>
    </Link>
  );
}
