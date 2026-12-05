"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";
import { LogOutIcon, SettingsIcon, UserIcon } from "lucide-react";
import { toast } from "sonner";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { activePage, NAV_GROUPS, SETTINGS_ITEM, SHOW_MY_SPACE, type NavItem } from "@/lib/nav";
import { ME } from "@/lib/team";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/stores/app-store";
import { openOverlay } from "@/stores/overlay-store";
import { GlobalSearchTrigger } from "./global-search";
import { HelpMenu } from "./help-menu";
import { NotificationsPopover } from "./notifications-popover";
import { Brand } from "./workspace-switcher";

const noopSubscribe = () => () => {};

function NavLink({ item, active, count }: { item: NavItem; active: boolean; count?: number }) {
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-8 w-full items-center gap-2 rounded-lg px-2 outline-none transition-[background-color,color] duration-150 max-lg:h-10",
        "focus-visible:ring-2 focus-visible:ring-brand/40",
        active ? "bg-selected text-fg" : "text-fg-2 hover-fine:bg-hover hover-fine:text-fg",
      )}
    >
      <Icon name={item.icon} className={active && item.icon === "nav-calendar" ? "text-brand" : undefined} />
      <span className="t-14 salt min-w-0 flex-1 truncate">{item.label}</span>
      {count ? (
        <span className="t-12 flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-tint px-1.5 font-medium text-brand tabular-nums">
          {count}
          <span className="sr-only"> waiting</span>
        </span>
      ) : null}
    </Link>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-7 items-center px-2">
      <span className="salt font-mono text-[12px] leading-none tracking-[-0.24px] text-section">{children}</span>
    </div>
  );
}

function ThemeRow() {
  const { resolvedTheme, setTheme } = useTheme();
  // next-themes only knows the stored theme after mount.
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const dark = mounted && resolvedTheme === "dark";
  return (
    <label className="flex h-8 w-full max-lg:h-10 cursor-pointer items-center gap-2 overflow-hidden rounded-lg px-2 text-fg-2 transition-colors duration-150 hover-fine:bg-hover">
      <Icon name="moon" />
      <span className="t-14 salt min-w-0 flex-1">Dark mode</span>
      <Switch
        checked={dark}
        onCheckedChange={(v) => setTheme(v ? "dark" : "light")}
        aria-label="Dark mode"
        className="mr-0"
      />
    </label>
  );
}

function AccountMenu() {
  const profile = useAppStore((s) => s.profile);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex w-full items-center gap-2.5 overflow-hidden border-t border-hairline px-2 pt-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
        >
          <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-brand-tint p-2">
            <span className="font-inter text-[14px] leading-none font-semibold tracking-[-0.21px] whitespace-nowrap text-brand">
              {profile.initials}
            </span>
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1.5 overflow-hidden leading-none whitespace-nowrap">
            <span className="truncate text-[14px] tracking-[-0.21px] text-fg">{profile.name}</span>
            <span className="salt truncate text-[12px] tracking-[-0.12px] text-fg-2">{profile.email}</span>
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" sideOffset={8} className="w-[215px]">
        <DropdownMenuLabel className="t-12 text-fg-2">Signed in as {profile.email}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href={SHOW_MY_SPACE ? "/personal-details" : `/admin/employees/${ME}`}>
            <UserIcon /> {SHOW_MY_SPACE ? "Personal details" : "My file"}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <SettingsIcon /> Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => toast("Signed out", { description: "This is a demo — your data stays in this browser." })}
        >
          <LogOutIcon /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Navigation + utilities, shared by the desktop sidebar and the mobile nav sheet. */
export function SidebarBody({ className }: { className?: string }) {
  const pathname = usePathname();
  const activeHref = activePage(pathname)?.href;
  const isActive = (href: string) => href === activeHref;
  // Leave requests, family declarations and policy versions waiting for a decision, shown on Approvals
  const waiting = useAppStore(
    (s) =>
      s.requests.filter((r) => r.status === "pending").length +
      s.teamRequests.filter((r) => r.status === "pending").length +
      s.dependents.filter((d) => d.status === "declared" && d.declaredBy === "employee").length +
      s.policies.filter((v) => v.status === "pending").length,
  );

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col justify-between gap-6 overflow-y-auto p-3 [scrollbar-width:none]", className)}>
      <nav aria-label="Primary" className="flex w-full flex-col gap-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="flex w-full flex-col gap-0.5">
            <SectionLabel>{group.label}</SectionLabel>
            {group.items.map((item) => (
              <NavLink key={item.href} item={item} active={isActive(item.href)} count={item.href === "/admin/approvals" ? waiting : undefined} />
            ))}
          </div>
        ))}
      </nav>
      <div className="flex w-full flex-col gap-3">
        <div className="flex w-full flex-col gap-0.5">
          <ThemeRow />
          <NavLink item={SETTINGS_ITEM} active={isActive(SETTINGS_ITEM.href)} />
        </div>
        <AccountMenu />
      </div>
    </div>
  );
}

/**
 * Workspace, search, notifications, help and the main action. There is no top bar: each page
 * shows its own header, and this sits at the top of the sidebar (or of the nav sheet on phones).
 */
export function SidebarHeader() {
  return (
    <div className="flex shrink-0 flex-col">
      {/* Same height as the page headers, so the two line up */}
      <div className="h-[68px] shrink-0 border-b border-hairline">
        <Brand className="w-full border-r-0" />
      </div>
      <div className="flex flex-col gap-2 px-3 pt-3">
        <div className="flex items-center gap-1.5">
          <GlobalSearchTrigger />
          <NotificationsPopover side="right" align="start" />
          <HelpMenu />
        </div>
        {SHOW_MY_SPACE ? (
          <Button variant="brand" data-close-nav className="w-full gap-1.5 max-lg:h-10" onClick={() => openOverlay({ kind: "request" })}>
            <Icon name="request-time-off" className="text-on-accent" />
            Request time-off
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** Fixed 240px sidebar from the design; hidden below `lg`, where the nav sheet takes over. */
export function Sidebar() {
  return (
    <aside className="hidden h-full w-60 shrink-0 flex-col overflow-hidden border-r border-hairline bg-app lg:flex">
      <SidebarHeader />
      <SidebarBody />
    </aside>
  );
}
