# Yappy Doghouse Theme Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Re-theme the Yappy studio into a sunny/evening “doghouse world” built from YappyPet’s peach, cream, cocoa, teal, gold, and coral palette, with a larger mascot, paw/tag/bone motifs, and playful but clear copy.

**Architecture:** Centralize the doghouse palette as CSS custom properties in `app/globals.css`, mapped into Tailwind/shadcn theme tokens so every component uses semantic classes (`bg-card`, `border-border`, `bg-primary`, etc.) in both light and dark modes. Add a small dependency-free decorative SVG helper (`PetDecor.tsx`) and restyle the existing studio components without changing layout structure, state flow, or APIs.

**Tech Stack:** Next.js 16 App Router, React 19, Tailwind CSS 4, shadcn/base-ui components, Phosphor icons, GSAP, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-19-yappy-doghouse-theme-design.md`

## Global Constraints

- No backend, API, database, TTS, or dependency changes; keep existing Geist fonts.
- No hardcoded cobalt blue (`#1f4fe0`, `#5b86ff`) anywhere in the studio UI.
- Light palette: background `#fff7ec`, card `#fffdf8`, foreground `#3a211c`, border `#ebcfb4`, primary `#2f9fae`, secondary `#ffe0c2`, accent `#f5c451`, coral `#f07c72`, muted foreground `#7a5a50`.
- Dark palette: background `#1a1210`, card `#261b18`, foreground `#fff1e0`, border `#49332b`, primary `#5fcbd3`, secondary `#3a2822`, accent `#f5c451`, coral `#ff9a8f`, muted foreground `#c2a698`.
- Keep sentence-case chrome and non-pill main controls; keep existing accessible labels and `aria-*` attributes working.
- Respect `prefers-reduced-motion`; all purely decorative SVGs are `aria-hidden="true"`.
- Work in the current workspace (do not create a worktree); existing uncommitted files outside this plan must not be reverted or committed.

## Review Focus

- Light/dark contrast: muted text (`#7a5a50` on `#fff7ec`, `#c2a698` on `#1a1210`), primary button text in both themes, and selected voice rows must stay readable.
- Disabled and busy states: Fetch button, status chip (“Fetching”/“Loading”/“Ready”), and Add-voice submit must clearly show disabled/loading state without losing contrast.
- Small screens (320px): the larger mascot, speech bubble, header brand, and voice rows must not overflow horizontally; decorative pattern must not block pointer events.
- Reduced motion and pointer: YappyPet animation/GSAP entrance still disable under `prefers-reduced-motion`; paw backdrop must be `pointer-events-none`.
- Dialog and feedback: add-voice dialog and success/error alerts must remain legible in dark mode and keep existing roles/labels.

---

### Task 1: Doghouse tokens, backdrop, and decorative SVG helpers

**Files:**
- Modify: `app/globals.css`
- Create: `app/components/studio/PetDecor.tsx`
- Test: `tests/ui-brand.test.ts`

**Interfaces:**
- Consumes: existing shadcn tokens in `globals.css` and `cn` from `@/lib/utils`.
- Produces:
  - CSS custom properties: `--cocoa`, `--cream`, `--peach`, `--peach-deep`, `--biscuit`, `--teal`, `--teal-soft`, `--gold`, `--coral`, `--sticker-shadow`, `--button-shadow`, `--paw-print`; mapped Tailwind colors `cocoa`, `cream`, `peach`, `peach-deep`, `biscuit`, `teal`, `teal-soft`, `gold`, `coral`.
  - `.paw-backdrop` utility class.
  - `PawPrint({ className, size }: { className?: string; size?: number })`, `HeartTag({ className, size }: { className?: string; size?: number })`, `DogBedIllustration({ className }: { className?: string })` exported from `app/components/studio/PetDecor.tsx` (all SVG decorations `aria-hidden="true"`, `focusable="false"`).

- [ ] **Step 1: Write the failing token test**

In `tests/ui-brand.test.ts`, add a test that reads `app/globals.css`:

```ts
it("defines the doghouse palette tokens and paw backdrop", async () => {
  const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  expect(css).toContain("--primary: #2f9fae");
  expect(css).toContain("--background: #fff7ec");
  expect(css).toContain("--coral: #f07c72");
  expect(css).toContain("--primary: #5fcbd3");
  expect(css).toContain("--background: #1a1210");
  expect(css).toContain(".paw-backdrop");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test -- tests/ui-brand.test.ts`
Expected: FAIL because the current `:root` tokens are old oklch values and `.paw-backdrop` does not exist.

