# Branding

## Name

The product is called **LeadLens**: it looks at a business through its website and finds the lead. The portfolio already lists a separate product called "LeadKite", so this one needed its own name.

Every page footer, and every exported HTML report, carries a "Built by Mazhar Hussain" link to https://portfolio.mazherhussain.com/.

## Where the tokens come from

The visual language follows the portfolio. I inspected the live site at https://portfolio.mazherhussain.com/ in a real browser, reading its computed styles, and confirmed the values against the portfolio repository (`design/tokens.css`, "Signal" tokens, dark only).

| Token | Value | Use in LeadLens |
| --- | --- | --- |
| bg | `#0a0a0a` | Page background |
| bg-alt | `#111111` | Cards, tables |
| surface | `#161616` | Popovers, inputs, muted fills |
| border | `#242424` | 1px borders on cards, inputs, dividers |
| text / text-2 / muted | `#ffffff` / `#c9c9c9` / `#9a9a9a` | Primary, secondary and tertiary text |
| accent | `#c7fa3e` (hover `#d9ff6a`) | Primary buttons, active nav icon, logo, focus ring |
| on-accent | `#0a0a0a` | Text on lime |
| signal | `#f5383e` | Destructive actions, errors, high severity |
| Radii | pill 999px, card 16px, field 12px | Buttons are pills; cards are ~16px; inputs are 12px |
| Type | Geist, plus Geist Mono for uppercase eyebrows | Loaded offline from the `geist` package |

Headings use weight 800 with tight letter-spacing, as on the portfolio. Primary buttons are lime pills; outline buttons turn lime on hover.

## Implementation

- `apps/web/app/globals.css` defines the brand palette as `--brand-*` variables and maps the shadcn/ui variables (`--background`, `--primary`, `--border`…) onto them. Every component therefore inherits the brand without per-component colours.
- The status colours used by badges (good, info, warn, bad) were added for a dark background and are kept apart from the accent.
- `components/ui/button.tsx` and `card.tsx` (shadcn) were adjusted for pill buttons and `#242424` card borders.

## Charts

Chart marks use a darker step of the lime, `#86ad22`, and failures use `#c2373e`. The brand lime `#c7fa3e` is too light for chart marks on a dark surface. Both colours were checked with a palette validator against the `#111111` card surface for lightness band, colour-blind separation and contrast, and all checks pass. Every chart has a table view, and legend text uses text colours rather than series colours.
