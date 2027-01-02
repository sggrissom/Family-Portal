# Quick add for moments and measurements

A parent should be able to open Home, dictate one sentence, glance at the result and tap **Save**. Deterministic rules run locally as the text changes. The existing forms stay for detailed entries.

People read "Moment" and "Measurement". Code, routes and stored data keep "milestone" and "checkup".

## What the parent sees

> Sam rolled over for the first time yesterday while I was making dinner.

Under the box, show editable controls for **Sam**, **Moment · First Time** and **Jan 1, 2027** (assuming today is Jan 2). The original sentence is the description. Tap the date to correct it or tap **Save moment** immediately. There is no separate review screen.

The controls show what will be saved. Highlighting **Sam**, **first time** and **yesterday** in the text explains where each suggestion came from. Highlights are core to Quick add and matter most on a phone, so the iOS version ships with them. Web can ship first with a small note beside each control, such as "from 'yesterday'", and add highlights afterwards.

If a parent changes the date, remove the highlight or note for "yesterday" and keep the chosen date through further typing. Allow each field to return to automatic recognition independently. Clearing the entire draft resets overrides.

- Place the box on Home directly under the greeting, above the family strip. Show it only to people who can contribute. Never focus it automatically.
- Keep the box to one line when empty. Expand it as the sentence grows. Never move the caret, replace typed words or interrupt dictation.
- Use labeled controls and a specific save button: **Save moment** or **Save measurement**. Make every correction possible with a keyboard or touch. Announce meaningful changes after typing pauses.
- Save only on explicit action. Disable repeat submissions while saving. Preserve the draft on failure.
- After saving, stay on Home, clear the box, show "Saved a moment for Sam · View" and refresh the recent days. Carry no person or date into the next draft.

### Drafts and More details

Keep the draft for the browser tab, including through reloads and visits to other pages. Clear it after saving, when the text is emptied and on logout. Logout does not clear tab storage today, so it must remove the draft explicitly.

**More details** opens the matching full form with the draft and its manual choices. Form suggestions must not overwrite them. Going back without saving, including with Cancel, returns to the draft with any changes made in the form. Values set there count as chosen by hand. If photos or tags were added, show a note such as "2 photos attached" and save them too. Saving in the full form clears the draft.

## Recognition rules

Work on one record for one person at a time. Partial matches should save effort even when most of the sentence is unfamiliar.

### Person

Match whole names case-insensitively, including possessives. Prefer the longest matching name and accept a first name only when unique among people the user can contribute to. Order the picker using the existing family grouping. Never break a tie using recency or family group, and never fill in the last person used.

Names that are also everyday words (a short list such as Will, May, Grace, Mark and Art) match only when capitalized. At the start of a sentence the capital proves nothing, so ask.

Ask **Who is this about?** if the subject is missing or ambiguous. Several names in one sentence always need a choice, with the named people offered first. A deliberate choice resolves the ambiguity. Never create a record for every name mentioned.

### When

Start with today in the user's local calendar. Always display the resolved date or age.

| Words | Result |
| --- | --- |
| today, this morning, tonight | Today |
| yesterday, last night | Yesterday |
| on Monday, last Saturday, June 5 | The most recent past one |
| June 5, 2024 | That day |
| in June, in 2024 | That month or year, for moments only |
| at 14 months, aged 2 | The person's age |
| summer 2024, last month, a few weeks ago | Open the date picker |

- Measurements need an exact day or an age, so a month or year asks for the day.
- An age counts only after "at" or "aged". "Sam met a 2-year-old" sets no date, although the existing age parser accepts it.
- A moment dated by age is assumed to have happened then. Keep the "describes that age" choice editable.
- Keep age-based entries anchored to the selected person. Recompute when that person changes.
- For conflicting, invalid or unsupported dates, ask for clarification before saving. Never invent a day.
- Freeze the displayed interpretation at submission so crossing midnight cannot change it.

### Moment categories

Default to a moment. Start with a small ordered set of local phrases using the current category values. Prefer specific expressions such as "placed first" (Achievement) over individual words. "First time" suggests First Time, "started crawling" suggests Development, and "got braces" suggests Health. Cover Behavior and Artwork with similarly specific phrases.

If no phrase matches, ask `SuggestMilestoneCategory` once after typing pauses. Ignore its answer if the text has changed or a category was picked by hand. Use Other until it answers, or if it is unavailable. Category uncertainty never prevents or delays saving, and what is saved is what the control showed.

### Quotes

Recognize direct speech before scanning the rest of the sentence. For a clear speaker and a single quotation in quotation marks, suggest Quote and preview the exact quote and any surrounding context separately. Ignore names, dates and measurements inside the quotation for other fields. Preserve meaningful surrounding words in context. If the split is unclear, keep the entire sentence as the description and let the parent adjust it. Never silently rewrite prose.

