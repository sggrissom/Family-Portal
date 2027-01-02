# Extended family and portable family history

A parent imports thirty childhood tapes, adds her siblings and their children,
then records her daughter's height. The same children should be one tap away
as yesterday. Later she can find a clip of herself at that age, compare two
cousins, or give her brother a copy of his childhood memories.

Sections 1 and 2 are done. Section 3 is settled and next, with its delivery
order at the end. Sections 4–5 add more ways to browse the existing record.
Sections 6–7 propose a later handoff workflow. Sections 4–7 are direction only
and each needs its own design session. Recording a relative's history works
even if they never sign up.

## 1. Choose who appears by default

A person has one continuous history within a household. Mom at seven and Mom
today share a profile. Dates, relationships and collection membership never
require an “everyday” or “archive” choice.

[Immediate family and extended family](../../GLOSSARY.md) are one choice per
household, shared by all its members. The app never infers the group from age,
generation, residence, a stated relation or changes to the tree. Changing it
leaves ownership, permissions, relationships and records untouched.

- [x] Add an `Extended` flag to the household's [PersonFamily](../../backend/person_family.go)
  row. Version its packed representation, preserve the retired field when
  decoding, and read older rows as immediate. Editing a relationship or
  ensuring a row keeps the existing choice.
- [x] Mark each person in the roster API as immediate or extended for the
  signed-in user, and keep returning the full authorized roster. The primary
  household's choice wins for anyone on its roster. Anyone else is immediate
  if any other household the user belongs to has them as immediate. The People
  page also needs each household's own choice.
- [x] Carry the choice in the family archive's Records. A new person arrives
  with the archived choice, a matched person keeps the household's current
  one, and older archives import as immediate. Linked people stay out.
- [x] When merging two people, keep the surviving person's group. Take the
  other's only in households where the survivor had no roster row.
- [x] Add a People page with Immediate and Extended sections that link to
  profiles. Admins can move people there, one at a time or in bulk. It ships
  before Home hides anyone, because Home's strip is the main way to reach a
  profile today.
- [x] Show the choice when adding a person, preselected as extended when opened
  from the extended list and immediate everywhere else. Contributors can set
  it while adding; only admins can move existing people.
- [x] Ask when accepting a family link: “Show people they share on your Home?”,
  preselected yes. Store the answer on the link and apply it to everyone shared
  through it later. Individual people can still be moved.
- [x] Say “linked households” instead of “extended family” in
  [the permissions doc](../permissions.md).

On release everyone already recorded stays immediate. The People page offers
the review; Home does not prompt for it.

Test an adult daughter who is immediate in her parents' household and extended
in her brother's. Reclassifying her in one leaves the other unchanged. Verify
that a linked viewer cannot edit her profile by making her immediate. Accept a
link as a grandparent, have a grandchild shared afterwards, and find them on
Home.

## 2. Keep Home and entry fast

- [x] Filter [GetDashboard](../../backend/dashboard.go) on the server, selecting
  eligible records before ranking, counting or limiting. Avoid building a full
  timeline for everyone just to discard most of it. Keep returning all people,
  each marked, so names on group photos still resolve.
- [x] Let the [dashboard](../../frontend/pages/dashboard/dashboard.tsx) request
  Home-only results from `GetMemories`. Explore uses the same call and stays
  unfiltered.
- [x] Show only immediate people in Home's strip, ending with a **More family**
  link to the People page. If nobody is immediate, replace the strip with a
  “Choose who appears here” card for admins and the plain link for others.
- [x] Use the same defaults in web and iOS pickers: immediate people first, with
  **More family** and search for the rest. Preserve existing tags on edit,
  including hidden selections. Adding from an extended person's profile
  preselects them if writable. Remember only immediate people as the last
  person picked.
- [x] Document the additive API changes in [the mobile contract](../mobile-api.md).
  Check widgets, cached rosters and dashboards after a choice changes. Until
  updated, older iOS versions show everyone in the strip and unfiltered
  featured memories.

| Surface | Default |
| --- | --- |
| Home strip, birthdays, prompts | Immediate people only |
| Recent, On This Day | Records with any immediate person on them at any age. A photo or video with nobody tagged belongs to the people of the moments, performances and events it is attached to, and shows if there are none. Preserve existing date precision rules. |
| Recently added, featured memory | Records with any immediate person on them at any age. Photos and videos with nobody tagged are left out. |
| Seasons on Home | Seasons where any routine has an immediate dancer, or with no dancers yet. All seasons stay under Activities. |
| Entry and tagging pickers | Immediate people with a searchable expansion, subject to each action's permissions |
| Same Age, growth chart | Immediate people first, extended people one tap away |
| History, Search, photo library | Nothing hidden; immediate people first in person filters |
| Profiles, Explore | All permitted records |

