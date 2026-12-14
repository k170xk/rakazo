import { Trans, useLingui } from "@lingui/react/macro";
import type {
  AgentSkillCatalogEntry,
  Bot,
  SpaceMemoryConfig,
  ThreadMessage,
  VoiceStatus,
} from "@rakazo/contracts";
import {
  attachmentMaxBytes,
  attachmentMaxCount,
  DEFAULT_NEW_BOT_AVATAR_SET,
} from "@rakazo/contracts";
import {
  accountDisplay,
  answerableAskMessageIds,
  channelMessageSender,
  dismissableAskMessageIds,
  foldPeerReplies,
  groupBotsForSidebar,
  isActive,
  isRunWorking,
  memberName,
  newClientId,
} from "@rakazo/core";
import { fetchFresh, writeSaved } from "@rakazo/core/query";
import type { GroupAvatarMember } from "@rakazo/ui-web";
import { BotAvatar, Button, toast } from "@rakazo/ui-web";
import { useIsMobile } from "@rakazo/ui-web/hooks/use-mobile";
import { useQuery } from "@tanstack/react-query";
import {
  Building2,
  Keyboard,
  Lock,
  Monitor,
  Moon,
  Plug,
  Plus,
  ScrollText,
  Sun,
  Users,
} from "lucide-react";
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useParams } from "react-router-dom";
import { ComputerUpdateProgress } from "../components/ComputerUpdateProgress";
import { CreateOrganizationDialog } from "../components/CreateOrganizationDialog";
import { CallCard, CallReturnBar } from "../components/call/CallCard";
import { IncomingCall } from "../components/call/IncomingCall";
import {
  CompanyAnnouncements,
  PENDING_ANNOUNCEMENTS_KEY,
} from "../components/announcements/CompanyAnnouncements";
import { EnableNotificationsDialog } from "../components/EnableNotificationsDialog";
import { PageLoading } from "../components/PageLoading";
import { PageViewHost } from "../components/pages/PageViewHost";
import { registerRenderStudioHost } from "../components/render-studio/host";
import { RenderStudioDialog } from "../components/render-studio/RenderStudioDialog";
import { StorageDialog } from "../components/StorageDialog";
import type { ArtifactTarget } from "../lib/artifact-open";
import { authClient } from "../lib/auth";
import { peekBootstrapSeed } from "../lib/bootstrap";
import type { BotsSidebarDensity } from "../lib/bots-sidebar-density-pref";
import {
  getBotsSidebarDensity,
  subscribeBotsSidebarDensity,
} from "../lib/bots-sidebar-density-pref";
import { readBotsSidebarCollapsed, writeBotsSidebarCollapsed } from "../lib/bots-sidebar-pref";
import { setCallMinimized, startCall, useCallSession } from "../lib/call-session";
import { openNativePushChat, subscribeOpenPushChat } from "../lib/capacitor-push";
import { applyCompanyChatSettings } from "../lib/company-chat-settings";
import {
  getComposerEnterToSend,
  subscribeComposerEnterToSend,
} from "../lib/composer-enter-to-send-pref";
import { desktopBridge } from "../lib/desktop";
import { hasOpenDialog } from "../lib/has-open-dialog";
import { APP_VIEW_PARAM, PAGE_PARAM, PagesProvider, usePagesForChat } from "../lib/pages";
import { markAfterPaint, markOnce } from "../lib/performance";
import { usePreloadRecoveryState } from "../lib/preload-recovery";
import { lastChatKey, lastChatOf, queryClient, spaceQueries, spaceSeedKey } from "../lib/query";
import { refreshMainPaInstructions } from "../lib/refresh-main-pa";
import type { Panel } from "../lib/right-panel-state";
import { rightPanelStorageKey } from "../lib/right-panel-state";
import { createSpaceRpc, selectedSpaceId, selectSpace } from "../lib/rpc";
import { useSidebarSort } from "../lib/sidebar-sort";
import { markShellReady, useSpaceEpoch } from "../lib/space-switch";
import { studioActivity } from "../lib/studio-activity";
import { activeThreadRuns } from "../lib/thread-events";
import { getToolActivityEnabled, subscribeToolActivity } from "../lib/tool-activity-preference";
import type { AppearancePreference } from "../lib/ui-appearance";
import { getUiAppearancePreference, setUiAppearance } from "../lib/ui-appearance";
import { useDesktopBadge } from "../lib/use-desktop-badge";
import { errorText } from "../lib/user-error";
import { RoutineLimitDialog } from "../components/RoutineLimitDialog";
import {
  isActiveRoutineCapMessage,
  onRoutineMetersChanged,
  openRoutineLimitDialog,
} from "../lib/routine-limit-prompt";
import { HostComputerPrompt } from "./HostComputerPrompt";
import { RoutineList } from "./RoutineEditor";
import { useSettingsNavItems } from "./settings-nav";
import { ChatContextMenu } from "./shell/chat-context-menu";
import { ChatFindBar } from "./shell/chat-find-bar";
import { ChatHeader } from "./shell/chat-header";
import { FALLBACK_BOT_COLOR } from "./shell/chat-shared";
import type { CommandPaletteAction } from "./shell/command-palette";
import { Composer } from "./shell/composer";
import { ComputerOverlay } from "./shell/computer-overlay";
import { ComputerPanel } from "./shell/computer-panel";
import type { CreateBotDialogInput } from "./shell/create-bot-dialog";
import { DockedTranscript } from "./shell/docked-transcript";
import { DrawingsButton, MAX_DRAWING_PAGES } from "./shell/drawings-dialog";
import { EvolveArchive } from "./shell/evolve-history";
import { EvolveReferencesAction } from "./shell/evolve-references";
import type { ImportSetupTarget } from "./shell/import-setup-card";
import { KeyboardShortcutsDialog } from "./shell/keyboard-shortcuts-dialog";
import { ShellDialogs, useShellDialogs } from "./shell/shell-dialogs";
import { AppOverlays, SettingsOverlays } from "./shell/shell-overlays";
import { cycleBotId, isApplePlatform, useShellShortcuts } from "./shell/shell-shortcuts";
import { focusSidebarSearch, ShellSidebar } from "./shell/shell-sidebar";
import { ShellSidePanel } from "./shell/side-panel";
import { BotsSidebarLayout } from "./shell/sidebar-layout";
import { SidebarRoster } from "./shell/sidebar-roster";
import { commitSpaceRename, countUnreadChats, sidebarGroupsForSpaces } from "./shell/space-sidebar";
import { Transcript } from "./shell/transcript";
import { useBrowserNotifications } from "./shell/use-browser-notifications";
import { useChatRead } from "./shell/use-chat-read";
import { useComposerActions } from "./shell/use-composer-actions";
import { useComposerMentions } from "./shell/use-composer-mentions";
import { useComputerControls, useComputerState } from "./shell/use-computer";
import { useMessageJump } from "./shell/use-message-jump";
import { useMobileSidebar } from "./shell/use-mobile-sidebar";
import { useReadAloud } from "./shell/use-read-aloud";
import { useReportedUiLocale } from "./shell/use-reported-ui-locale";
import { useRightPanel, useRightPanelRestore } from "./shell/use-right-panel";
import { useRoutineEditor } from "./shell/use-routine-editor";
import { useShellNavigation } from "./shell/use-shell-navigation";
import { useSidebarExpansion } from "./shell/use-sidebar-expansion";
import { useSidebarSearch } from "./shell/use-sidebar-search";
import { useRosterDrop, useSpaceBootstrap, useSpaceRoster } from "./shell/use-space-roster";
import { useOpenSpaceChat } from "./shell/use-space-switch";
import { useThreadState } from "./shell/use-thread-state";
import { useThreadSync } from "./shell/use-thread-sync";
import type { SettingsSection } from "./shell-overlay";
import {
  isCompanySettingsSection,
  searchString,
  withDocumentOverlay,
  withShellOverlay,
} from "./shell-overlay";

const NO_AGENT_SKILLS: AgentSkillCatalogEntry[] = [];
const NO_PROVIDERS: string[] = [];

export function ShellPage() {
  // A new key per space switch, so nothing from the previous space survives it.
  const spaceEpoch = useSpaceEpoch();
  return <SpaceShell key={spaceEpoch} />;
}

