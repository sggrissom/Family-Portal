import * as preact from "preact";
import * as server from "../server";
import { canContribute } from "../lib/authCache";
import { copy } from "../lib/copy";
import { lacksFullBirthday } from "../lib/statedDate";
import "./full-birthday-note-styles";

const listed = (names: preact.ComponentChild[]) =>
  names.map((name, i) => [i === 0 ? "" : i === names.length - 1 ? " and " : ", ", name]);

// FullBirthdayNote says who among these people is left out for want of a full
// birthday, and nothing when nobody is.
export const FullBirthdayNote = ({ people }: { people: server.Person[] }) => {
  const missing = people.filter(lacksFullBirthday);
  if (missing.length === 0) return null;
  const editable = missing.filter(p => canContribute(p.familyId));
  const others = missing.filter(p => !canContribute(p.familyId));
  const t = copy.fullBirthday;

  return (
    <p className="full-birthday-note">
      {t.why}
      {editable.length > 0 && (
        <>
          {` ${t.add} `}
          {listed(editable.map(p => <a href={`/edit-person/${p.id}`}>{p.name}</a>))}.
        </>
      )}
      {others.length > 0 && (
        <>
          {" "}
          {listed(others.map(p => p.name))} {t.none(others.length)}
        </>
      )}
    </p>
  );
};