- [ ] **Step 3: Implement tokens, `.paw-backdrop`, and `PetDecor.tsx`**

In `app/globals.css` replace `:root` with light doghouse tokens (`--background: #fff7ec`, `--foreground: #3a211c`, `--card: #fffdf8`, `--card-foreground: #3a211c`, `--popover: #fffdf8`, `--popover-foreground: #3a211c`, `--primary: #2f9fae`, `--primary-foreground: #fffaf2`, `--secondary: #ffe0c2`, `--secondary-foreground: #3a211c`, `--muted: #fbead6`, `--muted-foreground: #7a5a50`, `--accent: #f5c451`, `--accent-foreground: #3a211c`, `--destructive: #b4433a`, `--border: #ebcfb4`, `--input: #ebcfb4`, `--ring: #2f9fae`, `--radius: 1rem`, plus the custom variables). Add a `.dark` block with the dark palette above (dark `--primary-foreground: #12201f`, `--destructive: #ff9a8f`, `--ring: #5fcbd3`). Map the custom colors in `@theme inline` and update the scrollbar colors to biscuit/cocoa tones. Add:

```css
.paw-backdrop {
  background-color: var(--paw-print);
  -webkit-mask-image: url("data:image/svg+xml,...paw-print...");
  mask-image: url("data:image/svg+xml,...paw-print...");
  -webkit-mask-size: 132px 132px;
  mask-size: 132px 132px;
}
```

The inline SVG is a simple paw (one large pad ellipse and four toe circles) encoded as a data URI; `--paw-print` is `#e9c9a8` in light and `#4b332b` in dark.

Create `app/components/studio/PetDecor.tsx` with the three exported SVG components using `currentColor` for fills/strokes where possible. `PawPrint` shows a 5-shape paw; `HeartTag` shows a gold-filled collar tag with a heart cut-out; `DogBedIllustration` shows a small rounded dog bed with a bone and “z z” marks.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm test -- tests/ui-brand.test.ts`
Expected: PASS for the new token test (existing brand tests may still pass in this task).

- [ ] **Step 5: Commit**

```bash
git add app/globals.css app/components/studio/PetDecor.tsx tests/ui-brand.test.ts
git commit -m "feat: add doghouse theme tokens and pet decorations"
```

---

### Task 2: Hosting header, mascot generator, page backdrop, and theme toggle

**Files:**
- Modify: `app/components/TtsStudio.tsx`
- Modify: `app/components/studio/StudioHeader.tsx`
- Modify: `app/components/studio/GeneratorPanel.tsx`
- Modify: `app/components/studio/ThemeToggle.tsx`
- Test: `tests/ui-brand.test.ts`

**Interfaces:**
- Consumes: `PawPrint`, `HeartTag` from `./PetDecor` / `../PetDecor`, tokens from Task 1, `YappyPet` from `../YappyPet`.
- Produces: `StudioHeader({ isLoading, isGenerating })` unchanged props; `GeneratorPanel` keeps its existing props and `YappyPet` mascot with `size={112}` (default peach palette, pointer-following enabled).

- [ ] **Step 1: Write the failing brand contract tests**

Replace/extend `tests/ui-brand.test.ts`:

```ts
it("uses a paw-print page backdrop and larger pointer-following mascot", async () => {
  const studio = await source("../TtsStudio.tsx");
  const generator = await source("studio/GeneratorPanel.tsx");
  expect(studio).toContain("paw-backdrop");
  expect(generator).toContain("size={112}");
  expect(generator).toContain("Sniffing out the right words");
  expect(generator).toContain("Fetch audio");
});

