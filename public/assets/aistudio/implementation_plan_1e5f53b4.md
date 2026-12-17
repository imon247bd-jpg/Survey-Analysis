# FAUL.APP 24-Router Parity, Full Configuration Export & Workspace Bulk Operations

This plan brings every router, sub-module generator, regex extraction pattern, and quick-action control from the 24 reference router screens into **FAUL.APP** and the surrounding workspace. It also adds multi-format (JSON bundle + CSV tables) configuration export and complete bulk edit, update, and delete workflows across all modules, data sources, surveys, webhooks, and analytics responses.

---

## User Review & Critical Decisions

> [!IMPORTANT] All architectural preferences were confirmed during discovery and are locked into this specification. Please review the scope and confirm to begin implementation.

- **Confirmed Decision 1 — Persistence Strategy**: Custom and bulk-edited router modules and jumper generators (`+ ADD JUMPER` and inline module editor) will be stored inside the existing **Data Sources** collection in Firestore, ensuring single-collection sync per account with zero breaking schema migrations.
- **Confirmed Decision 2 — Export Formats**: Exporting providers, routers, modules, generator configurations, and custom jumper presets will output both a **Structured JSON Bundle** (full hierarchical schema + round-trip import support) and **CSV Spreadsheet Tables** (normalized flat tables for spreadsheets).
- **Confirmed Decision 3 — Bulk Operations Scope**: Bulk selection, batch update/edit, status toggle, and bulk delete toolbars will be added across **all four workspace areas**: FAUL.APP modules & jumper history, Data Sources & Jumper Hub catalog, Surveys list & Webhooks configuration, and Analytics responses & priority/department tags.
- **Confirmed Decision 4 — Maintenance Module Behavior**: Generators flagged as `Maintenance` (such as K-series DKR disqualify modules, CAL JDPOWER ONLINE, and Samplicity Paso 1 variants) will display a distinct red/amber `Maintenance` status badge while remaining fully selectable, editable, testable, and exportable.

---

## 1. Overview & Core Concept

- **What It Does**:
  1. **Complete 24-Router & Sub-Module Parity**: Expands FAUL.APP with every sub-module generator seen across all 24 router tabs—including all 37+ SSI-DKR K-series generators, Samplicio generators, Spectrum CAL/Torfacts/CobaltSky/Alchemer modules, Toluna SNAME/GID variants, Cint V1 & CINT V2 (`/cint3/`), Samplicity/WiseSample 4-10-3-8 extractors, Prodege `INTELLSURVEY PUB`, SampleCube, EdgeAPI, and CPX.
  2. **Native Router Console Controls**: Adds the `View Modules` collapsible horizontal chip switcher (highlighting active and `Maintenance` modules), the `+ ADD JUMPER` custom module creator, the `Assistant` quick-launch trigger carrying active router/module context, and module-specific regex extractors (`4-10-3-8` WiseSample RID, `ISA-`, `SV_`, `**` DKR2 delimiter, and 64-hex `&_s=` / `&_k=`).
  3. **Unified Export Center**: Provides one-click downloads of all built-in + custom providers, routers, sub-module generators, extraction rules, Data Sources, and Surveys as either a structured JSON configuration bundle (with matching JSON import/restore) or clean CSV tables.
  4. **Workspace-Wide Bulk CRUD**: Equips every list and table in the application with multi-select checkboxes, "Select All Filtered", batch edit modals/popovers, batch status updates, and confirmation-guarded batch deletion.
- **Target Audience / Persona**: Survey routing engineers, panel operations managers, and QA analysts managing high-volume study traffic, callback verification, and respondent tagging.
- **Key Value**: Eliminates manual parameter hunting across disparate router sheets, guarantees zero configuration lock-in through portable JSON/CSV backups, and turns slow one-by-one record edits into instant multi-row operations.

---

## 2. User Experience & Visual Design

- **Key User Flows**:
  1. **FAUL.APP Router & Sub-Module Flow**: Operator picks any of the 24+ routers (or searches inside the module grid) -> clicks `View Modules` to toggle quick-pick generator chips (seeing red `Maintenance` indicators alongside normal items) or picks from `SELECT A MODULE` -> pastes a live URL into `Search Jumper` -> views automatically extracted tokens (`4-10-3-8`, `UUID`, `ISA-`, `**`, `_s`/`_k`) -> copies completion links or dispatches a simulated test callback -> logs entry to Jumper History.
  2. **Custom Module Creation & Bulk Edit Flow**: Operator clicks `+ ADD JUMPER` inside FAUL.APP or Data Sources -> defines router assignment, generator name, status (`Active` / `Maintenance`), primary token key, regex/extraction hint, crypto signing mode, and exit templates -> saves directly into the Firestore Data Sources collection -> later toggles Bulk Select to batch-edit statuses, reassign providers, or delete multiple custom generators at once.
  3. **Configuration Export Flow**: Operator clicks **Export Configs** -> chooses scope (`All Providers & Routers`, `Generators & Extractors Only`, `Custom Data Sources`, or `Full Workspace Backup`) -> exports a timestamped **Structured JSON Bundle** or **CSV Table**.
  4. **Survey, Webhook & Analytics Bulk Management Flows**:
     - In *Surveys & Webhooks*, operators select multiple surveys or webhook endpoints to batch publish/archive/pause, change default Data Source, adjust webhook rate limits, or bulk delete.
     - In *Analytics & Responses*, operators select multiple respondent rows to batch-assign `priority`, `department`, and `tags` (add/remove/replace) or bulk delete test/sample submissions.
