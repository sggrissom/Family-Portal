import * as server from "../../server";
import { formatDate, formatDateRange, isRealDate, toDateInputValue } from "../dateUtils";
import { hasMatchup, matchupParts, runSummary } from "../matchups";
import { eventStatus, resultText, sortResults } from "../activityResults";
import { copy } from "../copy";
import { Status } from "../photoStatus";

export type EntryCard = {
  entry: server.Entry;
  personIds: number[];
  roles?: Record<number, string>;
  appearances: server.AppearanceDetail[];
};

/** The results page's cards: routines with performances in the order they were recorded, then the rest of the season's. */
export function entryCards(
  entries: server.EntryView[],
  appearances: server.AppearanceDetail[]
): EntryCard[] {
  const cards = new Map<number, EntryCard>();
  for (const detail of appearances) {
    const card = cards.get(detail.entry.id);
    if (card) {
      card.appearances.push(detail);
      continue;
    }
    const view = entries.find(row => row.entry.id === detail.entry.id);
    cards.set(detail.entry.id, {
      entry: detail.entry,
      personIds: view?.personIds ?? [],
      roles: view?.roles,
      appearances: [detail],
    });
  }
  for (const view of entries) {
    if (!cards.has(view.entry.id)) {
      cards.set(view.entry.id, {
        entry: view.entry,
        personIds: view.personIds ?? [],
        roles: view.roles,
        appearances: [],
      });
    }
  }
  return [...cards.values()];
}

export function namesOf(people: server.Person[], personIds: number[]): string[] {
  return personIds
    .map(id => people.find(person => person.id === id)?.name)
    .filter((name): name is string => !!name);
}

export function showPerformanceDate(detail: server.AppearanceDetail, event: server.Event): boolean {
  if (!isRealDate(detail.appearance.occurredAt)) return false;
  const multiDay =
    isRealDate(event.endDate) &&
    toDateInputValue(event.endDate) !== toDateInputValue(event.startDate);
  return (
    multiDay || toDateInputValue(detail.appearance.occurredAt) !== toDateInputValue(event.startDate)
  );
}

export interface RecapResult {
  kind: string;
  text: string;
  detail: string | null;
}

export type RecapMediaKind = "photo" | "video";

/** A photo or video a recap link can carry; the sender can untick it. */
export interface RecapMediaChoice {
  /** Where the item is and which it is, since one picture can be on the event and a performance. */
  key: string;
  id: number;
  kind: RecapMediaKind;
  included: boolean;
}

/** One set of highlights the link can carry: the show's when personId is 0. Sets with clips start ticked. */
export interface RecapHighlightChoice {
  personId: number;
  name: string;
  count: number;
  included: boolean;
  hasClipsFromOmittedRoutines?: boolean;
}

export interface RecapPerformance {
  noncompetitive?: boolean;
  id: number;
  when: string | null;
  matchup: string | null;
  results: RecapResult[];
  media: RecapMediaChoice[];
}

export interface RecapRoutine {
  id: number;
  name: string;
  descriptors: string | null;
  roster: string | null;
  summary: string | null;
  performances: RecapPerformance[];
}

export interface CompetitionShare {
  noncompetitive?: boolean;
  eventName: string;
  subtitle: string | null;
  place: string | null;
  snapshotLabel: string | null;
  showsNames: boolean;
  isSnapshot: boolean;
  routines: RecapRoutine[];
  /** The event's own photos, shown above the routines. */
  media: RecapMediaChoice[];
  /** The show's highlights, then each cast member's when names are shown. */
  highlightSets: RecapHighlightChoice[];
  highlightClipCount: number;
  /** Included photos, ready videos and clip posters, which can be the preview picture, in link order. */
  previewChoices: RecapPreviewOption[];
  /** The picture shown when the link is posted, or null for no image. */
  preview: RecapPreviewOption | null;
}

export interface RecapPreviewOption {
  key: string;
  id: number;
  kind: RecapMediaKind | "clip";
  thumbUrl: string;
}

/** The sender's preview picture: the default, no image, or a choice's key. */
export type RecapPreviewChoice = "default" | "none" | string;

export interface CompetitionShareOptions {
  omitted: Set<number>;
  showsNames: boolean;
  isSnapshot: boolean;
  /** Keys of the media the sender unticked; everything else is included. */
  unpicked: Set<string>;
  /** Explicit highlight choices by person id; 0 is the show's. */
  highlightSelections?: Map<number, boolean>;
  preview?: RecapPreviewChoice;
}

export interface CompetitionShareInput {
  event: server.Event;
  seasonName: string;
  entries: server.EntryView[];
  appearances: server.AppearanceDetail[];
  eventMedia: server.MediaRef[];
  people: server.Person[];
  highlights?: server.EventHighlightsResponse | null;
}

/** The routines that can go in a recap: the page's cards that have something recorded. */
export function recapCards(input: CompetitionShareInput): EntryCard[] {
  return entryCards(input.entries, input.appearances).filter(card => card.appearances.length > 0);
}

