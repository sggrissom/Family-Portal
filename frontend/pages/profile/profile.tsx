import { Baby, BookOpen, Network, Palette, Pencil, Trophy } from "lucide-preact";
import { Icon } from "../../components/Icon";
import * as preact from "preact";
import * as vlens from "vlens";
import * as rpc from "vlens/rpc";
import * as server from "../../server";
import { Header, Footer } from "../../layout";
import { requireAuthInView } from "../../lib/authHelpers";
import { canContribute } from "../../lib/authCache";
import { openAddSheet } from "../../components/AppNav";
import { ProfileImage, ThumbnailImage } from "../../components/ResponsiveImage";
import { VideoBadge } from "../../components/VideoBadge";
import { FaceCrop } from "../../components/FaceCrop";
import { FullBirthdayNote } from "../../components/FullBirthdayNote";
import { DaySummaryList } from "../../components/DaySummaryList";
import { MilestoneText, isQuote } from "../../components/MilestoneText";
import {
  AgeChart,
  AgeSeries,
  ChartZoom,
  SERIES_COLORS,
  newChartZoom,
} from "../../components/AgeChart";
import { SegmentedControl } from "../../components/SegmentedControl";
import { initial } from "../../components/PersonChips";
import { PersonActivities } from "../activities/person";
import { InterviewsTab } from "../interviews/person-tab";
import { interviewsById, shortQuestion } from "../../lib/interviews";
import { currentVisit } from "../../lib/memories";
import { ProfileTab as Tab, PROFILE_TABS, profileTabs, shownTab } from "../../lib/profileTabs";
import { usePhotoStatus } from "../../hooks/usePhotoStatus";
import { getIdFromRoute, treePath } from "../../lib/routeHelpers";
import {
  diedBefore,
  isYearOnly,
  lastAgedDay,
  lifeYears,
  statedAgeAt,
  statedLabel,
} from "../../lib/statedDate";
import { timelineRequest } from "../../lib/photoPages";
import { summarizeDays } from "../../lib/daySummary";
import { CHILDHOOD_BIRTHDAYS } from "../../lib/history";
import { storyChapters } from "../../lib/story";
import { Metric, chartPoints, percentileBand } from "../../lib/ageChart";
import { latestOf, timeAgo } from "../../lib/checkup";
import { dueSummary } from "../../lib/familyStrip";
import { ageTitle, hasSameAgeRecords, monthsOld, sameAgePath } from "../../lib/sameAge";
import {
  ageInMonths,
  computePercentileLabel,
  formatAgeAtMeasurement,
  isValidBirthday,
} from "../../lib/growthPercentiles";
import { formatMeasurement } from "../../lib/weightFormat";
import { formatDate, formatLongDate, localDateString } from "../../lib/dateUtils";
import { lifeDetails } from "../../lib/lifeDates";
import { formatBirthTime } from "../../lib/birthDetails";
import { copy } from "../../lib/copy";
import "./profile-styles";
import { recordAge } from "../../lib/recordAge";
import { recordDateLabel } from "../../lib/recordTime";

type ProfileData = {
  person: server.GetPersonResponse;
  activities: server.GetPersonSeasonResponse;
  family: server.FamilyTimelineItem[];
  sameAge: server.GetSameAgeResponse | null;
  insights: server.GetPersonPhotoInsightsResponse;
  interviews: server.GetPersonInterviewsResponse | null;
};

const emptyInsights: server.GetPersonPhotoInsightsResponse = {
  growingUp: [],
  oftenWith: [],
  header: null,
};

const emptySeason: server.GetPersonSeasonResponse = {
  personId: 0,
  seasonId: 0,
  seasons: [],
  entries: [],
  appearances: [],
};

