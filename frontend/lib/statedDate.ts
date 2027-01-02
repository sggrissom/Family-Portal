import * as server from "../server";
import { isRealDate, localDateString } from "./dateUtils";
import { compactAge, dueSummary } from "./familyStrip";
import { civilString, parseCivil } from "./recordTime";
import { monthsOld } from "./sameAge";

export type StatedKind = "day" | "month" | "year" | "around" | "unknown";

const MIN_YEAR = 1000;

// The earliest and latest days a stated date allows, or null when it is
// unknown or invalid.
export function statedDays(d: server.StatedDate): { first: string; last: string } | null {
  const parsed = parseCivil(d.value);
  const precision = d.kind === "around" ? "year" : d.kind;
  if (!parsed || parsed.precision !== precision || parsed.start.year < MIN_YEAR) return null;
  const last = new Date(civilString(parsed.end) + "T00:00:00Z");
  last.setUTCDate(last.getUTCDate() - 1);
  return { first: civilString(parsed.start), last: last.toISOString().slice(0, 10) };
}

export function isValidStatedDate(d: server.StatedDate): boolean {
  return d.kind === "unknown" ? d.value === "" : statedDays(d) !== null;
}

const words = (value: string, options: Intl.DateTimeFormatOptions) =>
  new Date(value + "T00:00:00Z").toLocaleDateString("en-US", { ...options, timeZone: "UTC" });

// Shared fixtures keep the label and age identical to the server's.
export function statedLabel(d: server.StatedDate): string {
  const days = statedDays(d);
  if (!days) return "";
  switch (d.kind) {
    case "day":
      return words(days.first, { month: "short", day: "numeric", year: "numeric" });
    case "month":
      return words(days.first, { month: "long", year: "numeric" });
    case "around":
      return `Around ${d.value}`;
  }
  return d.value;
}

// The import preview's birth date: the year of a full one, otherwise as stated.
export function archivedBirthNote(person: server.ImportPerson): string {
  if (person.StatedBirth) return statedLabel(person.StatedBirth);
  return String(new Date(person.Birthday).getUTCFullYear());
}

// The age in whole months on a day, counted from the earliest birth day
// allowed. About marks an age too uncertain to state plainly.
export function statedAgeAt(
  birth: server.StatedDate,
  day: string
): { months: number; about: boolean } | null {
  const days = statedDays(birth);
  if (!days || days.first > day) return null;
  const months = monthsOld(days.first, day + "T00:00:00Z");
  const about =
    birth.kind === "year" || birth.kind === "around" || (birth.kind === "month" && months < 24);
  return { months, about };
}

// A birthday is a full birth date; an expected baby has a due date instead.
export function hasBirthday(person: server.Person): boolean {
  return !person.isPregnancy && isRealDate(person.birthday);
}

export const isYearOnly = (d: server.StatedDate) => d.kind === "year" || d.kind === "around";

// What lists of people say under a name: an age, a due date, "Born 1950" when
// only the year is known, or nothing.
export function personAgeNote(person: server.Person, today: Date): string {
  if (person.isPregnancy) return dueSummary(person.birthday, today);
  const birth = person.statedBirth;
  if (isYearOnly(birth)) return `Born ${birth.value}`;
  const age = statedAgeAt(birth, localDateString(today));
  if (!age) return "";
  if (age.about) return age.months === 0 ? "< 1m" : `about ${age.months}m`;
  return compactAge(statedDays(birth)!.first, today);
}

// Birth order with the earliest day each date allows, and unknown last.
export function byBirth(a: server.Person, b: server.Person): number {
  const aFirst = statedDays(a.statedBirth)?.first ?? "~";
  const bFirst = statedDays(b.statedBirth)?.first ?? "~";
  return aFirst < bFirst ? -1 : aFirst > bFirst ? 1 : 0;
}

export const MONTH_NAMES = Array.from({ length: 12 }, (_, i) =>
  words(`2000-${String(i + 1).padStart(2, "0")}-01`, { month: "long" })
);

// StatedForm is what a person types into StatedDateField.
export interface StatedForm {
  kind: StatedKind;
  day: string;
  month: string;
  year: string;
}

export function newStatedForm(): StatedForm {
  return { kind: "day", day: "", month: "", year: "" };
}

export function statedFormFrom(d: server.StatedDate): StatedForm {
  const [year = "", month = ""] = d.value.split("-");
  return { kind: d.kind as StatedKind, day: d.kind === "day" ? d.value : "", month, year };
}

// The form keeps what was typed for the other kinds, so only the chosen kind's
// fields count.
export function statedFromForm(form: StatedForm): server.StatedDate {
  const year = form.year.trim();
  switch (form.kind) {
    case "day":
      return { kind: "day", value: form.day };
    case "month":
      return { kind: "month", value: `${year}-${form.month}` };
    case "unknown":
      return { kind: "unknown", value: "" };
  }
  return { kind: form.kind, value: year };
}

export function setStatedKind(form: StatedForm, kind: StatedKind): void {
  if (form.kind === "day" && form.day) {
    const [year, month] = form.day.split("-");
    form.year = year;
    form.month = month;
  }
  form.kind = kind;
}