/** While the event is on or yet to come, or a performance has nothing recorded, a recap starts labelled as results so far. */
export function looksUnfinished(
  event: server.Event,
  appearances: server.AppearanceDetail[],
  today: string
): boolean {
  if (event.noncompetitive) return false;
  const status = eventStatus(
    toDateInputValue(event.startDate),
    toDateInputValue(event.endDate),
    today
  );
  if (status !== "done") return true;
  return appearances.some(
    detail => (detail.results ?? []).length === 0 && !hasMatchup(detail.appearance)
  );
}

/** "event" for the event's own media, else the performance's appearance id. */
function recapMediaChoices(
  media: server.MediaRef[] | null,
  unpicked: Set<string>,
  where: "event" | number
): RecapMediaChoice[] {
  return (media ?? [])
    .filter(item => item.status !== Status.Failed)
    .map(item => {
      const key = `${where}:${item.id}`;
      return {
        key,
        id: item.id,
        kind: item.mediaKind === server.MediaVideo ? "video" : "photo",
        included: !unpicked.has(key),
      };
    });
}

/** Personal sets share in full. If they reach beyond the included routines, the sender must opt in. */
function recapHighlightChoices(
  input: CompetitionShareInput,
  options: CompetitionShareOptions,
  routines: RecapRoutine[]
): { choices: RecapHighlightChoice[]; clips: server.VideoClip[] } {
  const { highlights } = input;
  const routineIds = new Set(routines.map(routine => routine.id));
  const performanceIds = new Set(routines.flatMap(r => r.performances.map(p => p.id)));
  const cast = new Set(
    input.entries
      .filter(view => routineIds.has(view.entry.id))
      .flatMap(view => view.personIds ?? [])
  );
  const videos = new Set(
    input.appearances
      .filter(detail => performanceIds.has(detail.appearance.id))
      .flatMap(detail => detail.photoIds ?? [])
  );
  const people = (highlights?.people ?? []).filter(set => cast.has(set.personId));
  const sets = highlights
    ? [highlights.show, ...(options.showsNames ? people : [])]
    : [{ personId: 0, name: "", revision: 0, clips: [] }];
  const clips = new Map<number, server.VideoClip>();
  const choices = sets.map(set => {
    const curated = set.clips ?? [];
    const onIncludedRoutines = curated.filter(clip => videos.has(clip.sourceImageId));
    const shown = set.personId === 0 ? onIncludedRoutines : curated;
    const count = shown.length;
    const hasClipsFromOmittedRoutines = count > onIncludedRoutines.length;
    const selected = options.highlightSelections?.get(set.personId);
    const included = count > 0 && (selected ?? !hasClipsFromOmittedRoutines);
    if (included) for (const clip of shown) clips.set(clip.id, clip);
    return {
      personId: set.personId,
      name: set.name,
      count,
      included,
      ...(hasClipsFromOmittedRoutines && { hasClipsFromOmittedRoutines }),
    };
  });
  return { choices, clips: [...clips.values()] };
}

/** How many clips the link will carry, counting a clip in two sets once. */
export const recapHighlightClipCount = (share: CompetitionShare) => share.highlightClipCount;

/** A chosen picture that is no longer a choice goes back to the default: the first photo, else the first video. */
function resolvePreview(
  choices: RecapPreviewOption[],
  choice: RecapPreviewChoice
): RecapPreviewOption | null {
  if (choice === "none") return null;
  const chosen = choices.find(item => item.key === choice);
  return chosen ?? choices.find(item => item.kind === "photo") ?? choices[0] ?? null;
}

