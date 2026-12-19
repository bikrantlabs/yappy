# Yappy Doghouse Theme Redesign — Design

## Intent

Make the Yappy studio page feel like it belongs to Yappy the pup. The current warm-paper + cobalt-blue “voice desk” look only shows the pet as a small cameo. The new theme grows the whole page out of the character’s own palette and world: a sunny, cozy doghouse studio that stays a fast, practical local voice tool.

## Goals

- Re-theme every screen of the studio (header, generator, voice library, add-voice dialog, recent renders, feedback, theme toggle) around Yappy’s palette and personality.
- Give Yappy a real hosting role: a larger, interactive mascot in the generator area with a speech bubble that reacts to loading/generating/ready states.
- Add a cohesive doghouse-world layer: subtle paw-print backdrop, speech-bubble and doghouse card shapes, heart-tag and bone motifs, themed empty states, and playful microcopy that never hides what a control does.
- Support light (“sunny yard”) and dark (“evening porch”) themes with accessible contrast and reduced-motion respect.
- Keep the existing workflow, data flow, API calls, layout structure, and local-only behavior unchanged.

## Non-goals / Anti-goals

- No backend, API, database, or TTS changes.
- No new dependencies or remote font downloads; keep the existing Geist fonts and build personality with colour, shape, illustration, and copy.
- No cutesy overload that hurts legibility: controls keep clear labels, focus states, and WCAG-friendly contrast. Avoid low-contrast peach text on cream, tiny text, or motion that ignores `prefers-reduced-motion`.

## Approaches considered

1. **A — Palette & personality:** Recolour tokens to peach/cream/cocoa/teal, soften shapes, enlarge the mascot, light copy tweaks. Safe but only a reskin.
2. **B — Full doghouse world (chosen):** Everything in A plus a proper visual system: paw-print backdrop, doghouse/sticker cards, speech-bubble mascot, tag/bone/paw motifs, illustrated empty states, and a consistent playful voice.
3. **C — Light reskin:** Swap blue for peach/teal only. Too shallow for the brief.

B was chosen by the user.

## Design

### Palette and tokens (in `app/globals.css`)

Define semantic theme tokens once in `:root` and `.dark`, then map them to Tailwind/shadcn tokens:

- Light “sunny yard”: background `#FFF7EC` cream, card `#FFFDF8` / `#FFF1DE` peach, foreground `#3A211C` cocoa ink, muted `#7A5A50`, border `#EBCFB4` warm biscuit, primary `#2F9FAE` teal collar with cream foreground, secondary peach `#FFE0C2`, accent heart-tag gold `#F5C451`, coral `#F07C72`, ring teal.
- Dark “evening porch”: background `#1A1210`, card `#261B18`, foreground `#FFF1E0`, muted `#C2A698`, border `#49332B`, primary `#5FCBD3` brightened teal with dark ink text, secondary `#3A2822`, accent `#F5C451`, coral `#FF9A8F`.
- No hardcoded cobalt blue remains; component colours move to shared token classes/variables.

### World and motifs

- **Backdrop:** subtle tiled paw-print pattern at low opacity over the cream/dark background.
- **Header:** paw/tag logo tile in teal with gold heart tag accent, “Yappy” wordmark with small “Voice desk / 01” eyebrow, status chip shaped like a collar tag, rounded theme toggle. Header has a warm dashed/stitched bottom border.
- **Mascot:** larger YappyPet (`peach` palette, pointer-following enabled) in the generator header with a speech-bubble note: idle “Woof! What should I say?”, thinking while generating “Sniffing out the right words…”. Clicking the pet still boops it.
- **Cards:** generator and library surfaces become soft rounded “doghouse” cards with 2px cocoa/biscuit outlines and offset warm shadows (sticker/toy feel). Speech-bubble pointers on the mascot bubble and selected-voice callout. Section labels remain plain and functional (“Generate speech”, “Voice library”, “Recent renders”).
- **Motifs:** inline SVG paw prints, bone divider, heart collar tag in logo/selection/empty states; no raster assets or new icon packages (use existing Phosphor icons + small custom SVG component if needed).
- **Empty states:** history empty state becomes a cozy dog-bed/doghouse illustration with “Nothing fetched yet — your first render will curl up here.” Voice loading skeletons keep rounded bone/peach tiles.
- **Feedback:** success alert styled like a treat/teal tag; error alert coral/cocoa, both high contrast.

### Controls and copy

- Rounded friendly corners (12–20px; selected voice row can use a collar-ring highlight; keep main buttons/controls non-pill per the existing brand contract).
- Primary action: teal collar button with cream text, gold heart-tag/waveform icon, thick cocoa border and pressable offset shadow; label “Fetch audio” / “Fetching…”, header status “Fetching”.
- Secondary “Add voice” button: peach outline; dialog becomes a rounded doghouse panel titled “Add a voice to the kennel”.
- Inputs: cream fields with cocoa/biscuit borders and teal focus ring; script counter and word count stay mono and readable.
- Playback cards: rounded peach cards with teal active waveform bars, coral/dog-tag download button.
- Light microcopy throughout: e.g. “Your words stay on this Mac — good pup.”, “Saved … to the kennel.”, “Audio fetched and saved to your local history.”, “Your first fetch will appear here.” Voice search keeps clear “No voices match …”.
- Typography stays Geist Sans/Mono with heavier display sizes and friendly weights; no new font dependency.

### Motion and accessibility

- Keep existing YappyPet animation and GSAP entrance/waveform; add only subtle hover lift/press on cards and buttons.
- All new decoration is `aria-hidden`; focus-visible rings use the teal ring token; contrast checked for both themes; `prefers-reduced-motion` remains respected.

## Files touched

- `app/globals.css`, `app/layout.tsx` (metadata title/description if needed)
- `app/components/TtsStudio.tsx`
- `app/components/studio/StudioHeader.tsx`, `GeneratorPanel.tsx`, `VoiceLibrary.tsx`, `GenerationHistory.tsx`, `AddVoiceDialog.tsx`, `StudioFeedback.tsx`, `ThemeToggle.tsx`
- New small decorative SVG helper (e.g. `app/components/studio/PetDecor.tsx`) if useful
- `tests/ui-brand.test.ts` updated to assert the doghouse brand contract (sentence-case chrome, non-pill main controls, pet palette tokens, mascot presence, no cobalt blue)

## Builder freedom

Exact SVG shapes for paw/bone/dog-bed, responsive spacing, class composition, and specific shadow/blur values are left to the builder as long as the palette, motifs, copy tone, accessibility, and light/dark behavior above hold.
