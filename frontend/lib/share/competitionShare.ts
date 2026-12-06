import * as server from "../../server";
import { formatDate, formatDateRange, isRealDate, toDateInputValue } from "../dateUtils";
import { hasMatchup, matchupParts, runSummary } from "../matchups";
import { eventStatus, resultText, sortResults } from "../activityResults";
import { copy } from "../copy";
import { Status } from "../photoStatus";

export type EntryCard = {
  entry: server.Entry;
  personIds: number[];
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
      appearances: [detail],
    });
  }
  for (const view of entries) {
    if (!cards.has(view.entry.id)) {
      cards.set(view.entry.id, {
        entry: view.entry,
        personIds: view.personIds ?? [],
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

export interface RecapPerformance {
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
  eventName: string;
  subtitle: string | null;
  place: string | null;
  snapshotLabel: string | null;
  routines: RecapRoutine[];
  /** The event's own photos, shown above the routines. */
  media: RecapMediaChoice[];
  /** Included photos and ready videos, which can be the preview picture, in link order. */
  previewChoices: RecapMediaChoice[];
  /** The media id shown when the link is posted, or null for no image. */
  preview: number | null;
  /** The key of the preview choice that is chosen, or null for no image. */
  previewKey: string | null;
}

/** The sender's preview picture: the default, no image, or a choice's key. */
export type RecapPreviewChoice = "default" | "none" | string;

export interface CompetitionShareOptions {
  omitted: Set<number>;
  showsNames: boolean;
  isSnapshot: boolean;
  /** Keys of the media the sender unticked; everything else is included. */
  unpicked: Set<string>;
  preview?: RecapPreviewChoice;
}

export interface CompetitionShareInput {
  event: server.Event;
  seasonName: string;
  entries: server.EntryView[];
  appearances: server.AppearanceDetail[];
  eventMedia: server.MediaRef[];
  people: server.Person[];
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

/** A chosen picture that is no longer a choice goes back to the default: the first photo, else the first video. */
function resolvePreview(
  choices: RecapMediaChoice[],
  choice: RecapPreviewChoice
): RecapMediaChoice | null {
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
      const roster = options.showsNames ? namesOf(people, card.personIds) : [];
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
  const previewChoices = [
    ...media,
    ...routines.flatMap(routine => routine.performances.flatMap(p => p.media)),
  ].filter(item => item.included && (item.kind === "photo" || readyVideos.has(item.id)));

  const preview = resolvePreview(previewChoices, options.preview ?? "default");

  return {
    eventName: event.name,
    subtitle: subtitle || null,
    place: place || null,
    snapshotLabel: options.isSnapshot ? copy.share.asOf(sharedOn) : null,
    routines,
    media,
    previewChoices,
    preview: preview?.id ?? null,
    previewKey: preview?.key ?? null,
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
      if (performance.results.length === 0 && !performance.matchup) {
        lines.push(`${indent}• No results recorded`);
      }
      for (const result of performance.results) {
        lines.push(`${indent}• ${result.text}${result.detail ? ` (${result.detail})` : ""}`);
      }
    }
  }
  return lines.join("\n");
}

/** The recap as a hosted link stores it. Ids and revisions let the server check each result is this event's and current; it keeps neither. */
export function recapLinkInput(
  share: CompetitionShare,
  appearances: server.AppearanceDetail[]
): server.RecapInput {
  const revisions = new Map(appearances.map(d => [d.appearance.id, d.appearance.revision]));
  return {
    eventName: share.eventName,
    subtitle: share.subtitle ?? "",
    place: share.place ?? "",
    snapshotLabel: share.snapshotLabel ?? "",
    routines: share.routines.map(routine => ({
      entryId: routine.id,
      name: routine.name,
      descriptors: routine.descriptors ?? "",
      roster: routine.roster ?? "",
      summary: routine.summary ?? "",
      performances: routine.performances.map(performance => ({
        appearanceId: performance.id,
        revision: revisions.get(performance.id) ?? 0,
        when: performance.when ?? "",
        matchup: performance.matchup ?? "",
        results: performance.results.map(result => ({
          kind: result.kind,
          text: result.text,
          detail: result.detail ?? "",
        })),
        mediaIds: includedIds(performance.media),
      })),
    })),
    mediaIds: includedIds(share.media),
    previewMediaId: share.preview ?? 0,
  };
}

function includedIds(media: RecapMediaChoice[]): number[] {
  return media.filter(item => item.included).map(item => item.id);
}