Dictation usually leaves out the marks, and "Jo said she was tired" is not a quote. For "Jo said…" without marks, keep the whole sentence and offer **Make it a quote**, which previews the split before saving.

A straight or curly mark directly after a number means feet or inches (`24"`, `4'2"`), unless it closes a quotation that is already open (`Jo said "I am 4"`).

### Measurements

Suggest a measurement for a compact entry or an explicit height or weight statement. Require units. Support inches, feet plus inches, centimeters, pounds, pounds plus ounces and kilograms. Display editable values and units before saving. Use the existing checkup validation, conversion and plausibility warning. Load the person's past measurements for that warning only once a measurement is recognized.

A number with a unit can describe something else. "Sam caught a 6 lb fish" is a moment. If a measurement would discard extra narrative, show the unrepresented text and require a choice between saving only the measurements and keeping the sentence as a moment. Let the parent switch types without losing the text. Repeated values for the same dimension need clarification.

## Implementation sequence

Steps 1 and 2 are separate stacked PRs but reach production together. Otherwise "Sam 24 in 13 lb 4 oz" would be saved as a moment and never reach the growth chart.

1. **Web: Home and moments.** Add a pure TypeScript function that takes text, eligible people, optional profile person and a reference date. Return suggested fields, source ranges in the original string and unresolved choices. Keep manual overrides in the draft. Derive both the visible preview and the save request from the same merged values. Reuse [age parsing](../../frontend/lib/ageInText.ts), [time controls](../../frontend/lib/whenField.ts) and the [moment form](../../frontend/pages/milestones/add-milestone.tsx).
2. **Web: quotes and measurements.** Map quotes to the existing category and measurements to one `AddCheckup` request with height, weight or both. Reuse [checkup helpers](../../frontend/lib/checkup.ts) and [add flow navigation](../../frontend/lib/addFlow.ts). Use `AddMilestone` for moments. Keep server authorization and validation authoritative. No new storage format is expected.
3. **iOS, with highlights.** Share input and expected-output fixtures, including source ranges, so both platforms recognize the same things. Highlights are part of this release, not a follow-up.
4. **Web highlights.** In a separate PR, try a noninteractive highlight layer behind a native textarea, matching wrapping, scrolling and font metrics. Keep the notes beside the controls wherever alignment breaks.
5. **Follow-up work.** Add Undo, backed by one server call that removes a paired height and weight together. Add entry from a profile, which uses that person when no name appears and asks when the text names someone else. Add optional nickname and @mention completion, more date expressions and photo shortcuts. Leave competition results and multi-record imports in their dedicated flows.

## Acceptance tests

Use fictional people and a fixed local date of January 2, 2027. Assert the visible fields and the outgoing request agree.

| Input or action | Expected result |
| --- | --- |
| Sam rolled over for the first time yesterday | Sam, First Time, January 1, original sentence intact |
| Jo said "Sam was here yesterday" | Jo, Quote, today. Sam and yesterday remain inside the quote |
| Jo said the moon is following our car | Moment with the whole sentence. Make it a quote is offered |
| Sam 24 in 13 lb 4 oz at 2 months | One measurement save with both values and an age of two months |
| Sam is 24" | Height of 24 inches, not a quote |
| Jo said "I am 4" | Quote. No height |
| Jo placed first last Saturday | Achievement, December 26, 2026 |
| Sam started crawling at 14 months | Development, age 14 months, saves without choosing a meaning |
| Sam met a 2-year-old | Today. No age set |
| Sam learned to swim in June | June 2026, month precision |
| Sam 24 in in June | Save waits for a day |
| Jo helped Sam learn to skate | Jo and Sam offered first. Save waits for a choice |
| Two eligible people named Sam | Show both choices and require selection |
| Sam will not eat peas, with a person named Will | Sam only |
| Sam caught a 6 lb fish | Moment. No weight added to growth history |
| An implausible weight | The existing warning appears before it can be saved |
| No local phrase matches and suggestions are unavailable | Other. Saving is not delayed |
| Change First Time to Development, then append more text | Development remains selected and is sent on save |
| Delete "yesterday" with no manual date set | Its note or highlight disappears and the date returns to today |
| Open More details, add a photo, return, then encounter a save error | Text, choices and photo survive both transitions |
| Reload with a draft, then log out | The draft survives the reload and is gone after logout |

Exercise paste, dictation, emoji before a match, multiline wrapping, mobile text scaling and keyboard-only correction. Check that a double tap creates one record, a failed save leaves the draft editable and a successful save clears all previous selections.
