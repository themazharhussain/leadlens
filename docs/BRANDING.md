# Branding

## Name

The product is called **LeadLens**: it looks at a business through its website and finds the lead.

## Tokens

LeadLens is dark only: black page, soft charcoal cards, white actions and a teal tag colour.

| Token | Value | Use in LeadLens |
| --- | --- | --- |
| bg | `#000000` | Page background |
| bg-alt | `#1c1d1e` | Cards, sidebar, tables |
| surface | `#242628` | Popovers, inputs, muted fills |
| border | `#2f3235` | Dividers and inputs |
| text / text-2 / muted | `#ffffff` / `#c8ccd0` / `#9aa0a5` | Primary, secondary and tertiary text |
| accent | `#ffffff` (hover `#e4e6e8`) | Primary buttons, logo, focus ring |
| on-accent | `#111111` | Text on white |
| teal | `#5fd0e0` | Tags, active nav icon, qualified count |
| signal | `#ff6b72` | Destructive actions, errors, high severity |
| Radii | card 22px, field and button 10px, tag 5px | |
| Type | Hanken Grotesk, plus DM Mono for tags | Loaded offline from the `@fontsource` packages |

Headings use light weights. Page titles sit on a soft grey rounded panel (`.hero-panel`).

## Implementation

- `apps/web/app/globals.css` defines the brand palette as `--brand-*` variables and maps the shadcn/ui variables onto them, so components inherit it.
- The status colours used by badges (good, info, warn, bad) are kept apart from the accent.

## Charts

Chart marks use a deeper step of the teal, `#0b9db8`, and failures use `#d4505a`. Both were checked with a palette validator against the `#1c1d1e` card surface. Every chart has a table view, and legend text uses text colours rather than series colours.
