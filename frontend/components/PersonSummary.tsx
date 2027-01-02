import * as preact from "preact";
import { Baby } from "lucide-preact";
import * as server from "../server";
import { personAgeNote } from "../lib/statedDate";
import { Icon } from "./Icon";
import { initial } from "./PersonChips";
import { ProfileImage } from "./ResponsiveImage";
import "./person-summary-styles";

// relation replaces how the person is related to the viewer.
export const PersonSummary = ({
  person,
  relation = person.relationship,
}: {
  person: server.Person;
  relation?: string;
}) => {
  const age = personAgeNote(person, new Date());
  return (
    <>
      <span className="person-summary-avatar" aria-hidden="true">
        {person.profilePhotoId ? (
          <ProfileImage
            photoId={person.profilePhotoId}
            alt=""
            loading="lazy"
            cropX={person.profileCropX}
            cropY={person.profileCropY}
            cropScale={person.profileCropScale}
          />
        ) : person.isPregnancy ? (
          <Icon symbol={Baby} />
        ) : (
          initial(person.name)
        )}
      </span>
      <span className="person-summary-who">
        <strong>{person.name}</strong>
        <span>
          {relation}
          {relation && age && " · "}
          {age && <span className="person-summary-age">{age}</span>}
        </span>
      </span>
    </>
  );
};