it("removes the old cobalt palette from the studio UI", async () => {
  const files = [
    "../TtsStudio.tsx",
    "studio/StudioHeader.tsx",
    "studio/GeneratorPanel.tsx",
    "studio/VoiceLibrary.tsx",
    "studio/GenerationHistory.tsx",
    "studio/AddVoiceDialog.tsx",
    "studio/StudioFeedback.tsx",
    "studio/ThemeToggle.tsx",
  ];
  for (const file of files) {
    const text = await source(file);
    expect(text).not.toMatch(/#1f4fe0|#5b86ff/);
  }
});
```

Adjust the `source` helper if needed so paths with `../` resolve from `app/components` (`new URL(\`../app/components/${file}\`, import.meta.url)`).

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test -- tests/ui-brand.test.ts`
Expected: FAIL on `paw-backdrop`, mascot size/copy, and cobalt color checks.

- [ ] **Step 3: Implement page, header, generator, and toggle styling**

`TtsStudio.tsx`: root becomes `relative isolate min-h-dvh w-full overflow-hidden bg-background text-foreground transition-colors`; add `<div aria-hidden="true" className="paw-backdrop pointer-events-none absolute inset-0 -z-10 opacity-60 dark:opacity-45" />` inside `<main>`. Remove the vertical divider/pr-8 from the left column; use `grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]`. Keep GSAP selectors (`[data-studio-header]`, `[data-studio-main]`) and state logic intact. Update copy: upload notice `Saved “${result.voice.name}” to the kennel.` and generation notice `Audio fetched and saved to your local history.`

`StudioHeader.tsx`: stitched bottom border (`border-b-2 border-dashed border-border pb-5`); brand link with `PawPrint` inside a rounded teal tile with `HeartTag` tucked on the corner, column with small “Voice desk / 01” eyebrow and “Yappy” wordmark. Keep status chip (rounded-full is fine for a status chip) using `border-2 border-border bg-card text-muted-foreground`, dot colors `bg-coral` (rendering), `bg-gold` (loading), `bg-primary` (ready), and label `Fetching` / `Loading` / `Ready`. Keep `ThemeToggle`.

`GeneratorPanel.tsx`: section wrapper `rounded-[24px] border-2 border-border bg-card p-5 shadow-[0_8px_0_0_var(--sticker-shadow)] sm:p-6`. Header row uses `<YappyPet size={112} thinking={isGenerating} className="shrink-0" />` (leave palette default peach and `followPointer` default true) beside a speech bubble (`rounded-[18px] border-2 border-border bg-background px-4 py-2.5 text-[13px] font-semibold` with a small rotated tail) whose text is: generating → `Sniffing out the right words…`; text present → `Tail’s wagging — time to fetch!`; idle → `Woof! What should I say?`. Keep `Generate speech` heading and `Your words stay on this Mac — good pup.` helper. Keep decorative waveform bars with `bg-primary` / `bg-coral` / `bg-gold` variation and `aria-hidden="true"`. Restyle input card, textarea, progress bar, voice chip (`bg-secondary text-secondary-foreground`), and submit button (teal collar with `border-2 border-cocoa`, `shadow-[0_4px_0_0_var(--button-shadow)]`, rounded-[16px], hover lift, disabled `border-border bg-muted text-muted-foreground shadow-none opacity-100`). Button label `Fetch audio` / `Fetching…`.

`ThemeToggle.tsx`: `size-10 rounded-[12px] border-2 border-border bg-card text-muted-foreground shadow-[0_3px_0_0_var(--sticker-shadow)] transition-colors hover:border-primary hover:text-foreground`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test -- tests/ui-brand.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/components/TtsStudio.tsx app/components/studio/StudioHeader.tsx app/components/studio/GeneratorPanel.tsx app/components/studio/ThemeToggle.tsx tests/ui-brand.test.ts
git commit -m "feat: give the studio a doghouse header, mascot, and sunny backdrop"
```

---

### Task 3: Kennel voice library, dialog, dog-bed empty state, and feedback

**Files:**
- Modify: `app/components/studio/VoiceLibrary.tsx`
- Modify: `app/components/studio/AddVoiceDialog.tsx`
- Modify: `app/components/studio/GenerationHistory.tsx`
- Modify: `app/components/studio/StudioFeedback.tsx`
- Test: `tests/ui-brand.test.ts`

**Interfaces:**
- Consumes: `PawPrint`, `HeartTag`, `DogBedIllustration` from `./PetDecor`; doghouse tokens from Task 1; existing props/signatures of all four components unchanged.
- Produces: restyled components with unchanged API, `aria-pressed` selection, accessible dialog labels, and feedback roles.

- [ ] **Step 1: Write the failing contract tests**

Add to `tests/ui-brand.test.ts`:

```ts
it("themes the kennel library, dialog, history, and feedback", async () => {
  const library = await source("studio/VoiceLibrary.tsx");
  const dialog = await source("studio/AddVoiceDialog.tsx");
  const history = await source("studio/GenerationHistory.tsx");
  const feedback = await source("studio/StudioFeedback.tsx");
  expect(library).toContain("HeartTag");
  expect(dialog).toContain("Add a voice to the kennel");
  expect(history).toContain("curl up here");
  expect(history).toContain("DogBedIllustration");
  expect(feedback).toContain("Good pup!");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test -- tests/ui-brand.test.ts`
Expected: FAIL on the new doghouse copy/motifs.

- [ ] **Step 3: Implement the library, dialog, history, and feedback**

