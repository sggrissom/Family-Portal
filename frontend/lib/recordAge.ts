import * as server from "../server";
import { copy } from "./copy";
import { formatAgeAtMeasurement } from "./growthPercentiles";
import { isExactRecord } from "./recordTime";
import { ageTitle, photoAge } from "./sameAge";
import { diedBefore, isYearOnly, statedAgeAt } from "./statedDate";

// "short" is "5 yr 2 mo", "long" is "5 years 2 months" and to the day under
// two, and "years" drops the months from two up.
export type AgeStyle = "short" | "long" | "years";

// recordAge is what a photo or moment says about how old someone was: an age,
// "about 7" when their birth date leaves it uncertain, or nothing when it is
// unknown, the record has no one day or they had died by then. Every record's age text comes from here.
export function recordAge(
  person: server.Person,
  rt: server.RecordTime | undefined | null,
  date: string,
  style: AgeStyle = "short"
): string {
  if (person.isPregnancy || !isExactRecord(rt) || diedBefore(person, date)) return "";
  const birth = person.statedBirth;
  const age = statedAgeAt(birth, date.slice(0, 10));
  if (!age) return "";

  const t = copy.recordAge;
  if (isYearOnly(birth)) {
    const years = Math.floor(age.months / 12);
    return years > 0 ? t.about(String(years)) : t.underOne;
  }
  if (style === "long") {
    if (!age.about) return photoAge(birth.value, date);
    return age.months > 0 ? t.about(ageTitle(age.months)) : t.underOneMonth;
  }
  if (age.about) {
    return age.months > 0 ? t.about(formatAgeAtMeasurement(age.months)) : t.underOneMo;
  }
  const months =
    style === "years" && age.months >= 24 ? age.months - (age.months % 12) : age.months;
  return formatAgeAtMeasurement(months);
}
