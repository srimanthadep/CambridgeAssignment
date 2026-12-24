---
name: paymenttrack-design
description: Use when designing, implementing, or reviewing Payment Track frontend pages, responsive navigation, financial data displays, forms, themes, or authentication in frontend/src.
---

# Payment Track frontend design skill

Payment Track puts frequent actions close to the data. On a phone, a transaction reads as a small group of related values with navigation within thumb reach. On a laptop, the same data lines up in columns beside a collapsible sidebar. Both layouts use Inter, outline icons, quiet card surfaces and a more pronounced gradient on the selected action.

[Foundations](#foundations) · [Mobile](#mobile) · [Dock source](#dock-source) · [Desktop](#desktop) · [Controls](#controls) · [Page recipe](#page-recipe) · [Screen map](#screen-map) · [Review](#review) · [Authentication](#authentication) · [Full Auth.tsx](#full-authtsx)

## How to use this skill

1. Find the closest screen in the [screen map](#screen-map). Check its route and role in [App.tsx](frontend/src/App.tsx).
2. Reuse [DashboardLayout](frontend/src/components/DashboardLayout.tsx) for workspace pages. Compose [shared patterns](frontend/src/components/shared) with [UI primitives](frontend/src/components/ui). Public pages have their own shells.
3. Choose each breakpoint by what needs to fit. Decide where the primary action lives at each width before adding controls.
4. Render realistic long names, large amounts, loading, empty and error states. Run the [review](#review) before shipping.

Paths are relative to the repository root. The dock, sidebar row and auth blocks are source snapshots. Other examples illustrate composition. Prefer current source if a snapshot drifts.

## Foundations

[Frontend dependencies](frontend/package.json) include React, TypeScript, React Router, Radix primitives, Lucide, Framer Motion and Recharts. Vite builds the app. [Tailwind](frontend/tailwind.config.ts) maps utilities to [CSS variables](frontend/src/index.css). Use [cn](frontend/src/lib/utils.ts) to combine conditional classes and resolve competing Tailwind utilities. Use class-variance-authority for reusable variants like Button and Badge.

### Color and depth

Values below are the base HSL channels before runtime overrides. Use `bg-card text-card-foreground` for a panel, `text-muted-foreground` for context and `hsl(var(--border))` for an SVG stroke. Keep alpha outside the channel variable.

| Token | Light | Dark | Where it appears |
| --- | --- | --- | --- |
| background | 0 0% 100% | 224 22% 6.5% | Page canvas |
| foreground | 220 13% 18% | 220 15% 96% | Headings and amounts |
| card | 0 0% 100% | 224 18% 10% | Dock, sidebar, panels |
| popover | 0 0% 100% | 224 18% 12% | Menus |
| primary and ring | 220 80% 35% | 217 91% 62% | Selection, links, focus |
| secondary | 220 40% 95% | 224 16% 15.5% | Quiet action surface |
| muted | 220 20% 96% | 224 16% 13.5% | Tabs, tracks, placeholders |
| muted-foreground | 220 13% 46% | 220 12% 65% | Descriptions and inactive items |
| accent and success | 142 76% 36% | 152 69% 46% | Accent treatments and positive values |
| destructive | 0 84.2% 60.2% | 0 72% 54% | Errors, negative emphasis, deletion |
| border | 220 20% 90% | 224 15% 18% | Dividers |
| input | 220 20% 90% | 224 15% 20% | Field outlines |

[themeService](frontend/src/services/themeService.ts) resolves light, dark or system mode. Ocean Blue, Emerald Green, Royal Violet, Sunset Amber and Crimson Rose supply primary, ring, gradient, Kumo brand and two stat glows. The user’s chosen accent updates `--primary`, while `--accent` stays a separate semantic token. For example, Ocean Blue uses `#1a6dff` for the light Kumo brand and `#2563eb` in dark mode. A primary button and a primary text link can therefore look different.

### Type, spacing and shape

- [index.html](frontend/index.html) loads Inter 400, 500, 600 and 700. The sans stack falls back to system fonts. Page titles use `text-xl sm:text-2xl lg:text-3xl font-bold tracking-tight` (20, 24, 30px). Descriptions step from 12 to 14px.
- Use 4–8px within a field, 10–16px between related cards and 16–24px between page sections. Use `min-w-0` on shrinking flex and grid children. Truncate secondary identity text first. Let financial values wrap if necessary.
- `--radius` is 0.75rem. At a 16px root, `rounded-sm/md/lg` resolve to 8/10/12px. `rounded-xl` is also 12px and `rounded-2xl` is 16px. Use full rounding for count pills, avatars and the floating plus button.
- A standard Card has a fine border and `shadow-sm`. The dock floats with a deeper shadow. Auth and dialog cards use `shadow-2xl`. Keep glow effects local to the surfaces that own them.

## Mobile

Read [use-mobile.tsx](frontend/src/hooks/use-mobile.tsx) alongside the layout. The hook returns true **below** the supplied minimum width and listens for media query changes. The default is 768px. The workspace explicitly passes 1024 and 1200.

| Viewport | Navigation | Transactions | Main content padding |
| --- | --- | --- | --- |
| Below 640px | Sticky header, drawer, dock | Cards and floating add | 16px, bottom 112px |
| 640–767px | Same shell | Cards and toolbar add | 24px, bottom 128px |
| 768–1023px | Same shell | Ledger table and toolbar | 24px, bottom 128px |
| 1024–1199px | Compact sidebar | Ledger table | 20px, bottom 40px |
| 1200px and above | Saved desktop sidebar state | Ledger table | 20px, 24px at xl, 32px at 2xl, bottom 40px |

### Header, drawer and touch actions

The sticky `top-0 z-30` card header has a bottom hairline. A 28px circular profile logo grows to 32px at `sm`. The workspace name truncates below the product name. The right side keeps the page’s `headerAction`, theme control, NotificationCenter and menu together. A left `SheetContent side="left" className="w-72 p-0 flex flex-col"` opens the full role-specific menu. Keep infrequent destinations there.

[PullToRefresh](frontend/src/components/ui/PullToRefresh.tsx) starts at scroll position zero. Releasing after more than 80px triggers an async refresh with a top indicator. [FloatingActionButton](frontend/src/components/ui/FloatingActionButton.tsx) is a separate 56px circle at `bottom-20 right-4 z-40 sm:hidden`. It enters with spring stiffness 260 and damping 20. Provide an equivalent toolbar action from `sm` upward.

```tsx
// Inside a page with an existing openAdd handler
<DashboardLayout headerAction={filterTrigger}>
  <PullToRefresh onRefresh={reload}>
    <PageHeader title="Expenses" actions={
      <Button className="hidden sm:inline-flex" onClick={openAdd}>
        <Plus /> Add expense
      </Button>
    } />
    {expenseList}
  </PullToRefresh>
  <FloatingActionButton onClick={openAdd} />
</DashboardLayout>
```

### Dock source

The dock is a fixed sibling of the layout body. `lg:hidden` removes it visually at 1024px. The outer wrapper is centered, at most 28rem wide, inset 12px from the bottom with 14px horizontal padding. Its empty area passes taps through. The inner nav restores pointer events. It uses a 1px ring, a border, 6px padding and an 8px vertical shadow with 32px blur at 14% black in light mode or 40% in dark mode.

Every item gets equal flex space. A 20px Lucide icon sits above a 10px caption capped at 58px. The active icon scales to 110%. A shared Framer Motion layout ID lets the tinted pill move between mounted items. Its children sit above it at `z-10`. A supported device receives a 15ms vibration request. Navigation still runs if that request fails.

These two excerpts belong inside DashboardLayout. They use its role flags, React Router location and navigate, Lucide imports, `cn` and `motion`.

```tsx

  // Staff can ONLY access Transactions and Expenses
  const staffNavItems = [
    { name: "Transactions", href: "/transactions", icon: Receipt },
    { name: "Expenses", href: "/expenses", icon: Wallet },
  ];

  const baseNavItems = [
    { name: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
    { name: "Transactions", href: "/transactions", icon: Receipt },
    { name: "Expenses", href: "/expenses", icon: Wallet },
    { name: "Dues", href: "/dues", icon: HandCoins },
    { name: "Customers", href: "/customers", icon: Users },
    { name: "Analytics", href: "/analytics", icon: BarChart3 },
    { name: "MargineMind", href: "/ai-learning", icon: Workflow },
    { name: "Activity Logs", href: "/activity-logs", icon: ScrollText },
    { name: "Settings", href: "/settings", icon: SettingsIcon },
  ];

  const navItems = isStaff
    ? staffNavItems
    : isSuperAdmin
      ? [...baseNavItems, { name: "Admin", href: "/admin", icon: Shield }]
      : baseNavItems;

  const mobileBottomNavItems = isStaff
    ? staffNavItems
    : [
      { name: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
      { name: "Transactions", href: "/transactions", icon: Receipt },
      { name: "Expenses", href: "/expenses", icon: Wallet },
      { name: "Analytics", href: "/analytics", icon: BarChart3 },
      { name: "Settings", href: "/settings", icon: SettingsIcon },
    ];
```

```tsx
      <div className="lg:hidden fixed bottom-3 inset-x-0 z-40 px-3.5 max-w-md mx-auto pointer-events-none">
        <nav className="pointer-events-auto bg-card border border-border/80 shadow-[0_8px_32px_rgba(0,0,0,0.14)] dark:shadow-[0_8px_32px_rgba(0,0,0,0.4)] rounded-2xl p-1.5 flex items-center justify-between ring-1 ring-black/5 dark:ring-white/10">
          {mobileBottomNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = location.pathname === item.href || (item.href === "/ai-learning" && location.pathname.startsWith("/ai-learning/"));

            return (
              <button
                key={item.name}
                type="button"
                onClick={() => {
                  if ("vibrate" in navigator) {
                    try {
                      navigator.vibrate(15);
                    } catch {
                      /* vibrate unavailable */
                    }
                  }
                  navigate(item.href);
                }}
                className={cn(
                  "relative flex flex-col items-center justify-center flex-1 py-1.5 px-1 rounded-xl transition-all duration-200 outline-none select-none",
                  isActive ? "text-primary font-bold" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {isActive && (
                  <motion.div
                    layoutId="mobile-active-pill"
                    className="absolute inset-0 bg-primary/10 dark:bg-primary/20 rounded-xl border border-primary/20"
                    transition={{ type: "spring", stiffness: 350, damping: 30 }}
                  />
                )}

                <div className={cn("relative z-10 p-0.5 transition-transform duration-200", isActive && "scale-110")}>
                  <Icon className={cn("h-5 w-5", isActive ? "text-primary" : "text-muted-foreground")} />
                </div>

                <span className={cn("relative z-10 text-[10px] tracking-tight mt-0.5 truncate max-w-[58px]", isActive ? "font-bold text-primary" : "font-medium")}>
                  {item.name}
                </span>
              </button>
            );
          })}
        </nav>
      </div>
```

**Route behavior.** Staff have two slots. Owners and super admins have five. Dues, Customers, MargineMind, Activity Logs and eligible Admin access stay in the drawer. Exact pathname matching ignores query strings. The MargineMind prefix check matters in the full menu. No dock item matches `/ai-learning/engines` or `/analytics/predictions`. Keep this distinction in mind when adding nested routes.

**Checks for changes.** At 320px inspect long captions and equal hit areas. Preserve the main bottom padding so the final row scrolls clear. The existing dock uses a fixed bottom offset without a safe-area calculation. Test home indicators and landscape. The [transaction bulk bar](frontend/src/components/transactions/TransactionsTable.tsx) is `bottom-0 z-20` below `sm` and can overlap the `z-40` dock. Check both together. For a new fixed bar, reserve vertical space above the dock or replace the dock during selection.

## Desktop

The fixed left sidebar uses `inset-y-0 z-20`, a card background and a right divider. It shares one width variable with the content offset. Below 1200px the desktop rail starts collapsed and uses temporary `compactExpanded` state. Larger screens read `payment_track_sidebar_collapsed` from local storage. Both the width and the padding animate over 200ms.

```tsx
// Simplified structure from DashboardLayout
<div className={cn("flex-1 flex min-w-0", sidebarCollapsed
  ? "[--nav-width:72px]"
  : "[--nav-width:clamp(15.5rem,19vw,18rem)]")}>
  {!mobile && (
    <aside className="workspace-nav hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 lg:w-[var(--nav-width)] bg-card border-r border-border/80 z-20 transition-[width] duration-200">
      {sidebarContents}
    </aside>
  )}
  <div className="flex-1 min-w-0 lg:pl-[var(--nav-width)] transition-[padding] duration-200">
    <main className="workspace flex-1 min-w-0 p-4 sm:p-6 lg:p-5 xl:p-6 2xl:p-8 pb-28 sm:pb-32 lg:pb-10 max-w-7xl w-full mx-auto">
      {children}
    </main>
  </div>
</div>
```

The brand area stays above a vertically scrollable menu. Super admins get a compact or expanded workspace switcher and a removable “Viewing” indicator over the content when viewing another owner. Expanded non-staff navigation includes DailyProfitTracker. The collapsed rail centers 16px icons and supplies title and aria-label text. Expanded rows add labels and a 12px icon gap. On screens at least 1024px wide and at most 800px tall, CSS tightens row padding and spacing.

```tsx
                <nav className="space-y-1.5">
                  {navItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = location.pathname === item.href || (item.href === "/ai-learning" && location.pathname.startsWith("/ai-learning/"));

                    return (
                      <button
                        key={item.name}
                        type="button"
                        onClick={() => navigate(item.href)}
                        title={sidebarCollapsed ? item.name : undefined}
                        aria-label={sidebarCollapsed ? item.name : undefined}
                        className={cn(
                          "relative w-full flex items-center py-2.5 rounded-xl text-sm transition-all duration-200 group text-left outline-none",
                          sidebarCollapsed ? "justify-center px-0" : "px-3",
                          isActive
                            ? "kumo-btn kumo-btn--primary text-white font-semibold"
                            : "font-medium text-muted-foreground hover:text-foreground hover:bg-muted/50"
                        )}
                      >
                        <div className={cn("flex items-center", !sidebarCollapsed && "space-x-3")}>
                          <Icon className={cn("h-4 w-4 shrink-0 transition-colors", isActive ? "text-white" : "text-muted-foreground group-hover:text-foreground")} />
                          {!sidebarCollapsed && <span>{item.name}</span>}
                        </div>
                      </button>
                    );
                  })}
                </nav>
```

The footer groups non-staff shortcut help, sign-out and the collapse control.

**Keyboard.** Ctrl/Cmd+K toggles search. N and E open transaction and expense entry. Non-staff also get D for Dashboard, C for customer entry and ? for help. Preserve the single-key guards around typing, editing and open dialogs.

### Layout inside the workspace

The main region is centered at `max-w-7xl` (80rem). Its `container: workspace / inline-size` measures the available content width after sidebar and padding. Test the same viewport with both sidebar states.

| Workspace width | Rules from index.css |
| --- | --- |
| Base | Start metrics with `grid grid-cols-2 workspace-metrics`. A fifth card spans both columns when `data-cards="5"` is present. |
| At least 54rem | Four columns by default, three for six cards. `workspace-pair` gets two equal columns. `dashboard-reports` uses `minmax(0, 2fr) minmax(21rem, 1fr)`. |
| At least 58rem | Five cards fit one row. The last card stops spanning. |
| At least 68rem | Breakdown chart and list sit side by side with a 14.5rem list. |
| At most 68rem | Ledger cells use 0.375rem horizontal padding and headers use normal tracking. |

## Controls

### Buttons

[Button](frontend/src/components/ui/button.tsx) combines Radix Slot for `asChild` with size and variant classes. It centers the label and icon with an 8px gap, uses 14px medium text by default, sizes child SVGs to 16px and disables pointer events at 50% opacity when disabled.

| Variant | Treatment | Typical use |
| --- | --- | --- |
| default | Kumo brand gradient and white label | Save or add |
| destructive | Red Kumo surface | Confirm deletion |
| outline | Neutral bordered surface | Filter, cancel or export |
| secondary | Subdued filled surface | Supporting action |
| ghost | Transparent with accent hover | Utility icon, sidebar footer |
| link | Primary text with hover underline | Inline navigation |

Choose `sm` for 36px high controls with 12px text, default for 40px, `lg` for 44px growing to 48px at `sm`, and `icon` for a 40px square. The Kumo base mixes the brand in OKLCH with white for the upper gradient and black for the outer edge. An inset top highlight and a low shadow add depth. Hover brightens the top, press flattens the gradient and keyboard focus adds a separated ring. Reuse the classes in index.css to keep those states together.

```tsx
<Button variant="outline" type="button" onClick={close}>Cancel</Button>
<Button type="submit" disabled={saving}>
  {saving ? <Loader2 className="animate-spin" /> : <Check />}
  {saving ? "Saving…" : "Save changes"}
</Button>
<Button type="button" variant="ghost" size="icon" aria-label="Open filters" onClick={openFilters}>
  <SlidersHorizontal />
</Button>
```

### Bars, navigation and feedback

| Pattern | How to build it |
| --- | --- |
| [PageHeader](frontend/src/components/shared/PageHeader.tsx) | Use one h1 above a muted description, optional tinted count pill and a bottom divider. `mobileActions` hides from 640px. `actions` remains mounted and wraps from 640px. At 1024px the title and actions share a row. |
| [FilterBar](frontend/src/components/shared/FilterBar.tsx) | Stack on phones and wrap in a row from `sm`. Order primary action, controlled SearchInput, filters and trailing tools. Search has a leading magnifier and clear affordance. Debounce defaults to zero. |
| [Tabs](frontend/src/components/ui/tabs.tsx) | Use a padded track with rounded triggers and a raised active surface. Preserve Radix state and keyboard navigation. Use tabs for views within the same task. |
| [Progress](frontend/src/components/ui/progress.tsx) | 10px Kumo track, 1px inset and a rounded fill. The width clamps to 0–100 and eases over 500ms. Zero hides the fill. Pass `colorHex` for a local brand override. Pair it with a readable numeric label. |
| [Badge](frontend/src/components/ui/badge.tsx) | 12px semibold pill with default, secondary, destructive and outline variants. Include status text beside color. |
| [NotificationCenter](frontend/src/components/notifications/NotificationCenter.tsx) | The header bell opens a sheet. Use the existing type-specific icons for trends, targets, warnings and information. |
| [Toast](frontend/src/components/ui/toast.tsx) | The viewport sits at the top on phones, bottom right from `sm` and caps at 420px from `md`. Use short success messages or a destructive title and actionable error description. |

### Forms and overlays

- [Input](frontend/src/components/ui/input.tsx) uses 40px height, `border-input`, a background surface, 12px horizontal padding and 16px text stepping to 14px at `md`. Link each Label to a stable field ID. Reserve `pl-9` for leading icons and `pr-10` for trailing controls.
- Use the existing [Select](frontend/src/components/ui/select.tsx) trigger, value, content and items for option lists. The trigger is 40px high with a single-line value and chevron. Keep bank logos small and aligned with their labels. Use a switch for an immediate binary preference and checkboxes for row selection.
- [Dialog](frontend/src/components/ui/dialog.tsx) centers a `max-w-lg` card at `z-50` over an 80% black overlay. Width and maximum height subtract 1.5rem from 100vw and 100dvh. Content scrolls vertically. The footer reverses stacked actions on narrow screens and right-aligns a row from `sm`.
- [AddTransactionDialog](frontend/src/components/transactions/AddTransactionDialog.tsx) overrides this with `sm:max-w-[540px] max-h-[90vh] flex flex-col p-0 gap-0 overflow-hidden rounded-2xl`. Keep scrolling inside the form body. Use [ConfirmDialog](frontend/src/components/shared/ConfirmDialog.tsx) for irreversible actions and a [Sheet](frontend/src/components/ui/sheet.tsx) for side panels.

```tsx
<div className="space-y-1.5">
  <Label htmlFor="period">Period</Label>
  <Select value={period} onValueChange={setPeriod}>
    <SelectTrigger id="period"><SelectValue /></SelectTrigger>
    <SelectContent>
      <SelectItem value="today">Today</SelectItem>
      <SelectItem value="month">This month</SelectItem>
    </SelectContent>
  </Select>
</div>
```

### Financial data

[MetricCard](frontend/src/components/shared/MetricCard.tsx) places the label and icon above a bold tabular value and optional muted subtitle. Its `.stat-card::before` draws a radial glow centered at 76% −18%. Peak opacity drops from 0.9 to 0.22 in dark mode. The `pink` and `purple` tint names select theme glows. Values start at 16px and use `clamp(1.125rem,2cqw,1.5rem)` from `sm`. Cards enter from 15px below with a 50ms stagger per index.

Use [formatCurrency](frontend/src/utils/format.ts) for INR amounts with Indian digit grouping and two decimals. Align comparable numbers on the right. Preserve sign and label when distinguishing profit, fees and losses. [DataTable](frontend/src/components/shared/DataTable.tsx) supplies sortable headings and alignment. The [Table](frontend/src/components/ui/table.tsx) wrapper owns horizontal overflow, row dividers, muted hover and selected backgrounds.

[TransactionsTable](frontend/src/components/transactions/TransactionsTable.tsx) branches on `useIsMobile()`. Mobile cards group bank identity, amount, profit and fee details, followed by a total bar. Desktop uses `ledger-table` and aligned totals. Feed both versions the same filtered records and preserve staff visibility rules. Keep selection state above the branch.

[ProfitChart](frontend/src/components/dashboard/ProfitChart.tsx) uses a Recharts ResponsiveContainer, border-colored grid, custom tooltip and success-colored Area with animation disabled. Give percentage-height charts a parent with a defined height. Keep a readable summary alongside charts for touch and keyboard users.

## Page recipe

This example composes existing exports into a read-only summary. The caller supplies the values and refresh handler. Reuse a page’s data and role checks when integrating it.

```tsx
import { Receipt, Wallet } from "lucide-react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { PageHeader } from "@/components/shared/PageHeader";
import { MetricCard } from "@/components/shared/MetricCard";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/utils/format";

type SummaryProps = {
  amount: number;
  expenses: number;
  loading: boolean;
  refresh: () => void;
};

export function DailySummary({ amount, expenses, loading, refresh }: SummaryProps) {
  return (
    <DashboardLayout>
      <div className="space-y-4 sm:space-y-6">
        <PageHeader title="Daily summary" description="Today’s activity"
          actions={<Button variant="outline" disabled={loading} onClick={refresh}>
            {loading ? "Refreshing…" : "Refresh"}
          </Button>} />
        <div className="grid gap-2.5 sm:gap-4 workspace-pair" aria-busy={loading}>
          <MetricCard title="Transactions" icon={Receipt}
            value={formatCurrency(amount)} isLoading={loading} />
          <MetricCard title="Expenses" icon={Wallet} index={1}
            value={formatCurrency(expenses)} isLoading={loading} />
        </div>
      </div>
    </DashboardLayout>
  );
}
```

For five metrics, use `<div className="grid grid-cols-2 workspace-metrics gap-2.5 sm:gap-4" data-cards="5">` around five MetricCards. Change the attribute to 6 for six cards.

## Screen map

| Route and source | Layout to reuse |
| --- | --- |
| [/](frontend/src/pages/Index.tsx) | Public sticky translucent header, logo and sign-in or signup actions linking to auth modes. |
| [/auth](frontend/src/pages/Auth.tsx) | Centered branded form with two tabs. Full implementation below. |
| [/dashboard](frontend/src/pages/Dashboard.tsx) | Filters and backup controls above stats, profit chart, recent transactions, breakdown, reports and heatmap. |
| [/transactions](frontend/src/pages/Transactions.tsx) | Toolbar, responsive ledger, totals, selection and add/edit dialogs. |
| [/expenses](frontend/src/pages/Expenses.tsx), [/customers](frontend/src/pages/Customers.tsx), [/dues](frontend/src/pages/Dues.tsx) | Shared title structure, pull-to-refresh, collection controls and phone add action. |
| [/analytics](frontend/src/pages/Analytics.tsx) | Period comparisons, metric grids, forecast and yield matrix. @/analytics/predictions` opens the predictions view. |
| [/ai-learning/:section?](frontend/src/pages/MargineMindStudio.tsx) | MargineMind Studio uses [scoped CSS](frontend/src/components/studio/studio.css), inherited type, tabular figures and theme aliases. Inspect its own 68rem and 54rem container rules and 640px media query. |
| [/activity-logs](frontend/src/pages/ActivityLogs.tsx) | PageHeader, metric grid and event history. |
| [/settings](frontend/src/pages/Settings.tsx) | Centered `max-w-6xl` content. Restore Defaults shortens to Reset on phones. |
| [/admin](frontend/src/pages/Admin.tsx) | Permission-check loading state and role-dependent four or five column tab strip. |
| [Unmatched routes](frontend/src/pages/NotFound.tsx) | Full-height centered 404 and a return link. |

## Review

Use this checklist for future frontend changes. These are verification steps, not a record of completed device tests.

- [ ] Inspect 320, 390, 639/640, 767/768, 1023/1024, 1199/1200 and 1440px widths. Include a short laptop screen. Open and collapse the sidebar at the same width.
- [ ] Check staff, owner and super-admin views. Verify drawer links, dock selection, nested routes, workspace switching and the sign-out path.
- [ ] Scroll to the last row with the dock, floating button and selection controls visible. Open the software keyboard and reach the dialog submit button.
- [ ] Check light, dark and system appearance with multiple accents. Verify text contrast and focus visibility. Provide an accessible name for each icon button, `aria-current="page"` for active navigation and a reduced-motion alternative when extending animations. The snapshots below reflect the existing implementation and may omit these improvements.
- [ ] Use keyboard-only navigation, Escape and focus return. Test long labels, large currency values, zero and negative amounts. Keep values readable without hover.
- [ ] Exercise [skeletons](frontend/src/components/ui/skeletons.tsx), [empty results](frontend/src/components/shared/EmptyState.tsx), [retryable failures](frontend/src/components/shared/ErrorState.tsx), disabled submission and success feedback. A failed request should never display a misleading zero balance.
- [ ] From `frontend` run `npm run typecheck`, `npm run lint`, `npm test -- --run` and `npm run build` for implementation changes. Use `npm run dev` for visual review.

## Authentication

The public auth page uses one vertical layout across devices. The viewport has 16px side and 32px vertical padding. A diagonal primary-to-accent wash and two blurred circles sit behind a centered, 28rem maximum-width card. The card combines a 95% opaque surface, backdrop blur, border, 16px corners and deep shadow. The [logo](frontend/public/payment-track-logo.png) returns home. Its dark-mode backing stays light.

Sign-in is the default. @/auth?mode=signup` selects registration. The two equal tabs share a muted rounded track. Sign-in fields are 44px tall. Signup tightens fields to 40px and pairs the password fields from 640px upward. Preserve the visibility controls, distinct loading states, feedback and role-based redirects.

## Full Auth.tsx

The following is the complete [page module](frontend/src/pages/Auth.tsx), including imports, state, effects, handlers, both forms and the default export. It runs inside this project with its router, Tailwind setup, shared controls, toast provider, Supabase client, backend API and public assets. Keep credentials in the existing environment configuration. When the page changes, refresh this block directly from the file.

```tsx
import { useState, useEffect } from "react";
import { isHostingBandwidthLimitReached } from "@/lib/bandwidthLock";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { AuthError } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { 
  Loader2, 
  UserPlus, 
  LogIn, 
  Lock, 
  User,
  Building2, 
  Eye, 
  EyeOff
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { invokeBackendApi } from "@/integrations/backend/api";
import { activityLogService } from "@/services/activityLogService";
import { resolveSignedInRole } from "@/hooks/useRole";

const Auth = () => {
  const bandwidthBlocked = isHostingBandwidthLimitReached();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { toast } = useToast();

  const defaultTab = searchParams.get("mode") === "signup" ? "signup" : "signin";
  const [activeTab, setActiveTab] = useState<string>(defaultTab);



  // Sign In Form State
  const [signInLoading, setSignInLoading] = useState(false);
  const [signInIdentifier, setSignInIdentifier] = useState("");
  const [signInPassword, setSignInPassword] = useState("");
  const [showSignInPassword, setShowSignInPassword] = useState(false);

  // Sign Up Form State
  const [signUpLoading, setSignUpLoading] = useState(false);
  const [fullName, setFullName] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [signUpIdentifier, setSignUpIdentifier] = useState("");
  const [signUpPassword, setSignUpPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showSignUpPassword, setShowSignUpPassword] = useState(false);

  const getRedirectPathForUser = async (userId: string): Promise<string> => {
    const { redirectTo } = await resolveSignedInRole(userId);
    return redirectTo;
  };

  useEffect(() => {
    if (bandwidthBlocked) return;
    // Check if user has an active, unexpired session
    const verifySession = async () => {
      try {
        const { data: { session }, error } = await supabase.auth.getSession();
        if (error || !session) {
          await supabase.auth.signOut().catch(() => {});
          return;
        }

        const nowInSeconds = Math.floor(Date.now() / 1000);
        if (session.expires_at && session.expires_at <= nowInSeconds) {
          await supabase.auth.signOut().catch(() => {});
          return;
        }

        const target = await getRedirectPathForUser(session.user.id);
        navigate(target, { replace: true });
      } catch {
        await supabase.auth.signOut().catch(() => {});
      }
    };
    verifySession();
  }, [navigate, bandwidthBlocked]);

  useEffect(() => {
    const mode = searchParams.get("mode");
    if (mode === "signup" || mode === "signin") {
      setActiveTab(mode);
    }
  }, [searchParams]);

  // Convert raw username to resolved backend email (with short timeout so it never stalls login)
  const fetchResolvedEmail = async (cleanIdentifier: string): Promise<string | null> => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const res = await fetch("/api/auth/resolve-identifier", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: cleanIdentifier }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        return typeof data?.email === "string" ? data.email : null;
      }
    } catch (e) {
      console.warn("[Auth] Backend identifier resolution fallback:", e);
    }
    return null;
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bandwidthBlocked) return;
    if (!signInIdentifier || !signInPassword) {
      toast({
        title: "Missing Information",
        description: "Please enter your username/email and password.",
        variant: "destructive",
      });
      return;
    }

    setSignInLoading(true);
    const clean = signInIdentifier.trim().toLowerCase();

    try {
      // Clear local stale token state without an extra logout network roundtrip
      await supabase.auth.signOut({ scope: "local" }).catch(() => {});

      let lastError: AuthError | null = null;
      let sessionUser: { id: string } | null = null;

      if (clean.includes("@")) {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: clean,
          password: signInPassword,
        });
        if (!error && data?.user) sessionUser = data.user;
        else lastError = error;
      } else {
        const fallbackEmail = `${clean.replace(/[^a-z0-9._-]/g, "") || "user"}@paymenttrack.com`;
        const resolvedPromise = fetchResolvedEmail(clean);
        const primaryAttempt = await supabase.auth.signInWithPassword({
          email: fallbackEmail,
          password: signInPassword,
        });

        if (!primaryAttempt.error && primaryAttempt.data?.user) {
          sessionUser = primaryAttempt.data.user;
          lastError = null;
        } else {
          lastError = primaryAttempt.error;
          const customEmail = await resolvedPromise;
          if (customEmail && customEmail !== fallbackEmail) {
            const customAttempt = await supabase.auth.signInWithPassword({
              email: customEmail,
              password: signInPassword,
            });
            if (!customAttempt.error && customAttempt.data?.user) {
              sessionUser = customAttempt.data.user;
              lastError = null;
            } else {
              lastError = customAttempt.error;
            }
          }
        }
      }

      if (lastError || !sessionUser) {
        console.error("[Auth] Sign in failed:", lastError);
        toast({
          title: "Sign In Failed",
          description: lastError?.message?.includes("Invalid login credentials")
            ? "Invalid username or password. Please check your credentials."
            : lastError?.message || "Invalid login credentials",
          variant: "destructive",
        });
      } else {
        const userId = sessionUser.id;
        let target = "/dashboard";
        if (userId) {
          target = await getRedirectPathForUser(userId);
        }

        toast({
          title: "Welcome Back!",
          description: "Signing into your workspace...",
        });
        activityLogService.log("auth.login", "auth", `Logged in successfully`, {
          identifier: signInIdentifier,
        });
        navigate(target, { replace: true });
      }
    } catch (err: unknown) {
      console.error("[Auth] Exception during sign in:", err);
      const message = err instanceof Error ? err.message : "An unexpected error occurred during sign in.";
      toast({
        title: "Sign In Error",
        description: message,
        variant: "destructive",
      });
    } finally {
      setSignInLoading(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bandwidthBlocked) return;

    if (!fullName.trim()) {
      toast({
        title: "Full Name Required",
        description: "Please provide your full name.",
        variant: "destructive",
      });
      return;
    }

    if (!signUpIdentifier.trim()) {
      toast({
        title: "Username/Email Required",
        description: "Please choose a username or enter your email.",
        variant: "destructive",
      });
      return;
    }

    if (signUpPassword.length < 8) {
      toast({
        title: "Password Too Short",
        description: "Password must be at least 8 characters long.",
        variant: "destructive",
      });
      return;
    }

    if (signUpPassword !== confirmPassword) {
      toast({
        title: "Passwords Do Not Match",
        description: "Please ensure both password fields match.",
        variant: "destructive",
      });
      return;
    }

    setSignUpLoading(true);
    const emailIdentifier = signUpIdentifier.includes("@") ? signUpIdentifier.trim().toLowerCase() : `${signUpIdentifier.trim().toLowerCase()}@paymenttrack.com`;

    try {
      // 1. Call Backend Registration API
      const { error: regError } = await invokeBackendApi("register", {
        username: signUpIdentifier.trim(),
        email: emailIdentifier,
        password: signUpPassword,
        full_name: fullName.trim(),
        business_name: businessName.trim() || "My Business",
      });

      if (regError) {
        // If backend fails, fallback to Supabase GoTrue signUp
        const { error: sbError } = await supabase.auth.signUp({
          email: emailIdentifier,
          password: signUpPassword,
          options: {
            data: {
              full_name: fullName.trim(),
              business_name: businessName.trim() || "My Business",
              username: signUpIdentifier.trim(),
            },
          },
        });

        if (sbError) {
          throw new Error(regError.message || sbError.message);
        }
      }

      // 2. Automatically sign in with the new credentials
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: emailIdentifier,
        password: signUpPassword,
      });

      if (signInError) {
        toast({
          title: "Account Created Successfully",
          description: "Please sign in with your credentials.",
        });
        setActiveTab("signin");
        setSignInIdentifier(signUpIdentifier);
      } else {
        toast({
          title: "Account Created!",
          description: `Welcome ${fullName.trim()}! Your new isolated account is ready.`,
        });
        activityLogService.log("auth.signup", "auth", `Account created for ${fullName.trim()}`, {
          full_name: fullName.trim(),
          business_name: businessName.trim() || "My Business",
        });
        navigate("/dashboard");
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "An unexpected error occurred during signup.";
      toast({
        title: "Registration Error",
        description: message,
        variant: "destructive",
      });
    } finally {
      setSignUpLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-br from-primary/10 via-background to-accent/10 p-4 py-8 relative overflow-hidden">
      {/* Decorative background glows */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-primary/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-10 right-10 w-72 h-72 bg-accent/15 rounded-full blur-2xl pointer-events-none" />

      <Card className="w-full max-w-md shadow-2xl border border-border/80 backdrop-blur-xl bg-card/95 relative z-10 rounded-2xl overflow-hidden">
        <CardHeader className="space-y-3 text-center pb-4 pt-7">
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => navigate("/")}
              className="group cursor-pointer rounded-xl px-3 py-1.5 dark:bg-white/95 transition-transform duration-200 hover:scale-[1.02]"
              aria-label="Payment-Track"
            >
              <img
                src="/payment-track-logo.png"
                alt="Payment-Track"
                className="h-9 sm:h-11 w-auto object-contain"
              />
            </button>
          </div>
          <CardDescription className="text-xs sm:text-sm text-muted-foreground px-4">
            Secure multi-user payment transaction and profit tracking
          </CardDescription>
        </CardHeader>

        <CardContent className="px-5 sm:px-6 pb-6">


          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
            <TabsList className="grid grid-cols-2 w-full mb-5 p-1 bg-muted/70 rounded-xl">
              <TabsTrigger
                value="signin"
                className="rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 data-[state=active]:bg-background data-[state=active]:shadow-sm"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign In
              </TabsTrigger>
              <TabsTrigger
                value="signup"
                className="rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 data-[state=active]:bg-background data-[state=active]:shadow-sm"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Create Account
              </TabsTrigger>
            </TabsList>

            {/* --- SIGN IN TAB --- */}
            <TabsContent value="signin">
              <AnimatePresence mode="wait">
                <motion.form
                  key="signin-form"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.2 }}
                  onSubmit={handleSignIn}
                  className="space-y-4"
                >
                  <div className="space-y-1.5">
                    <Label htmlFor="signin-email" className="text-xs font-semibold">
                      Username or Email
                    </Label>
                    <div className="relative">
                      <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="signin-email"
                        type="text"
                        placeholder="e.g. sujan or user@email.com"
                        value={signInIdentifier}
                        onChange={(e) => setSignInIdentifier(e.target.value)}
                        autoComplete="username"
                        autoCapitalize="none"
                        autoCorrect="off"
                        className="pl-9 h-11 text-sm rounded-xl"
                        required
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="signin-password" className="text-xs font-semibold">
                        Password
                      </Label>
                    </div>
                    <div className="relative">
                      <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="signin-password"
                        type={showSignInPassword ? "text" : "password"}
                        placeholder="••••••••"
                        value={signInPassword}
                        onChange={(e) => setSignInPassword(e.target.value)}
                        className="pl-9 pr-10 h-11 text-sm rounded-xl"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowSignInPassword(!showSignInPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors p-1"
                      >
                        {showSignInPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="pt-2">
                    <Button
                      type="submit"
                      disabled={signInLoading}
                      className="w-full font-semibold shadow-md text-sm h-11 rounded-xl"
                    >
                      {signInLoading ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin inline" />
                          Signing in...
                        </>
                      ) : (
                        "Sign In to Your Workspace"
                      )}
                    </Button>
                  </div>

                  <div className="text-center pt-2">
                    <p className="text-xs text-muted-foreground">
                      Don't have an account yet?{" "}
                      <button
                        type="button"
                        onClick={() => setActiveTab("signup")}
                        className="text-primary font-semibold hover:underline"
                      >
                        Create one now
                      </button>
                    </p>
                  </div>
                </motion.form>
              </AnimatePresence>
            </TabsContent>

            {/* --- CREATE ACCOUNT TAB --- */}
            <TabsContent value="signup">
              <AnimatePresence mode="wait">
                <motion.form
                  key="signup-form"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.2 }}
                  onSubmit={handleSignUp}
                  className="space-y-3"
                >
                  <div className="space-y-1">
                    <Label htmlFor="signup-fullname" className="text-xs font-semibold">
                      Your Full Name
                    </Label>
                    <div className="relative">
                      <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="signup-fullname"
                        type="text"
                        placeholder="e.g. John Doe"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="pl-9 h-10 text-sm rounded-xl"
                        required
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="signup-businessname" className="text-xs font-semibold">
                      Business / Shop Name <span className="text-muted-foreground font-normal">(Optional)</span>
                    </Label>
                    <div className="relative">
                      <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="signup-businessname"
                        type="text"
                        placeholder="e.g. My Business"
                        value={businessName}
                        onChange={(e) => setBusinessName(e.target.value)}
                        className="pl-9 h-10 text-sm rounded-xl"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="signup-email" className="text-xs font-semibold">
                      Username or Email
                    </Label>
                    <div className="relative">
                      <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="signup-email"
                        type="text"
                        placeholder="e.g. rahul or user@email.com"
                        value={signUpIdentifier}
                        onChange={(e) => setSignUpIdentifier(e.target.value)}
                        autoCapitalize="none"
                        autoCorrect="off"
                        className="pl-9 h-10 text-sm rounded-xl"
                        required
                      />
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Enter a username or email address for signing in.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <Label htmlFor="signup-password" className="text-xs font-semibold">
                        Password
                      </Label>
                      <div className="relative">
                        <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <Input
                          id="signup-password"
                          type={showSignUpPassword ? "text" : "password"}
                          placeholder="Min 8 chars"
                          value={signUpPassword}
                          onChange={(e) => setSignUpPassword(e.target.value)}
                          className="pl-9 pr-8 h-10 text-sm rounded-xl"
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowSignUpPassword(!showSignUpPassword)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1"
                        >
                          {showSignUpPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <Label htmlFor="signup-confirm-password" className="text-xs font-semibold">
                        Confirm
                      </Label>
                      <div className="relative">
                        <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <Input
                          id="signup-confirm-password"
                          type={showSignUpPassword ? "text" : "password"}
                          placeholder="Repeat pass"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          className="pl-9 h-10 text-sm rounded-xl"
                          required
                        />
                      </div>
                    </div>
                  </div>

                  <div className="pt-2">
                    <Button
                      type="submit"
                      disabled={signUpLoading}
                      className="w-full font-semibold shadow-md py-3 text-sm h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white transition-all"
                    >
                      {signUpLoading ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin inline" />
                          Creating your account...
                        </>
                      ) : (
                        "Create Private Account"
                      )}
                    </Button>
                  </div>

                  <div className="text-center pt-1">
                    <p className="text-xs text-muted-foreground">
                      Already have an account?{" "}
                      <button
                        type="button"
                        onClick={() => setActiveTab("signin")}
                        className="text-primary font-semibold hover:underline"
                      >
                        Sign in here
                      </button>
                    </p>
                  </div>
                </motion.form>
              </AnimatePresence>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>


    </div>
  );
};

export default Auth;
```