export function buildCompetitionShare(
  input: CompetitionShareInput,
  options: CompetitionShareOptions,
  sharedOn: string
): CompetitionShare {
  const { event, people } = input;
  const nameOf = (id: number | null) =>
    id == null ? "" : (people.find(person => person.id === id)?.name ?? "");

  const routines = recapCards(input)
    .filter(card => !options.omitted.has(card.entry.id))
    .map((card): RecapRoutine => {
      const entry = card.entry;
      const traits = [entry.format, entry.style, entry.division, entry.level].filter(Boolean);
      const roster = options.showsNames
        ? card.personIds.flatMap(id => {
            const name = nameOf(id);
            const role = card.roles?.[id];
            return name ? [role ? `${name} (${role})` : name] : [];
          })
        : [];
      const summary =
        card.appearances.length > 1 ? runSummary(card.appearances.map(d => d.appearance)) : "";
      return {
        id: entry.id,
        name: entry.name,
        descriptors: traits.length ? traits.join(" · ") : null,
        roster: roster.length ? roster.join(", ") : null,
        summary: summary || null,
        performances: card.appearances.map(detail => {
          const parts = matchupParts(detail.appearance);
          return {
            id: detail.appearance.id,
            noncompetitive: event.noncompetitive,
            when: showPerformanceDate(detail, event)
              ? formatDate(detail.appearance.occurredAt)
              : null,
            matchup: parts.length ? parts.join(" · ") : null,
            results: sortResults(detail.results).map(result => {
              const name = nameOf(result.personId);
              const who = name ? (options.showsNames ? name : copy.share.individual) : "";
              const detailText = [result.category, who].filter(Boolean).join(" · ");
              return { kind: result.kind, text: resultText(result), detail: detailText || null };
            }),
            media: recapMediaChoices(detail.media, options.unpicked, detail.appearance.id),
          };
        }),
      };
    });

  const subtitle = [input.seasonName, formatDateRange(event.startDate, event.endDate)]
    .filter(Boolean)
    .join(" · ");
  const place = [event.location, event.host].filter(Boolean).join(" · ");

  const readyVideos = new Set(
    [input.eventMedia, ...input.appearances.map(detail => detail.media)]
      .flatMap(media => media ?? [])
      .filter(item => item.mediaKind === server.MediaVideo && item.status === Status.Ready)
      .map(item => item.id)
  );
  const media = recapMediaChoices(input.eventMedia, options.unpicked, "event");
  const performances = routines.flatMap(routine => routine.performances);
  const highlights = recapHighlightChoices(input, options, routines);
  const previewChoices: RecapPreviewOption[] = [
    ...[...media, ...performances.flatMap(p => p.media)]
      .filter(item => item.included && (item.kind === "photo" || readyVideos.has(item.id)))
      .map(item => ({
        key: item.key,
        id: item.id,
        kind: item.kind,
        thumbUrl: `/api/photo/${item.id}/thumb`,
      })),
    ...highlights.clips
      .filter(clip => clip.thumbUrl && readyVideos.has(clip.sourceImageId))
      .map(clip => ({
        key: `clip:${clip.id}`,
        id: clip.id,
        kind: "clip" as const,
        thumbUrl: clip.thumbUrl,
      })),
  ];

  const preview = resolvePreview(previewChoices, options.preview ?? "default");

  return {
    eventName: event.name,
    noncompetitive: event.noncompetitive,
    subtitle: subtitle || null,
    place: place || null,
    snapshotLabel: options.isSnapshot ? copy.share.asOf(sharedOn) : null,
    showsNames: options.showsNames,
    isSnapshot: options.isSnapshot,
    routines,
    media,
    highlightSets: highlights.choices,
    highlightClipCount: highlights.clips.length,
    previewChoices,
    preview,
  };
}

export function competitionShareText(share: CompetitionShare): string {
  const lines = [share.eventName];
  for (const line of [share.subtitle, share.place, share.snapshotLabel]) {
    if (line) lines.push(line);
  }
  for (const routine of share.routines) {
    lines.push("", routine.name);
    for (const line of [routine.descriptors, routine.roster, routine.summary]) {
      if (line) lines.push(line);
    }
    for (const performance of routine.performances) {
      const heading = [performance.when, performance.matchup].filter(Boolean).join(" · ");
      const indent = heading ? "  " : "";
      if (heading) lines.push(`• ${heading}`);
      if (!performance.noncompetitive && performance.results.length === 0 && !performance.matchup) {
        lines.push(`${indent}• No results recorded`);
      }
      for (const result of performance.results) {
        lines.push(`${indent}• ${result.text}${result.detail ? ` (${result.detail})` : ""}`);
      }
    }
  }
  return lines.join("\n");
}

/** The sender's choices for a hosted link; the server builds the snapshot from the records. Revisions let it refuse results that changed since the sender saw them. */
export type RecapPresentation = Partial<
  Pick<server.RecapInput, "coverFocus" | "showsPortraits" | "allowsDownloads">
>;

export function recapLinkInput(
  share: CompetitionShare,
  appearances: server.AppearanceDetail[],
  layout: Pick<server.RecapInput, "groupBy" | "sortByPlacement"> & { introduction?: string } = {
    groupBy: "",
    sortByPlacement: false,
  },
  presentation: RecapPresentation = {}
): server.RecapInput {
  const sets = share.highlightSets.filter(set => set.included);
  const revisions = new Map(appearances.map(d => [d.appearance.id, d.appearance.revision]));
  return {
    showsNames: share.showsNames,
    isSnapshot: share.isSnapshot,
    routines: share.routines.map(routine => ({
      entryId: routine.id,
      performances: routine.performances.map(performance => ({
        appearanceId: performance.id,
        revision: revisions.get(performance.id) ?? 0,
        mediaIds: includedIds(performance.media),
      })),
    })),
    mediaIds: includedIds(share.media),
    previewMediaId: share.preview && share.preview.kind !== "clip" ? share.preview.id : 0,
    previewClipId: share.preview?.kind === "clip" ? share.preview.id : 0,
    ...layout,
    introduction: layout.introduction ?? "",
    coverFocus: share.preview ? (presentation.coverFocus ?? null) : null,
    includesShowHighlights: sets.some(set => set.personId === 0),
    highlightPersonIds: share.showsNames
      ? sets.filter(set => set.personId !== 0).map(set => set.personId)
      : [],
    showsPortraits: share.showsNames && !!presentation.showsPortraits,
    allowsDownloads: !!presentation.allowsDownloads,
  };
}

function includedIds(media: { id: number; included: boolean }[]): number[] {
  return media.filter(item => item.included).map(item => item.id);
}