export async function fetch(route: string, prefix: string): Promise<rpc.Response<ProfileData>> {
  const personId = getIdFromRoute(route) || 0;
  const [[person, personErr], [activities], [family], [sameAge], [insights], [interviews]] =
    await Promise.all([
      server.GetPerson({ id: personId }),
      server.GetPersonSeason({ personId, seasonId: 0 }),
      server.GetFamilyTimeline(timelineRequest({ skipMilestones: true, skipPhotos: true })),
      server.GetSameAge({
        includeAvailableAges: false,
        details: false,
        ageMonths: null,
        fromPersonId: personId,
        today: localDateString(new Date()),
        immediateOnly: false,
      }),
      server.GetPersonPhotoInsights({ personId }),
      server.GetPersonInterviews({ personId }),
    ]);
  if (!person) return [null, personErr || "Failed to load person"];

  return rpc.ok<ProfileData>({
    person,
    activities: activities ?? { ...emptySeason, personId },
    family: family?.people ?? [],
    sameAge: sameAge?.fromPersonId === personId ? sameAge : null,
    insights: insights ?? emptyInsights,
    interviews: interviews ?? null,
  });
}

type ProfileState = {
  tab: Tab;
  metric: Metric;
  showSiblings: boolean;
  zoom: ChartZoom;
};

const useProfileState = vlens.declareHook((personId: number): ProfileState => {
  const requested = new URLSearchParams(window.location.search).get("tab");
  return {
    tab: shownTab(requested, PROFILE_TABS),
    metric: "height",
    showSiblings: true,
    zoom: newChartZoom(),
  };
});

function chooseTab(state: ProfileState, personId: number, tab: Tab) {
  state.tab = tab;
  const query = tab === "story" ? "" : `?tab=${tab}`;
  window.history.replaceState(window.history.state, "", `/profile/${personId}${query}`);
  vlens.scheduleRedraw();
}

function chooseMetric(state: ProfileState, metric: Metric) {
  state.metric = metric;
  vlens.scheduleRedraw();
}

function toggleSiblings(state: ProfileState) {
  state.showSiblings = !state.showSiblings;
  vlens.scheduleRedraw();
}

export function view(route: string, prefix: string, data: ProfileData): preact.ComponentChild {
  if (!requireAuthInView()) return;

  return (
    <div>
      <Header isHome={false} />
      <main id="app" className="profile-container">
        <ProfilePage data={data} />
      </main>
      <Footer />
    </div>
  );
}

const ProfilePage = ({ data }: { data: ProfileData }) => {
  const person = data.person.person;
  const state = useProfileState(person.id);
  const today = localDateString(new Date());
  const hasBirthday = isValidBirthday(person.birthday) && !person.isPregnancy;
  const quotes = (data.person.milestones ?? []).filter(isQuote);
  const artwork = (data.person.milestones ?? []).filter(m => m.category === "artwork");
  const tabs = profileTabs({
    isPregnancy: person.isPregnancy,
    hasBirthday,
    quotes: quotes.length,
    artwork: artwork.length,
    interviews: data.interviews?.interviews.length ?? 0,
    measurements: (data.person.growthData ?? []).length,
    seasons: (data.activities.seasons ?? []).length,
  });
  const tab = shownTab(state.tab, tabs);

  return (
    <div className="profile-page">
      <ProfileHeader person={person} fallback={data.insights.header} />

      {hasBirthday && (
        <Snapshot
          person={person}
          growth={data.person.growthData ?? []}
          sameAge={data.sameAge}
          activities={data.activities}
          today={today}
          onShowActivities={() => chooseTab(state, person.id, "activities")}
        />
      )}

      <div className="profile-tabs" role="tablist" aria-label={person.name}>
        {tabs.map(t => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={t === tab ? "true" : "false"}
            className={t === tab ? "profile-tab active" : "profile-tab"}
            onClick={() => chooseTab(state, person.id, t)}
          >
            {copy.person.tabs[t]}
          </button>
        ))}
      </div>

      <div className="profile-tab-panel" role="tabpanel">
        {tab === "story" && (
          <StoryTab
            data={data}
            today={today}
            onShowTab={tab => chooseTab(state, person.id, tab)}
            onShowTimeline={() => {
              chooseTab(state, person.id, "photos");
              requestAnimationFrame(() => {
                const heading = document.getElementById("growing-up-heading");
                heading?.focus({ preventScroll: true });
                heading?.scrollIntoView({ block: "start" });
              });
            }}
          />
        )}
        {tab === "quotes" && <QuotesTab person={person} quotes={quotes} />}
        {tab === "artwork" && <ArtworkTab person={person} artwork={artwork} />}
        {tab === "interviews" && data.interviews && <InterviewsTab bundle={data.interviews} />}
        {tab === "photos" && (
          <PhotosTab person={person} photos={data.person.photos ?? []} insights={data.insights} />
        )}
        {tab === "growth" && <GrowthTab data={data} state={state} />}
        {tab === "activities" && (
          <PersonActivities
            data={{ season: data.activities, people: data.family.map(item => item.person) }}
          />
        )}
      </div>
    </div>
  );
};