function SpaceShell() {
  const { t } = useLingui();
  const { botId, groupId, threadId: routeThreadId } = useParams();
  const [shellSpaceId] = useState(selectedSpaceId);
  const [rpc] = useState(() => createSpaceRpc(shellSpaceId));
  const session = authClient.useSession();
  const userId = session.data?.user.id;
  // Held from the first render, so Cmd/Ctrl+N works before the sidebar has data.
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  // A revisited space, or the shell reopened from another page, starts from what it showed
  // last time while its fresh bootstrap loads.
  const [{ seed, startChat }] = useState(() => {
    const primed = peekBootstrapSeed(botId);
    if (primed) return { seed: primed, startChat: undefined };
    const cached = queryClient.getQueryData(spaceSeedKey(userId ?? null, shellSpaceId));
    const lastChat = queryClient.getQueryData(lastChatKey(userId ?? null, shellSpaceId));
    return { seed: cached, startChat: botId || groupId ? undefined : lastChatOf(cached, lastChat) };
  });
  const {
    navigate,
    navigationRevision,
    overlayRevision,
    alive,
    searchParams,
    setSearchParams,
    searchParamsRef,
    redirectKeepingOverlay,
    navigateKeepingDocument,
    overlay,
    setOverlay,
  } = useShellNavigation();
  const queries = spaceQueries(userId ?? null, shellSpaceId);
  const roster = useSpaceRoster({ rpc, seed, botId, groupId, navigate, redirectKeepingOverlay });
  const {
    groups,
    setGroups,
    bots,
    setBots,
    botsRef,
    botSections,
    spaces,
    setSpaces,
    archivedBots,
    archivedGroups,
    initialBotsLoaded,
    initialLoadFailed,
    bootstrapMe,
    setBootstrapMe,
    refreshBots,
  } = roster;
  const { collapsedSidebarSections, toggleSidebarSection } = useSidebarExpansion(userId);
  const [botsSidebarCollapsed, setBotsSidebarCollapsed] = useState(false);
  useEffect(() => {
    setBotsSidebarCollapsed(readBotsSidebarCollapsed(userId));
  }, [userId]);
  // Early Main PAs keep the short first instructions; refresh once so onboarding keeps going.
  useEffect(() => {
    if (!initialBotsLoaded) return;
    let cancelled = false;
    void (async () => {
      for (const bot of botsRef.current) {
        if (cancelled) return;
        const team = spaces.find((space) => space.id === bootstrapMe?.spaceId)?.isDefault === false;
        const updated = await refreshMainPaInstructions(bot, { team }).catch(() => false);
        if (updated && !cancelled) await refreshBots().catch(() => undefined);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bootstrapMe?.spaceId, initialBotsLoaded, botsRef, refreshBots, spaces]);
  const search = useSidebarSearch({ rpc, navigate });
  const thread = useThreadState();
  const { snapshot } = thread;
  const showToolActivity = useSyncExternalStore(
    subscribeToolActivity,
    getToolActivityEnabled,
    () => true,
  );
  const botsSidebarDensity = useSyncExternalStore<BotsSidebarDensity>(
    subscribeBotsSidebarDensity,
    getBotsSidebarDensity,
    () => "comfortable",
  );
  const enterToSend = useSyncExternalStore(
    subscribeComposerEnterToSend,
    getComposerEnterToSend,
    () => false,
  );
  const rightPanel = useRightPanel({ searchParams, setSearchParams });
  const embeddedMode = searchParams.get("embed") === "1";
  const { panel, setPanel, modelFocusRequest, setModelFocusRequest } = rightPanel;
  const lastBotTab = useRef<Panel>("routines");
  if (
    panel === "routines" ||
    panel === "computer" ||
    panel === "pages" ||
    panel === "files" ||
    panel === "settings"
  )
    lastBotTab.current = panel;
  const [peerConversation, setPeerConversation] = usePreloadRecoveryState<{
    peerBotId: string;
    peerBotName: string;
  } | null>("peerConversation", null);
  const agentSkillsQuery = useQuery(queries.agentSkills.list.queryOptions());
  const agentSkills = agentSkillsQuery.data ?? NO_AGENT_SKILLS;
  const setAgentSkills = useCallback(
    (skills: AgentSkillCatalogEntry[]) =>
      void writeSaved(queryClient, queries.agentSkills.list.queryKey(), () => skills),
    [queries],
  );
  const refreshAgentSkills = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: queries.agentSkills.list.queryKey() });
  }, [queries]);
  const [teachBusy, setTeachBusy] = useState(false);
  const messagingStatus = useQuery({
    ...queries.messaging.status.queryOptions(),
    enabled: Boolean(session.data?.user),
  }).data;
  const routineMeters = useQuery({
    ...queries.computer.myMeters.queryOptions(),
    enabled: Boolean(session.data?.user),
    // Keep the routines-panel quota in step with create/enable elsewhere.
    staleTime: 15_000,
    refetchOnMount: "always",
  });
  useEffect(
    () =>
      onRoutineMetersChanged(() => {
        void queryClient.invalidateQueries({ queryKey: queries.computer.myMeters.queryKey() });
      }),
    [queryClient, queries.computer.myMeters],
  );
  const messagingSurfaceEnabled = messagingStatus?.enabled ?? false;
  const messagingProviders = messagingStatus?.providers ?? NO_PROVIDERS;
  const memoryConfigQuery = useQuery(queries.memory.providerConfig.queryOptions());
  // Undefined while it first loads; null when the space has none or it could not be read.
  const memoryProviderConfig: SpaceMemoryConfig | null | undefined =
    memoryConfigQuery.data !== undefined
      ? memoryConfigQuery.data
      : memoryConfigQuery.isError
        ? null
        : undefined;
  const call = useCallSession();
  const companyChat = bootstrapMe?.features;
  useEffect(() => {
    applyCompanyChatSettings(companyChat);
  }, [companyChat]);
  /** Calls a bot, or opens voice settings first when no voice is connected. */
  const callBot = (bot: Bot) => {
    if (!bootstrapMe?.phoneCallsEnabled) return;
    if (!voiceStatus?.ready) {
      openSettings("voice");
      return;
    }
    startCall({
      botId: bot.id,
      botName: bot.name,
      botColor: bot.color,
      botAvatarSet: bot.avatarSet,
      transcribe: voiceStatus ? Boolean(voiceStatus.transcribe) : undefined,
    });
  };
  const voiceStatus: VoiceStatus | null =
    useQuery(queries.voice.status.queryOptions()).data ?? null;
  const { mobileSidebarOpen, setMobileSidebarOpen, swipeHandlers } = useMobileSidebar();
  const isMobileSidebar = useIsMobile();
  const pages = usePagesForChat();
  const miniSidebar = botsSidebarCollapsed && !isMobileSidebar;
  const [botMenu, setBotMenu] = useState<{ kind: "bot" | "group"; id: string } | null>(null);
  const closeBotMenu = useCallback(() => setBotMenu(null), []);
  const currentSpaceId = selectedSpaceId() ?? bootstrapMe?.spaceId ?? null;
  // null: settings follow the space the app is showing.
  const settingsSpaceId = overlay?.kind === "settings" ? overlay.spaceId : null;
  const settingsSpace =
    spaces.find((space) => space.id === (settingsSpaceId ?? currentSpaceId)) ?? null;
  // Never fall back to another space's settings when the edited space goes away.
  const settingsSpaceGone = initialBotsLoaded && settingsSpaceId !== null && !settingsSpace;
  useEffect(() => {
    if (settingsSpaceGone) setOverlay(null);
  }, [settingsSpaceGone]);
  // The app menu owns Cmd+, because macOS takes it before the page sees a keydown.
  const openSettingsRef = useRef(openSettings);
  openSettingsRef.current = openSettings;
  useEffect(
    () => desktopBridge()?.settings?.onOpen(() => openSettingsRef.current("organization")),
    [],
  );

  const inGroup = Boolean(groupId);
  const chatPanelOpen = inGroup
    ? panel === "group-settings"
    : panel === "computer" ||
      panel === "routines" ||
      panel === "pages" ||
      panel === "files" ||
      panel === "settings" ||
      panel === "routine";
  // Until the route names the chat reopened from cache, that chat stands in for it.
  const routeChat = botId || groupId ? undefined : startChat;
  const active =
    inGroup || routeChat?.groupId
      ? undefined
      : (bots.find((b) => b.id === (botId ?? routeChat?.botId)) ?? bots[0]);
  const selectBot = useCallback(
    (id: string) => {
      setMobileSidebarOpen(false);
      navigateKeepingDocument(`/app/${id}`);
    },
    [navigateKeepingDocument, setMobileSidebarOpen],
  );
  const activeGroup = groups.find((group) => group.id === groupId);
  const activeThreadId = !inGroup && active && botId === active.id ? routeThreadId : undefined;
  const activeBotId = useRef<string | undefined>(inGroup ? undefined : active?.id);
  activeBotId.current = inGroup ? undefined : active?.id;
  const activeThreadIdRef = useRef<string | undefined>(activeThreadId);
  activeThreadIdRef.current = activeThreadId;
  const activeGroupId = useRef<string | undefined>(groupId);
  activeGroupId.current = groupId;
  const [collapsedBotIds, setCollapsedBotIds] = useState<ReadonlySet<string>>(() => new Set());
  const [creatingChatBotId, setCreatingChatBotId] = useState<string | null>(null);
  useEffect(() => {
    if (!active || !activeThreadId) return;
    setCollapsedBotIds((prev) => {
      if (!prev.has(active.id)) return prev;
      const next = new Set(prev);
      next.delete(active.id);
      return next;
    });
  }, [active?.id, activeThreadId]);
  const toggleBotChats = useCallback((id: string) => {
    setCollapsedBotIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const invalidateBotChats = useCallback(
    (id: string) => {
      void queryClient.invalidateQueries({
        queryKey: queries.threads.listChats.queryKey({ input: { botId: id } }),
      });
    },
    [queries],
  );
  const computerState = useComputerState({ rpc, panel, activeId: active?.id, activeBotId });
  const { computer, computerOpen, setComputerOpen, booting, commitComputer } = computerState;
  const [cleaningUpDisk, setCleaningUpDisk] = useState(false);
  const dismissDiskWarning = (botId: string) => {
    const current = computerState.computerRef.current;
    if (current?.botId === botId) commitComputer({ ...current, diskFullPercent: undefined });
    const cached = computerState.computerCacheRef.current.get(botId)?.computer;
    if (cached)
      computerState.cacheComputerFor(botId, {
        computer: { ...cached, diskFullPercent: undefined },
      });
    return rpc.computer.dismissDiskWarning({ botId }).catch(() => undefined);
  };
  useReportedUiLocale(rpc, bootstrapMe?.locale);
  const cycleBots = useMemo(
    () => groupBotsForSidebar(bots, botSections).flatMap((group) => group.bots),
    [bots, botSections],
  );
  const dialogs = useShellDialogs();
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [renderStudioImage, setRenderStudioImage] = useState<{ src: string; name: string } | null>(
    null,
  );
  const findInputRef = useRef<HTMLInputElement>(null);
  const chatColumnRef = useRef<HTMLDivElement>(null);
  // Matches belong to the chat they were found in.
  useEffect(() => setFindOpen(false), [botId, groupId, routeThreadId]);
  useShellShortcuts({
    run: (shortcut) => {
      switch (shortcut.type) {
        case "command-menu":
          dialogs.setCommandPaletteOpen((open) => !open);
          return true;
        case "new":
          setCreateMenuOpen(true);
          return true;
        case "shortcuts":
          setShortcutsOpen((open) => !open);
          return true;
        case "back":
        case "forward":
          void navigate(shortcut.type === "back" ? -1 : 1);
          return true;
      }
      // The full-screen computer covers the sidebar and takes the keyboard.
      if (computerOpen) return false;
      if (shortcut.type === "toggle-sidebar") {
        if (isMobileSidebar) setMobileSidebarOpen((open) => !open);
        else setBotsSidebarCollapsedPref(!botsSidebarCollapsed);
        return true;
      }
      if (shortcut.type === "search") {
        if (isMobileSidebar) setMobileSidebarOpen(true);
        else if (botsSidebarCollapsed) setBotsSidebarCollapsedPref(false);
        search.setSearchOpen(true);
        focusSidebarSearch();
        return true;
      }
      // The command menu picks its own Cmd/Ctrl+1–9 from what it lists.
      if (hasOpenDialog(document, true)) return false;
      switch (shortcut.type) {
        case "new-group":
          // A space without bots has nobody to add, and the side panel needs a chat to open in.
          if (!active && !activeGroup) return false;
          setPanel("create-group");
          return true;
        case "integrations":
          if (!appsOrPluginsOn) return false;
          setOverlay({ kind: "integrations" });
          return true;
        case "chat-panel":
          // A form in the side panel (a new group, an import) keeps its unsaved input.
          if (panel && !chatPanelOpen) return false;
          return toggleChatPanel();
        case "focus-composer":
          return focusComposer();
        case "find":
          if (!active && !activeGroup) return false;
          // On a narrow window the drawer makes the chat inert and a side panel covers it, so
          // either would hide the bar. A panel holding a form keeps its input instead.
          if (isMobileSidebar && panel) {
            if (!chatPanelOpen) return false;
            setPanel(null);
          }
          setMobileSidebarOpen(false);
          setFindOpen(true);
          // A bar already open may have lost focus; a new one focuses itself as it mounts.
          requestAnimationFrame(() => {
            findInputRef.current?.focus();
            findInputRef.current?.select();
          });
          return true;
      }
      const botId =
        shortcut.type === "bot"
          ? cycleBots[shortcut.index]?.id
          : cycleBotId(cycleBots, active?.id, shortcut.type === "next-bot" ? 1 : -1);
      if (!botId) return false;
      selectBot(botId);
      return true;
    },
    onTyping: () => {
      if (computerOpen || hasOpenDialog(document, true)) return;
      focusComposer();
    },
  });
  function focusComposer() {
    const composer = document.querySelector<HTMLTextAreaElement>(
      'textarea[name="chat-message"]:not(:disabled)',
    );
    composer?.focus();
    return Boolean(composer);
  }
  function toggleChatPanel() {
    if (chatPanelOpen) setPanel(null);
    else if (inGroup) setPanel("group-settings");
    else if (active) {
      setPanel(lastBotTab.current);
      // Refresh run/computer so Take control isn't stuck on a stale busyBotName.
      void refreshThread(active.id).catch(() => undefined);
    } else return false;
    return true;
  }
  function toggleComputerPanel() {
    if (panel === "computer") setPanel(null);
    else if (active) {
      setPanel("computer");
      void refreshThread(active.id).catch(() => undefined);
    }
  }
  const openSpaceChatRef = useRef<(spaceId: string, path: string) => void>(() => {});
  useSpaceBootstrap({
    rpc,
    roster,
    thread,
    commitComputer,
    userId,
    shellSpaceId,
    seed,
    startChat,
    botId,
    groupId,
    chat: groupId ? { groupId } : active ? { botId: active.id } : undefined,
    navigate,
    redirectKeepingOverlay,
    openSpaceChat: openSpaceChatRef,
  });
  const { notifyBrowserForEvent, flushPendingBrowserNotifications } = useBrowserNotifications(
    bots,
    botsRef,
    {
      rpc,
    activeBotId,
    activeGroupId,
    openChat: (alert) => {
      setMobileSidebarOpen(false);
      navigateKeepingDocument(alert.groupId ? `/app/g/${alert.groupId}` : `/app/${alert.botId}`);
    },
    onAnnouncement: () =>
      void queryClient.invalidateQueries({ queryKey: PENDING_ANNOUNCEMENTS_KEY }),
  });
  const { speakingMessageId, speakMessage } = useReadAloud({
    active,
    snapshot,
    callBotId: call?.botId,
    activeBotId,
  });
  const handleBotReadChanged = useCallback(
    (id: string) => {
      invalidateBotChats(id);
      if (botsRef.current.some((bot) => bot.id === id && bot.unread)) {
        void refreshBots().catch(() => undefined);
      }
    },
    [botsRef, invalidateBotChats, refreshBots],
  );
  const read = useChatRead({
    rpc,
    active,
    activeThreadId,
    groupId,
    activeGroup,
    setBots,
    setGroups,
    onBotChatsChanged: handleBotReadChanged,
  });
  const handleInvalidThread = useCallback(
    (targetBotId: string) => {
      navigate(withDocumentOverlay(`/app/${targetBotId}`, window.location.search), {
        replace: true,
      });
    },
    [navigate],
  );
  const {
    refreshThread,
    refreshGroupThread,
    refreshThreadRef,
    refreshGroupThreadRef,
    refreshActiveThread,
    loadOlder,
    loadingOlder,
    terminalRunReceipts,
  } = useThreadSync({
    rpc,
    queries,
    thread,
    computerState,
    seed,
    active,
    activeThreadId,
    inGroup,
    groupId,
    activeGroup,
    activeBotId,
    activeThreadIdRef,
    activeGroupId,
    botsRef,
    searchParamsRef,
    refreshBots,
    onInvalidThread: handleInvalidThread,
    notifyBrowserForEvent,
    markBotReadIfVisible: read.markBotReadIfVisible,
    markGroupReadOnReply: read.markGroupReadOnReply,
  });
  const createBotChat = useCallback(
    async (targetBotId: string) => {
      if (creatingChatBotId) return;
      setCreatingChatBotId(targetBotId);
      try {
        const { chat } = await rpc.threads.createChat({ botId: targetBotId });
        setCollapsedBotIds((prev) => {
          if (!prev.has(targetBotId)) return prev;
          const next = new Set(prev);
          next.delete(targetBotId);
          return next;
        });
        invalidateBotChats(targetBotId);
        void refreshBots().catch(() => undefined);
        setMobileSidebarOpen(false);
        navigateKeepingDocument(`/app/${targetBotId}/c/${chat.id}`);
        requestAnimationFrame(() => focusComposer());
      } catch (error) {
        toast.error(errorText(error, t`Could not create new chat`));
      } finally {
        setCreatingChatBotId((current) => (current === targetBotId ? null : current));
      }
    },
    [
      creatingChatBotId,
      invalidateBotChats,
      navigateKeepingDocument,
      refreshBots,
      rpc,
      setMobileSidebarOpen,
      t,
    ],
  );
  const handleBotChatDeleted = useCallback(
    (
      targetBotId: string,
      deletedThreadId: string,
      info: { wasDefault: boolean; nextThreadId?: string },
    ) => {
      invalidateBotChats(targetBotId);
      void refreshBots().catch(() => undefined);
      if (activeBotId.current !== targetBotId) return;
      const deletingOpenThread =
        activeThreadIdRef.current === deletedThreadId ||
        (!activeThreadIdRef.current && info.wasDefault);
      if (!deletingOpenThread) return;
      if (activeThreadIdRef.current) {
        navigateKeepingDocument(
          info.nextThreadId ? `/app/${targetBotId}/c/${info.nextThreadId}` : `/app/${targetBotId}`,
        );
      } else {
        void refreshThreadRef.current(targetBotId).catch(() => undefined);
      }
    },
    [invalidateBotChats, navigateKeepingDocument, refreshBots, refreshThreadRef],
  );
  const handleBotChatsMutated = useCallback(
    (targetBotId: string) => {
      invalidateBotChats(targetBotId);
      if (activeBotId.current === targetBotId) {
        void refreshThreadRef.current(targetBotId).catch(() => undefined);
      }
    },
    [invalidateBotChats, refreshThreadRef],
  );
  const {
    editorProps: routineEditorProps,
    deleteDialogProps: deleteRoutineDialogProps,
    editingRoutine,
    restoreRoutine,
    editRoutine,
    startRoutine,
    resetRoutineTarget,
    leaveRoutine,
    addSkillRoutine,
  } = useRoutineEditor({
    rpc,
    active,
    activeBotId,
    timezone: bootstrapMe?.timezone,
    setBots,
    refreshThread,
    setPanel,
    messageProviders: messagingProviders,
  });
  // Until this visit's read lands, a bot shows the routines and skills it had last time.
  const activeRoutines =
    inGroup || !active
      ? []
      : thread.routinesBotId === active.id
        ? thread.routines
        : (queryClient.getQueryData(
            queries.routines.list.queryKey({ input: { botId: active.id } }),
          ) ?? []);
  const activeTaughtSkills = !active
    ? []
    : thread.taughtSkillsBotId === active.id
      ? thread.taughtSkills
      : (queryClient.getQueryData(queries.skills.list.queryKey({ input: { botId: active.id } })) ??
        []);
  const recordingSkill = activeTaughtSkills.find((skill) => skill.status === "recording") ?? null;

  const sidebarSpaces = useMemo(
    () =>
      spaces.length > 0
        ? spaces.map((space) =>
            space.id === bootstrapMe?.spaceId ? { ...space, bots, groups, botSections } : space,
          )
        : bootstrapMe
          ? [
              {
                id: bootstrapMe.spaceId,
                name: "Personal",
                isDefault: true,
                hasContent: true,
                canRename: false,
                canDelete: false,
                bots,
                groups,
                botSections,
              },
            ]
          : [],
    [bootstrapMe, botSections, bots, groups, spaces],
  );
  const sidebarSort = useSidebarSort(userId);
  // The switcher lists every space; the roster under it is only the one that is on.
  const rosterSpaces = useMemo(() => {
    const activeId = bootstrapMe?.spaceId;
    if (!activeId) return sidebarSpaces;
    const active = sidebarSpaces.filter((space) => space.id === activeId);
    return active.length > 0 ? active : sidebarSpaces;
  }, [bootstrapMe?.spaceId, sidebarSpaces]);
  const sidebarGroups = useMemo(
    () =>
      sidebarGroupsForSpaces(
        rosterSpaces,
        miniSidebar ? "" : search.query,
        { pinned: t`Pinned`, unassigned: t`Unassigned` },
        sidebarSort,
      ),
    [rosterSpaces, search.query, miniSidebar, t, sidebarSort],
  );
  // The Dock badge ignores the roster search box: a filter must not hide unread chats.
  const unreadChatCount = useMemo(
    () => countUnreadChats(sidebarGroupsForSpaces(sidebarSpaces, "")),
    [sidebarSpaces],
  );
  useDesktopBadge(userId ? unreadChatCount : 0);
  const openSpaceChat = useOpenSpaceChat({
    bootstrapSpaceId: bootstrapMe?.spaceId,
    userId,
    navigate,
    navigationRevision,
    overlayRevision,
    closeMobileSidebar: () => setMobileSidebarOpen(false),
  });
  useLayoutEffect(() => {
    openSpaceChatRef.current = openSpaceChat;
  }, [openSpaceChat]);
  useEffect(() => {
    return subscribeOpenPushChat((target) => {
      void openNativePushChat(target, {
        userId: userId ?? null,
        openSpaceChat,
      });
    });
  }, [openSpaceChat, userId]);

  const activeSnapshot = inGroup
    ? snapshot?.groupId === groupId
      ? snapshot
      : null
    : snapshot &&
        snapshot.botId === active?.id &&
        (activeThreadId
          ? snapshot.threadId === activeThreadId
          : snapshot.isPrimaryThread !== false)
      ? snapshot
      : null;
  const currentRuns = activeThreadRuns(activeSnapshot);
  const answerableAskIds = useMemo(() => answerableAskMessageIds(activeSnapshot), [activeSnapshot]);
  const dismissableAskIds = useMemo(
    () => dismissableAskMessageIds(activeSnapshot, userId),
    [activeSnapshot, userId],
  );
  const workingRuns = currentRuns.filter((run) => isRunWorking(run.status));
  const transcriptRunning = workingRuns.length > 0;
  const composerRunning = currentRuns.some((run) => isActive(run.status));
  const botWorking = transcriptRunning || composerRunning;
  const transcript = useMemo(
    () => foldPeerReplies(activeSnapshot?.messages ?? [], { includePeerReceipts: true }),
    [activeSnapshot?.messages],
  );
  useEffect(() => {
    pages.session.dock.set({
      running: botWorking,
      activity: studioActivity(activeSnapshot?.messages ?? [], botWorking),
    });
  }, [pages.session, botWorking, activeSnapshot?.messages]);
  // When an assistant's schedule_create hits the person cap, surface the same dialog as the UI.
  const seenRoutineCapMessages = useRef(new Set<string>());
  useEffect(() => {
    const meters = routineMeters.data;
    if (!meters || !activeSnapshot?.messages?.length) return;
    for (const message of activeSnapshot.messages) {
      if (message.role !== "bot") continue;
      if (seenRoutineCapMessages.current.has(message.id)) continue;
      const text = message.blocks
        .map((block) =>
          block.kind === "text" || block.kind === "progress" || block.kind === "meta"
            ? block.text
            : "",
        )
        .join("\n");
      if (!isActiveRoutineCapMessage(text)) continue;
      seenRoutineCapMessages.current.add(message.id);
      openRoutineLimitDialog({
        activeRoutines: meters.activeRoutines,
        maxActiveRoutines: meters.maxActiveRoutines,
        source: "ai",
      });
      break;
    }
  }, [activeSnapshot?.messages, routineMeters.data]);
  const transcriptArtifactTarget = useMemo<ArtifactTarget>(
    () =>
      inGroup
        ? { groupId: groupId ?? "" }
        : { botId: active?.id ?? "", ...(activeThreadId ? { threadId: activeThreadId } : {}) },
    [active?.id, activeThreadId, groupId, inGroup],
  );
  const transcriptMembers = activeSnapshot?.members ?? activeGroup?.members;
  const resolveTranscriptBot = useCallback(
    (botId: string) => {
      const bot = bots.find((candidate) => candidate.id === botId);
      if (bot) return bot;
      return transcriptMembers?.find((member) => member.botId === botId);
    },
    [bots, transcriptMembers],
  );
  const workingBots: GroupAvatarMember[] = workingRuns.map((run) => {
    const bot = resolveTranscriptBot(run.botId);
    return {
      botId: run.botId,
      color: bot?.color ?? FALLBACK_BOT_COLOR,
      avatarSet: bot?.avatarSet,
      name: bot?.name,
      status: run.status,
    };
  });
  const resolveTranscriptMemberName = useCallback(
    (botId: string | undefined) => memberName(transcriptMembers, botId),
    [transcriptMembers],
  );
  const sessionUser = session.data?.user;
  const transcriptMe = useMemo(
    () =>
      sessionUser
        ? { name: accountDisplay(sessionUser, t`You`).label, image: sessionUser.image ?? null }
        : undefined,
    [sessionUser, t],
  );
  const transcriptPeople = activeSnapshot?.people;
  const resolveTranscriptAuthorName = useCallback(
    (message: ThreadMessage) =>
      message.authorUserId
        ? (transcriptPeople?.find((person) => person.userId === message.authorUserId)?.name ??
          t`A colleague`)
        : undefined,
    [transcriptPeople, t],
  );
  const { composerMentionTargets, footerLogos, setFooterLogos } = useComposerMentions({
    rpc,
    queries,
    bots,
    groups,
    inGroup,
    groupId,
    integrationsOpen: overlay?.kind === "integrations",
    initialBotsLoaded,
  });
  const shellReady =
    initialBotsLoaded &&
    (inGroup
      ? Boolean(activeGroup && activeSnapshot)
      : bots.length === 0 || Boolean(active && activeSnapshot));

  useLayoutEffect(() => {
    if (initialBotsLoaded) {
      markOnce("rk:renderer:agents-committed");
      markAfterPaint("rk:renderer:agents-painted");
    }
    if (active && snapshot?.botId === active.id) {
      markOnce("rk:renderer:thread-committed");
      markAfterPaint("rk:renderer:thread-painted");
    }
    if (shellReady) {
      markShellReady();
      markOnce("rk:renderer:shell-ready");
      markAfterPaint("rk:renderer:shell-painted");
    }
  }, [active, initialBotsLoaded, shellReady, snapshot?.botId]);

  const { scrollRequest, clearScrollRequest, jumpToReplyMessage } = useMessageJump({
    rpc,
    queries,
    thread,
    commitComputer,
    transcript,
    active,
    activeThreadId,
    inGroup,
    groupId,
    activeBotId,
    activeThreadIdRef,
    activeGroupId,
    searchParams,
    setSearchParams,
    setPanel,
    setPanelState: rightPanel.setPanelState,
    editRoutine,
    resetRoutineTarget,
  });
  const computerControls = useComputerControls({
    rpc,
    state: computerState,
    panel,
    active,
    bots,
    botsRef,
    activeBotId,
    activeGroupId,
    runStatus: snapshot?.run?.status,
    sandboxProvider: bootstrapMe?.sandboxProvider,
    refreshThread,
    refreshGroupThread: (id) => refreshGroupThreadRef.current(id),
  });
  const { computerBot, openComputer } = computerControls;
  useEffect(() => {
    let unregister: (() => void) | undefined;
    let live = true;
    rpc.evolveImages
      .available()
      .then(({ available }) => {
        if (live && available)
          unregister = registerRenderStudioHost({ open: setRenderStudioImage });
      })
      .catch(() => undefined);
    return () => {
      live = false;
      unregister?.();
    };
  }, [rpc]);
  const composer = useComposerActions({
    rpc,
    pageSession: pages.session,
    activeId: active?.id,
    activeThreadIdRef,
    inGroup,
    groupId,
    activeBotId,
    activeGroupId,
    botsRef,
    bootstrapMe,
    activeSnapshot,
    navigate,
    refreshBots,
    onBotChatsChanged: invalidateBotChats,
    refreshThreadRef,
    refreshGroupThreadRef,
    updateSnapshot: thread.updateSnapshot,
    terminalRunReceipts,
    computerRef: computerState.computerRef,
    commitComputer,
    clearReadBoundary: read.clearReadBoundary,
    flushPendingBrowserNotifications,
  });
  const { sending, sendError, stopRun } = composer;
  function openChatSettings(kind: "bot" | "group", id: string) {
    const destKey =
      userId && bootstrapMe?.spaceId
        ? rightPanelStorageKey(userId, bootstrapMe.spaceId, kind, id)
        : null;
    rightPanel.openPanelInChat(destKey, kind === "bot" ? "settings" : "group-settings", () =>
      navigateKeepingDocument(kind === "bot" ? `/app/${id}` : `/app/g/${id}`),
    );
  }

  const replyTargetName = composer.replyTarget
    ? composer.replyTarget.role === "user"
      ? (channelMessageSender(composer.replyTarget.blocks) ?? t`You`)
      : (resolveTranscriptMemberName(composer.replyTarget.botId) ?? active?.name ?? t`Agent`)
    : undefined;
  useRightPanelRestore({
    rightPanel,
    userId,
    spaceId: bootstrapMe?.spaceId,
    inGroup,
    panelTarget: inGroup ? activeGroup?.id : active?.id,
    activeId: active?.id,
    routines: thread.routines,
    routinesBotId: thread.routinesBotId,
    searchParams,
    editingRoutineId: editingRoutine?.id,
    restoreRoutine,
    leaveRoutine,
  });
  const rosterDrop = useRosterDrop({
    rpc,
    bots,
    reorderRosterBot: roster.reorderRosterBot,
    refreshBots,
    refreshGroupThread: (id) => refreshGroupThreadRef.current(id),
    activeGroupId,
    setSendError: composer.setSendError,
  });

  const openBot = useCallback(
    (id: string) => navigateKeepingDocument(`/app/${id}`),
    [navigateKeepingDocument],
  );
  // An import's setup checklist re-checks on each thread refresh, so refresh once setup closes.
  const importSetupOpen = useRef(false);
  useEffect(() => {
    if (!importSetupOpen.current || overlay || searchParams.has("routine")) return;
    importSetupOpen.current = false;
    void refreshActiveThread();
  }, [overlay, searchParams, refreshActiveThread]);
  const setOverlayRef = useRef(setOverlay);
  useLayoutEffect(() => {
    setOverlayRef.current = setOverlay;
  }, [setOverlay]);
  const replyToMessage = useCallback(
    (message: ThreadMessage) => {
      composer.setReplyTarget(message);
      composer.setReplyQuote(null);
    },
    [composer.setReplyQuote, composer.setReplyTarget],
  );
  const quoteMessage = useCallback(
    (message: ThreadMessage, quote: string) => {
      composer.setReplyTarget(message);
      composer.setReplyQuote(quote);
    },
    [composer.setReplyQuote, composer.setReplyTarget],
  );
  const markMessageUnread = useCallback(
    (message: ThreadMessage) => {
      if (groupId) read.markGroupUnreadFrom(groupId, message.id);
      else if (active?.id)
        void read.markBotUnread(active.id, message.id, activeThreadIdRef.current).catch(() => undefined);
    },
    [active?.id, groupId, read.markBotUnread, read.markGroupUnreadFrom],
  );
  const openPeerMessages = useCallback(
    (peer: { peerBotId: string; peerBotName: string }) => {
      setPeerConversation(peer);
    },
    [setPeerConversation],
  );
  const openImportSetup = useCallback(
    (target: ImportSetupTarget) => {
      importSetupOpen.current = true;
      if (target.kind === "models") openSettingsRef.current("models");
      else if (target.kind === "mcp")
        setOverlayRef.current({ kind: "mcp", serverId: target.serverId });
      else {
        setSearchParams((current) => {
          const next = new URLSearchParams(current);
          next.set("routine", target.routineId);
          return next;
        });
      }
    },
    [setSearchParams],
  );
  const stopTeaching = useCallback(async () => {
    const id = activeBotId.current;
    if (!id || teachBusy) return;
    const recording = thread.taughtSkills.find(
      (skill) => skill.status === "recording" && thread.taughtSkillsBotId === id,
    );
    if (!recording) return;
    setTeachBusy(true);
    try {
      await rpc.skills.stop({ skillId: recording.id });
      await refreshThreadRef.current(id);
      setComputerOpen(false);
    } finally {
      setTeachBusy(false);
    }
  }, [teachBusy, thread.taughtSkills, thread.taughtSkillsBotId]);
  // Teach chrome needs skills applied before this resolves — refreshThread only
  // kicks skills.list off in the background, so Stop teaching would never mount
  // if that background call failed or lagged behind local recovery.
  const refreshActiveTeaching = useCallback(async () => {
    const id = activeBotId.current;
    if (!id) return;
    await refreshThreadRef.current(id);
    const skills = await fetchFresh(
      queryClient,
      queries.skills.list.queryOptions({ input: { botId: id } }),
    );
    if (activeBotId.current !== id) return;
    thread.setTaughtSkills(skills);
    thread.setTaughtSkillsBotId(id);
  }, []);

  function setBotsSidebarCollapsedPref(collapsed: boolean) {
    setBotsSidebarCollapsed(collapsed);
    writeBotsSidebarCollapsed(userId, collapsed);
  }

  function openSettings(section: SettingsSection = "organization", spaceId: string | null = null) {
    if (isCompanySettingsSection(section)) {
      if (bootstrapMe?.isAdmin) navigate(`/admin#${section}`);
      else
        toast(
          section === "voice"
            ? t`Your administrator sets up voice for the company.`
            : section === "models"
              ? t`Your administrator chooses the models for the company.`
              : t`Your administrator sets up computers for the company.`,
        );
      return;
    }
    setOverlay({ kind: "settings", section, spaceId });
  }

  // Space-scoped sections bind their own rpc client to this space, so another
  // space's settings open in place without switching the app or reloading.
  function openSpaceSettings(spaceId: string) {
    openSettings("space", spaceId);
  }

  const companyFeatures = bootstrapMe?.features;
  // Both catalog switches off hides the button from staff. A platform admin still opens it to test.
  const appsOrPluginsOn =
    bootstrapMe?.isAdmin === true ||
    companyFeatures?.connectedApps !== false ||
    companyFeatures?.plugins !== false;
  const integrationsComingSoon =
    companyFeatures?.staffIntegrations === false && bootstrapMe?.isAdmin !== true;
  const tourAvailability = {
    connectorsSoon: integrationsComingSoon,
    routinesSoon: companyFeatures?.routines === false,
  };
  const settingsNavItems = useSettingsNavItems({
    messaging: messagingSurfaceEnabled,
    wallet: Boolean(bootstrapMe?.paymentWalletProvider),
    billing: bootstrapMe?.billingEnabled === true,
    updates: Boolean(desktopBridge()?.update),
    vault: bootstrapMe?.features?.personalVault === true,
  });
  const paletteActions: CommandPaletteAction[] = [
    {
      id: "new-bot",
      label: t`New agent`,
      icon: Plus,
      onSelect: () => dialogs.setCreateBotOpen(true),
    },
    {
      id: "new-group",
      label: t`New group chat`,
      icon: Users,
      onSelect: () => setPanel("create-group"),
    },
    {
      id: "new-space",
      label: t`New team`,
      icon: Lock,
      onSelect: () => dialogs.setNewSpaceOpen(true),
    },
    {
      id: "new-work-space",
      label: t`Create work space`,
      icon: Building2,
      onSelect: () => dialogs.setCreateWorkSpaceOpen(true),
    },
    ...(appsOrPluginsOn
      ? [
          {
            id: "integrations",
            label: t`Connectors`,
            icon: Plug,
            onSelect: () => setOverlay({ kind: "integrations" }),
          },
        ]
      : []),
    {
      id: "keyboard-shortcuts",
      label: t`Keyboard shortcuts`,
      icon: Keyboard,
      onSelect: () => setShortcutsOpen(true),
    },
    {
      id: "skills",
      label: t`Skills`,
      icon: ScrollText,
      onSelect: () => setOverlay({ kind: "skills" }),
    },
    ...settingsNavItems.map(({ id, label, icon }) => ({
      id: `settings-${id}`,
      label: t`Settings: ${label}`,
      icon,
      onSelect: () => openSettings(id),
    })),
    ...(
      [
        { value: "system", label: t`System`, icon: Monitor },
        { value: "light", label: t`Light`, icon: Sun },
        { value: "dark", label: t`Dark`, icon: Moon },
      ] satisfies { value: AppearancePreference; label: string; icon: typeof Sun }[]
    ).map(({ value, label, icon }) => ({
      id: `appearance-${value}`,
      label: t`Appearance: ${label}`,
      icon,
      checked: getUiAppearancePreference() === value,
      onSelect: () => setUiAppearance(value),
    })),
  ];

  async function renameSpace(spaceId: string, name: string) {
    await commitSpaceRename({
      rename: async () => {
        await rpc.spaces.rename({ spaceId, name });
      },
      apply: () => {
        setSpaces((current) =>
          current.map((space) => (space.id === spaceId ? { ...space, name } : space)),
        );
      },
      refresh: () => refreshBots(),
    });
  }

  async function removeSpace(spaceId: string) {
    const result = await rpc.spaces.remove({ spaceId });
    if (!alive.current) return;
    setPanel(null);
    const effectiveSpaceId = selectedSpaceId() ?? bootstrapMe?.spaceId;
    if (effectiveSpaceId === spaceId) {
      // The auth boundary changed, so reload like a space switch.
      if (selectSpace(result.activeSpaceId)) {
        window.location.assign("/app");
        return;
      }
    }
    await refreshBots(true);
  }

  function openCreatedBot(bot: Bot) {
    roster.addCreatedBot(bot);
    navigateKeepingDocument(`/app/${bot.id}`);
    setPanel(null);
  }

  async function createBot(input: CreateBotDialogInput) {
    const isFirstBot = botsRef.current.length === 0;
    const bot = await rpc.bots.create({ ...input, notifyOnFinish: true });
    openCreatedBot(bot);
    dialogs.setCreateBotOpen(false);
    await composer.startFocusPrompt(bot.id, isFirstBot);
    await refreshBots().catch(() => undefined);
  }

  const contextBot =
    botMenu?.kind === "bot" ? bots.find((bot) => bot.id === botMenu.id) : undefined;
  const contextGroup =
    botMenu?.kind === "group" ? groups.find((group) => group.id === botMenu.id) : undefined;
  const botMenuContent =
    contextBot || contextGroup ? (
      <ChatContextMenu
        rpc={rpc}
        bot={contextBot}
        group={contextGroup}
        activeBotId={active?.id}
        activeThreadId={activeThreadId}
        sections={botSections}
        spaceId={bootstrapMe?.spaceId}
        onClose={closeBotMenu}
        onNewChat={(id) => void createBotChat(id)}
        refreshBots={refreshBots}
        read={read}
        dialogs={dialogs}
        openChatSettings={openChatSettings}
        navigate={navigateKeepingDocument}
      />
    ) : null;
  const shell = (
    <BotsSidebarLayout
      userId={userId}
      collapsed={botsSidebarCollapsed}
      onCollapsedChange={setBotsSidebarCollapsedPref}
      onPreviewCollapsedChange={setBotsSidebarCollapsed}
      computerOpen={computerOpen}
      data-testid="shell-root"
      data-ready={shellReady}
      className="relative flex h-full min-h-0 min-w-0 overflow-hidden bg-background text-foreground/90 [&[data-resizing-sidebar]_*[data-slot=sidebar-gap]]:transition-none [&[data-resizing-sidebar]_*[data-slot=sidebar-container]]:transition-none"
      {...swipeHandlers}
    >
      <ComputerUpdateProgress
        onCompleted={() => {
          if (active) void refreshThread(active.id);
        }}
      />
      {bootstrapMe !== undefined ? (
        <HostComputerPrompt initialMe={bootstrapMe ?? undefined} onMeUpdated={setBootstrapMe} />
      ) : null}
      {!embeddedMode ? (
      <ShellSidebar
        isMobile={isMobileSidebar}
        mobileOpen={mobileSidebarOpen}
        setMobileOpen={setMobileSidebarOpen}
        density={botsSidebarDensity}
        collapsed={botsSidebarCollapsed}
        mini={miniSidebar}
        setCollapsedPref={setBotsSidebarCollapsedPref}
        createMenuOpen={createMenuOpen}
        setCreateMenuOpen={setCreateMenuOpen}
        search={search}
        bots={bots}
        groups={groups}
        collapsedSidebarSections={collapsedSidebarSections}
        toggleSidebarSection={toggleSidebarSection}
        setPanel={setPanel}
        navigate={navigateKeepingDocument}
        setNewSpaceOpen={dialogs.setNewSpaceOpen}
        setCreateBotOpen={dialogs.setCreateBotOpen}
        setCreateWorkSpaceOpen={dialogs.setCreateWorkSpaceOpen}
        roster={
          <SidebarRoster
            rpc={rpc}
            queries={queries}
            mini={miniSidebar}
            sidebarGroups={sidebarGroups}
            collapsedSidebarSections={collapsedSidebarSections}
            bootstrapMe={bootstrapMe}
            botSections={botSections}
            spaces={spaces}
            rosterDropKey={rosterDrop.rosterDropKey}
            setRosterDropKey={rosterDrop.setRosterDropKey}
            rosterDropAction={rosterDrop.rosterDropAction}
            applyRosterDrop={rosterDrop.applyRosterDrop}
            openSpaceChat={openSpaceChat}
            spaceMenuAnchor={dialogs.spaceMenuAnchor}
            setSpaceMenu={dialogs.setSpaceMenu}
            setRenameSectionTarget={dialogs.setRenameSectionTarget}
            setDeleteSectionTarget={dialogs.setDeleteSectionTarget}
            toggleSidebarSection={toggleSidebarSection}
            inGroup={inGroup}
            active={active}
            activeThreadId={activeThreadId}
            activeGroup={activeGroup}
            collapsedBotIds={collapsedBotIds}
            toggleBotChats={toggleBotChats}
            creatingChatBotId={creatingChatBotId}
            onCreateBotChat={(id) => void createBotChat(id)}
            onBotChatDeleted={handleBotChatDeleted}
            onBotChatsMutated={handleBotChatsMutated}
            botsSidebarDensity={botsSidebarDensity}
            dismissedRunErrorIds={composer.dismissedRunErrorIds}
            displayedRunError={composer.displayedRunError}
            draggedBotId={rosterDrop.draggedBotId}
            setDraggedBotId={rosterDrop.setDraggedBotId}
            botMenu={botMenu}
            setBotMenu={setBotMenu}
            reorderRosterBot={roster.reorderRosterBot}
            activeSnapshot={activeSnapshot}
            botMenuContent={botMenuContent}
          />
        }
        archived={null}
        footerLogos={footerLogos}
        user={session.data?.user}
        ticketBoardEnabled={Boolean(bootstrapMe?.ticketBoardEnabled)}
        navLinks={desktopBridge() ? [] : (bootstrapMe?.navLinks ?? [])}
        openSettings={openSettings}
        openIntegrations={appsOrPluginsOn ? () => setOverlay({ kind: "integrations" }) : undefined}
        openAdmin={bootstrapMe?.isAdmin ? () => navigate("/admin") : undefined}
        openSkills={() => setOverlay({ kind: "skills" })}
        openTour={() => setOverlay({ kind: "tour" })}
        openTodos={() => {
          const next = withShellOverlay(searchParams, { kind: "todos" });
          next.delete(PAGE_PARAM);
          next.delete(APP_VIEW_PARAM);
          navigate({ search: searchString(next) }, { replace: true });
        }}
        openWhiteboards={() => setOverlay({ kind: "whiteboards" })}
        openDocuments={(format) => {
          const next = withShellOverlay(searchParams, { kind: "doc", id: null, format });
          next.delete(PAGE_PARAM);
          next.delete(APP_VIEW_PARAM);
          navigate({ search: searchString(next) }, { replace: true });
        }}
        openApps={() => {
          const next = withShellOverlay(searchParams, { kind: "apps" });
          next.delete(PAGE_PARAM);
          next.delete(APP_VIEW_PARAM);
          navigate({ search: searchString(next) }, { replace: true });
        }}
        openSpaceChat={openSpaceChat}
        spaces={sidebarSpaces}
        activeSpaceId={bootstrapMe?.spaceId}
        spaceMenuAnchor={dialogs.spaceMenuAnchor}
        setSpaceMenu={dialogs.setSpaceMenu}
      />
      ) : null}

      {/* Keep the composer's z-index inside the chat so phone overlays like the side panel cover it. */}
      <main
        data-space-switch="main"
        aria-hidden={mobileSidebarOpen || undefined}
        inert={mobileSidebarOpen}
        className="isolate flex min-w-0 flex-1 flex-col bg-background"
      >
        {/* Inside main so the composer and its menus stay above it. */}
        {!mobileSidebarOpen ? (
          <div
            data-testid="mobile-sidebar-swipe-edge"
            aria-hidden="true"
            className="absolute bottom-20 start-0 top-16 z-20 w-8 touch-none md:hidden"
          />
        ) : null}
        <CallReturnBar />
        {/* The header floats so the transcript scrolls under its buttons. */}
        <div ref={chatColumnRef} className="relative flex min-h-0 flex-1 flex-col">
          {/* Only the pills take input; the gaps pass clicks and scrolling to the transcript. */}
          <div aria-hidden="true" className="app-drag absolute inset-x-0 top-0 z-10 h-3" />
          {findOpen ? (
            <div className="absolute end-3 top-14 z-20">
              <ChatFindBar
                scope={chatColumnRef}
                inputRef={findInputRef}
                onClose={() => {
                  setFindOpen(false);
                  focusComposer();
                }}
              />
            </div>
          ) : null}
          <ChatHeader
            inGroup={inGroup}
            active={active}
            activeThreadId={activeThreadId}
            activeGroup={activeGroup}
            activeSnapshot={activeSnapshot}
            phoneCallsEnabled={Boolean(bootstrapMe?.phoneCallsEnabled)}
            voiceReady={Boolean(voiceStatus?.ready)}
            inCall={Boolean(active) && call?.botId === active?.id}
            panelOpen={chatPanelOpen}
            computerPanelOpen={panel === "computer"}
            creatingChat={Boolean(active && creatingChatBotId === active.id)}
            onOpenNavigation={() => setMobileSidebarOpen(true)}
            onTogglePanel={toggleChatPanel}
            onToggleComputerPanel={toggleComputerPanel}
            onNewChat={(bot) => void createBotChat(bot.id)}
            onCall={(bot) => {
              if (call?.botId === bot.id) {
                setCallMinimized(false);
                return;
              }
              callBot(bot);
            }}
          />
          {!active && !activeGroup && initialBotsLoaded ? (
            <div className="grid flex-1 place-items-center">
              <Button onClick={() => dialogs.setCreateBotOpen(true)}>
                <Plus size={16} aria-hidden="true" />
                <Trans>New agent</Trans>
              </Button>
            </div>
          ) : (
            <DockedTranscript>
              <Transcript
                key={activeSnapshot?.threadId}
                scrollRef={thread.messageScroll}
                scrollRequest={scrollRequest}
                onScrollRequestHandled={clearScrollRequest}
                followRequest={composer.sentCount}
                artifactTarget={transcriptArtifactTarget}
                markedUnreadMessageId={read.markedUnreadMessageId}
                transcript={transcript}
                showToolActivity={showToolActivity}
                olderCursor={activeSnapshot?.olderCursor ?? null}
                unreadAfterSeq={read.unreadAfterSeq}
                loadingOlder={loadingOlder}
                answerableAskIds={answerableAskIds}
                dismissableAskIds={dismissableAskIds}
                running={transcriptRunning}
                workingBots={workingBots}
                onCallBack={
                  bootstrapMe?.phoneCallsEnabled && !inGroup && active
                    ? () => callBot(active)
                    : undefined
                }
                onLoadOlder={loadOlder}
                onOpenBot={openBot}
                onAnswer={composer.answerMessage}
                onReply={replyToMessage}
                onMarkUnread={markMessageUnread}
                onQuote={quoteMessage}
                onReact={composer.reactToMessage}
                onJumpToMessage={jumpToReplyMessage}
                onOpenPeerMessages={openPeerMessages}
                memberName={resolveTranscriptMemberName}
                authorName={resolveTranscriptAuthorName}
                peerBot={resolveTranscriptBot}
                me={transcriptMe}
                onRefresh={refreshActiveThread}
                onBotChanged={refreshBots}
                onAddRoutine={addSkillRoutine}
                voiceReady={Boolean(voiceStatus?.ready)}
                speakingMessageId={speakingMessageId}
                onSpeak={speakMessage}
                onOpenComputer={computerControls.onOpenComputer}
                onOpenImportSetup={openImportSetup}
                emptyState={
                  !inGroup && active && activeThreadId && activeSnapshot ? (
                    <div
                      data-testid="empty-extra-chat"
                      className="mx-auto flex max-w-sm flex-col items-center text-center"
                    >
                      <BotAvatar
                        avatarSet={active.avatarSet}
                        color={active.color}
                        identity={active.id}
                        size={48}
                        status={active.status}
                      />
                      <h2 className="mt-3 text-[15px] font-medium text-foreground">
                        {activeSnapshot.threadTitle?.trim() || t`New chat with ${active.name}`}
                      </h2>
                      <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
                        <Trans>
                          This conversation starts with a fresh chat history while keeping{" "}
                          {active.name}&apos;s instructions, tools, knowledge, and routines.
                        </Trans>
                      </p>
                    </div>
                  ) : undefined
                }
                rpc={rpc}
              />
            </DockedTranscript>
          )}
        </div>
        {active || activeGroup ? (
          // Let messages continue behind the composer's rounded top corners.
          <div className="pointer-events-none relative z-30 -mt-7">
            {recordingSkill ? (
              <div className="pointer-events-auto bg-background px-6 pb-2 text-center text-[13px] text-destructive">
                <Trans>Teaching in progress. Stop teaching before sending a new message.</Trans>
              </div>
            ) : null}
            {!inGroup &&
            active?.spawnKey?.startsWith("contract:") &&
            !sending &&
            !recordingSkill &&
            !activeSnapshot?.messages?.some((m) => m.role === "user") ? (
              <div className="pointer-events-auto mx-auto flex w-full max-w-3xl flex-wrap items-center gap-2 px-4 pb-2.5 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    void composer.sendMessage(
                      "Run a full Clause Library & Legal Risk red-pen review of this contract. Audit every clause against OCSC's Clause Library AND flag wider legal/commercial risks, then apply all red-pen amendments to the Word contract with real Tracked Changes AND Word Margin Comments explaining each change, and provide an executive risk summary table.",
                      [],
                      crypto.randomUUID(),
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#76BF43] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#66ad36]"
                >
                  Run Full Clause Library Red-Pen Review
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void composer.sendMessage(
                      "Read all attached contract documents and give me a concise executive summary of key risks, missing protections, and deviations from the OCSC Clause Library (without editing the Word file yet).",
                      [],
                      crypto.randomUUID(),
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-medium text-foreground shadow-sm transition hover:bg-accent"
                >
                  Quick Risk Summary
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void composer.sendMessage(
                      "Check specifically the liability cap, PI insurance, collateral warranties, net contribution, intellectual property, and payment/termination clauses against the OCSC Clause Library.",
                      [],
                      crypto.randomUUID(),
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-medium text-foreground shadow-sm transition hover:bg-accent"
                >
                  Check Liability, PI &amp; Warranties
                </button>
              </div>
            ) : null}
            <Composer
              key={
                inGroup
                  ? `group:${groupId}`
                  : activeThreadId
                    ? `agent:${active?.id}:chat:${activeThreadId}`
                    : `agent:${active?.id}`
              }
              draftKey={
                inGroup
                  ? `group:${groupId}`
                  : activeThreadId
                    ? `agent:${active?.id}:chat:${activeThreadId}`
                    : `agent:${active?.id}`
              }
              enterToSend={enterToSend}
              extraActions={
                <>
                  {!inGroup && active ? (
                    <EvolveReferencesAction
                      rpc={rpc}
                      botId={active.id}
                      threadId={activeThreadId}
                      messages={activeSnapshot?.messages ?? []}
                      disabled={Boolean(recordingSkill) || sending}
                      onSent={() => refreshThreadRef.current(active.id)}
                    />
                  ) : null}
                  <DrawingsButton
                    disabled={Boolean(recordingSkill)}
                    maxPages={Math.min(
                      MAX_DRAWING_PAGES,
                      attachmentMaxCount(bootstrapMe) - composer.activePendingAttachments.length,
                    )}
                    maxBytes={attachmentMaxBytes(bootstrapMe)}
                    onAddFiles={(files) => composer.onAttachmentPick(files)}
                  />
                </>
              }
              activeName={inGroup ? (activeGroup?.name ?? activeSnapshot?.groupName) : active?.name}
              running={composerRunning}
              disabled={Boolean(recordingSkill)}
              pendingAttachments={composer.activePendingAttachments}
              attachmentNotice={composer.attachmentNotice}
              sendError={sendError}
              imageConfirmation={composer.imageConfirmation}
              onDraftEdited={composer.clearImageConfirmation}
              onOpenModels={() => {
                // A group's failed run belongs to one member; change that bot's model.
                const failedBotId =
                  inGroup && composer.displayedRunError ? activeSnapshot?.run?.botId : null;
                if (active && !inGroup) {
                  setPanel("settings");
                  setModelFocusRequest(Date.now());
                } else if (failedBotId) {
                  openChatSettings("bot", failedBotId);
                  setModelFocusRequest(Date.now());
                } else openSettings("models");
              }}
              onOpenConnections={() => openSettings("models")}
              runError={composer.displayedRunError}
              runErrorId={composer.displayedRunErrorId}
              onRunErrorPresented={composer.handleRunErrorPresented}
              onDismissError={composer.dismissComposerError}
              sending={sending}
              fileInputRef={composer.fileInputRef}
              onAttachmentPick={composer.onAttachmentPick}
              onRemoveAttachment={composer.removeAttachment}
              onSend={composer.sendMessage}
              onStop={stopRun}
              phoneCallsEnabled={bootstrapMe?.phoneCallsEnabled === true}
              dictationEnabled={
                bootstrapMe?.dictationEnabled ?? bootstrapMe?.phoneCallsEnabled === true
              }
              dictationTranscribe={voiceStatus ? Boolean(voiceStatus.transcribe) : undefined}
              artifactTarget={transcriptArtifactTarget}
              replyTarget={composer.replyTarget}
              replyQuote={composer.replyQuote}
              replyTargetName={replyTargetName}
              onClearReply={composer.clearReply}
              mentionTargets={composerMentionTargets}
              agentSkills={agentSkills}
              onSlashOpen={refreshAgentSkills}
              onSlashAction={(action) => {
                if (action === "chat-settings") {
                  setPanel(inGroup ? "group-settings" : "settings");
                  return;
                }
                if (action === "settings-general") {
                  openSettings("organization");
                  return;
                }
                if (action === "settings-usage") {
                  openSettings("usage");
                }
              }}
            />
          </div>
        ) : null}
      </main>

      <PageViewHost />
      <CompanyAnnouncements />
      <CallCard onSettings={() => openSettings("voice")} />
      <IncomingCall
        bots={bootstrapMe?.phoneCallsEnabled ? bots : []}
        transcribe={voiceStatus ? Boolean(voiceStatus.transcribe) : undefined}
        onAnswered={(botId) => navigateKeepingDocument(`/app/${botId}`)}
      />

      <ShellSidePanel
        rpc={rpc}
        panel={panel}
        setPanel={setPanel}
        active={active}
        activeGroup={activeGroup}
        bots={bots}
        groups={groups}
        setBots={setBots}
        setGroups={setGroups}
        navigate={navigateKeepingDocument}
        refreshBots={refreshBots}
        refreshThread={refreshThread}
        refreshGroupThread={refreshGroupThread}
        discardChatAttachments={composer.discardThreadAttachments}
        computer={computer}
        computerOpen={computerOpen}
        booting={booting}
        computerPanel={
          active ? (
            <ComputerPanel
              bot={active}
              computer={computer}
              computerOpen={computerOpen}
              embeddedScreenUrl={computerControls.embeddedScreenUrl}
              screenFrameKey={computerState.screenFrameKey}
              screenFrameRef={computerState.setScreenFrame}
              computerScreenError={computerControls.computerScreenError}
              computerBooting={computerControls.computerBooting}
              booting={booting}
              showingRecoveryHint={computerControls.showingRecoveryHint}
              showComputerRecoveryHint={computerControls.showComputerRecoveryHint}
              sandboxProvider={bootstrapMe?.sandboxProvider}
              onRecovered={(sandboxProvider) => {
                setBootstrapMe((prev) => (prev ? { ...prev, sandboxProvider } : prev));
                computerControls.holdComputerRecovery();
              }}
              onRecoveryDismissed={computerControls.releaseComputerRecovery}
              onOpenComputerSettings={() => openSettings("computer")}
              onOpen={() => void openComputer()}
              cleaningUpDisk={cleaningUpDisk}
              onCleanUpDisk={() => {
                const botId = active.id;
                setCleaningUpDisk(true);
                void rpc.threads
                  .send({
                    botId,
                    clientNonce: newClientId(),
                    text: t`Your computer's disk is nearly full. Free up space by removing build output and caches you no longer need.`,
                  })
                  .then(async () => {
                    // The refresh must read the dismissal, or it would paint the warning again.
                    await dismissDiskWarning(botId);
                    void refreshThread(botId);
                  })
                  .catch((error: unknown) => composer.setSendError(errorText(error)))
                  .finally(() => setCleaningUpDisk(false));
              }}
              onDismissDiskWarning={() => void dismissDiskWarning(active.id)}
            />
          ) : null
        }
        routinesPanel={
          <RoutineList
            routines={activeRoutines}
            runningRoutineId={
              snapshot?.run && isActive(snapshot.run.status)
                ? (snapshot.run.routineId ?? undefined)
                : undefined
            }
            activeRoutines={routineMeters.data?.activeRoutines}
            maxActiveRoutines={routineMeters.data?.maxActiveRoutines}
            onCreate={() => startRoutine()}
            onEdit={startRoutine}
            onStop={() => void stopRun()}
            onLimitReached={() => {
              const meters = routineMeters.data;
              if (!meters) return;
              openRoutineLimitDialog({
                activeRoutines: meters.activeRoutines,
                maxActiveRoutines: meters.maxActiveRoutines,
                source: "create",
              });
            }}
          />
        }
        routineEditorProps={routineEditorProps}
        openBot={openBot}
        openCreatedBot={openCreatedBot}
        modelFocusRequest={modelFocusRequest}
        openSettings={openSettings}
        memoryProviderConfigured={memoryProviderConfig != null}
        setAgentSkills={setAgentSkills}
        onClearBot={(bot) => dialogs.setClearTarget({ kind: "bot", chat: bot })}
      />

      <CreateOrganizationDialog
        open={dialogs.createWorkSpaceOpen}
        onOpenChange={dialogs.setCreateWorkSpaceOpen}
        openSpaceChat={openSpaceChat}
      />
      <RoutineLimitDialog />
      <Suspense fallback={null}>
        <ShellDialogs
          dialogs={dialogs}
          rpc={rpc}
          spaces={spaces}
          bots={bots}
          activeId={active?.id}
          activeGroupId={activeGroup?.id}
          alive={alive}
          navigate={navigateKeepingDocument}
          setPanel={setPanel}
          refreshBots={refreshBots}
          removeSpace={removeSpace}
          openSpaceSettings={openSpaceSettings}
          closeMobileSidebar={() => setMobileSidebarOpen(false)}
          createBot={createBot}
          botAvatarSet={bootstrapMe?.botAvatarSet ?? DEFAULT_NEW_BOT_AVATAR_SET}
          discardChatAttachments={composer.discardThreadAttachments}
          clearOpenThread={() => {
            thread.resetHistory();
            thread.updateSnapshot((current) =>
              current ? { ...current, messages: [], olderCursor: null, run: null } : current,
            );
          }}
          deleteRoutineDialogProps={deleteRoutineDialogProps}
          paletteActions={paletteActions}
          archivedCount={archivedBots.length + archivedGroups.length}
        />
        <EvolveArchive
          open={dialogs.archiveOpen}
          onOpenChange={dialogs.setArchiveOpen}
          rpc={rpc}
          archivedBots={archivedBots}
          archivedGroups={archivedGroups}
          refreshBots={refreshBots}
          setDeleteTarget={dialogs.setDeleteTarget}
          setDeleteGroupTarget={dialogs.setDeleteGroupTarget}
          onRestore={async (conversationId) => {
            const opened = await rpc.evolveHistory.open({ conversationId });
            await refreshBots(true).catch(() => undefined);
            dialogs.setArchiveOpen(false);
            setMobileSidebarOpen(false);
            navigateKeepingDocument(`/app/${opened.botId}`);
          }}
        />
        <AppOverlays
          overlay={overlay}
          setOverlay={setOverlay}
          activeBotId={activeBotId.current}
          stdioEnabled={bootstrapMe?.mcpStdioEnabled === true}
          mcpEnabled={companyFeatures?.mcpServers !== false && !integrationsComingSoon}
          integrationsComingSoon={integrationsComingSoon}
          canAddCustom={companyFeatures?.mcpServers === true && !integrationsComingSoon}
          canManageSkills={
            bootstrapMe?.isAdmin === true || bootstrapMe?.features?.staffSkills === true
          }
          tourAvailability={tourAvailability}
          onConnectedAppsChange={setFooterLogos}
        />
      </Suspense>

      <Suspense fallback={null}>
        <SettingsOverlays
          rpc={rpc}
          queries={queries}
          overlay={overlay}
          setOverlay={setOverlay}
          settingsSpace={settingsSpace}
          showSettings={settingsSpaceId === null || Boolean(settingsSpace)}
          spaces={spaces}
          renameSpace={renameSpace}
          removeSpace={removeSpace}
          refreshSpaces={() => refreshBots()}
          openAgentImport={() => setPanel("import-agent")}
          alive={alive}
          user={session.data?.user}
          refetchSession={() => session.refetch({ query: { disableCookieCache: true } })}
          bootstrapMe={bootstrapMe}
          setBootstrapMe={setBootstrapMe}
          messagingEnabled={messagingSurfaceEnabled}
          memoryConfig={memoryProviderConfig}
          peerConversation={peerConversation}
          setPeerConversation={setPeerConversation}
          active={active}
          peerBot={resolveTranscriptBot}
        />
      </Suspense>

      <RenderStudioDialog
        open={renderStudioImage !== null}
        onOpenChange={(open) => {
          if (!open) setRenderStudioImage(null);
        }}
        sourceImageUrl={renderStudioImage?.src ?? null}
        sourceName={renderStudioImage?.name}
        render={async (request) => (await rpc.evolveImages.edit(request)).image}
        onSaveToChat={active || inGroup ? (file) => composer.onAttachmentPick([file]) : undefined}
      />

      <KeyboardShortcutsDialog
        open={shortcutsOpen}
        onOpenChange={setShortcutsOpen}
        host={{ desktop: Boolean(desktopBridge()), apple: isApplePlatform() }}
        dictation={Boolean(bootstrapMe?.dictationEnabled ?? bootstrapMe?.phoneCallsEnabled)}
      />

      <EnableNotificationsDialog
        userId={userId}
        ready={initialBotsLoaded}
        blockedByOverlay={overlay !== null || shortcutsOpen || computerOpen}
        onEnabled={flushPendingBrowserNotifications}
      />

      <StorageDialog
        userId={userId}
        ready={initialBotsLoaded}
        blockedByOverlay={overlay !== null || shortcutsOpen || computerOpen}
      />

      {computerOpen && computerBot ? (
        <ComputerOverlay
          bot={computerBot}
          computer={computer}
          computerViewport={computerState.computerViewport}
          recordingSkill={recordingSkill}
          teachBusy={teachBusy}
          hasControl={computerControls.hasControl}
          composerRunning={composerRunning}
          sending={sending}
          booting={booting}
          runStatus={snapshot?.run?.status}
          sendError={sendError}
          embeddedScreenUrl={computerControls.embeddedScreenUrl}
          screenFrameKey={computerState.screenFrameKey}
          screenFrameRef={computerState.setScreenFrame}
          computerScreenError={computerControls.computerScreenError}
          computerBooting={computerControls.computerBooting}
          onStopTeaching={stopTeaching}
          onStopRun={() => void stopRun()}
          onRelease={computerControls.releaseComputer}
          onTakeControl={() => void openComputer(computerBot.id, true)}
          onStart={() => void openComputer(computerBot.id)}
          onRefreshTeaching={refreshActiveTeaching}
          onRefreshComputer={async () => {
            await computerControls.refreshComputerFor(computerBot.id);
          }}
          onClose={() => setComputerOpen(false)}
        />
      ) : null}
    </BotsSidebarLayout>
  );

  // Empty chrome until the first bot list lands would flash "Select a bot" before the chat.
  return initialBotsLoaded || initialLoadFailed ? (
    <PagesProvider value={pages}>{shell}</PagesProvider>
  ) : (
    <PageLoading />
  );
}
