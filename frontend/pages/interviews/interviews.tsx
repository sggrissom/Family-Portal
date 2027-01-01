import * as preact from "preact";
import * as server from "../../server";
import { Header, Footer } from "../../layout";
import { requireAuthInView } from "../../lib/authHelpers";
import { canContribute, canContributeAnywhere } from "../../lib/authCache";
import { formatLongDate, localDateString } from "../../lib/dateUtils";
import { copy } from "../../lib/copy";
import { ageYearsAt } from "../../lib/interviews";
import { ProfileImage } from "../../components/ResponsiveImage";
import { initial } from "../../components/PersonChips";
import { FamilyPicker } from "../../components/PersonPicker";
import "./interview-styles";
import { PageHeader } from "../../components/PageHeader";

const t = copy.interview.family;
const NOBODY: number[] = [];

export async function fetch(route: string, prefix: string) {
  return server.GetFamilyInterviews({ today: localDateString(new Date()) });
}

export function view(
  route: string,
  prefix: string,
  data: server.GetFamilyInterviewsResponse
): preact.ComponentChild {
  if (!requireAuthInView()) return;
  const people = data.people ?? [];
  const choices = people.map(row => ({
    id: row.person.id,
    name: row.person.name,
    extended: row.person.extended,
    row,
  }));

  return (
    <div>
      <Header isHome={false} />
      <main id="app" className="iv-page">
        <PageHeader title={t.title} lede={t.intro}>
          {canContributeAnywhere() && (
            <div className="iv-family-links">
              <a className="iv-link" href="/interview/compare">
                {copy.interview.compare.link}
              </a>
              <a className="iv-link" href="/interview/import">
                {t.pasteIn}
              </a>
              <a className="iv-link" href="/interview-questions">
                {t.editQuestions}
              </a>
            </div>
          )}
        </PageHeader>

        {people.length === 0 && <p className="iv-hint">{t.empty}</p>}

        <FamilyPicker
          pickerKey="interview-person"
          people={choices}
          selected={NOBODY}
          list={(shown, place) => {
            const rows = shown.map(choice => choice.row);
            return place === "first" ? <FirstRows rows={rows} /> : <Rows rows={rows} />;
          }}
        />
      </main>
      <Footer />
    </div>
  );
}

const Rows = ({ rows }: { rows: server.FamilyInterviewRow[] }) => (
  <ul className="iv-family">
    {rows.map(row => (
      <PersonRow key={row.person.id} row={row} />
    ))}
  </ul>
);

const FirstRows = ({ rows }: { rows: server.FamilyInterviewRow[] }) => {
  const children = rows.filter(r => r.child || r.count > 0 || r.inProgress.id > 0);
  const others = rows.filter(r => !children.includes(r));
  return (
    <>
      <Rows rows={children} />
      {others.length > 0 && (
        <details className="iv-others">
          <summary>{t.others}</summary>
          <Rows rows={others} />
        </details>
      )}
    </>
  );
};

const PersonRow = ({ row }: { row: server.FamilyInterviewRow }) => {
  const p = row.person;
  const editable = canContribute(p.familyId);
  return (
    <li className="iv-family-row">
      <a className="iv-family-who" href={`/profile/${p.id}?tab=interviews`}>
        <span className="iv-family-avatar">
          {p.profilePhotoId ? (
            <ProfileImage
              photoId={p.profilePhotoId}
              alt=""
              className="iv-family-photo"
              cropX={p.profileCropX}
              cropY={p.profileCropY}
              cropScale={p.profileCropScale}
            />
          ) : (
            initial(p.name)
          )}
        </span>
        <span>
          <strong>{p.name}</strong>
          <small className="iv-hint">
            {row.last.id
              ? t.last(
                  ageYearsAt(p.birthday, row.last.date),
                  formatLongDate(row.last.date),
                  row.count
                )
              : row.inProgress.id
                ? t.firstUnderWay
                : t.never}
          </small>
        </span>
      </a>
      <span className="iv-family-actions">
        {editable && (
          <a className="iv-link" href={`/interview/past/${p.id}`}>
            {t.typeIn}
          </a>
        )}
        {row.due && !row.inProgress.id && <span className="iv-badge">{t.due}</span>}
        {editable &&
          (row.inProgress.id ? (
            <a className="btn btn-primary btn-small" href={`/interview/${row.inProgress.id}/ask`}>
              {t.continue(row.answered, row.inProgress.questionIds.length)}
            </a>
          ) : (
            <a
              className={row.due ? "btn btn-primary btn-small" : "btn btn-secondary btn-small"}
              href={`/interview/new/${p.id}`}
            >
              {t.start}
            </a>
          ))}
      </span>
    </li>
  );
};
