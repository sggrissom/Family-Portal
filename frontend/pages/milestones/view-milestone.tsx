import { Pencil, Trash2 } from "lucide-preact";
import { Icon } from "../../components/Icon";
import * as preact from "preact";
import * as rpc from "vlens/rpc";
import * as core from "vlens/core";
import * as server from "../../server";
import { Header, Footer } from "../../layout";
import { requireAuthInView } from "../../lib/authHelpers";
import { canContribute } from "../../lib/authCache";
import { getIdFromRoute } from "../../lib/routeHelpers";
import { ErrorPage } from "../../components/ErrorPage";
import { PhotoStrip } from "../../components/PhotoPicker";
import { SameAgeStrip } from "../../components/SameAgeRows";
import { getCategoryIcon, getCategoryLabel } from "../../lib/milestoneHelpers";
import { MilestoneText } from "../../components/MilestoneText";
import { formatDate, localDateString } from "../../lib/dateUtils";
import { copy } from "../../lib/copy";
import { interviewTitle } from "../../lib/interviews";
import "./view-milestone-styles";
import { recordAge } from "../../lib/recordAge";
import { isExactRecord, recordDateLabel } from "../../lib/recordTime";
import { monthsOld } from "../../lib/sameAge";
import { agedOn } from "../../lib/statedDate";
import { setPagePerson } from "../../lib/appNav";

type ViewMilestoneData = {
  milestone: server.Milestone | null;
  person: server.Person | null;
  sameAge: server.GetSameAgeResponse | null;
  matches: server.MilestoneMatch[];
  interview: server.GetInterviewResponse | null;
};

export async function fetch(
  route: string,
  prefix: string
): Promise<rpc.Response<ViewMilestoneData>> {
  const [resp, err] = await server.GetMilestone({ id: getIdFromRoute(route) || 0 });
  if (!resp) return [null, err];
  const milestone = resp.milestone;

  const [people] = await server.ListPeople({});
  const person = people?.people.find(p => p.id === milestone.personId) ?? null;

  let sameAge: server.GetSameAgeResponse | null = null;
  if (person && agedOn(person, milestone.milestoneDate) && isExactRecord(milestone.recordTime)) {
    const age = monthsOld(person.birthday, milestone.milestoneDate);
    if (age >= 0) {
      [sameAge] = await server.GetSameAge({
        includeAvailableAges: false,
        details: false,
        ageMonths: age,
        fromPersonId: person.id,
        today: localDateString(new Date()),
        immediateOnly: false,
      });
    }
  }
  if (milestone.interviewId) {
    const [interview] = await server.GetInterview({ id: milestone.interviewId });
    return [{ milestone, person, sameAge, matches: [], interview: interview ?? null }, ""];
  }
  const [matches] = await server.GetMilestoneMatches({ milestoneId: milestone.id });
  return [{ milestone, person, sameAge, matches: matches?.matches ?? [], interview: null }, ""];
}

export function view(
  route: string,
  prefix: string,
  data: ViewMilestoneData
): preact.ComponentChild {
  if (!requireAuthInView()) return;
  setPagePerson(window.location.pathname, data.milestone?.personId ?? null);

  if (!data.milestone) {
    return (
      <ErrorPage
        title="Moment Not Found"
        message={copy.milestoneDetail.notFound}
        containerClass="view-milestone-container"
      />
    );
  }

  return (
    <div>
      <Header isHome={false} />
      <main id="app" className="view-milestone-container">
        <ViewMilestonePage
          milestone={data.milestone}
          person={data.person}
          sameAge={data.sameAge}
          matches={data.matches}
          interview={data.interview}
        />
      </main>
      <Footer />
    </div>
  );
}

function goBack(event: Event) {
  if (window.history.length > 1) {
    event.preventDefault();
    window.history.back();
  }
}

async function deleteMilestone(milestone: server.Milestone) {
  if (!confirm(copy.milestoneDetail.confirmDelete(milestone.description))) return;
  const [resp, err] = await server.DeleteMilestone({ id: milestone.id });
  if (resp?.success) {
    core.replaceRoute(`/profile/${milestone.personId}`);
  } else {
    alert(err || "That moment could not be deleted.");
  }
}

