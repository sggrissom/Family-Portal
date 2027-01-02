import * as server from "../server";
import { formatBirthTime } from "./birthDetails";
import { copy } from "./copy";
import { statedLabel } from "./statedDate";

// The birth and death dates of someone who has died, where they say more than
// the years do.
export function lifeDetails(person: server.Person): string[] {
  const birth = person.statedBirth;
  const death = person.statedDeath;
  const exact = (d: server.StatedDate) => statedLabel(d).replace("Around", "around");
  const bornOn = birth.kind === "year" && !person.birthPlace ? "" : exact(birth);
  const diedOn = death.kind === "year" && !bornOn ? "" : exact(death);
  const time = birth.kind === "day" ? formatBirthTime(person.birthTime) : "";
  const born = bornOn || person.birthPlace ? copy.person.born(bornOn, time, person.birthPlace) : "";
  const age = /month/.test(person.age) ? person.age : person.age.replace(/ years?$/, "");
  return [
    born.charAt(0).toUpperCase() + born.slice(1),
    diedOn ? copy.death.died(diedOn, age === "< 1 month" ? "" : age) : "",
  ].filter(Boolean);
}