Test with six children, a hundred relatives and a batch of old photos. A photo
of Mom with her brother qualifies for Home. A photo of her brother alone stays
discoverable in the library. A cousin's recent entry cannot displace a child's
entry before the limit is applied. A member whose own household is empty still
sees the children of the household they help with. Someone who marks a relative
extended in their primary household stops seeing them on Home even if another
household has them as immediate.

Deliver in this order; items that do not depend on each other can run together:

1. People page with the stored choice
2. The choice when adding a person, the link question, and merge and archive
   support
3. Home filtering, then its memories
4. Web pickers, then Same Age, the growth chart and person filters
5. iOS, in its own repository

Grouping recent additions by batch is left out. Recently added is already
capped; revisit it if a real import crowds Home.

## 3. Browse relatives without requiring exact dates

Settled. A [birth date](../../GLOSSARY.md) can be a full date, a month and
year, a year, around a year, or unknown, for anyone in the household. Ranges
and birthdays without a year are left out. Never invent a January 1 birthday.

The server and web are done, and every box below is about those. iOS is in
progress.

### Birth dates

- [x] Store the stated birth date on [Person](../../backend/person.go) beside
  the birthday, and version its packed representation. Leave `birthday` empty
  unless the date is full, since most code already treats that as unknown.
  Read existing people as full dates. An expected baby still needs a due date,
  and the first person added at signup still needs a full birthday.
- [x] When an older client saves someone whose stored birth date is not full,
  keep the stored one and ignore the date sent. The iOS edit screen fills a
  missing birthday with today.
- [x] Open the person form on a full date, with “I don't know the exact date”
  beside it.
- [x] Show “Born 1950” on the profile and People page, and “about 7” on a photo
  or moment. A month and year reads as a normal age past two. Unknown shows
  nothing.
- [x] Require a full birthday for reminders, History's birthday markers, growth
  percentiles and the chart, Same Age, first-year books, birthday interviews,
  and birth time, weight and length. Say “add a full birthday” where someone
  would look for them. If a full date becomes less exact, saved weights and
  lengths stay as ordinary measurements.
- [x] Let moments and photos be dated by age from a month or year, resolving to
  the wider span. Around a year resolves like that year, marked as an estimate.
  Measurements and interviews still need a full birthday, because they
  [store a day](../adr/0002-measurements-store-a-day.md).
- [x] Within a generation, sort by the earliest day the birth date allows, with
  unknown last. Today a missing birthday sorts as the oldest.
- [x] Carry birth dates in the family archive. Match a person on name, gender
  and the same stated birth date, counting unknown as equal to unknown. If more
  than one person could match on either side, create them separately and say so
  in the import report. Older archives import as full dates.
- [x] When merging two people, keep the survivor's birth date unless it is
  unknown and the other's is not.

### People who have died

- [x] Add a mark that someone has died, with an optional date in the same five
  forms that cannot be before the birth. Anyone who can edit the person can set
  it, and linked households see it wherever they see the person.
- [x] Show “1931–2004”, stop their age at death, and end birthday, measuring and
  interview prompts. Nobody can claim them when joining by invite. Records
  dated after the death are allowed and show no age. Past interviews can still
  be imported.
- [x] Leave everything else alone: their records, tagging, On This Day,
  childhood birthdays in History, and their place on Home if immediate.
- [x] On the public family page, show no age or years for someone who has died,
  and no age for an incomplete birth date.
- [x] Carry the mark and date in the family archive. Older archives import with
  nobody marked.

### Relationships

- [x] Add [former partner](../../GLOSSARY.md) as a relation kind, chosen when
  adding someone or by changing a partner on the profile. It reads “former
  wife”. It brings in no step-relations or in-laws and leaves shared children's
  parents untouched. A late wife is still “wife”. Carry it in the archive.
- [x] Extend [labels](../../backend/relation_label.go) to great-grandparents and
  great-grandchildren, great-aunts and great-uncles, and grandnieces and
  grandnephews. Anyone further out has no label. Adoptive and half relations
  are not distinguished.

### Family tree

- [x] Add a page at `/tree/<person>`, opened from a **Family tree** button on
  People and **See in tree** on each profile. The button starts on the viewer's
  own person, or the first immediate child if they are not linked to one.
- [x] Center one person, with parents and grandparents above, siblings and
  partners beside, and children below. Tapping a relative re-centers on them
  and Back retraces the steps. Tapping the centered person opens their profile.
  The same layout serves phones, so there is no separate list.
- [x] Give contributors **Add parent**, **Add partner**, **Add sibling** and
  **Add child** around the centered person, opening the existing form with the
  relation filled in. Correcting or removing a relation stays on the profile.
- [x] Only show authorized people and edges. Leave no gap or placeholder for
  anyone else. List labelled relatives the tree cannot reach under **Also
  related**, and people with no relations under **Not connected yet**, where
  contributors can link them.