function matchAge({ person, milestone }: server.MilestoneMatch): string {
  const age = recordAge(person, milestone.recordTime, milestone.milestoneDate);
  return age && ` ${copy.milestoneDetail.atAge(age)}`;
}

const ViewMilestonePage = ({
  milestone,
  person,
  sameAge,
  matches,
  interview,
}: {
  milestone: server.Milestone;
  person: server.Person | null;
  sameAge: server.GetSameAgeResponse | null;
  matches: server.MilestoneMatch[];
  interview: server.GetInterviewResponse | null;
}) => {
  const isAnswer = milestone.category === "interview";
  const age = person ? recordAge(person, milestone.recordTime, milestone.milestoneDate) : "";

  return (
    <div className="view-milestone-page">
      <a
        href={person ? `/profile/${person.id}` : "/dashboard"}
        className="back-link"
        onClick={goBack}
      >
        ← {copy.milestoneDetail.back}
      </a>

      <article className="milestone-detail">
        <div className="milestone-detail-category">
          <span aria-hidden="true">{getCategoryIcon(milestone.category)}</span>{" "}
          {getCategoryLabel(milestone.category)}
        </div>
        {isAnswer && milestone.context && (
          <p className="milestone-detail-question">{milestone.context}</p>
        )}
        <h1>
          <MilestoneText milestone={milestone} />
        </h1>
        {isAnswer && milestone.note && <p className="milestone-detail-context">{milestone.note}</p>}
        {!isAnswer && milestone.context && (
          <p className="milestone-detail-context">{milestone.context}</p>
        )}
        {interview && <InterviewContext milestone={milestone} interview={interview} />}
        <p className="milestone-detail-meta">
          {person && <a href={`/profile/${person.id}`}>{person.name}</a>}
          {age && ` · ${copy.milestoneDetail.atAge(age)}`}
          {` · ${recordDateLabel(milestone.recordTime, milestone.milestoneDate, formatDate)}`}
        </p>
        {milestone.recordedBy && (
          <p className="milestone-detail-meta">{copy.recordedBy(milestone.recordedBy)}</p>
        )}
        <PhotoStrip photoIds={milestone.photoIds} />
        {canContribute(milestone.familyId) && (
          <div className="milestone-detail-actions">
            <a href={`/edit-milestone/${milestone.id}`} className="btn btn-secondary">
              <Icon symbol={Pencil} /> {copy.milestoneDetail.edit}
            </a>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => deleteMilestone(milestone)}
            >
              <Icon symbol={Trash2} /> {copy.milestoneDetail.delete}
            </button>
          </div>
        )}
      </article>

      {matches.length > 0 && (
        <section className="milestone-matches">
          <h2>The same moment in the family</h2>
          <ul>
            {matches.map(match => (
              <li key={match.milestone.id}>
                <a href={`/milestone/${match.milestone.id}`}>
                  <strong>{match.person.name.split(" ")[0]}</strong>
                  {matchAge(match)}
                  <span className="milestone-match-text">
                    <MilestoneText milestone={match.milestone} />
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {person && (
        <SameAgeStrip
          data={sameAge}
          today={localDateString(new Date())}
          exceptPersonId={person.id}
        />
      )}
    </div>
  );
};

const InterviewContext = ({
  milestone,
  interview,
}: {
  milestone: server.Milestone;
  interview: server.GetInterviewResponse;
}) => {
  const byQuestion = new Map((interview.answers ?? []).map(a => [a.questionId, a]));
  const answered = interview.interview.questionIds
    .map(id => byQuestion.get(id))
    .filter((a): a is server.Milestone => !!a);
  const at = answered.findIndex(a => a.id === milestone.id);
  const prev = at > 0 ? answered[at - 1] : null;
  const next = at >= 0 && at < answered.length - 1 ? answered[at + 1] : null;
  return (
    <nav className="milestone-interview">
      <a href={`/interview/${interview.interview.id}`}>
        {copy.interview.answerOf(interviewTitle(interview.interview, interview.person))}
      </a>
      <span className="milestone-interview-steps">
        {prev && <a href={`/milestone/${prev.id}`}>{copy.interview.previousAnswer}</a>}
        {next && <a href={`/milestone/${next.id}`}>{copy.interview.nextAnswer}</a>}
      </span>
    </nav>
  );
};