`VoiceLibrary.tsx`: aside becomes `rounded-[24px] border-2 border-border bg-card p-5 shadow-[0_8px_0_0_var(--sticker-shadow)] lg:sticky lg:top-6`. Header shows `PawPrint` beside `Voice library` and count badge in `bg-secondary font-mono text-muted-foreground`. Search input `rounded-[14px] border-2 border-border bg-background pl-9 focus:border-primary`. Skeletons `rounded-[14px] bg-secondary`. Rows use `rounded-[14px] border-2`, selected `border-primary bg-secondary shadow-[2px_2px_0_0_var(--sticker-shadow)]`, idle `border-transparent hover:border-border hover:bg-background`; icon tiles apricot/teal; replace radio circle with `<HeartTag className={selected ? "text-coral" : "text-border"} size={16} />` (still inside the button with `aria-pressed`). Keep search placeholder `Search voices` and empty message `No voices match “{query}”`.

`AddVoiceDialog.tsx`: trigger `h-10 shrink-0 gap-2 rounded-[14px] border-2 border-border bg-secondary px-3 text-[13px] font-semibold text-secondary-foreground hover:border-primary hover:bg-background`. Dialog panel `rounded-[22px] border-2 border-border bg-card p-5 text-card-foreground shadow-[0_10px_0_0_var(--sticker-shadow)]`; title `Add a voice to the kennel`; description `Upload a WAV or MP3 reference saved privately on this Mac.`; inputs/upload label `rounded-[14px] border-2 border-border bg-background`; submit button teal collar style (`rounded-[14px] border-2 border-cocoa bg-primary text-primary-foreground shadow-[0_4px_0_0_var(--button-shadow)]`, disabled tokens) with `Saving voice` / `Save voice`.

`GenerationHistory.tsx`: section spacing `mt-6`; heading row with `PawPrint` and `Recent renders`. Empty state `rounded-[20px] border-2 border-dashed border-border bg-card/80 p-6 text-muted-foreground` with `<DogBedIllustration className="h-16 w-auto shrink-0 text-primary" />` and `Nothing fetched yet — your first render will curl up here.` Render items: card `rounded-[18px] border-2 border-border bg-card p-4 shadow-[0_5px_0_0_var(--sticker-shadow)]`, playing state `border-primary bg-secondary/60`; player tray `rounded-[14px] border border-border bg-background p-2`; play button `border-2 border-cocoa bg-primary text-primary-foreground`; waveform active `bg-primary`, inactive `bg-peach-deep/45 dark:bg-muted-foreground/25`; download link `rounded-[14px] border-2 border-border text-muted-foreground hover:border-primary hover:bg-secondary hover:text-foreground`. Keep all audio behavior, labels, and event handlers unchanged.

`StudioFeedback.tsx`: error alert `mt-4 rounded-[18px] border-2 border-coral/50 bg-coral/10`, title/text `text-destructive`; success alert `mt-4 rounded-[18px] border-2 border-primary/50 bg-primary/10 text-foreground`, title `Good pup!`. Keep `variant="destructive"` on the error alert and `role="status"` on success.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test -- tests/ui-brand.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/components/studio/VoiceLibrary.tsx app/components/studio/AddVoiceDialog.tsx app/components/studio/GenerationHistory.tsx app/components/studio/StudioFeedback.tsx tests/ui-brand.test.ts
git commit -m "feat: theme kennel library, dog-bed empty state, and feedback"
```

---

### Task 4: Full verification and visual smoke check

**Files:**
- Verify only (fix issues in the files above if checks fail).

**Interfaces:**
- Consumes: completed Tasks 1–3.
- Produces: verified passing checks and a quick visual check in both themes at desktop and 320–390px widths.

- [ ] **Step 1: Run the full automated checks**

Run:
```bash
pnpm test
pnpm lint
pnpm exec tsc --noEmit
pnpm build
```
Expected: all pass with no errors.

- [ ] **Step 2: Visual smoke check**

Run `pnpm dev` and inspect `http://localhost:3000` in a browser (or use screenshot tooling if available): verify paw backdrop is behind content and non-interactive, mascot/speech bubble fit at 390px and desktop, selected voice shows the heart-tag marker, add-voice dialog is readable, history empty state shows the dog bed, and toggling light/dark keeps text and button contrast. Verify Fetch button disabled state when script is empty and “Fetching…” state while generating.

- [ ] **Step 3: Commit any fixes**

If Step 2 required adjustments, commit them with:
```bash
git add <changed files>
git commit -m "fix: polish doghouse theme responsiveness and contrast"
```