Test a grandmother with no birthday: she appears in a photo and the tree with
no age, and sorts after her dated siblings. Rename her from the current iOS
version and her birth date stays unknown. Import the same archive twice and get
one of her; with two undated people of the same name and gender, nobody is
merged. Divorce a brother and his wife: she stops being a sister-in-law and
their children keep both parents. Share a cousin without the connecting aunt
and find the cousin under Also related. Add a younger cousin and check that
Home's order is unchanged. A parent cycle still draws.

Delivered in this order, server before iOS. Steps 1–5 are done and step 6 is in
progress:

1. Incomplete birth dates on the server, with the guard for older iOS versions
2. Entering and showing them on web
3. People who have died
4. Former partners and the longer labels
5. The web tree
6. iOS, in its own repository: dates, death and former partners, then the tree

## 4. Organize home videos and clips

- [ ] Let a collection reference existing photos, recordings and clips, with
  an optional introduction. Allow one item in several collections. Removing
  a collection leaves the originals intact. Start with media and consider
  milestones and measurements after trying real collections.
- [ ] Give a clip optional [RecordTime](../../frontend/server.ts) metadata,
  notes and tags. Prefer its own date. Show inherited dates as such and retain
  the source's uncertainty. A multi-year tape cannot supply an exact date for
  every segment. Keep recording offsets independent of calendar dates.
- [ ] Browse full recordings and clips separately by person, collection and
  date. Index clip participants independently of source tags. From a clip,
  open the recording at its offset when authorized. Preserve playback position
  and recent people while marking successive clips.

Try a tape spanning two birthdays. Give each clip a different year and cast.
Find each through the right profile and collection, play the correct segment,
and confirm that editing one leaves the other and the original unchanged.

## 5. Discover connections

- [ ] Extend [Same Age](../../backend/same_age.go) to compare chosen parents,
  siblings, cousins and other relatives. Apply the same selection to age
  options, counts and detail rows. Include dated clips alongside photos,
  measurements and milestones. Label estimates and omit comparisons where
  the dates cannot support the claimed precision.
- [ ] Try a small Explore feature such as “Mom at your age.” Derive the label
  relative to the selected child. Fall back to the person's name when the
  relationship is ambiguous. Link to the original record and respect each
  content permission independently.

## 6. Give another household a copy

Start with a one-time, selective handoff. A brother joining later can bring
his childhood into his own household. A grown child can do the same when
starting a family. Both households retain independent histories. Matching
“This is me” selects a destination profile and grants no rights at the source.

- [ ] Prototype a versioned manifest using existing export/import machinery.
  Before adding identifiers everywhere, check which survive backup and restore.
  Pilot with profiles, measurements, milestones and photos. Track stable
  origin IDs, source revisions and destination mappings. Keep local database
  IDs local. Reimporting unchanged records must be safe.
- [ ] Let a source admin select people, categories and individual items.
  Preview the exact package, including group images and attachments. Exclude
  private notes, interviews and linked read-only content by default. Never
  export another household's records on the strength of view access.
  Include only approved relationships and strip omitted people's metadata.
- [ ] Let the recipient preview, skip, create or match each person to a local
  profile. Require confirmation for matches. Remap references before writing.
  Show new, unchanged and changed records separately. Preserve local edits
  unless the recipient explicitly accepts a change. Check storage quota,
  stage media and support retry after interruption without duplicate records.
- [ ] Add clips once isolated delivery works. For a clip-only selection,
  produce an independent trimmed asset with its own thumbnail. Exclude the
  original recording, playback URLs and unrelated metadata. If trimming is
  unavailable, omit the clip and explain why.
- [ ] Once the package round trip works, offer direct delivery with a
  recipient-bound, expiring invitation. Check authorization again at acceptance.
  Explain before sending that the sender can cancel a pending handoff but
  cannot withdraw a completed independent copy.

Test a recipient who already has profiles for himself and two children. Send
a group photo and one short clip, import twice, then resend with a corrected
date. Expect one photo, one playable clip, no access to the rest of the tape
and a reviewable correction. Deleting the source leaves saved copies usable.

## 7. Keep ongoing access optional

- [ ] Reuse [family links](../permissions.md) for direct, revocable, read-only
  access to named people and permitted categories. Show what a grant covers,
  including future additions. Review [photo access](../../backend/access.go)
  with multi-person media before offering broader sharing. A person tag can
  expose the whole image. Offer explicit item selection for narrower sharing.
- [ ] Consider live shared collections after testing the handoff. Keep incoming
  content distinct until deliberately included. Saving an independent copy
  requires a separate offer permitting that action. Leave collaborative edits,
  automatic synchronization and global identity matching out of scope.

Verify with three households. If A shares with B and B shares with C, C
receives nothing from A. Revocation ends linked access, including cached
views and media retrieval, while an explicitly saved copy remains local.

## Decisions to revisit after the first trials

- Does grouping imports keep Home useful when hundreds of untagged photos arrive?
- Can the existing photo and growth scopes support cousin comparisons without
  disclosing a broader history than either household intends?
- After one real handoff, is recurring sharing useful enough to justify a
  live collection, or does sending additions occasionally cover the need?
