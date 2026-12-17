# Hermes Desktop Professional UX/UI Implementation Plan

> **For Hermes:** Use subagent-driven-development skill to implement this plan task-by-task.

**Goal:** Make the existing Hermes Desktop chat shell feel intentional and professional, with a useful empty state, clearer navigation and tabs, a two-row composer, and legible status information.

**Architecture:** Change the current Portal React/CSS surfaces directly; do not add a plugin, parallel theme, visual dependency, backend call, or new navigation model. Reuse the existing localized composer prompt snippets and the established composer focus bus. Keep Classic, room-composer, routing, persistence, streaming, shortcut, menu, resizable/collapsible-navigation, and action behavior intact. The only intentional Classic-visible change is clearer shared approval/resource copy in Task 3, with explicit regression assertions.

**Tech Stack:** React 19, TypeScript, existing CSS design tokens, Vitest/Testing Library, Playwright, Electron, pnpm 12.15.0 and Node 26.

---

## Fixed design and safety constraints

- Base: `origin/main` at `56a044133b1`; installed `v1.0.6` remains untouched during development.
- Worktree: `/Users/lukashogberg/hermes-agent-desktop-ui`; branch: `feat/desktop-professional-ui`.
- Use only semantic `var(--portal-*)`, `var(--ui-*)`, and existing theme variables. No hardcoded palette or new fonts.
- Preserve every destination, notification count, tab action, model/effort/voice control, Enter/Shift+Enter behavior, and keyboard flow.
- Suggestions insert into and focus the addressed composer; they never auto-submit. They reuse the existing static, localized composer snippets and do not revive `$starterIdeas`, its retirement lifecycle, or backend-driven recommendations.
- Keep the first-time check-in and sign-up behavior. Do not change `shouldShowIntro` or loading/retry behavior.
- Do not fix the sidebar width: the user's resizable and collapsible rail remains authoritative.
- Test with disposable fixtures only. Never type into the user's live chats.

## Toolchain

```bash
export PATH=/Users/lukashogberg/.hermes/tools/node-26.12.1-darwin-arm64/bin:$PATH
PNPM=/Users/lukashogberg/.hermes/tools/pnpm-12.15.0-darwin-arm64/pnpm
$PNPM install --frozen-lockfile
```

Expected: exact pinned pnpm passes root `preinstall`; install exits 0. The repository `activate` failure is bypassed by the pinned binaries, not by editing machine shell configuration.

### Task 1: Useful, localized empty state for every empty chat

**Objective:** Replace the established user's blank landing with the existing Hermes greeting plus three useful prompt cards, without changing onboarding/check-in behavior.

**Files:**
- Create: `apps/desktop/src/app/chat/composer/prompt-snippets.ts`
- Modify: `apps/desktop/src/app/chat/composer/context-menu.tsx`
- Modify: `apps/desktop/src/app/discovery/starter-ideas.tsx`
- Modify: `apps/desktop/src/app/discovery/discovery.css`
- Test: `apps/desktop/src/app/discovery/first-time.test.tsx`
- Test: `apps/desktop/src/app/chat/landing.test.tsx`

**Step 1: Write failing tests**

Add coverage proving:
1. With `$guidanceLedger` set to an established-user state (`renameSplash` absent), `LandingGreeting` still renders an H1 and three buttons.
2. The buttons use `t.composer.snippets` labels/descriptions, so no new untranslated copy is introduced.
3. Clicking a card dispatches `hermes:composer-insert` with that snippet's exact `text` and `target: 'main'`, then requests focus; it does not dispatch `hermes:composer-submit`.
4. The existing first-time greeting, sign-up heading, returning/away headings, and due check-in still render.
5. Update the old child-count assertion from one greeting child to greeting plus prompt list; this is the deliberate UX change.

**Step 2: Run tests to verify failure**

```bash
$PNPM -C apps/desktop exec vitest run --project ui src/app/discovery/first-time.test.tsx src/app/chat/landing.test.tsx
```

Expected: FAIL because `LandingGreeting` currently returns `null` when `$landingMoment` is `null`, and no prompt cards exist.

**Step 3: Implement the shared snippet catalog**

`prompt-snippets.ts`:

```ts
export const PROMPT_SNIPPET_KEYS = ['codeReview', 'implementationPlan', 'explainThis'] as const
export type PromptSnippetKey = (typeof PROMPT_SNIPPET_KEYS)[number]
```