- **Visual Identity & Theme**:
  - *Aesthetic Direction*: High-contrast technical operator workspace—preserving FAUL.APP's dark obsidian surface posture alongside the crisp neutral slate/white workspace shell (`--background`, `--foreground`, `--primary`, `--accent`, subtle `1px` borders, zero nested-card clutter, zero static pill clutter on metadata).
  - *Color Palette & Mood*: Neutral slate and obsidian surfaces (60% canvas / 30% structural panels / 10% focused action accents). Semantic states strictly pair color with explicit text/icon labels: Green (`#16A34A`) for active/operational/complete, Amber (`#D97706`) for warning/terminates, and Crimson (`#DC2626`) for `Maintenance` flags and destructive bulk deletes.
  - *Typography & Hierarchy*: Clean sans hierarchy (`Plus Jakarta Sans` / `DM Sans`) paired with `JetBrains Mono` (`tabular-nums`) for all extracted tokens, URLs, latency numbers, counts, and table columns. Single-line controls (`whitespace-nowrap shrink-0`) prevent two-line button wrapping.
- **Interactive Feedback & Motion**:
  - Floating sticky **Bulk Action Bar** slides smoothly ($\le 200\text{ms}$ compositor `transform`/`opacity`) at the bottom or top of tables whenever $\ge 1$ item is selected, showing exact selected count (`N selected`), batch actions, and `Clear Selection`.
  - Skeleton rows match table geometry on load; explicit empty states offer immediate primary creation buttons (`+ ADD JUMPER`, `Import Bundle`); toast notifications confirm every batch update, deletion, and export download.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1 — Storing Custom Router/Generator Modules inside Firestore Data Sources**:
  - *Chosen Approach*: Persist user-created and edited generator modules as specially tagged records within the existing Firestore `dataSources` collection using `trackedParams`, `defaultParams`, `redirect*` URLs, `status`, and structured JSON metadata inside field boundaries respected by existing validation rules.
  - *Why*: Matches user preference, inherits existing owner-scoped Firestore security rules immediately without risky schema migrations, and automatically unifies FAUL.APP custom modules with Jumper Hub and Survey routing dropdowns.
  - *Alternatives Considered*: Creating a separate Firestore root collection or saving solely in browser `localStorage` (passed over because local storage lacks cross-device sync and a separate collection adds rule maintenance).
- **Decision 2 — Deterministic Hybrid Export Engine (JSON Bundle + CSV Tables)**:
  - *Chosen Approach*: Build a centralized serializer generating (a) a self-contained JSON bundle with schema version, providers, routers, sub-modules, extraction patterns, custom Data Sources, and Surveys (plus matching validator for JSON re-import), and (b) flat RFC-4180 CSV tables for direct spreadsheet inspection.
  - *Why*: Satisfies both machine-readable configuration backup/portability and spreadsheet auditing for ops teams.
  - *Alternatives Considered*: JSON-only export (too difficult to review in Excel) or server-side ZIP synthesis (unnecessary network round-trips for static + synced catalog data).
- **Decision 3 — Chunked Firestore `writeBatch` for Workspace Bulk CRUD**:
  - *Chosen Approach*: Route multi-row updates and deletes across Surveys, Data Sources, Webhooks, and Responses through shared 200-op batched Firestore helpers with optimistic UI state sync and rollback error reporting.
  - *Why*: Prevents single-document write storms, respects Firestore 500-op batch ceilings safely, and minimizes quota usage.
  - *Alternatives Considered*: Sequential `Promise.all` single-doc calls (higher latency and partial-failure risk).

---

## 4. Technical Architecture & Data Strategy

- **Architecture & Component Diagram**:

```
┌───────────────────────────────────────────────────────────────────────────────┐
│                         APPLICATION SHELL & NAVIGATION                         │
│   Global Header (Breadcrumbs, Global Search, Export Center, Account Controls) │
└───────────────────────────────┬───────────────────────────────────────────────┘
                                │
        ┌───────────────────────┼───────────────────────┬───────────────────────┐
        ▼                       ▼                       ▼                       ▼
┌───────────────┐       ┌───────────────┐       ┌───────────────┐       ┌───────────────┐
│   FAUL.APP    │       │  Data Sources │       │   Surveys &   │       │   Analytics   │
│ Router Console│       │ & Jumper Hub  │       │   Webhooks    │       │  & Tagging    │
├───────────────┤       ├───────────────┤       ├───────────────┤       ├───────────────┤
│• 24+ Routers  │       │• Provider Lib │       │• Survey Table │       │• Filter Bar   │
│• View Modules │       │• Custom Rules │       │• Webhook List │       │• Priority/Dept│
│  Chip Bar     │       │• CallbackSim  │       │• Bulk Action  │       │  & Tag Editor │
│• Maintenance  │       │• Bulk Action  │       │  Floating Bar │       │• Bulk Action  │
│  Badges       │       │  Floating Bar │       └───────┬───────┘       │  Floating Bar │
│• + ADD JUMPER │       └───────┬───────┘               │               └───────┬───────┘
│• Assistant    │               │                       │                       │
│• Smart Regex  │               └───────────┬───────────┘                       │
│  Extractor    │                           │                                   │
│• History Bulk │                           ▼                                   │
└───────┬───────┘       ┌───────────────────────────────────────┐               │
        │               │     SHARED SERVICES & EXPORT ENGINE   │               │
        ├──────────────▶│ • Regex Token Extractor & Signing     │◀──────────────┤
        │               │ • Custom Module Adapter (DataSource)  │               │
        │               │ • JSON Bundle + CSV Export/Import     │               │
        │               │ • Chunked Firestore Batch CRUD Layer  │               │
        │               └───────────────────┬───────────────────┘               │
        │                                   │                                   │
        ▼                                   ▼                                   ▼
┌───────────────────┐   ┌───────────────────────────────────────┐   ┌───────────────────┐
│ Server Dispatch & │   │       FIRESTORE PERSISTENCE           │   │ AI Context Drawer │
│ URL Probe Proxy   │   │ • dataSources (Sources + FAUL Mods)   │   │ (Router Tips &    │
│ (Callback Test)   │   │ • surveys & surveys/{id}/responses    │   │  Debug Assistant) │
└───────────────────┘   │ • webhooks                            │   └───────────────────┘
                        └───────────────────────────────────────┘
```

- **Data Model & State**:
  - *Router & Sub-Module Catalog*: Combines the immutable 24+ built-in router catalog and ~90+ sub-module specifications with user-created or overridden modules hydrated from the Firestore `dataSources` collection.
  - *Maintenance & Override Mapping*: Each sub-module supports an `operational` or `maintenance` status flag (`__faul_status`), custom exit templates, extraction regex key, and crypto mode serialized cleanly inside `DataSourceDoc` fields (`defaultParams`, `trackedParams`, `redirect*`, `notes`), preserving strict Firestore rules compatibility.
  - *Bulk Selection State*: Each list/table maintains a scoped `Set<string>` of selected IDs that automatically resets when filters hide items or after a batch mutation completes, paired with an edit draft state inside the Bulk Edit modal.
- **Interactive Component & State Mapping**:
  - *FAUL.APP Controls*: `View Modules` toggle reveals/collapses clickable generator chips (crimson border/badge on `Maintenance`); clicking `+ ADD JUMPER` opens a drawer to create/edit/duplicate a custom module synced to Firestore `dataSources`; clicking `Assistant` opens the AI panel pre-seeded with the active router, module, and extracted URL tokens; bulk-selecting custom modules or Jumper History rows enables batch status flip (`Active` <-> `Maintenance`), provider reassignment, batch export, or batch delete.
  - *Export Modal / Menu*: Lets users filter by category (Providers, Built-in Routers & Sub-Modules, Custom Generators, Data Sources, Surveys) and download cleanly formatted `.json` bundles or `.csv` spreadsheets, plus upload a `.json` bundle to merge/restore custom configs into Firestore.
  - *Workspace Tables (Data Sources, Jumper Hub, Surveys, Webhooks, Analytics)*: Include header master checkboxes (`Select all`), row checkboxes, and sticky Bulk Action Bars wired to Firestore chunked batch mutations (`batchUpdateDataSources`, `batchDeleteDataSources`, `batchUpdateSurveys`, `batchDeleteSurveys`, `batchUpdateWebhooks`, `batchDeleteWebhooks`, `batchUpdateResponseLabels`, `batchDeleteSurveyResponses`).
- **Key Sequences & Integrations**:
  - *Token Extraction Pipeline*: Input text passes sequentially through custom module extractors -> router-specific regex rules (WiseSample `4-10-3-8`, `ISA-`, `SV_`, DKR2 `**` suffix split, DKR `_s`/`_k`, UUID 8-4-4-4-12, `GID`/`nrgid`/`PanelProj`) -> URL query parameter parser -> manual modal override fields -> exit URL macro & crypto hash builder.
  - *Live Verification Sequence*: Clicking the test dispatch button calls the server-side proxy endpoint to verify HTTP reachability, response latency, and payload headers without exposing secrets client-side, then records the verified result into Jumper History.