function ageLine(person: server.Person): string {
  if (person.died) return lifeYears(person);
  if (person.isPregnancy) return dueSummary(person.birthday, new Date());
  const birth = person.statedBirth;
  const full = birth.kind === "day";
  const date = full
    ? formatLongDate(person.birthday)
    : isYearOnly(birth)
      ? birth.value
      : statedLabel(birth);
  const time = full ? formatBirthTime(person.birthTime) : "";
  const born = date || person.birthPlace ? copy.person.born(date, time, person.birthPlace) : "";
  const age = statedAgeAt(birth, localDateString(new Date()));
  if (!age || isYearOnly(birth)) return born.charAt(0).toUpperCase() + born.slice(1);
  const { months, about } = age;
  const title = ageTitle(months >= 216 ? months - (months % 12) : months);
  return `${about && months > 0 ? `About ${title}` : title} · ${born}`;
}

const LifeDetails = ({ parts }: { parts: string[] }) =>
  parts.length === 0 ? null : (
    <p className="profile-age profile-life">
      {parts.map(part => (
        <span key={part}>{part}</span>
      ))}
    </p>
  );

const ProfileHeader = ({
  person,
  fallback,
}: {
  person: server.Person;
  fallback: server.PortraitPhoto | null;
}) => {
  const photoStatus = usePhotoStatus();
  return (
    <header className="profile-header">
      <span className="profile-avatar">
        {person.profilePhotoId ? (
          <ProfileImage
            photoId={person.profilePhotoId}
            alt={`${person.name}'s profile photo`}
            className="profile-photo"
            loading="eager"
            fetchpriority="high"
            status={photoStatus.getStatus(person.profilePhotoId)}
            cropX={person.profileCropX}
            cropY={person.profileCropY}
            cropScale={person.profileCropScale}
          />
        ) : fallback ? (
          <FaceCrop
            photoId={fallback.photoId}
            box={fallback.box}
            size={84}
            alt={`${person.name}, from a recent photo`}
            className="profile-face"
          />
        ) : (
          <span className="profile-initial">
            {person.isPregnancy ? <Icon symbol={Baby} /> : initial(person.name)}
          </span>
        )}
      </span>
      <div className="profile-info">
        <h1>{person.name}</h1>
        <p className="profile-age">
          {person.relationship && (
            <span className="profile-relationship">{person.relationship} · </span>
          )}
          {ageLine(person)}
        </p>
        {person.died && <LifeDetails parts={lifeDetails(person)} />}
      </div>
      <div className="profile-actions">
        {canContribute(person.familyId) && (
          <a href={`/edit-person/${person.id}`} className="btn btn-secondary">
            <Icon symbol={Pencil} /> Edit
          </a>
        )}
        <a href="/books" className="btn btn-secondary">
          <Icon symbol={BookOpen} /> Books
        </a>
        <a href={treePath(person.id)} className="btn btn-secondary">
          <Icon symbol={Network} /> {copy.tree.open}
        </a>
        {canContribute(person.familyId) && (
          <button
            type="button"
            className="btn btn-primary profile-add-button"
            onClick={openAddSheet}
          >
            + {copy.nav.add}
          </button>
        )}
      </div>
    </header>
  );
};

const Sparkline = ({ values }: { values: number[] }) => {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(max - min, 1e-6);
  const points = values
    .map((v, i) => `${(i / (values.length - 1)) * 80},${20 - ((v - min) / span) * 18 - 1}`)
    .join(" ");
  return (
    <svg className="sparkline" viewBox="0 0 80 20" aria-hidden="true">
      <polyline points={points} />
    </svg>
  );
};

function isActive(season: server.SeasonSummary, today: string): boolean {
  const start = season.startDate.slice(0, 10);
  const end = season.endDate.slice(0, 10);
  const open = !end || end.startsWith("0001");
  return start <= today && (open || end >= today);
}