In `context-menu.tsx`, import and use `PROMPT_SNIPPET_KEYS` instead of its private `SNIPPET_KEYS`; leave the dialog and insertion behavior unchanged.

**Step 4: Implement the empty-state cards**

In `starter-ideas.tsx`:
- Import `useI18n`, `Codicon`, `requestComposerFocus`, `requestComposerInsert`, and `PROMPT_SNIPPET_KEYS`.
- Remove the `if (!moment) return null` branch. Use the existing `copy.landing.title` / `subtitleRetired` as the established-user fallback and render `data-moment={moment ?? 'established'}` so the existing greeting/compact selectors still apply. Preserve the current heading map for `first`, `back`, and `away`.
- Preserve the early `CheckIn` return exactly.
- Below the heading, render a `<ul aria-label={t.composer.snippetsTitle} data-slot="landing-prompts">` with one button per snippet.
- Use existing Codicons (`code`, `checklist`, `book`) decoratively. Button text is the localized snippet label and description.
- On click:

```ts
requestComposerInsert(snippet.text, { mode: 'block', target })
requestComposerFocus(target)
```

Do not call `requestComposerSubmit`.

**Step 5: Style the cards within the existing discovery system**

Add scoped `.discovery-landing-prompts` rules:
- `display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:12px; width:min(100%,680px); margin:28px auto 0; padding:0; list-style:none;`
- Buttons: full width/height, left aligned, 14px padding, 10px radius, existing hairline/control tokens, primary label and readable secondary description, visible `:focus-visible` ring, short color/background transition only.
- Hover uses the existing selected/hover surface and accent icon, with no layout shift.
- Give `.discovery-landing-greeting` `container: discovery-landing / inline-size`. Use `@container discovery-landing (max-width:44rem)` for one-column cards, so the 800×600 journey collapses even though the viewport remains above the old 639.98px breakpoint. At short heights let the normal landing scroller handle overflow.
- Do not change `data-slot="discovery-landing"` sizing or introduce fixed heights that clip 200% text.

**Step 6: Run tests to verify pass**

```bash
$PNPM -C apps/desktop exec vitest run --project ui src/app/discovery/first-time.test.tsx src/app/chat/landing.test.tsx
```

Expected: PASS. The shared snippet catalog is also covered through the existing context-menu import and the new landing interaction assertions.

**Step 7: Commit**

```bash
git add apps/desktop/src/app/chat/composer/prompt-snippets.ts apps/desktop/src/app/chat/composer/context-menu.tsx apps/desktop/src/app/discovery/starter-ideas.tsx apps/desktop/src/app/discovery/discovery.css apps/desktop/src/app/discovery/first-time.test.tsx apps/desktop/src/app/chat/landing.test.tsx
git commit -m "feat(desktop): add useful prompt cards to empty chats"
```

### Task 2: Refined shell typography, navigation, tabs, and two-row composer

**Objective:** Establish a quieter professional hierarchy while retaining the current component tree and all composer behavior.

**Files:**
- Modify: `apps/desktop/src/app/redesign/tokens/type.css`
- Modify: `apps/desktop/src/app/redesign/portal-shell.css`
- Modify: `apps/desktop/src/app/redesign/portal-composer.css`
- Test: `apps/desktop/src/app/chat/composer/portal-composer-structure.test.tsx`
- Test: `apps/desktop/e2e/core/webapp-composer-single-row-alignment.spec.ts` (rename only if all imports/references are updated)
- Modify: `apps/desktop/DESIGN.md` (only the superseded simplified-composer/typography contract paragraphs)

**Step 1: Record the failing layout contract**

Add/update assertions so the simplified Portal composer's resting grid is explicitly:
- queued and attachments full width;
- editor full width on its own row;
- attachment/add control at lower left;
- model/effort/voice/primary controls at lower right.

Assert that Classic and room composer selectors are not given this new grid. Update the old single-row visual spec to the new intentional contract rather than deleting coverage. Cover resting, attachments/chips, dictation, and multiline/expanded states; normalize any `[data-expanded]` field/editor overrides so the 44px minimum lane and 8px inset do not disappear during transitions.

**Step 2: Run focused tests to verify failure**

```bash
$PNPM -C apps/desktop exec vitest run --project ui src/app/chat/composer/portal-composer-structure.test.tsx
```

Expected: new two-row structural assertion FAILS before implementation.

**Step 3: Refine typography**

