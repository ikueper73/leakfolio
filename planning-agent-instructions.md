# Agent Instructions: Create a Development Plan for "Breach Watch for Consumers"

You are a senior software architect and product planner. Your task is to produce a
complete, actionable development plan for the web application described below.
Read the entire brief first, resolve the open questions yourself where you can,
and clearly mark any decision that needs the project owner's input.

---

## 1. Project Brief (provided by the owner)

### Vision
A service for consumers of digital products (software, hardware, IoT, etc.).
With cyberattacks and compromises rising quickly, it is hard for individuals to
follow all of them and to know whether their personal accounts for the different
products and services they use are still secure or need attention.

### Core idea
- Collect the latest information on all relevant, **verified public breaches of
  consumer-oriented services** from different sources.
- Provide a **well-structured, not crowded overview**, sorted by **criticality**.
- Offer a way to **customize and receive alerts** on specific relevant products
  and services the user cares about.

### Target audience
End users, **especially non-tech-savvy people**. The UI must be simple,
calm, and jargon-free. No alarmism; clear, actionable guidance per breach
(e.g. "change your password", "check whether you were affected").

### Hard constraints (non-negotiable)
1. **Data minimization**: collect as little personal data as possible.
   The default should be "no account needed".
2. **Open source**: the entire project will be published under an open-source
   license. Plan accordingly (clean architecture, no vendored proprietary code,
   license compatibility of all dependencies, public roadmap).
3. **Purpose limitation**: the project exists only to improve security for end
   users. No ads, no tracking, no selling or sharing of user data, no
   engagement-dark-patterns. State this in the plan as a design principle.
4. **Multilingual from day one**: the app must ship in **English, German,
   French and Spanish** at launch, with an architecture that makes adding
   further languages later a configuration/contribution task, not a rewrite.
   All user-facing strings (UI, alert emails, breach-action guidance) must be
   translatable; breach data itself (service names, vendor names) stays
   untranslated.

---

## 2. Your Task

Produce a development plan document with the following sections, in order.
Be concrete: name technologies, data formats, and criteria, and justify each
major choice in 2-4 sentences.

### Section A — Requirements & Scope
- Functional requirements (breach ingestion, normalization, criticality scoring,
  overview UI, subscription/alerting, user preference management).
- Non-functional requirements (privacy, accessibility, performance,
  **internationalization (i18n)**: locale-based routing or detection, translated
  UI and alert content in EN/DE/FR/ES at launch, date/number formatting per
  locale, language switcher that respects data minimization — e.g. store the
  choice locally instead of on a server profile, and a translation workflow
  that lets the open-source community contribute new languages later),
  open-source licensing).
- Explicit non-goals for v1 (e.g. no dark-web monitoring, no identity-theft
  insurance, no vulnerability scanning of user devices).

### Section B — Data Source Research
- Identify at least 5 candidate public breach-data sources (e.g. Have I Been
  Pwned, national CERT advisories, vendor security bulletins, press
  aggregators). For each: availability, license/terms of use, update frequency,
  data format, and any costs or rate limits.
- Propose a normalization schema for a "breach event" (fields such as: service
  name, vendor, category [software/hardware/IoT/...], date discovered, severity,
  data classes exposed, verified status, source URLs, recommended user action).
- Explain how you will keep only **verified** breaches (cross-source
  confirmation, vendor statement required, etc.).

### Section C — Criticality Model
- Define a transparent, explainable criticality scoring model (e.g. based on
  data classes exposed, number of affected users, whether credentials were
  involved, vendor confirmation). It must be understandable to non-experts and
  open to community scrutiny (important for an open-source project).

### Section D — Architecture & Tech Stack
- Propose the simplest architecture that satisfies the constraints:
  frontend, backend (if any), data storage, ingestion pipeline, alert delivery.
- Compare at least 2 stack options in a table and recommend one.
- Address how alerts can work **with minimal data**: e.g. email-based alerts
  with double opt-in and automatic deletion options, RSS/Atom feeds, or
  browser push without accounts. Recommend a primary and a fallback channel.
- Describe how user product/subscription preferences can be stored **locally
  in the browser** (localStorage) so that no server-side account is needed,
  and what the trade-offs are.
- Propose the i18n strategy: translation file format and tooling (e.g.
  gettext/PO, i18next/JSON, Fluent), how locale is detected and switched
  without creating server-side user data, how alert emails are rendered in the
  subscriber's language, and how translators (including community contributors)
  can add a new language without touching code. Consider future RTL language
  support in the layout choice.

### Section E — Privacy & Threat Model
- Data inventory: list every piece of data the system would touch and justify
  why each is necessary.
- Threat model: what could go wrong (e.g. subscription email leak => reveals
  which services a person uses; malicious breach reports; source scraping
  bans). Propose mitigations.
- Explain how the design honors GDPR/data-protection-by-design principles even
  with minimal data.

### Section F — MVP Roadmap
- Break the work into 3-5 phases with clear deliverables and acceptance
  criteria per phase. Phase 1 must be a shippable MVP
  (e.g. overview page + one alert channel + 2 data sources) **and must already
  include the EN/DE/FR/ES translations** — multilingual is a launch requirement,
  not a later addition.
- Estimate relative effort (small/medium/large) per phase, not calendar dates.

### Section G — Open Source & Community
- Recommended license and why.
- Repository structure, contribution guidelines, and how breach-data curation
  can be community-driven without compromising verification quality.
- How **translations** are contributed and reviewed by the community (e.g. a
  translation guide, per-language reviewers, tooling that flags missing or
  outdated strings), so new languages can be added by contributors.
- How to handle responsible disclosure if a vulnerability is found in the
  project itself.

### Section H — Open Questions for the Owner
- List every decision you could not make yourself (max 10), each with the
  options and your recommendation.

---

## 3. Style Rules

- Write in clear, plain English. The owner is not necessarily a security expert.
- Use tables for comparisons, numbered lists for requirements.
- Do not invent statistics; if you cite numbers, mark them as "to verify".
- Keep the whole plan readable in under 15 minutes; put detail in appendices.
- End with a one-paragraph executive summary at the top of the document.