const STALE_METRIC_MONTHS = 12;

const Snapshot = ({
  person,
  growth,
  sameAge,
  activities,
  today,
  onShowActivities,
}: {
  person: server.Person;
  growth: server.GrowthData[];
  sameAge: server.GetSameAgeResponse | null;
  activities: server.GetPersonSeasonResponse;
  today: string;
  onShowActivities: () => void;
}) => {
  const now = new Date();
  const metrics: { metric: Metric; type: server.MeasurementType; label: string }[] = [
    { metric: "height", type: server.Height, label: copy.measurement.height },
    { metric: "weight", type: server.Weight, label: copy.measurement.weight },
  ];
  const readings = metrics
    .map(m => ({ ...m, record: latestOf(growth, m.type) }))
    .filter(m => m.record);
  const lastMeasured = readings
    .map(m => m.record!.measurementDate)
    .sort()
    .pop();
  const latest = readings.filter(
    m => monthsOld(m.record!.measurementDate, lastMeasured!) <= STALE_METRIC_MONTHS
  );
  const sibling = (sameAge?.rows ?? []).find(r => r.person.id !== person.id && r.height);
  const seasons = (activities.seasons ?? []).filter(s => isActive(s, today));

  if (latest.length === 0 && seasons.length === 0) return null;

  return (
    <section className="profile-snapshot">
      {latest.map(({ metric, label, record }) => {
        const g = record!;
        const age = monthsOld(person.birthday, g.measurementDate);
        const pct =
          age <= 240 && !diedBefore(person, g.measurementDate)
            ? computePercentileLabel(
                g.value,
                g.unit,
                ageInMonths(person.birthday, g.measurementDate),
                person.gender,
                metric
              )
            : null;
        return (
          <a key={metric} href={`/view-growth/${g.id}`} className="snapshot-row">
            <span className="snapshot-label">{label}</span>
            <strong>{formatMeasurement(g.value, g.unit, age)}</strong>
            {pct && <span className="snapshot-pct">{pct}</span>}
            <Sparkline values={chartPoints(growth, person, metric).map(p => p.value)} />
          </a>
        );
      })}
      {lastMeasured && (
        <p className="snapshot-note">
          {copy.person.measured(
            person.died ? formatDate(lastMeasured) : timeAgo(lastMeasured, now)
          )}
          {sibling?.height &&
            ` · ${copy.person.siblingThen(
              sibling.person.name.split(" ")[0],
              formatMeasurement(
                sibling.height.value,
                sibling.height.unit,
                monthsOld(sibling.person.birthday, sibling.height.measurementDate)
              )
            )}`}
        </p>
      )}
      {seasons.map(season => {
        const entries = (activities.entries ?? []).filter(e => e.entry.seasonId === season.id);
        const next = (activities.appearances ?? [])
          .filter(a => a.entry.seasonId === season.id && a.event.startDate.slice(0, 10) >= today)
          .sort((a, b) => a.event.startDate.localeCompare(b.event.startDate))[0];
        return (
          <button
            key={season.id}
            type="button"
            className="snapshot-season"
            onClick={onShowActivities}
          >
            <Icon symbol={Trophy} /> {season.name} · {copy.person.entries(entries.length)}
            {next && ` · ${copy.person.next(next.event.name)}`}
          </button>
        );
      })}
    </section>
  );
};