In `tokens/type.css`:
- Use the already bundled `Mona Sans` for `--portal-font-display` as well as body, while preserving `--dt-font-chosen` first.
- Set display headings to a readable 600/650 weight, remove condensed display tracking, and use a 2rem empty-state/page display step rather than the old condensed 2.5rem treatment.
- Keep raw data in `--portal-font-mono`; keep all body/UI sizes readable and rem-based.

**Step 4: Refine global navigation and tabs**

In `portal-shell.css`, only within `:root[data-shell='portal']`:
- Brand: 18px/600, neutral primary text; 24px logo; quieter icon buttons.
- Nav rows: consistent 36px minimum height, 6px radius, 2–4px separation. Selected row gets the existing selected surface plus a 2px accent leading indicator, so selection is not color-only.
- Notification badge: compact numeric 18px-minimum badge using semantic accent/surface tokens. Preserve routine/update semantics.
- Bottom group stays anchored with a subtle top separator; central scrolling and collapsed rail remain unchanged.
- Tab strip: 52px total rhythm, 8px gaps/padding, 36px tabs with 8px radius. Active tab gets selected surface, primary text, and a subtle inset accent edge. Inactive tabs retain readable secondary text.
- Reserve a 24px close-control lane and keep label ellipsis/min-width behavior. Do not alter tab keyboard logic, overflow logic, right utilities, or drag handlers.
- Use existing scrollers; do not add application-level horizontal scrolling.

**Step 5: Make the simplified composer two rows**

Change only `[data-portal-composer]` rules in `portal-composer.css`:
- Resting grid areas become `'q q q' / 'chips chips chips' / 'field field field' / 'add . tools'`.
- The field has a 44px minimum lane, 8px horizontal inset, and existing max-height/internal scrolling.
- Card uses 12px radius, existing composer fill and control/hairline border, approximately 96px resting height, and a restrained token-based shadow.
- `:focus-within` uses the accent/field border plus the existing inset focus-ring mechanism; no large glow.
- Replace the permanent rainbow `.portal-composer-edge` with a quiet accent edge visible only for existing focus/drag states. Scope every override beneath `[data-portal-composer]`; leave the shared room-composer edge rules byte-for-byte intact.
- Model and effort remain transparent 32px controls with chevrons and ellipsis. Voice/primary controls remain in their current functional order.
- Narrow containers may wrap the existing `.portal-composer-tools`; primary action and add control must stay visible. Keep coarse-pointer sizes and reduced-motion rules.
- Correct the existing JSX indentation only if formatter requires it; do not restructure handlers.

**Step 6: Run focused tests and typecheck**

```bash
$PNPM -C apps/desktop exec vitest run --project ui src/app/chat/composer/portal-composer-structure.test.tsx src/app/chat/composer/portal/portal-composer.test.tsx
$PNPM -C apps/desktop exec playwright test -c e2e/core/playwright.config.ts e2e/core/webapp-composer-single-row-alignment.spec.ts --reporter=list
$PNPM -C apps/desktop run typecheck
```

Expected: PASS. Run the core Playwright spec both after its new assertions fail before CSS and after implementation; the root Playwright config excludes this spec, so omitting this command is not a valid gate. Any old assertion explicitly requiring one 54px row is updated to the approved two-row UX; behavior assertions must not be weakened.

**Step 7: Commit**

```bash
git add apps/desktop/src/app/redesign/tokens/type.css apps/desktop/src/app/redesign/portal-shell.css apps/desktop/src/app/redesign/portal-composer.css apps/desktop/src/app/chat/composer/portal-composer-structure.test.tsx apps/desktop/e2e/core/webapp-composer-single-row-alignment.spec.ts apps/desktop/DESIGN.md
git commit -m "feat(desktop): refine chat shell and composer hierarchy"
```

### Task 3: Legible status copy and quieter status surfaces

**Objective:** Make `Off` and `RAM 75G/128G` understandable without changing the underlying state or actions.

**Files:**
- Modify: `apps/desktop/src/app/shell/approval-mode-menu.tsx`
- Modify: `apps/desktop/src/app/shell/system-resources-statusbar.tsx`
- Modify: `apps/desktop/src/app/redesign/portal-status-bar.tsx`
- Modify: `apps/desktop/src/app/redesign/portal-status-bar-copy.ts`
- Modify: `apps/desktop/src/app/redesign/portal-status-bar.css`
- Test: `apps/desktop/src/app/redesign/portal-status-bar.test.tsx`
- Test: `apps/desktop/e2e/core/statusbar-viewport.spec.ts`
- Test: `apps/desktop/src/app/shell/approval-mode-menu.test.tsx`
- Test: `apps/desktop/src/app/shell/system-resources-statusbar.test.tsx`

