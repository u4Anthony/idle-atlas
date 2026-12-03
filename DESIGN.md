# The Gilded Adventurer

Visual system for Idle Atlas.

## Product principle

Idle Atlas is a practical companion for planning progression in Melvor Idle 2. It should feel like a modern adventurer’s journal, guild ledger, and equipment archive. Game-inspired details support the work; they never obscure data, slow a task, or change a calculation. Favor clear labels, honest estimates, and useful defaults over decoration.

## Visual foundations

Use blue-grey stone, parchment, and antique metal as the base palette. Reserve forest greens for progress and gathering accents. These tokens are the source of truth:

- Background: Slate Night (#151D28); panels: Blue-grey Stone (#202B35).
- Raised surfaces: #293743 and #34424E.
- Main text: Ivory (#EFE5CA); supporting text: Muted Parchment (#B8B298).
- Borders: Weathered Steel (#657482); dividers: #3B4853.
- Gold (#C7A45D) marks primary actions, selected navigation, and milestones.
- Sage (#91A86F) marks progress; teal (#659A95) marks information; violet (#8D7B9E) marks magic or rare content; rust (#B86A52) marks danger.

Keep most surfaces neutral and reserve accent colors for meaning. Use Alegreya for page headings, IBM Plex Sans for controls and prose, and IBM Plex Mono for XP, rates, quantities, and timers. Fall back to readable serif, sans-serif, and monospace families if web fonts are unavailable.

The application canvas uses `frontend/public/bg/greenstone_bg_half.webp` (with the full-size WebP selected on high-density displays) under a dark slate overlay. Keep the texture visible in page gutters and spacing between panels; cards and controls stay blue-grey and opaque enough for readable data.

## Components and layout

Use compact, layered blue-grey panels with subtle borders, restrained shadows, and 4–8px corners. On hover-capable devices, cards receive a soft gold border glow and a slight lift; keep the effect absent for reduced-motion preferences and avoid highlighting every nested control. Use square inset slots for items, clear selected states, and readable quantity labels. Skill summaries should show the skill, current level, and relevant XP progress. Tables should be dense but legible, use quiet row separation, align numeric columns to the right, and keep headers visible when useful. Gold is a highlight, not a default border color.

Keep navigation task-oriented and usable at desktop and mobile widths. Prefer consistent Lucide-style action icons and permitted game artwork; do not use emoji as interface icons. Textures and ornamental details should remain subtle.

## States, accessibility, and recommendations

Provide visible keyboard focus, readable contrast, disabled and error states, and reduced-motion behavior. Do not rely on color alone to communicate status. Keep forms and tables operable on narrow screens.

Recommendations should lead with the player’s goal and current state, then show actionable steps, required gear or resources, expected rates or time, and any assumptions. Clearly distinguish save-derived facts from estimates or unavailable data. This visual guide governs presentation only: accuracy, safety, and requested functionality take priority over style.