const StoryTab = ({
  data,
  today,
  onShowTab,
  onShowTimeline,
}: {
  data: ProfileData;
  today: string;
  onShowTab: (tab: Tab) => void;
  onShowTimeline: () => void;
}) => {
  const person = data.person.person;
  const comparable = data.family.some(
    item =>
      item.person.id !== person.id &&
      !item.person.isPregnancy &&
      isValidBirthday(item.person.birthday)
  );
  const days = summarizeDays(
    {
      photos: (data.person.photos ?? []).map(image => ({
        image,
        people: [],
        similar: [],
        match: null,
        clipCount: 0,
      })),
      growth: data.person.growthData ?? [],
      milestones: data.person.milestones ?? [],
      appearances: (data.activities.appearances ?? []).map(detail => ({
        detail,
        personIds: [person.id],
      })),
    },
    [person],
    isValidBirthday(person.birthday) && !person.isPregnancy
      ? {
          from: person.birthday.slice(0, 10),
          to: today,
          maxAge: CHILDHOOD_BIRTHDAYS,
          fromFirstRecord: true,
        }
      : undefined
  );

  if (days.length === 0) {
    return <p className="profile-empty">{copy.person.nothingYet(person.name.split(" ")[0])}</p>;
  }

  const interviews = interviewsById(data.person.interviews);
  const chapters = storyChapters(days, person);

  return (
    <div className="story">
      <ProfileHighlights data={data} onShowTab={onShowTab} onShowTimeline={onShowTimeline} />
      {chapters.map(chapter => (
        <section key={chapter.title} className="story-chapter">
          <div className="story-chapter-head">
            {chapter.title && <h2>{chapter.title}</h2>}
            {chapter.grew && <span className="story-grew">{chapter.grew}</span>}
            {comparable && chapter.age !== null && (
              <a
                className="story-same-age"
                href={sameAgePath(Math.max(chapter.age * 12, 6), person.id, "details")}
              >
                {copy.person.othersAtAge(chapter.age)}
              </a>
            )}
          </div>
          <DaySummaryList
            days={chapter.days}
            people={[person]}
            today={today}
            subjectId={person.id}
            interviews={interviews}
          />
        </section>
      ))}
    </div>
  );
};

function visitPick<T>(list: T[], personId: number): T | undefined {
  return list.length > 0 ? list[(currentVisit().seed + personId) % list.length] : undefined;
}

const ProfileHighlights = ({
  data,
  onShowTab,
  onShowTimeline,
}: {
  data: ProfileData;
  onShowTab: (tab: Tab) => void;
  onShowTimeline: () => void;
}) => {
  const person = data.person.person;
  const name = firstName(person.name);
  const milestones = data.person.milestones ?? [];
  const quotes = milestones.filter(isQuote);
  const quote = visitPick(quotes, person.id);
  const artwork = milestones.filter(m => m.category === "artwork" && (m.photoIds ?? []).length);
  const answers = milestones.filter(m => m.interviewId > 0 && m.description.trim());
  const latest = answers.reduce((max, m) => (m.milestoneDate > max ? m.milestoneDate : max), "");
  const answer = visitPick(
    answers.filter(m => m.milestoneDate === latest),
    person.id
  );
  const growingUp = data.insights.growingUp.length > 1;
  const sameAge = data.sameAge;
  const others = (sameAge?.rows ?? []).filter(
    r => r.person.id !== person.id && hasSameAgeRecords(r)
  );

  if (!growingUp && !quote && !answer && artwork.length === 0 && others.length === 0) return null;

  const showTab = (tab: Tab) => (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onShowTab(tab);
    window.scrollTo({ top: 0 });
  };

  return (
    <section className="profile-highlights" aria-label={copy.person.highlights}>
      {growingUp && (
        <GrowingUpPreview
          person={person}
          portraits={data.insights.growingUp}
          onShowTimeline={onShowTimeline}
        />
      )}
      {quote && (
        <div className="highlight-card">
          <h3>{copy.person.theySaid(name)}</h3>
          <a href={`/milestone/${quote.id}`} className="highlight-quote">
            <MilestoneText milestone={quote} />
          </a>
          <small>{recordDateLabel(quote.recordTime, quote.milestoneDate, formatDate)}</small>
          <a href={`/profile/${person.id}?tab=quotes`} onClick={showTab("quotes")}>
            {copy.person.allQuotes(quotes.length)}
          </a>
        </div>
      )}
      {answer && (
        <div className="highlight-card">
          <h3>{copy.person.fromInterview}</h3>
          <span className="highlight-question">{shortQuestion(answer.context)}</span>
          <a href={`/interview/${answer.interviewId}`} className="highlight-answer">
            {answer.description}
          </a>
          <small>{recordDateLabel(answer.recordTime, answer.milestoneDate, formatDate)}</small>
          <a href={`/profile/${person.id}?tab=interviews`} onClick={showTab("interviews")}>
            {copy.person.allInterviews}
          </a>
        </div>
      )}
      {artwork.length > 0 && (
        <div className="highlight-card">
          <h3>{copy.person.tabs.artwork}</h3>
          <div className="highlight-artwork">
            {artwork.slice(0, 3).map(piece => (
              <a key={piece.id} href={`/milestone/${piece.id}`}>
                <ThumbnailImage photoId={piece.photoIds![0]} alt={piece.description} />
              </a>
            ))}
          </div>
          <a href={`/profile/${person.id}?tab=artwork`} onClick={showTab("artwork")}>
            {copy.person.artworkCount(artwork.length)}
          </a>
        </div>
      )}
      {sameAge && others.length > 0 && (
        <SameAgeCard personId={person.id} ageMonths={sameAge.ageMonths} rows={others} />
      )}
    </section>
  );
};

