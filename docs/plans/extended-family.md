# Extended family and portable family history

A parent imports thirty childhood tapes, adds her siblings and their children,
then records her daughter's height. The same children should be one tap away
as yesterday. Later she can find a clip of herself at that age, compare two
cousins, or give her brother a copy of his childhood memories.

Start with sections 1 and 2. Each checkbox can ship separately. Sections 3–5
add ways to browse the existing record. Sections 6–7 propose a later handoff
workflow. Recording a relative's history works even if they never sign up.

## 1. Choose who appears by default

A person has one continuous history within a household. Mom at seven and Mom
today share a profile. Dates, relationships and collection membership never
require an “everyday” or “archive” choice.

- [ ] Add an `Extended` flag to the household's [PersonFamily](../../backend/person_family.go)
  row. Version its packed representation, preserve the retired field when
  decoding, and read older rows as immediate. Cover backup and restore.
  Preserve existing choices when editing a relationship or ensuring a row.
- [ ] Let a household admin review **Immediate family** and **Extended family**
  together and move people between them. Offer a bulk review for existing
  households. Default new linked people and relatives added from the extended
  list to extended. Show the choice when adding a person. Never recalculate
  it from age, generation, residence or changes to the tree.
- [ ] Return the selection for the acting household in the roster API. Use the
  primary household when none is specified. Keep the full authorized roster
  available for search and editing. A user in two households can see the same
  person in different groups. Changing groups leaves ownership, permissions,
  relationship edges and stored records untouched.

Test an adult daughter who is immediate in her parents' household and extended
in her brother's. Reclassifying her in one leaves the other unchanged. Verify
that a linked viewer cannot edit her profile by making her immediate.

## 2. Keep Home and entry fast

- [ ] Apply the household selection in [GetDashboard](../../backend/dashboard.go)
  and the separate memory requests made by the [dashboard](../../frontend/pages/dashboard/dashboard.tsx).
  Select eligible candidates before ranking, counting or limiting results.
  Avoid building a full timeline for everyone just to discard most of it.
  Preserve the full roster for other callers.
- [ ] Use the same defaults in web and iOS pickers. Show immediate people
  first, with **More family** and search across eligible relatives. Preserve
  existing tags on edit, including hidden selections. Opening Add measurement
  from an extended relative's profile preselects that person if writable.
  Keep read-only relatives available for comparisons only where authorized.
- [ ] Document the additive API changes in [the mobile contract](../mobile-api.md).
  Check older clients, widgets, cached rosters and household switching.
  Invalidate affected dashboard and picker data when a choice changes.

| Surface | Proposed default |
| --- | --- |
| Home bubbles, birthdays, prompts, seasons and recent milestones | Immediate people only |
| Featured memories, recent photos and On This Day | Include records featuring an immediate person at any age. Keep untagged household uploads eligible for recent photos. Preserve existing date precision rules. |
| Measurements, milestones, interviews, activities, photo and clip tagging | Immediate people with a searchable expansion, subject to each action's permissions |
| People, media library, search, profiles and collections | All permitted records with optional filters |
| Same Age | Start with immediate people and offer a relative picker |
| Explore | Allow discoveries across generations with a clear path to the source |

Test with six children, a hundred relatives and a batch of old photos. A photo
of Mom with her brother qualifies for Home. A photo of her brother alone stays
discoverable in the library. A cousin's recent entry cannot displace a child's
entry before the limit is applied. If the immediate list is empty, show a way
to choose people. For large imports, group recent additions by batch if they
crowd out individual events. Keep each item on its own historical timeline.

## 3. Browse relatives without requiring exact dates

- [ ] Support unknown, approximate, year-only and month-only birth dates.
  Preserve exact dates for existing people. Allow deceased status without
  requiring a death date. Suppress active reminders for deceased relatives.
  Audit age labels, sorting, growth curves, interviews, exports and iOS
  decoding before relaxing validation. Never invent a January 1 birthday.
- [ ] Build a tree under People using the existing [parent, partner and sibling edges](../../backend/relation.go).
  Center on a selected person, expand branches on demand and keep a list
  alternative for phones. Handle missing parents, disconnected people,
  repeated paths and cycles. Only show authorized people and edges.
  Opening a relative leads to their profile, media and comparisons.

Check that adding a younger cousin leaves the Home order stable. A grandparent
with no birthday can appear in a photo and the tree without a fabricated age.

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
