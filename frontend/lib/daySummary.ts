import * as server from "../server";
import { isRealDate } from "./dateUtils";
import { InterviewGroup, groupInterviewAnswers } from "./interviews";
import { isExactRecord, recordGroupLabel } from "./recordTime";
import { diedBefore } from "./statedDate";

export interface PhotoGroup {
  count: number;
  photoIds: number[];
  personIds: number[];
}

export interface Checkup {
  personId: number;
  height: server.GrowthData | null;
  weight: server.GrowthData | null;
}

export interface Birthday {
  personId: number;
  age: number;
}

export interface DayEvent {
  event: server.EventSummary;
  appearances: server.TimelineAppearance[];
}

export interface DaySummary {
  day: string;
  period: string;
  periodFrom: string;
  periodTo: string;
  birthdays: Birthday[];
  milestones: server.Milestone[];
  interviews: InterviewGroup[];
  events: DayEvent[];
  checkups: Checkup[];
  photos: PhotoGroup | null;
}

export interface DayRecords {
  photos: server.PhotoWithPeople[];
  growth: server.GrowthData[];
  milestones: server.Milestone[];
  appearances?: server.TimelineAppearance[];
}

const MOSAIC_SIZE = 4;

export function dayKey(date: string): string {
  const parsed = new Date(date);
  return isNaN(parsed.getTime()) ? "" : parsed.toISOString().slice(0, 10);
}