function sameAgeSummary(row: server.SameAgeRow): string {
  const photos = (row.photoIds ?? []).length;
  const moments = (row.milestones ?? []).length;
  const parts = [
    photos > 0 && copy.person.photoCount(photos),
    moments > 0 && copy.person.momentCount(moments),
  ].filter((p): p is string => !!p);
  if (parts.length === 0 && (row.height || row.weight)) parts.push(copy.person.measuredThen);
  return parts.join(" · ");
}

const SameAgeCard = ({
  personId,
  ageMonths,
  rows,
}: {
  personId: number;
  ageMonths: number;
  rows: server.SameAgeRow[];
}) => (
  <div className="highlight-card same-age-card">
    <h3>{copy.sameAge.atThisAge(ageTitle(ageMonths))}</h3>
    <ul className="same-age-card-people">
      {rows.slice(0, 4).map(row => {
        const portrait = row.portraits?.[0];
        const photoId = row.photoIds?.[0];
        return (
          <li key={row.person.id}>
            {portrait ? (
              <FaceCrop
                photoId={portrait.photoId}
                box={portrait.box}
                size={36}
                alt=""
                className="same-age-card-thumb"
              />
            ) : photoId ? (
              <ThumbnailImage photoId={photoId} alt="" className="same-age-card-thumb" />
            ) : (
              <span className="same-age-card-thumb same-age-card-initial">
                {initial(row.person.name)}
              </span>
            )}
            <span>
              <strong>{firstName(row.person.name)}</strong>
              <small>{sameAgeSummary(row)}</small>
            </span>
          </li>
        );
      })}
    </ul>
    <a
      href={sameAgePath(
        ageMonths,
        personId,
        "details",
        rows.some(r => r.person.extended)
      )}
    >
      {copy.sameAge.seeAll}
    </a>
  </div>
);

const QuotesTab = ({ person, quotes }: { person: server.Person; quotes: server.Milestone[] }) => {
  if (quotes.length === 0) {
    return <p className="profile-empty">{copy.person.noQuotes(firstName(person.name))}</p>;
  }
  const sorted = [...quotes].sort((a, b) => a.milestoneDate.localeCompare(b.milestoneDate));
  return (
    <div className="profile-quotes">
      {sorted.map(quote => {
        const age = recordAge(person, quote.recordTime, quote.milestoneDate);
        return (
          <a key={quote.id} href={`/milestone/${quote.id}`} className="profile-quote">
            <blockquote>
              <MilestoneText milestone={quote} />
            </blockquote>
            {quote.context && <p className="profile-quote-context">{quote.context}</p>}
            <small className="profile-quote-when">
              {age && `${age} · `}
              {recordDateLabel(quote.recordTime, quote.milestoneDate, formatDate)}
            </small>
          </a>
        );
      })}
    </div>
  );
};

