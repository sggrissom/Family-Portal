# Family Portal

A private place for a family to record their children's growth, moments, photos, interviews and activities, and to share chosen parts of it.

## Language

### Recording

**Moment**:
Something that happened to a person on a day, told in words and optionally photos. Code, routes and stored data call it a milestone.
_Avoid_: Milestone (in anything people read), event, entry

**Measurement**:
A person's height or weight on a day.
_Avoid_: Growth record, growth data, checkup

**Quick add**:
Recording one moment or measurement for one person by writing or dictating a sentence, with the person, date and kind suggested from its words and shown before saving.
_Avoid_: Quick entry, smart entry, capture

**Record time**:
When the family says something happened: a day, month, year, range of years, a person's age, or unknown, optionally marked as a guess. It is what the family said, not the range of days it resolves to.
_Avoid_: Date (when it may be approximate), timestamp

**Anchor**:
The person whose age a record time is given in.
_Avoid_: Age person, reference person

### People

**Immediate family**:
The people a household has chosen to show by default, on Home and first in pickers. It is the household's choice, shared by all its members, and never follows from age, generation, residence or the family tree: an adult daughter can be immediate and a brother extended.
_Avoid_: Close family, nuclear family, everyday people

**Extended family**:
Everyone else the household keeps a record of or has been shown. Their records are just as complete and findable; they are only not shown by default. The same person can be immediate in one household and extended in another.
_Avoid_: Archived people, hidden people, linked household (a different thing)

**Birth date**:
When a person was born, as exactly as the family knows it: a full date, a month and year, a year, around a year, or unknown. Only a full date is a birthday.
_Avoid_: Birthday (when the day isn't known), estimated birthday

**Former partner**:
Someone a person was once married to or with. They are still a parent to any children they share, but not a stepparent or in-law to anyone else's.
_Avoid_: Ex, ex-husband, ex-wife

**Linked household**:
Another household that has agreed to show this one some of its people, read-only.
_Avoid_: Extended family, connected family

### Archive

**Family archive**:
A family's own complete copy of its recorded content, which the family can take away and restore into a family here or on another site.
_Avoid_: Backup, export (for the whole thing), dump

**Records**:
A family archive with no media: every person, moment, measurement, activity, interview and decision, as one small file. It is complete without media and can be imported on its own.
_Avoid_: Data only, metadata, JSON export

**Everything archive**:
A family archive that holds the records plus every photo and video file, with the photo records and the video clips that only make sense alongside those files.
_Avoid_: Bundle, full backup, with-photos export

**Section**:
One kind of record in the Records file, such as people, moments or books. An import counts and reports what it did section by section.
_Avoid_: Table, entity type

**Media**:
The photo and video files themselves, as opposed to the records that describe them.
_Avoid_: Assets, attachments

**Source-of-truth data**:
Content a person entered or decided (a moment, a photo, a confirmed face, a transcript edit) that cannot be recomputed. A family archive must carry all of it.
_Avoid_: Primary data, user data

**Derived data**:
Content the site can recompute from source-of-truth data, such as search indexes, embeddings and analysis results. A family archive leaves it out, and the site rebuilds it after a restore.
_Avoid_: Cache, metadata

**Snapshot**:
A whole-site database copy taken for disaster recovery. It is not a family archive.
_Avoid_: Backup bundle, export

### Videos

**Video**:
A whole recording the family uploaded, played from start to finish.
_Avoid_: Recording, footage, performance (for the video itself)

**Clip**:
A named stretch of one video, saved without changing or copying the video, which can name the people in it. A video can have any number of clips, and they may overlap. Deleting the video deletes its clips.
_Avoid_: Highlight, selection, cut, moment

### Activities

**Event**:
A competition or show a person's activity takes part in.
_Avoid_: Competition (for the general case), meet

**Routine**:
One dance entered in a season, danced by one or more dancers. Code calls it an entry.
_Avoid_: Entry (in anything people read), number, piece

**Performance**:
One time a routine is danced at an event, with its results and media. Code calls it an appearance.
_Avoid_: Appearance (in anything people read), run, heat

**Result**:
One thing a performance earned at an event: a placement, an adjudication, an award or a score.
_Avoid_: Outcome, mark

**Placement**:
A result that ranks a performance against others, such as 2nd of 22, optionally within a category.
_Avoid_: Rank (in anything people read), place

**Adjudication**:
The level judges give a performance on the event's own scale, such as Elite or High Gold.
_Avoid_: Award (for this), medal, tier

**Award**:
A named honor a performance received, such as a choreography award or Category Winner.
_Avoid_: Special, trophy

### Sharing

**Recap**:
A summary of how a family's routines did at one event, for people outside the family.
_Avoid_: Report, results sheet

**Recap link**:
An account-free, read-only URL to a recap as the sender approved it. Later edits to the event leave its text as it was, and turning it off ends it for good.
_Avoid_: Share link, public link

**Highlights**:
The clips the family chose as the best of one person at one event, or of the event itself, played one after another in order. They are kept with the family's records and are separate from who is named on a clip: a clip can name all three dancers and be in only one dancer's highlights, or in the event's highlights alone. One clip is never called a highlight.
_Avoid_: Reel, montage, highlight package, best of
