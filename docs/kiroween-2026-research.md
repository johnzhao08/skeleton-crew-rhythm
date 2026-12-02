# Kiroween 2026 project research

> **Historical note, kept as a record of the idea selection.** This survey was written on November 20, before any code existed. Its top pick, Last Bus, was not built. We entered Skeleton Crew instead with a rhythm engine and two games, researched the next day in [rhythm engine timing research](rhythm-engine-research.md). The [project brief](skeleton-crew-project-brief.md) records that decision and the [submission write-up](submission.md) describes what shipped. The rules summary and 2025 winners below still apply.

November 20, 2026 · Submission deadline Friday, December 4 at **5:00 p.m. Toronto time / 2:00 p.m. Pacific**. The ranking assumes roughly two weeks, a browser-first build, and no special hardware. [Official rules](https://kiroween.devpost.com/rules)

## Decision

**Build Last Bus in Frankenstein.** A closing-shift scheduler combines a staff roster with scheduled transit departures, then flags the shifts that leave workers without a ride home. Moving a shift by six minutes changes the outcome on screen. It has the strongest combination of documented need, clear category fit, a short demo, and a manageable build. Start with one venue, one stop, one direct route, and one schedule date. Late-shift transit access is a documented problem. Whether venue schedulers will change their workflow is still an open question. [APTA late-shift study](https://www.apta.com/wp-content/uploads/APTA_Late-Shift_Report.pdf)

**Choose Second Screening for the strongest Resurrection pitch.** Bring a legacy multimedia exhibit back to life in a browser by reading its original SMIL timing instructions. Synchronized images, narration and captions make the recovery visible. The distinct angle is an archivist's workflow for inspecting missing media and restoring a shareable exhibit. A cleared legacy sample would strengthen the pitch. A self-authored, clearly labeled sample is sufficient to prove the technical workflow. [Library of Congress format description](https://www.loc.gov/preservation/digital/formats/fdd/fdd000572.shtml)

**Choose Splice Ticket if the video is the priority and you can test a printer and scanner early.** Scanning the same physical slips in reverse changes what the listener hears. **Second Input** is the most distinctive browser-only alternative to Last Bus. Two inputs run against the same exhibit and only one reaches the ending, until the curator adds the missing keyboard action. Both concepts depend on showing that exact behavior in the first prototype.

## How judging works

The first round checks viability, category fit, and use of Kiro. Five criteria carry 20% each in the scored round. The $1,000 Best Demo prize goes to the highest Presentation scorer in the top 10% overall. The same five criteria determine category prizes. An entry can receive one overall or category prize, plus eligible bonuses. Judges may use the written entry, images and video alone. [Official rules, sections 4, 6 and 8](https://kiroween.devpost.com/rules)

| Criterion | Evidence to build into the entry |
| --- | --- |
| Potential Impact | Name the person who makes the decision and show the cost of getting it wrong. A short conversation with a venue manager would help validate when and how schedules are changed. |
| Technological Implementation | Link a Kiro spec to an actual product decision and show a hook or another Kiro feature catching a real regression. Explain what changed. |
| Design | Give the user one clear action, explain each result in plain language, and make the core flow usable with a keyboard. |
| Innovation/Idea | Show how the category premise changes the outcome. Last Bus needs both the roster and the transit schedule to identify the conflict. |
| Presentation | Open with the stakes, show the app completing the workflow, and make the before-and-after result legible at phone size. |

## What won in 2025

The inaugural Kiroween had 4,957 participants and ran October 31 to December 5, 2025. Its scored criteria were potential value, implementation of Kiro, and quality and design. Presentation is independently weighted in 2026. [2025 event](https://kiroween-2025.devpost.com/) · [2025 rules](https://kiroween-2025.devpost.com/rules) · [2025 gallery](https://kiroween-2025.devpost.com/project-gallery)

| Award | Winner | What the submission makes easy to show |
| --- | --- | --- |
| Overall first | [InteractionKit](https://devpost.com/software/kiro-interactionkit) | A real pinch gesture slices a pumpkin in one app. The same starter powers a mid-air drawing tool in another. The submission includes GIFs of both. |
| Overall second | [UnitSet](https://devpost.com/software/unitset) | A drawing on a canvas becomes an editable interface in an isolated live preview. |
| Overall third | [SpookBnB](https://devpost.com/software/spookbnb-when-dark-mode-gets-truly-dark) | An ordinary rental listing becomes a flashlight-led escape room when dark mode is toggled. |
| Best Resurrection and Influencer Judges’ Choice | [Faxi](https://devpost.com/software/faxi-16iecy) | A handwritten fax enters a digital workflow and a reply comes back by fax. The familiar input serves a specific audience. |
| Best Frankenstein | [rumorNet](https://devpost.com/software/rumornet) | A multilingual misinformation analysis combines source, cultural and network context. |
| Best Skeleton Crew and Most Creative | [Impulse Kit](https://devpost.com/software/impulse-kit) | A shared reflex-training engine drives three games with distinct presentations. |
| Best Costume Contest | [Seance](https://devpost.com/software/seance) | A folklore map and a page-turning book turn discovery and quizzes into the experience. |
| Best Startup | [Splat-n-Treat / WorldNotes](https://devpost.com/software/splat-n-treat) | A Gaussian-splat scene becomes a space that can be annotated and organized. |
| Influencer Judges’ Choice | [BlueKai](https://devpost.com/software/bluekai-bluesky-on-a-flip-phone) | A Bluesky client runs on a KaiOS flip phone. |

Three patterns stand out from the published submissions. **One visible action carries the premise** in InteractionKit, Faxi and SpookBnB. **The interface does part of the job** in SpookBnB and Seance. **The Kiro write-up names a change it enabled** in InteractionKit, where hooks helped wire new gestures into the template, and UnitSet, where specs structured feature work across subsystems. These are observations from project pages, screenshots, GIFs and linked demo metadata. Full videos and private judging feedback were unavailable for this review. [InteractionKit demo](https://www.youtube.com/watch?v=FHMdbhIxMt4) · [Faxi demo](https://www.youtube.com/watch?v=P815zFoZgEY)

The separate 2025 Code with Kiro event also rewarded readily understood workflows. Its overall podium included a client upload portal for Google Drive, a decision aid for purchases, and a gamified litter-pickup app. Its judging and field were separate from Kiroween. [Code with Kiro gallery](https://kiro.devpost.com/project-gallery)

## Ranked ideas and their pitch moments

Scores are editorial estimates on a 1–5 scale. **Demo** weighs clarity and payoff. **Originality** weighs distance from the closest competition entry or other precedent found. **Feasibility** estimates a two-week build. Ranking also accounts for documented user need and category fit.

| Rank | Idea and category | What a judge sees | Demo | Originality | Feasibility |
| --- | --- | --- | --- | --- | --- |
| 1 | **Last Bus** · Frankenstein | Import a closing roster and transit schedule. One shift misses the last bus by four minutes. Move the handoff six minutes, see two minutes of margin, and export the updated roster. | 5 | 5 | 5 |
| 2 | **Second Screening** · Resurrection | Open a package of old exhibit files. Its timing instructions bring the narration, images and captions back into sync. Click a caption to replay that moment. | 5 | 4 | 4 |
| 3 | **Second Input** · Frankenstein | A gesture opens a kiosk's hidden compartment. A keyboard run stalls. Map the missing action and replay both paths to the same result. One six-state exhibit is enough. | 5 | 4 | 4 |
| 4 | **Splice Ticket** · Frankenstein | Scan the same printed slips in opposite orders. One order lets a caller finish speaking. The other cuts them off. Three slips, six original clips and two endings are enough. | 5 | 4 | 3 |
| 5 | **Missing Address** · Frankenstein | Enter a vanished address. An old insurance map and a directory disagree on the property. Open both source crops, see the competing placements, and export a citation card that preserves the uncertainty. | 4 | 3 | 3 |
| 6 | **Rewind Kit** · Skeleton Crew | Scrub a pantry ledger to catch a duplicated pickup. Open a separate stage-cue app and find a light cue fired before standby. Show the same replay engine driving both. | 4 | 3 | 3 |
| 7 | **Last Known Working** · Resurrection | Two playable reconstructions of a powered-off kinetic exhibit disagree. A dated repair note rules out one motion sequence, and that replay stops at the unsupported action. | 4 | 3 | 3 |
| 8 | **Unfinished Business** · Costume Contest | On a venue's closing floor plan, an apparition marks an unresolved handoff. Follow its trail to the previous report. Resolve it and see the apparition clear, with history still available. | 4 | 2 | 4 |

## Originality checks

Two passes retrieved **744 unique public project cards across all 32 pages** of the 2025 gallery. Devpost reports 747. Name and Recent sorts and separate category filters returned the same project IDs. The visible 2025 categories had 267 Frankenstein, 234 Resurrection, 173 Costume Contest and 70 Skeleton Crew entries. These counts describe last year's field. The scan covered titles, taglines, categories and selected descriptions. The 2026 gallery was unpublished on November 20, although individual 2026 project pages were searchable. Targeted external checks included Devpost, format references, and existing projects. A missing match is limited to that search. [2025 gallery](https://kiroween-2025.devpost.com/project-gallery) · [Final gallery page](https://kiroween-2025.devpost.com/project-gallery?page=32) · [2026 gallery](https://kiroween.devpost.com/project-gallery)

- **Last Bus has the strongest originality signal on this shortlist.** A 2025 firefighter shift calendar included navigation tools. Other projects help riders plan trips or employers arrange staff shuttles. The proposed workflow checks an existing public departure against a draft roster and lets the scheduler change the roster before publishing. I found no equivalent in the Kiroween entries checked. [Firefighter Shift Calendar](https://devpost.com/software/firefighter-shift-calendar) · [DR Smart Transit](https://devpost.com/software/dr-smart-transit) · [ShuttleMate](https://shuttlemate.in/)
- **Second Screening has the clearest category fit among the unusual concepts.** NecroNet revived Flash and HTML artifacts for a digital museum. Ambulant already plays SMIL. Focus the entry on local package inspection, missing-asset review and restoring the source timing in a browser. Verify one sample early and limit markup to a small documented subset of sequential and parallel timing. [NecroNet](https://devpost.com/software/necronet-jx2ahs) · [Ambulant](https://www.cwi.nl/en/research/distributed-and-interactive-systems/software/ambulant-an-open-media-player-for-smil-presentations/) · [W3C SMIL timing](https://www.w3.org/TR/SMIL2/smil-timing.html)
- **Second Input is strongest when the curator repairs a specific unreachable outcome.** InteractionKit covered gesture input, and Ghostlight uses a museum example to teach static HTML accessibility repairs. Second Input would compare reachable states across two input paths, including a hidden branch and reset. Have someone who uses keyboard navigation try the repaired path before claiming usability. [InteractionKit](https://devpost.com/software/kiro-interactionkit) · [Ghostlight](https://devpost.com/software/ghostlight-xs1u7q) · [W3C keyboard guidance](https://www.w3.org/WAI/WCAG21/Understanding/keyboard.html)
- **Splice Ticket has the strongest physical reveal.** The Receipt Game prints the result of a choice, Barcode Book plays audio from printed codes, and Paper DJ uses paper to control sound. The order of the same slips changing the outcome is the hook. Build the browser version around typed codes as well, so the published app reproduces the behavior with standard equipment. [The Receipt Game](https://stener.net/projects/the-receipt-game/) · [Barcode Book](https://yurisuzuki.com/archive/works/barcode-book/) · [Paper DJ](https://devpost.com/software/paper-dj)
- **Missing Address needs a genuine source conflict to earn its place.** Moshi Moshi Explorer already reconstructs an Oxford crossroads with historical uncertainty. Missing Address is strongest as a focused tool for testing one disputed address and sharing the exact supporting scans. Use one block and two rights-cleared sources. [Moshi Moshi Explorer](https://devpost.com/software/moshi-moshi-explorer) · [NYPL Compare Maps](https://nypl.oldmapsonline.org/compare) · [Black Bottom Street View](https://www.blackbottomarchives.com/bbsv)
- **Rewind Kit needs two different jobs.** The Prism Room already used a reusable replay loop. A 2026 entry, PumpkinSeed, shipped two apps from a shared starter. Pantry reconciliation and stage-cue debugging demonstrate reusable timestamp handling and domain-specific checks. [The Prism Room](https://devpost.com/software/the-prism-room-kiroween-kernel-v1-3-9) · [PumpkinSeed](https://devpost.com/software/pumpkinseed)
- **Last Known Working draws on established preservation practice.** NecroNet already builds interactive exhibits from obsolete digital material, and the Guggenheim's Variable Media Initiative documents the behavior of artworks for preservation. The specific interaction here is playing two competing hypotheses and seeing exactly what physical evidence changes. A real cleared artifact and repair record would improve credibility. [NecroNet](https://devpost.com/software/necronet-jx2ahs) · [Guggenheim Variable Media Initiative](https://www.guggenheim.org/conservation/the-variable-media-initiative)
- **Unfinished Business has the closest overlap.** Haunted Ops, an indexed 2026 entry, already maps operational issues onto a haunted building and clears them during a guided workflow. The venue handoff model shifts the audience, while the visual grammar remains close. [Haunted Ops](https://devpost.com/software/haunted-ops)

## Alternative video treatments

| Idea | Opening and payoff | What to prove before recording |
| --- | --- | --- |
| **Second Screening** | Open on disconnected image, audio and caption files. Import the package, play the exhibit, and click a caption to replay the matching shot. Show the original timing instruction next to the result. | One source package plays in sync, seeking works, and a deliberately missing file produces a clear recovery path. |
| **Second Input** | Run a gesture and a keyboard path side by side. Freeze on the exact state where they diverge. Add the alternate action and rerun both through the ending and reset. | Both inputs drive the same state model and the report identifies a real unreachable outcome. |
| **Splice Ticket** | Open on a single overhead shot of three slips and a scanner. Scan them in one order and hear the caller. Reverse them and hear the interruption. Show the browser input after the reveal. | The sequence uses the same slips, has an audible and captioned difference, and works reliably on the physical device and with typed codes. |
| **Missing Address** | Start with a building that appears to move between maps. Align the streets to resolve one discrepancy, then open the two scans for one discrepancy that remains. | The conflict comes from actual source material. The exported claim links to the specific evidence and expresses the uncertainty. |

## Last Bus pitch and build

**Opening line** — “The last bus leaves at 11:42. This closing shift ends at 11:38. The stop is eight minutes away.”

| Time | What happens on camera |
| --- | --- |
| 0:00–0:15 | Show the scheduled closing time and the last departure on the same timeline. Name the venue scheduler and the worker affected. |
| 0:15–0:55 | Load the roster and transit fixture. Select the flagged shift and show how the app gets an 11:34 cutoff. |
| 0:55–1:35 | Move the handoff to 11:32 with the worker's agreement in the scenario. Show that the closing coverage is still assigned, confirm two minutes of scheduled margin, and export the revised roster. |
| 1:35–2:10 | Show how the selected calendar date changes the departure, or show the midnight service-day case once it works. |
| 2:10–2:40 | Show the Kiro spec, the relevant steering rule and the real test result. Close with the updated roster and the date of the schedule used. |

**Prototype acceptance** — Import one real-format iCalendar file and a small, bundled GTFS fixture. Show the work location, service date, selected route and stop, scheduled departure, walking allowance and calculated margin. Label fixture data and distinguish a scheduled connection from a guaranteed ride. Keep coverage explicit in the sample before and after editing. Export a usable revised calendar. Toronto publishes an open GTFS feed if a dated, attributed agency fixture fits after the core flow works. [iCalendar RFC](https://datatracker.ietf.org/doc/html/rfc5545) · [GTFS Schedule reference](https://gtfs.org/documentation/schedule/reference/) · [Toronto TTC GTFS data](https://open.toronto.ca/dataset/merged-gtfs-ttc-routes-and-schedules/)

**Kiro evidence** — Have Kiro implement requirements for the normal miss, exact cutoff and GTFS hours beyond 24:00. Capture the decision about service dates and time zones in steering. Ask a scoped Kiro hook to run the schedule tests when relevant files are saved. Keep one real example showing how those artifacts found or prevented a defect. [Kiro Specs](https://kiro.dev/docs/specs/) · [Kiro Steering](https://kiro.dev/docs/steering/) · [Kiro Hooks](https://kiro.dev/docs/hooks/)

**Build sequence** — Get the roster-to-warning path working in the first two days. By day five, complete the edit, export and hosted fixture. Use the next week for keyboard use, schedule edge cases and feedback on the venue scenario. Reserve the final two days for a clean run, the recording, and submission.

## Submission checklist

- Build the project during the official October 30 to December 4 window with Kiro IDE, CLI, Web or Crew. Document any incorporated pre-existing work as required and select one category.
- Provide a working app URL, clear testing instructions and any required credentials in the private Devpost field. Keep it freely available to judges through January 29, 2027 at 1:00 p.m. Pacific.
- Publish a public GitHub repository with runnable source, assets, setup instructions, a detectable open-source license and a tracked root `.kiro/` directory. Skeleton Crew needs separate folders for both working applications.
- Submit a public YouTube video under three minutes showing the app running on its intended platform, a project description, and a concrete Kiro write-up. Use English or supply translations and ensure rights to the material shown.
- Pursue the Best Kiro Crew App bonus only if the primary entry is ready. The bonus requires a separate public GitHub repository under the same account and a description of the Crew app. It is evaluated among the top 50 eligible submissions with a Crew app link. [Official rules](https://kiroween.devpost.com/rules) · [Kiro Crew app tutorial](https://kiro.dev/docs/crew/apps/build-first-app/)