const ArtworkTab = ({
  person,
  artwork,
}: {
  person: server.Person;
  artwork: server.Milestone[];
}) => {
  if (artwork.length === 0) {
    return <p className="profile-empty">{copy.person.noArtwork(firstName(person.name))}</p>;
  }
  const sorted = [...artwork].sort((a, b) => b.milestoneDate.localeCompare(a.milestoneDate));
  return (
    <div className="profile-artwork">
      {sorted.map(piece => {
        const age = recordAge(person, piece.recordTime, piece.milestoneDate);
        const cover = piece.photoIds?.[0];
        const more = (piece.photoIds?.length ?? 0) - 1;
        return (
          <a key={piece.id} href={`/milestone/${piece.id}`} className="profile-artwork-piece">
            <div className="profile-artwork-frame">
              {cover ? (
                <ThumbnailImage photoId={cover} alt={piece.description} />
              ) : (
                <span aria-hidden="true">
                  <Icon symbol={Palette} />
                </span>
              )}
              {more > 0 && <span className="profile-artwork-more">+{more}</span>}
            </div>
            <span className="profile-artwork-title">{piece.description}</span>
            <small className="profile-artwork-when">
              {age || recordDateLabel(piece.recordTime, piece.milestoneDate, formatDate)}
            </small>
          </a>
        );
      })}
    </div>
  );
};

const firstName = (name: string) => name.split(" ")[0];

const timelineLabel = (person: server.Person, portrait: server.PortraitPhoto) =>
  recordAge(person, null, portrait.date, "years") || String(portrait.year);

// Spread the preview across the whole timeline, including its first and last photos.
const GrowingUpPreview = ({
  person,
  portraits,
  onShowTimeline,
}: {
  person: server.Person;
  portraits: server.PortraitPhoto[];
  onShowTimeline: () => void;
}) => {
  if (portraits.length < 2) return null;
  const count = Math.min(5, portraits.length);
  const picks = Array.from(
    { length: count },
    (_, i) => portraits[Math.round((i * (portraits.length - 1)) / (count - 1))]
  );
  return (
    <section className="growing-up-preview highlight-card" aria-label={copy.person.growingUp}>
      <h3>{copy.person.growingUp}</h3>
      <a
        className="growing-up-preview-link"
        href={`/profile/${person.id}?tab=photos`}
        onClick={e => {
          if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          e.stopPropagation();
          onShowTimeline();
        }}
      >
        <div className="growing-up-strip">
          {picks.map(portrait => (
            <span key={portrait.photoId} className="growing-up-item">
              <FaceCrop photoId={portrait.photoId} box={portrait.box} size={48} alt="" />
              <span>{timelineLabel(person, portrait)}</span>
            </span>
          ))}
        </div>
        <span className="growing-up-preview-more">{copy.person.seeGrowingUp}</span>
      </a>
    </section>
  );
};

const PhotosTab = ({
  person,
  photos,
  insights,
}: {
  person: server.Person;
  photos: server.Image[];
  insights: server.GetPersonPhotoInsightsResponse;
}) => {
  const sorted = [...photos].sort((a, b) => b.photoDate.localeCompare(a.photoDate));
  if (sorted.length === 0) {
    return <p className="profile-empty">{copy.person.noPhotos}</p>;
  }
  return (
    <div className="profile-photos">
      {insights.growingUp.length > 1 && (
        <section className="profile-growing-up">
          <h3 id="growing-up-heading" tabIndex={-1}>
            {copy.person.growingUp}
          </h3>
          <div className="growing-up-strip">
            {insights.growingUp.map(portrait => (
              <a
                key={portrait.photoId}
                href={`/view-photo/${portrait.photoId}?person=${person.id}`}
                className="growing-up-item"
              >
                <FaceCrop photoId={portrait.photoId} box={portrait.box} size={88} alt="" />
                <span>{timelineLabel(person, portrait)}</span>
              </a>
            ))}
          </div>
        </section>
      )}
      {insights.oftenWith.length > 0 && (
        <section className="profile-often-with">
          <h3>{copy.person.oftenWith}</h3>
          <div className="often-with-chips">
            {insights.oftenWith.map(w => (
              <a
                key={w.person.id}
                className="often-with-chip"
                href={`/photos?q=${encodeURIComponent(`${firstName(person.name)} ${firstName(w.person.name)}`)}`}
              >
                {w.person.name}
                <span className="often-with-count">{w.count}</span>
              </a>
            ))}
          </div>
        </section>
      )}
      <a href={`/photos?people=${person.id}`} className="profile-photos-open">
        {copy.person.openInPhotos}
      </a>
      <div className="profile-photo-grid">
        {sorted.map(photo => (
          <a
            key={photo.id}
            href={`/view-photo/${photo.id}`}
            aria-label={photo.title}
            className="has-video-badge"
          >
            <ThumbnailImage photoId={photo.id} alt={photo.title} />
            <VideoBadge image={photo} />
          </a>
        ))}
      </div>
    </div>
  );
};

