"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useRef, useState } from "react";
import { SignOut } from "../identity/session-form";
import type { Identity } from "../identity/session";
import { canManageAccess, canViewDirectory } from "./account-policy";
import { ConfirmationProvider } from "./confirmation";
import { BrandMark, WorkspaceIcon } from "./icons";

const roleNames: Record<string, string> = {
  ADMIN: "Administrator",
  INVENTORY: "Inventory",
  EMPLOYEE: "Employee",
  MANAGER: "Manager",
  PROCUREMENT: "Procurement",
  IT: "IT",
  AUDITOR: "Auditor",
  HR: "Human resources",
};

const navigation = [
  { path: "/hr", title: "HR resource desk", icon: "custody" },
  { path: "/directory", title: "Directory", icon: "profile" },
  { path: "/access", title: "User access", icon: "orders" },
  { path: "/account", title: "Account settings", icon: "profile" },
  { path: "", title: "Workspace", icon: "home" },
  {
    path: "/inventory",
    title: "Inventory",
    icon: "inventory",
    label: "Open inventory",
  },
  {
    path: "/procurement",
    title: "Procurement",
    icon: "orders",
    label: "Open procurement",
  },
  { path: "/custody", title: "Requests & custody", icon: "custody" },
  { path: "/stock-control", title: "Stock control", icon: "stock" },
  { path: "/maintenance", title: "Maintenance", icon: "maintenance" },
  {
    path: "/insights",
    title: "Insights",
    icon: "insights",
    label: "Insights and reports",
  },
];

export function WorkspaceFrame({
  user,
  children,
}: {
  user: Identity;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [compact, setCompact] = useState(false);
  const [open, setOpen] = useState(false);
  const profile = useRef<HTMLDetailsElement>(null);
  const rail = useRef<HTMLElement>(null);
  const mobileToggle = useRef<HTMLButtonElement>(null);
  const roles = [...new Set(user.grants.map(({ role }) => role))];
  const canStock = user.grants.some(
    ({ role, siteId, departmentId, locationId }) =>
      (role === "ADMIN" && !siteId && !departmentId && !locationId) ||
      (siteId &&
        !departmentId &&
        ["INVENTORY", "MANAGER", "AUDITOR", "PROCUREMENT", "IT"].includes(
          role,
        )),
  );
  const canMaintain = roles.some((role) =>
    ["ADMIN", "EMPLOYEE", "INVENTORY", "MANAGER", "IT", "AUDITOR"].includes(
      role,
    ),
  );
  const visible = navigation.filter(({ icon, path }) => {
    if (path === "/hr")
      return user.grants.some((grant) => grant.role === "HR" && grant.siteId);
    if (path === "/directory") return canViewDirectory(user);
    if (path === "/access") return canManageAccess(user);
    if (path === "/account") return false;
    if (icon === "stock") return canStock;
    if (icon === "maintenance") return canMaintain;
    return (
      icon === "home" ||
      icon === "insights" ||
      roles.some((role) => role !== "HR")
    );
  });
  const active = navigation.find(
    ({ path }) => pathname === "/workspace" + path,
  );
  const initials = user.email
    .split("@")[0]
    .split(/[._-]/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
  return (
    <div
      className="workspace-frame"
      data-compact={compact}
      data-nav-open={open}
    >
      <aside
        className="workspace-rail"
        id="workspace-navigation"
        ref={rail}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            setOpen(false);
            mobileToggle.current?.focus();
          }
        }}
      >
        <Link
          className="workspace-brand"
          href="/workspace"
          onClick={() => setOpen(false)}
          aria-label="Outfit AssetOps workspace"
        >
          <BrandMark />
          <span>
            Outfit <strong>AssetOps</strong>
          </span>
        </Link>
        <nav aria-label="Workspace modules">
          {["Workspace", "Operations", "Reporting", "Administration"].map(
            (group, index) => {
              const items = visible.filter(({ icon, path }) => {
                const administrative = ["/directory", "/access"].includes(path);
                if (index === 0) return icon === "home";
                if (index === 2) return icon === "insights";
                if (index === 3) return administrative;
                return (
                  !administrative && icon !== "home" && icon !== "insights"
                );
              });
              if (!items.length) return null;
              return (
                <div className="rail-group" key={group}>
                  <p>{group}</p>
                  {items.map(({ path, title, icon, label }) => (
                    <Link
                      key={path}
                      href={"/workspace" + path}
                      aria-label={label ?? title}
                      title={title}
                      aria-current={active?.path === path ? "page" : undefined}
                      onClick={() => setOpen(false)}
                    >
                      <WorkspaceIcon name={icon} />
                      <span>{title}</span>
                    </Link>
                  ))}
                </div>
              );
            },
          )}
        </nav>
      </aside>
      <div className="workspace-content">
        <header className="workspace-topbar">
          <button
            type="button"
            className="rail-toggle desktop-toggle"
            aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!compact}
            aria-controls="workspace-navigation"
            onClick={() => setCompact(!compact)}
          >
            <WorkspaceIcon name="menu" />
          </button>
          <button
            type="button"
            className="rail-toggle mobile-toggle"
            ref={mobileToggle}
            aria-label={open ? "Close navigation" : "Open navigation"}
            aria-expanded={open}
            aria-controls="workspace-navigation"
            onClick={() => {
              setOpen(!open);
              if (!open)
                requestAnimationFrame(() =>
                  rail.current
                    ?.querySelector<HTMLAnchorElement>("nav a")
                    ?.focus(),
                );
            }}
          >
            <WorkspaceIcon name="menu" />
          </button>
          <nav aria-label="Breadcrumb" className="workspace-breadcrumb">
            {active?.path ? (
              <>
                <Link href="/workspace">Workspace</Link>
                <span aria-hidden="true">/</span>
              </>
            ) : null}
            <span aria-current="page">{active?.title ?? "Workspace"}</span>
          </nav>
          <Link
            className="topbar-icon"
            href="/workspace/insights?view=inbox"
            aria-label="Notifications"
            title="Notifications"
          >
            <WorkspaceIcon name="inbox" />
          </Link>
          <details
            className="profile-menu"
            ref={profile}
            onKeyDown={(event) => {
              if (event.key === "Escape" && profile.current?.open) {
                profile.current.open = false;
                profile.current.querySelector("summary")?.focus();
              }
            }}
          >
            <summary aria-label={`Account menu ${initials}`}>
              <span className="profile-avatar">{initials}</span>
              <WorkspaceIcon name="chevron" />
            </summary>
            <div className="profile-dropdown">
              <strong>{user.email}</strong>
              <span>
                {roles.length
                  ? roles.map((role) => roleNames[role] ?? role).join(", ")
                  : "No role assigned"}
              </span>
              <Link
                href="/workspace/account"
                onClick={() => {
                  if (profile.current) profile.current.open = false;
                }}
              >
                Account settings
              </Link>
              <SignOut />
            </div>
          </details>
        </header>
        <ConfirmationProvider>{children}</ConfirmationProvider>
      </div>
    </div>
  );
}