function eachDay(from: string, to: string): string[] {
  const days: string[] = [];
  const cursor = new Date(from + "T00:00:00Z");
  const end = new Date(to + "T00:00:00Z");
  while (cursor <= end) {
    days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

export function birthdaysBetween(
  people: server.Person[],
  from: string,
  to: string,
  maxAge = Infinity
): Map<string, Birthday[]> {
  const byDay = new Map<string, Birthday[]>();
  for (const day of eachDay(from, to)) {
    const [year, month, date] = day.split("-").map(Number);
    for (const person of people) {
      if (person.isPregnancy || !isRealDate(person.birthday)) continue;
      const born = new Date(person.birthday);
      const age = year - born.getUTCFullYear();
      if (age <= 0 || age > maxAge) continue;
      if (born.getUTCMonth() + 1 !== month || born.getUTCDate() !== date) continue;
      if (diedBefore(person, day)) continue;
      const list = byDay.get(day) ?? [];
      list.push({ personId: person.id, age });
      byDay.set(day, list);
    }
  }
  return byDay;
}

export function summarizeDays(
  records: DayRecords,
  people: server.Person[],
  range?: { from: string; to: string; maxAge?: number; fromFirstRecord?: boolean }
): DaySummary[] {
  const days = new Map<string, DaySummary>();
  const periods = new Map<string, DaySummary>();
  const summary = (day: string, period?: Omit<Place, "key">) => {
    const map = period ? periods : days;
    const key = period ? `${period.day}|${period.periodTo}|${period.period}` : day;
    let found = map.get(key);
    if (!found) {
      found = {
        day,
        period: "",
        periodFrom: "",
        periodTo: "",
        ...period,
        birthdays: [],
        milestones: [],
        interviews: [],
        events: [],
        checkups: [],
        photos: null,
      };
      map.set(key, found);
    }
    return found;
  };
  const place = (rt: server.RecordTime | undefined, date: string) => {
    if (isExactRecord(rt)) return summary(dayKey(date));
    const p = periodOf(rt!);
    return summary(p.day, p);
  };

  const { groups, loose } = groupInterviewAnswers(records.milestones);
  for (const milestone of loose) {
    if (isExactRecord(milestone.recordTime) && !dayKey(milestone.milestoneDate)) continue;
    place(milestone.recordTime, milestone.milestoneDate).milestones.push(milestone);
  }
  for (const group of groups) {
    const day = dayKey(group.date);
    if (day) summary(day).interviews.push(group);
  }

  for (const appearance of records.appearances ?? []) {
    const { detail } = appearance;
    const occurred = new Date(detail.appearance.occurredAt);
    const day = dayKey(
      occurred.getUTCFullYear() > 1900 ? detail.appearance.occurredAt : detail.event.startDate
    );
    if (!day) continue;
    const events = summary(day).events;
    let group = events.find(e => e.event.id === detail.event.id);
    if (!group) {
      group = { event: detail.event, appearances: [] };
      events.push(group);
    }
    group.appearances.push(appearance);
  }

  const newestFirst = (a: server.GrowthData, b: server.GrowthData) =>
    b.measurementDate.localeCompare(a.measurementDate) || b.id - a.id;
  for (const growth of [...records.growth].sort(newestFirst)) {
    const day = dayKey(growth.measurementDate);
    if (!day) continue;
    const checkups = summary(day).checkups;
    let checkup = checkups.find(c => c.personId === growth.personId);
    if (!checkup) {
      checkup = { personId: growth.personId, height: null, weight: null };
      checkups.push(checkup);
    }
    const slot = growth.measurementType === server.Height ? "height" : "weight";
    if (!checkup[slot]) checkup[slot] = growth;
  }

  const photosNewestFirst = [...records.photos].sort(
    (a, b) => b.image.photoDate.localeCompare(a.image.photoDate) || b.image.id - a.image.id
  );
  for (const { image, people: inPhoto } of photosNewestFirst) {
    if (isExactRecord(image.recordTime) && !dayKey(image.photoDate)) continue;
    const entry = place(image.recordTime, image.photoDate);
    entry.photos ??= { count: 0, photoIds: [], personIds: [] };
    entry.photos.count++;
    if (entry.photos.photoIds.length < MOSAIC_SIZE) entry.photos.photoIds.push(image.id);
    for (const person of inPhoto ?? []) {
      if (!entry.photos.personIds.includes(person.id)) entry.photos.personIds.push(person.id);
    }
  }

  const start = range?.fromFirstRecord ? [...days.keys()].sort()[0] : range?.from;
  if (range && start) {
    const from = start > range.from ? start : range.from;
    for (const [day, birthdays] of birthdaysBetween(people, from, range.to, range.maxAge)) {
      summary(day).birthdays = birthdays;
    }
  }

  return [...days.values(), ...periods.values()].sort(
    (a, b) => b.day.localeCompare(a.day) || a.period.localeCompare(b.period)
  );
}

interface Place {
  day: string;
  period: string;
  periodFrom: string;
  periodTo: string;
}

function periodOf(rt: server.RecordTime): Place {
  if (!rt.resolved) return { day: "", period: "Date unknown", periodFrom: "", periodTo: "" };
  const last = new Date(rt.end + "T00:00:00Z");
  last.setUTCDate(last.getUTCDate() - 1);
  return {
    day: rt.start,
    period: recordGroupLabel(rt),
    periodFrom: rt.start,
    periodTo: last.toISOString().slice(0, 10),
  };
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function dayLabel(day: string, today: string): string {
  const date = new Date(day + "T00:00:00Z");
  const diff = Math.round((new Date(today + "T00:00:00Z").getTime() - date.getTime()) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  const label = `${WEEKDAYS[date.getUTCDay()]}, ${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
  return date.getUTCFullYear() === new Date(today + "T00:00:00Z").getUTCFullYear()
    ? label
    : `${label}, ${date.getUTCFullYear()}`;
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export interface MonthGroup {
  month: string;
  label: string;
  days: DaySummary[];
}

export function groupByMonth(days: DaySummary[]): MonthGroup[] {
  const groups: MonthGroup[] = [];
  const labeled = new Set<string>();
  let openMonth = "";
  for (const day of days) {
    if (day.period && day.periodFrom.slice(0, 7) !== day.periodTo.slice(0, 7)) {
      groups.push({ month: `${day.day.slice(0, 7)}|${groups.length}`, label: "", days: [day] });
      openMonth = "";
      continue;
    }
    const month = day.day.slice(0, 7);
    if (openMonth !== month) {
      const [year, m] = month.split("-").map(Number);
      const repeat = labeled.has(month);
      labeled.add(month);
      groups.push({
        month: repeat ? `${month}|${groups.length}` : month,
        label: repeat ? "" : `${MONTH_NAMES[m - 1]} ${year}`,
        days: [],
      });
      openMonth = month;
    }
    groups[groups.length - 1].days.push(day);
  }
  return groups;
}
