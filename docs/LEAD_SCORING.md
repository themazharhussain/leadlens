# Lead scoring

The backend computes the score in `apps/api/src/modules/leads/scoring.ts`, a pure, unit-tested function. Claude never sets a score. AI findings count only as findings, weighted by severity and confidence like any other.

A score is out of 100, built from five criteria. The weights are configurable in Settings and must add up to 100.

| Criterion | Default weight | What earns points |
| --- | --- | --- |
| Website condition | 25 | Problems with design, technical, mobile, performance, security, SEO or content. Each counts its severity points (low 1, medium 2, high 4, critical 6) times its confidence (at least 0.5); 16 or more points earns the full weight. No website, or a website that doesn't load, earns the full weight. |
| Business opportunity | 25 | Evidence-backed opportunities: high 3, medium 2, low 1. 8 or more earns the full weight. |
| Service suitability | 20 | Opportunities for services you tick under *Services you offer*. 3 or more points' worth earns the full weight; services you don't offer are listed but score nothing. |
| Contact availability | 15 | Public email 50%, phone 30%, contact form or social profile 20%. |
| Evidence quality | 15 | At least one page inspected 30%, three or more pages +15%, screenshots 15%, a Claude review 20%, and average finding confidence × 20%. With no website, or an unreachable one, 60%. |

Each criterion stores its points, its maximum and written reasons (for example "medium: Homepage loads slowly"). These are saved in `LeadScore.breakdown` with the weights used, so later weight changes don't rewrite history.

## Bands

| Score | Priority | Business status after analysis |
| --- | --- | --- |
| 80–100 | High | Qualified |
| 60–79 | Medium | Qualified |
| 40–59 | Low | Qualified |
| 0–39 | Not qualified | Not qualified |

A business you've already marked Contacted, Converted or Archived keeps that status when it is re-analysed.

## Example

From a real run against iana.org, rule checks only:

- Website condition 5/25: one medium and two low problems.
- Business opportunity 9/25: one medium and one low opportunity.
- Service suitability 20/20.
- Contact availability 8/15: email found, no phone or form.
- Evidence quality 11/15: 5 pages and 6 screenshots, but no AI review.

That totals **53, Low**.

## Opportunities (12 services)

Website development, website redesign, e-commerce development, custom web application, CRM development, AI chatbot integration, customer portal, community platform, lead generation system, business automation, booking system, website maintenance.

`buildOpportunities()` groups findings by the service each one suggests and merges in Claude's opportunities. It keeps an opportunity only if at least one saved finding supports it. Priority comes from the most severe supporting finding, and the evidence snapshot travels with the opportunity into the report.
