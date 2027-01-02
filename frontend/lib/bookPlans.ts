import { byBirth, diedBefore, hasBirthday, statedDays } from "./statedDate";
import * as server from "../server";
import { addDays, addYears, dayOf, joinNames, monthSpan, numberWord, PRESETS } from "./book";
import { monthsOld } from "./sameAge";

export type YearKind = "calendar" | "past" | "age";

export const YEAR_KINDS: { value: YearKind; label: string }[] = [
  { value: "calendar", label: "Calendar year" },
  { value: "past", label: "Past 12 months" },
  { value: "age", label: "Year of age" },
];

export interface Period {
  start: string;
  end: string;
}

export const calendarYear = (year: number): Period => ({
  start: `${year}-01-01`,
  end: `${year + 1}-01-01`,
});

// pastYear ends tomorrow so that today is the last day covered.
export const pastYear = (today: string): Period => ({
  start: addDays(addYears(today, -1), 1),
  end: addDays(today, 1),
});

export const yearOfAge = (birthday: string, age: number): Period => ({
  start: addYears(dayOf(birthday), age),
  end: addYears(dayOf(birthday), age + 1),
});

export function ageNow(birthday: string, today: string): number {
  return Math.max(0, Math.floor(monthsOld(dayOf(birthday), today + "T00:00:00Z") / 12));
}

// A first year and a year of age are counted from an exact birthday.
export const goesByExactAge = (preset: string, yearKind: YearKind) =>
  preset === PRESETS.firstYear || (preset === PRESETS.year && yearKind === "age");

// Whether someone could have been born before a day.
export function bornBy(person: server.Person, day: string): boolean {
  const days = statedDays(person.statedBirth);
  return days === null || days.first < day;
}

export function bookPeople(
  people: server.Person[],
  today: string,
  exactAge: boolean
): server.Person[] {
  return people.filter(
    p => !p.isPregnancy && bornBy(p, addDays(today, 1)) && (!exactAge || hasBirthday(p))
  );
}

export function youngestOf(people: server.Person[]): server.Person | undefined {
  const dated = people.filter(p => statedDays(p.statedBirth)).sort(byBirth);
  return dated[dated.length - 1] ?? people[0];
}

// The most people the server takes in one book.
export const MAX_BOOK_PEOPLE = 12;

// Who is ticked in a family yearbook: the youngest immediate people who could
// have been alive that year, then the user's own choices over those.
export function yearbookPeople(
  people: server.Person[],
  year: number,
  choices: Map<number, boolean>
): number[] {
  const suggested = people
    .filter(p => !p.extended && bornBy(p, `${year + 1}-01-01`) && !diedBefore(p, `${year}-01-01`))
    .sort(
      (a, b) =>
        Number(!!statedDays(b.statedBirth)) - Number(!!statedDays(a.statedBirth)) || byBirth(b, a)
    )
    .slice(0, MAX_BOOK_PEOPLE)
    .map(p => p.id)
    .filter(id => !choices.has(id));
  const added = people.map(p => p.id).filter(id => choices.get(id));
  return [...added, ...suggested].slice(0, MAX_BOOK_PEOPLE);
}

const YEARS_BACK = 100;

// Years a book could cover, newest first. An unknown birth date allows a century.
export function yearsToOffer(people: server.Person[], today: string): number[] {
  const thisYear = parseInt(today.slice(0, 4));
  const births = people.map(p => {
    const days = statedDays(p.statedBirth);
    return days ? parseInt(days.first.slice(0, 4)) : thisYear - YEARS_BACK;
  });
  const first = Math.min(thisYear, ...births);
  return Array.from({ length: thisYear - first + 1 }, (_, i) => thisYear - i);
}

const possessive = (name: string) => (name.endsWith("s") ? `${name}'` : `${name}'s`);

export function defaultTitle(
  preset: string,
  people: server.Person[],
  period: Period,
  yearKind: YearKind,
  age: number
): string {
  const first = people[0]?.name ?? "";
  switch (preset) {
    case PRESETS.firstYear:
      return `${possessive(first)} first year`;
    case PRESETS.year:
      if (yearKind === "calendar") return `${possessive(first)} ${period.start.slice(0, 4)}`;
      if (yearKind === "age") {
        return age === 0
          ? `${possessive(first)} first year`
          : `${first} at ${numberWord(age).toLowerCase()}`;
      }
      return `${possessive(first)} year`;
    case PRESETS.familyYear:
      return `Our ${period.start.slice(0, 4)}`;
    default:
      return `${joinNames(people.map(p => p.name))}, ${monthSpan(period.start, addDays(period.end, -1))}`;
  }
}
