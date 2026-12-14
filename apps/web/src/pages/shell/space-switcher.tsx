import { useLingui } from "@lingui/react/macro";
import type { Space } from "@rakazo/contracts";
import { spaceIsWaiting, spaceSwitcherUsesSegments, spaceSwitcherVisible } from "@rakazo/core";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  ToggleGroup,
  ToggleGroupItem,
} from "@rakazo/ui-web";
import { Check, ChevronsUpDown } from "lucide-react";
import type { MouseEvent, RefObject } from "react";
import { firstThreadRoute } from "./use-shell-navigation";

export type SwitcherSpace = Pick<
  Space,
  "id" | "name" | "bots" | "groups" | "canRename" | "canDelete"
>;

/** Opens the first chat in a space, or onboarding when the space is empty. */
export function spaceLandingPath(
  space: Pick<SwitcherSpace, "bots" | "groups">,
): string {
  const route = firstThreadRoute(space.bots, space.groups);
  return route === "/app" ? "/onboarding" : route;
}

function WaitingDot({ label }: { label?: string }) {
  return (
    <span
      aria-label={label}
      className="absolute end-1 top-1 size-1.5 rounded-full bg-primary"
      data-testid="space-waiting-dot"
    />
  );
}

/** Sticky spaces control above Pinned: segments for two or three, a menu for more. */
export function SpaceSwitcher({
  spaces,
  activeSpaceId,
  mini = false,
  openSpaceChat,
  spaceMenuAnchor,
  setSpaceMenu,
}: {
  spaces: readonly SwitcherSpace[];
  activeSpaceId: string | undefined;
  mini?: boolean;
  openSpaceChat: (spaceId: string, path: string) => void;
  spaceMenuAnchor: RefObject<HTMLElement | null>;
  setSpaceMenu: (menu: { id: string; position: { x: number; y: number } }) => void;
}) {
  const { t } = useLingui();
  if (!spaceSwitcherVisible(spaces.length) || !activeSpaceId) return null;
  const active = spaces.find((space) => space.id === activeSpaceId) ?? spaces[0];
  if (!active) return null;
  const useSegments = spaceSwitcherUsesSegments(spaces.length);
  const otherWaiting = spaces.some(
    (space) => space.id !== activeSpaceId && spaceIsWaiting(space),
  );

  const openSpace = (spaceId: string) => {
    if (spaceId === activeSpaceId) return;
    const space = spaces.find((item) => item.id === spaceId);
    if (!space) return;
    openSpaceChat(space.id, spaceLandingPath(space));
  };

  const openActiveMenu = (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    spaceMenuAnchor.current = event.currentTarget;
    setSpaceMenu({
      id: activeSpaceId,
      position: { x: event.clientX, y: event.clientY },
    });
  };

  if (mini) {
    const initial = active.name.trim().charAt(0).toUpperCase() || "?";
    return (
      <div className="flex justify-center px-1 pb-1">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                aria-label={t`Spaces`}
                data-testid="space-switcher"
                className="relative"
                onContextMenu={openActiveMenu}
              />
            }
          >
            <span className="text-[13px] font-semibold leading-none">{initial}</span>
            {otherWaiting ? <WaitingDot label={t`Waiting`} /> : null}
          </DropdownMenuTrigger>
          <DropdownMenuContent side="inline-end" align="start" sideOffset={8} className="w-56">
            {spaces.map((space) => {
              const waiting = space.id !== activeSpaceId && spaceIsWaiting(space);
              const selected = space.id === activeSpaceId;
              return (
                <DropdownMenuItem
                  key={space.id}
                  data-testid={`space-switcher-item-${space.id}`}
                  aria-current={selected ? "true" : undefined}
                  onClick={() => openSpace(space.id)}
                  onContextMenu={
                    selected
                      ? (event) => {
                          event.preventDefault();
                          spaceMenuAnchor.current = event.currentTarget;
                          setSpaceMenu({
                            id: space.id,
                            position: { x: event.clientX, y: event.clientY },
                          });
                        }
                      : undefined
                  }
                  className={`min-h-8 gap-2 ${selected ? "bg-primary/10 font-medium" : ""}`}
                >
                  <span className="min-w-0 flex-1 truncate text-[13px]">{space.name}</span>
                  {waiting ? (
                    <span
                      aria-label={t`Waiting`}
                      className="size-1.5 shrink-0 rounded-full bg-primary"
                      data-testid="space-waiting-dot"
                    />
                  ) : null}
                  {selected ? <Check aria-hidden="true" className="size-3.5 text-primary" /> : null}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  }

  if (useSegments) {
    return (
      <div className="mx-2.5 mb-1">
        <ToggleGroup
          value={[activeSpaceId]}
          onValueChange={([next]) => {
            if (next) openSpace(next);
          }}
          spacing={1}
          aria-label={t`Spaces`}
          data-testid="space-switcher"
          className="grid w-full grid-cols-[repeat(auto-fit,minmax(0,1fr))] rounded-lg bg-muted p-0.5"
        >
          {spaces.map((space) => {
            const waiting = space.id !== activeSpaceId && spaceIsWaiting(space);
            return (
              <ToggleGroupItem
                key={space.id}
                value={space.id}
                data-testid={`space-switcher-item-${space.id}`}
                onContextMenu={
                  space.id === activeSpaceId
                    ? openActiveMenu
                    : undefined
                }
                className="relative min-w-0 truncate px-2 text-[13px] aria-pressed:bg-background aria-pressed:shadow-sm"
              >
                <span className="min-w-0 truncate">{space.name}</span>
                {waiting ? <WaitingDot label={t`Waiting`} /> : null}
              </ToggleGroupItem>
            );
          })}
        </ToggleGroup>
      </div>
    );
  }

  return (
    <div className="mx-2.5 mb-1">
      <DropdownMenu>
        <DropdownMenuTrigger
          data-testid="space-switcher"
          aria-label={t`Spaces`}
          onContextMenu={openActiveMenu}
          className="relative flex h-9 w-full min-w-0 items-center gap-2 rounded-md border border-border bg-background px-2 text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-accent"
        >
          <span className="min-w-0 flex-1 truncate text-left text-[13px] font-medium">
            {active.name}
          </span>
          {otherWaiting ? <WaitingDot label={t`Waiting`} /> : null}
          <ChevronsUpDown aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="max-h-[min(var(--available-height),24rem)] w-[var(--anchor-width)]">
          {spaces.map((space) => {
            const waiting = space.id !== activeSpaceId && spaceIsWaiting(space);
            const selected = space.id === activeSpaceId;
            return (
              <DropdownMenuItem
                key={space.id}
                data-testid={`space-switcher-item-${space.id}`}
                aria-current={selected ? "true" : undefined}
                onClick={() => openSpace(space.id)}
                onContextMenu={
                  selected
                    ? (event) => {
                        event.preventDefault();
                        spaceMenuAnchor.current = event.currentTarget;
                        setSpaceMenu({
                          id: space.id,
                          position: { x: event.clientX, y: event.clientY },
                        });
                      }
                    : undefined
                }
                className={`min-h-8 gap-2 ${selected ? "bg-primary/10 font-medium" : ""}`}
              >
                <span className="min-w-0 flex-1 truncate text-[13px]">{space.name}</span>
                {waiting ? (
                  <span
                    aria-label={t`Waiting`}
                    className="size-1.5 shrink-0 rounded-full bg-primary"
                    data-testid="space-waiting-dot"
                  />
                ) : null}
                {selected ? <Check aria-hidden="true" className="size-3.5 text-primary" /> : null}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
