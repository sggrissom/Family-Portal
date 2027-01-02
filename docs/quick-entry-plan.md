# Quick entry for milestones and measurements

A parent should be able to open Home, dictate one sentence, glance at the result and tap **Save**. Use deterministic rules that run locally as the text changes. Keep the existing forms available for detailed entries.

## What the parent sees

> Sam rolled over for the first time yesterday while I was making dinner.

Highlight **Sam**, **first time** and **yesterday** in the text. Under the box, show editable controls for **Sam**, **Milestone · First** and **Jan 1, 2027** (assuming today is Jan 2). The original sentence is the description. Tap the date to correct it or tap **Save milestone** immediately. There is no separate review screen.

The controls show what will be saved. Highlights explain where a suggestion came from. If a parent changes the date, remove the highlight on “yesterday” and keep the chosen date through further typing. Allow each field to return to automatic recognition independently. Clearing the entire draft resets overrides.

- Keep the box compact when empty. Expand it as the sentence grows. Never move the caret, replace typed words or interrupt dictation.
- Use labeled controls and a specific save button even when highlighting is unavailable. Make every correction possible with a keyboard or touch. Announce meaningful changes after typing pauses.
- Offer **More details** to open the matching form with the draft intact, including manual choices. Support adding context, tags and photos there. Returning without saving restores the draft.
- Save only on explicit action. Disable repeat submissions while saving. Preserve the draft on failure. On success show the person and record type with a link to the saved entry. Add immediate Undo once the flow can safely reverse the entire save, including a paired measurement.

## Recognition rules

Work on one record for one person at a time. Partial matches should save effort even when most of the sentence is unfamiliar.

### Person

Match whole names case-insensitively, including possessives. Prefer the longest matching name and accept a first name only when unique among people the user can contribute to. Order the picker using the existing family grouping. Never break a tie using recency or family group.

On Home, ask **Who is this about?** if the subject is missing or ambiguous. Offer matching people first. On a profile, use that person when no name appears. If the text suggests a different person, ask the parent to choose. A deliberate choice resolves the ambiguity. Never create a record for every name mentioned.

### When

Start with today in the user's local calendar. Recognize today, yesterday, explicit calendar dates, “last Saturday” (the preceding Saturday) and supported ages such as “at 14 months”. Always display the resolved date or age. Keep age-based entries anchored to the selected person. Recompute when that person changes.

Preserve the precision supported by the existing time controls. For conflicting dates, invalid dates or recognizable but unsupported time phrases, open the time picker for clarification before saving. Never invent a day for “summer 2024”. Freeze the displayed interpretation at submission so crossing midnight cannot change it.

### Milestones and quotes

Default to a milestone. Start with a small ordered set of phrases using the current category values. Prefer specific expressions such as “placed first” (Achievement) over individual words. “First time” suggests First, “started crawling” suggests Development, and “got braces” suggests Health. Cover Behavior and Artwork with similarly specific phrases. Use Other for weak or conflicting matches. Category uncertainty alone should never prevent saving.

Recognize direct speech before scanning the rest of the sentence. For a clear speaker and a single quotation, suggest Quote and preview the exact quote and any surrounding context separately. Ignore names, dates and measurements inside the quotation for other fields. Preserve any meaningful surrounding words in context. If the split is unclear, keep the entire sentence as the description and let the parent adjust it. Never silently rewrite prose.

### Growth measurements

Suggest a checkup for a compact measurement entry or an explicit height or weight statement. Require units. Support inches, feet plus inches, centimeters, pounds plus ounces and kilograms. Display editable values and units before saving. Use the existing checkup validation and conversion logic.

A number with a unit can describe something else. “Sam caught a 6 lb fish” belongs in milestones. If a checkup would discard extra narrative, show the unrepresented text and require a choice between saving only the measurements and keeping the sentence as a milestone. Let the parent switch types without losing the text. Repeated values for the same dimension need clarification.

## Implementation sequence

1. **Home and milestones.** Add a pure TypeScript function that takes text, eligible people, optional profile person and a reference date. Return suggested fields, source ranges in the original string and unresolved choices. Keep manual overrides in the draft. Derive both the visible preview and the save request from the same merged values. Reuse [age parsing](../frontend/lib/ageInText.ts), [time controls](../frontend/lib/whenField.ts) and the [milestone form](../frontend/pages/milestones/add-milestone.tsx). Review the existing category suggestion rules for overlap. Keep recognition independent of per-keystroke RPCs and ensure form suggestions cannot overwrite handed-off choices.
2. **Quotes, checkups and mobile polish.** Map quotes to the existing milestone category and measurements to one `AddCheckup` request with height, weight or both. Reuse [checkup helpers](../frontend/lib/checkup.ts) and [add flow navigation](../frontend/lib/addFlow.ts). Use `AddMilestone` for milestones. Keep server authorization and validation authoritative. No new storage format is expected. Try a noninteractive highlight layer behind a native textarea, matching wrapping, scrolling and font metrics. Fall back to the controls alone if alignment breaks.
3. **Follow-up work.** Add profile entry, optional nickname and @mention completion, more date expressions, photo shortcuts and Undo. Share input and expected-output fixtures with the iOS project before porting the interaction. Leave competition results and multi-record imports in their dedicated flows.

## Acceptance tests

Use fictional people and a fixed local date of January 2, 2027. Assert the visible fields and the outgoing request agree.

| Input or action | Expected result |
| --- | --- |
| Sam rolled over for the first time yesterday | Sam, First, January 1, original sentence intact |
| Jo said “Sam was here yesterday” | Jo, Quote, today. Sam and yesterday remain inside the quote |
| Sam 24 in 13 lb 4 oz at 2 months | One checkup with both values and an age of two months |
| Jo placed first last Saturday | Achievement, December 26, 2026 |
| Jo helped Sam learn to skate | Both names highlighted. Save waits for a subject |
| Two eligible people named Sam | Show both choices and require selection |
| Sam caught a 6 lb fish | Milestone. No weight added to growth history |
| Change First to Development, then append more text | Development remains selected and is sent on save |
| Delete “yesterday” with no manual date set | Stale highlight disappears and the date returns to today |
| Open More details, return, then encounter a save error | Text and choices survive both transitions |

Exercise paste, dictation, emoji before a match, multiline wrapping, mobile text scaling and keyboard-only correction. Check that a double tap creates one record, a failed save leaves the draft editable and a successful save clears all previous selections.