**Step 1: Write failing copy/format tests**

Assert:
- A read `off` approval item exposes `label: copy.title` and `detail: copy.off`; title and menu behavior are unchanged.
- Manual/smart/unread/per-profile states retain their existing meaning and accessible titles. Because these two shared hooks also feed Classic, explicitly assert the new readable copy through the existing shared-hook tests while asserting Classic layout, menus, IDs, and write behavior remain unchanged.
- With no GPU, RAM label is `RAM 75 / 128 GB` for the corresponding byte values. GPU/VRAM labels use the same readable number/unit convention.
- Polling cadence, hide defaults, visibility pause, and menu content are unchanged.
- Populated status chips at 640, 768, and 1024px have an explicit reachable overflow path; trailing update/version pills and the bar toggle never enter the clipped/scrollable leading region. Existing drag/keyboard reorder behavior still works.

**Step 2: Run focused tests to verify failure**

```bash
$PNPM -C apps/desktop exec vitest run --project ui src/app/shell/approval-mode-menu.test.tsx src/app/shell/system-resources-statusbar.test.tsx
```

Expected: FAIL on old `label: 'Off'` and compact `75G/128G` formatting. If exact test files do not exist, create focused tests beside the components using existing test helpers.

**Step 3: Implement minimal semantic copy changes**

In `approval-mode-menu.tsx`, for the read state only:

```ts
label: copy.title,
detail: labels[mode],
```

Leave `title: copy.ariaLabel(labels[mode])`, menu content, IDs, icons, and write path unchanged. Preserve special unread/per-profile returns.

In `system-resources-statusbar.tsx`, keep `gbLong` for the panel and introduce a compact numeric helper so labels read:
- `RAM <used> / <total> GB`
- `GPU <n>% · <used> / <total> GB`

No live region or polling changes.

**Step 4: Fix status overflow, then refine the Portal status surface**

First fix the audited information-loss defect, not just its appearance:
- In `PortalStatusBarItems`, put the sortable leading chips in a dedicated `data-slot="portal-status-bar-scroll"` region with `tabIndex={0}` and a new localized accessible label in `portal-status-bar-copy.ts` (all bundled locales).
- Render trailing update/version chips in a separate fixed `data-slot="portal-status-bar-trailing"` sibling. They must not participate in horizontal scrolling and must stay visible beside the toggle.
- The leading region uses `overflow-x:auto`, `min-width:0`, hidden visual scrollbars, and a token-based overflow fade/affordance. Native trackpad, Shift+wheel, keyboard scrolling, and tab-focus scrolling must reach every chip; do not use `justify-content:flex-end` inside the scrollable content because it can strand left-overflow content.
- Keep the `DndContext`, chip IDs, order, right-click menus, and System popover fallback unchanged. At phone/short-viewport widths the existing `BAR_HIDDEN_QUERY` behavior remains authoritative.

Then refine `portal-status-bar.css`:
- Use a 32px rhythm, subtle separators, existing app/sidebar surfaces, and readable 11–12px text with tabular numerals.
- Keep only real buttons interactive; preserve drag handles, menus, update/version pills, plugin contributions, hidden-item preferences, and the open/close toggle.
- Do not use warning color merely to make approval `off` visually interesting; preserve the existing semantic attention treatment because off bypasses approval prompts.

Extend `statusbar-viewport.spec.ts` to assert scrollability and fixed trailing controls at 640/768/1024px rather than merely checking DOM presence.

**Step 5: Run tests and commit**

```bash
$PNPM -C apps/desktop exec vitest run --project ui src/app/redesign/portal-status-bar.test.tsx src/app/shell/approval-mode-menu.test.tsx src/app/shell/system-resources-statusbar.test.tsx
$PNPM -C apps/desktop exec playwright test -c e2e/core/playwright.config.ts e2e/core/statusbar-viewport.spec.ts --reporter=list

git add apps/desktop/src/app/shell/approval-mode-menu.tsx apps/desktop/src/app/shell/system-resources-statusbar.tsx apps/desktop/src/app/redesign/portal-status-bar.tsx apps/desktop/src/app/redesign/portal-status-bar-copy.ts apps/desktop/src/app/redesign/portal-status-bar.css apps/desktop/src/app/redesign/portal-status-bar.test.tsx apps/desktop/e2e/core/statusbar-viewport.spec.ts apps/desktop/src/app/shell/approval-mode-menu.test.tsx apps/desktop/src/app/shell/system-resources-statusbar.test.tsx
git commit -m "feat(desktop): clarify status readouts and overflow"
```