const CHILD_MONTHS = 18 * 12;

const GrowthTab = ({ data, state }: { data: ProfileData; state: ProfileState }) => {
  const person = data.person.person;
  const growth = data.person.growthData ?? [];
  const dated = isValidBirthday(person.birthday);
  const nowMonths = monthsOld(person.birthday, lastAgedDay(person, localDateString(new Date())));

  const siblings = data.family.filter(
    item =>
      item.person.id !== person.id &&
      !item.person.isPregnancy &&
      isValidBirthday(item.person.birthday) &&
      monthsOld(item.person.birthday, lastAgedDay(item.person, localDateString(new Date()))) <
        CHILD_MONTHS
  );

  const main: AgeSeries = {
    key: person.id,
    label: person.name.split(" ")[0],
    color: SERIES_COLORS[0],
    points: chartPoints(growth, person, state.metric),
  };
  const others: AgeSeries[] = state.showSiblings
    ? siblings.map((item, i) => ({
        key: item.person.id,
        label: item.person.name.split(" ")[0],
        color: SERIES_COLORS[(i + 1) % SERIES_COLORS.length],
        points: chartPoints(item.growthData ?? [], item.person, state.metric),
        faint: true,
      }))
    : [];
  const maxAge = Math.max(nowMonths + 1, 12);
  for (const series of others) {
    series.points = series.points.filter(p => p.ageMonths <= maxAge);
  }
  const shown = others.filter(s => s.points.length > 0);
  const band = nowMonths <= 240 ? percentileBand(person.gender, state.metric, 0, maxAge) : [];

  const records = [...growth].sort((a, b) => b.measurementDate.localeCompare(a.measurementDate));

  return (
    <div className="profile-growth">
      <div className="profile-growth-controls">
        {dated && (
          <SegmentedControl
            label={copy.person.metric}
            options={[
              { value: "height", label: copy.measurement.height },
              { value: "weight", label: copy.measurement.weight },
            ]}
            value={state.metric}
            onChange={vlens.cachePartial(chooseMetric, state)}
          />
        )}
        {dated && siblings.length > 0 && (
          <label className="profile-growth-toggle">
            <input
              type="checkbox"
              checked={state.showSiblings}
              onChange={vlens.cachePartial(toggleSiblings, state)}
            />
            {copy.person.showSiblings}
          </label>
        )}
        {canContribute(person.familyId) && (
          <a
            href={`/add-growth/${person.id}`}
            className={person.died ? "btn btn-secondary" : "btn btn-primary"}
          >
            {person.died ? copy.person.addMeasurement : copy.person.measure}
          </a>
        )}
      </div>

      {!dated ? (
        <FullBirthdayNote people={[person]} />
      ) : main.points.length === 0 ? (
        <p className="profile-empty">{copy.person.noMeasurements}</p>
      ) : (
        <AgeChart
          series={[main, ...shown]}
          metric={state.metric}
          band={band}
          label={`${person.name} ${state.metric}`}
          zoom={state.zoom}
        />
      )}

      {records.length > 0 && (
        <ul className="profile-measurements">
          {records.map(g => {
            const age = dated ? monthsOld(person.birthday, g.measurementDate) : null;
            const metric: Metric = g.measurementType === server.Height ? "height" : "weight";
            const pct =
              age !== null && age >= 0 && age <= 240 && !diedBefore(person, g.measurementDate)
                ? computePercentileLabel(
                    g.value,
                    g.unit,
                    ageInMonths(person.birthday, g.measurementDate),
                    person.gender,
                    metric
                  )
                : null;
            return (
              <li key={g.id}>
                <a href={`/view-growth/${g.id}`}>
                  <span className="measurement-date">{formatDate(g.measurementDate)}</span>
                  <span className="measurement-kind">
                    {metric === "height" ? copy.measurement.height : copy.measurement.weight}
                  </span>
                  <strong>{formatMeasurement(g.value, g.unit, age)}</strong>
                  {pct && <span className="snapshot-pct">{pct}</span>}
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
