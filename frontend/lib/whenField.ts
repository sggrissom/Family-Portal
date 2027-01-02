import * as server from "../server";
import {
  RecordWhen,
  RecordWhenMode,
  newRecordWhen,
  recordWhenControls,
  recordWhenFrom,
  recordWhenLookup,
  recordWhenPreview,
  recordWhenProblem,
  recordWhenTime,
} from "./recordWhen";
import { resolveRecordTime } from "./recordTime";
import { copy } from "./copy";

export type WhenKind = "moment" | "photo" | "measurement" | "interview";

// The "when did this happen" state of an entry form. Anchors are the people
// whose age the entry may be dated by.
export interface WhenField extends RecordWhen {
  kind: WhenKind;
  anchors: server.Person[];
}

export type WhenResult = { problem: string } | { recordTime: server.RecordTime };

// Measurements and interviews are dated by one exact day or the person's age.
export const isExactKind = (kind: WhenKind) => kind === "measurement" || kind === "interview";

export function newWhenField(
  kind: WhenKind,
  anchors: server.Person[],
  mode: RecordWhenMode = "today"
): WhenField {
  const field = { ...newRecordWhen(), mode, kind, anchors: [] };
  setWhenAnchors(field, anchors);
  return field;
}

export function whenFieldFrom(
  kind: WhenKind,
  rt: server.RecordTime | undefined,
  date: string,
  anchors: server.Person[]
): WhenField {
  const field = { ...recordWhenFrom(rt, date), kind, anchors };
  // A stored anchor stays even when that person is no longer allowed, so
  // saving an untouched date never re-dates the record by someone else.
  if (!field.anchorPersonId) setWhenAnchors(field, anchors);
  return field;
}

// An anchor stays while it is still allowed; otherwise the only allowed
// person takes over, and with several the family has to choose.
export function setWhenAnchors(field: WhenField, anchors: server.Person[]): void {
  field.anchors = anchors;
  if (anchors.some(p => p.id === field.anchorPersonId)) return;
  field.anchorPersonId = anchors.length === 1 ? anchors[0].id : 0;
}

export function whenAnchor(field: WhenField): server.Person | undefined {
  return field.anchors.find(p => p.id === field.anchorPersonId);
}

// The birth date an age counts from. An exact entry lands on one day, so only a
// full birthday will do.
function birthOf(field: WhenField): server.StatedDate | null {
  const anchor = whenAnchor(field);
  if (!anchor || anchor.isPregnancy || anchor.statedBirth.kind === "unknown") return null;
  return isExactKind(field.kind) && anchor.statedBirth.kind !== "day" ? null : anchor.statedBirth;
}

export function needsFullBirthday(field: WhenField): boolean {
  return (
    isExactKind(field.kind) && field.mode === "age" && field.anchorPersonId > 0 && !birthOf(field)
  );
}

export function whenControls(field: WhenField) {
  return isExactKind(field.kind)
    ? { meaning: false, estimate: false, bestGuess: false }
    : recordWhenControls(field);
}

const exactModes: RecordWhenMode[] = ["today", "yesterday", "date", "age"];

function effective(field: WhenField): RecordWhen {
  if (!isExactKind(field.kind)) return field;
  return { ...field, meaning: "", estimated: false, around: "", ageToYears: "" };
}

export function whenSubmit(field: WhenField, now: Date): WhenResult {
  const isMoment = field.kind === "moment";
  const w = effective(field);
  if (isExactKind(field.kind) && !exactModes.includes(w.mode)) {
    return { problem: "Choose a day or an age" };
  }
  const problem = recordWhenProblem(w, isMoment, birthOf(field), now);
  if (problem) return { problem };
  if (needsFullBirthday(field)) return { problem: copy.when.needsFullBirthday };
  return { recordTime: recordWhenTime(w, now, isMoment) };
}

export function whenPreview(field: WhenField, now: Date) {
  return recordWhenPreview(effective(field), field.kind === "moment", birthOf(field), now);
}

// The day an exact entry's age lands on, once the birthday is known.
export function whenAgeDay(field: WhenField, now: Date): string | null {
  const birth = birthOf(field);
  if (field.mode !== "age" || !birth || String(field.ageYears ?? "").trim() === "") return null;
  const rt = recordWhenTime(effective(field), now, false);
  if (isNaN(rt.ageYears) || isNaN(rt.ageMonths)) return null;
  const range = resolveRecordTime(rt, birth);
  return range.resolved ? range.start : null;
}

export function whenLookup(field: WhenField, now: Date): server.RecordTime | null {
  return recordWhenLookup(field, now);
}