### Task 4: Integrated visual and behavior gate

**Objective:** Prove the assembled design on the real rendered Portal shell, not only in jsdom.

**Files:**
- Create: `apps/desktop/e2e/professional-chat-shell.spec.ts`
- Test outputs: `apps/desktop/test-results/professional-*.png` (ignored artifacts, not committed)

**Step 1: Build the production renderer**

```bash
$PNPM -C apps/desktop run build
```

Expected: renderer and Electron main build exit 0.

**Step 2: Add a disposable mock-backed Playwright journey**

Reuse `setupMockBackend`, `waitForAppReady`, and existing UI preference seeds. Do not create a new backend or use the live profile. Cover:
1. Wide dark (1440×900): empty greeting + three cards visible, no blank primary chat; capture screenshot.
2. Click each card in a fresh fixture or reset the draft: exact snippet enters the visible editor, editor has focus, no message is sent.
3. Narrow (800×600): no page-level horizontal overflow; new tab, nav, add, model/effort, voice and primary controls remain reachable; prompt cards become one column; capture screenshot.
4. Light theme at 1024×700: composer boundary, primary/secondary text, selected nav/tab and focus ring are visible; capture screenshot.
5. Focus composer: assert token-based focus treatment, then type and verify multiline growth/internal scrolling without losing controls.
6. Long tab titles/multiple tabs: active/new/close controls remain reachable; existing tab overflow and keyboard behavior still work.
7. Established-user empty state and due check-in do not render duplicate competing landings.

Use observable waits, never fixed sleeps. Use screenshot paths for independent visual review; do not add platform-specific golden snapshots unless the existing suite already supports them deterministically.

**Step 3: Run the focused integrated gate**

```bash
$PNPM -C apps/desktop exec playwright test e2e/professional-chat-shell.spec.ts --reporter=list
```

Expected: all journeys PASS and the three screenshots exist. Inspect screenshots with vision review; fix clipping, contrast, wrapping, or hierarchy issues before continuing.

**Step 4: Run regression gates**

```bash
$PNPM -C apps/desktop run typecheck
$PNPM -C apps/desktop run lint
$PNPM -C apps/desktop exec vitest run --project ui src/app/discovery/first-time.test.tsx src/app/chat/landing.test.tsx src/app/chat/composer/portal-composer-structure.test.tsx src/app/chat/composer/portal/portal-composer.test.tsx src/app/shell
$PNPM -C apps/desktop run build
```

Expected: all exit 0. Run broader Desktop UI tests if focused changes expose shared regressions; never report unrun suites as green.

**Step 5: Commit integration coverage**

```bash
git add apps/desktop/e2e/professional-chat-shell.spec.ts
git commit -m "test(desktop): verify professional chat shell across viewports"
```

### Task 5: Independent reviews, PR, merge, and installation

**Objective:** Deliver the verified merged build without interrupting live work.

1. For each implementation task, run a fresh spec-compliance reviewer, then a fresh code-quality reviewer. Fix and re-review every Critical/Important finding.
2. Run a final integration reviewer over the full diff and actual screenshots.
3. Push the branch to `LJH-Hog/hermes-agent` and open a PR to the fork's `main` using `gh pr create` with browser-escaped or file-backed body text.
4. Read `gh pr checks`; merge only after required checks are green and reviews approve. Never claim an upstream merge: upstream permission is READ-only.
5. Fast-forward the worktree to the merged fork commit and rebuild/package from that exact commit with `$PNPM -C apps/desktop run pack`.
6. Confirm gateway supervision and active-work state. Do not quit the app while agents or other live work would be interrupted. If active work exists, keep the verified build ready and report that installation is deferred by the safety gate.
7. When idle, back up only the current app bundle if needed, install the verified bundle into the managed Desktop release path, relaunch only the Electron UI, and verify the new empty state/composer on a disposable chat. Never restart the gateway for this UI-only change.
8. Report changed surfaces, test/build/PR evidence, installed commit, screenshots, and any remaining limitations in concise Swedish.
