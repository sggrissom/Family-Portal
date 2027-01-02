import * as preact from "preact";
import * as vlens from "vlens";
import * as rpc from "vlens/rpc";
import * as server from "../../server";
import { Header, Footer } from "../../layout";
import { requireAuthInView } from "../../lib/authHelpers";
import { FullBirthdayNote } from "../../components/FullBirthdayNote";
import { SameAgeRows } from "../../components/SameAgeRows";
import { SameAgePortraits } from "../../components/SameAgePortraits";
import { localDateString } from "../../lib/dateUtils";
import { copy } from "../../lib/copy";
import {
  AGE_SHORTCUTS,
  ageHeading,
  ageTitle,
  hasSameAgeRecords,
  nearbyRecordedAge,
  parseAgeParam,
  parseFamilyParam,
  parseViewParam,
  sameAgePath,
  type SameAgeView,
} from "../../lib/sameAge";
import {
  notCompared,
  sameAgeNavigation,
  selectFamily,
  selectSameAge,
  type SameAgeNavigation,
} from "../../lib/sameAgeNavigation";
import "./same-age-styles";
import { PageHeader } from "../../components/PageHeader";

function routeParams(route: string) {
  return new URLSearchParams(route.split("?")[1] ?? "");
}

function fromParam(params: URLSearchParams): number {
  return parseInt(params.get("from") ?? "") || 0;
}

type SameAgeData = { sameAge: server.GetSameAgeResponse; people: server.Person[] };

export async function fetch(route: string, prefix: string): Promise<rpc.Response<SameAgeData>> {
  const params = routeParams(route);
  const [[sameAge, err], [roster]] = await Promise.all([
    server.GetSameAge({
      includeAvailableAges: true,
      details: parseViewParam(params.get("view")) === "details",
      ageMonths: parseAgeParam(params.get("age")),
      fromPersonId: fromParam(params),
      today: localDateString(new Date()),
      immediateOnly: !parseFamilyParam(params.get("family")),
    }),
    server.ListPeople({}),
  ]);
  if (!sameAge) return [null, err];
  return rpc.ok<SameAgeData>({ sameAge, people: roster?.people ?? [] });
}

const useNavigation = vlens.declareHook(sameAgeNavigation);

export function view(route: string, prefix: string, data: SameAgeData): preact.ComponentChild {
  if (!requireAuthInView()) return;
  const params = routeParams(route);

  return (
    <div>
      <Header isHome={false} />
      <main id="app" className="same-age-container">
        <SameAgePage
          data={data.sameAge}
          people={data.people}
          view={parseViewParam(params.get("view"))}
          fromPersonId={fromParam(params)}
          everyone={parseFamilyParam(params.get("family"))}
        />
      </main>
      <Footer />
    </div>
  );
}

function updateURL(state: SameAgeNavigation) {
  history.replaceState(
    history.state,
    "",
    sameAgePath(state.selectedAge, state.fromPersonId, state.view, state.everyone)
  );
}

function loadAge(state: SameAgeNavigation, ageMonths: number, includeAvailableAges: boolean) {
  return server.GetSameAge({
    includeAvailableAges,
    details: false,
    ageMonths,
    fromPersonId: state.fromPersonId,
    today: localDateString(new Date()),
    immediateOnly: !state.everyone,
  });
}

function goTo(state: SameAgeNavigation, age: number) {
  void selectSameAge(
    state,
    age,
    (ageMonths, discoverAges) => loadAge(state, ageMonths, discoverAges),
    () => updateURL(state),
    vlens.scheduleRedraw
  );
}

function toggleFamily(state: SameAgeNavigation) {
  void selectFamily(
    state,
    !state.everyone,
    (ageMonths, discoverAges) => loadAge(state, ageMonths, discoverAges),
    () => updateURL(state),
    vlens.scheduleRedraw
  );
}

function switchView(state: SameAgeNavigation, view: SameAgeView) {
  state.view = view;
  updateURL(state);
  vlens.scheduleRedraw();
}

function pickAge(state: SameAgeNavigation, event: Event) {
  goTo(state, Number((event.target as HTMLSelectElement).value));
}

interface SameAgePageProps {
  data: server.GetSameAgeResponse;
  people: server.Person[];
  view: SameAgeView;
  fromPersonId: number;
  everyone: boolean;
}

export const SameAgePage = ({
  data: initial,
  people,
  view,
  fromPersonId,
  everyone,
}: SameAgePageProps) => {
  const navigation = useNavigation(initial, view, fromPersonId, everyone);
  const data = navigation.data;
  const selected = navigation.selectedAge;
  const portraits = navigation.view === "portraits";
  const ages = (portraits ? data.portraitAges : data.availableAges) ?? [];
  const ageMonths = ages.map(a => a.ageMonths);
  const younger = nearbyRecordedAge(ageMonths, selected, -1);
  const older = nearbyRecordedAge(ageMonths, selected, 1);
  const headingAge = navigation.error ? selected : data.ageMonths;
  const count = portraits ? copy.sameAge.pictured : copy.sameAge.withRecords;

  return (
    <div className="same-age-page">
      <PageHeader title={ageHeading(headingAge)} />

      <div className="same-age-views" role="group" aria-label={copy.sameAge.views}>
        {(["portraits", "details"] as SameAgeView[]).map(v => (
          <button
            key={v}
            type="button"
            aria-pressed={navigation.view === v}
            onClick={vlens.cachePartial(switchView, navigation, v)}
          >
            {copy.sameAge[v]}
          </button>
        ))}
      </div>

      <div className="same-age-shortcuts" role="group" aria-label={copy.sameAge.shortcuts}>
        {AGE_SHORTCUTS.map(age => (
          <button
            key={age}
            type="button"
            aria-pressed={selected === age}
            onClick={vlens.cachePartial(goTo, navigation, age)}
          >
            {ageTitle(age)}
          </button>
        ))}
      </div>

      <div className="same-age-control">
        <button
          type="button"
          className="same-age-step"
          aria-label={copy.sameAge.younger}
          disabled={younger === null}
          onClick={() => younger !== null && goTo(navigation, younger)}
        >
          ◀
        </button>
        <select
          className="same-age-picker"
          aria-label={copy.sameAge.chooseAge}
          value={selected}
          onChange={vlens.cachePartial(pickAge, navigation)}
        >
          {!ageMonths.includes(selected) && <option value={selected}>{ageTitle(selected)}</option>}
          {ages.map(age => (
            <option key={age.ageMonths} value={age.ageMonths}>
              {ageTitle(age.ageMonths)} · {count(age.peopleCount)}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="same-age-step"
          aria-label={copy.sameAge.older}
          disabled={older === null}
          onClick={() => older !== null && goTo(navigation, older)}
        >
          ▶
        </button>
      </div>
      {data.moreFamilyCount > 0 && (
        <div className="same-age-shortcuts">
          <button
            type="button"
            aria-pressed={navigation.everyone}
            onClick={vlens.cachePartial(toggleFamily, navigation)}
          >
            {copy.personPicker.more}
          </button>
        </div>
      )}
      {selected === 0 && <p className="same-age-none same-age-help">{copy.sameAge.newbornHelp}</p>}

      <div className="same-age-load-status" role="status" aria-live="polite">
        {navigation.loading && copy.sameAge.loading(ageTitle(selected))}
        {navigation.error && (
          <>
            <span>{navigation.error}</span>{" "}
            <button type="button" onClick={() => goTo(navigation, selected)}>
              {copy.sameAge.retry}
            </button>
          </>
        )}
      </div>

      <div className="same-age-results" aria-busy={navigation.loading}>
        {navigation.error ? null : data.peopleCount === 0 ? (
          <p className="same-age-empty" role="status">
            {copy.sameAge.empty}
          </p>
        ) : portraits ? (
          <SameAgePortraits rows={data.rows ?? []} ageMonths={data.ageMonths} />
        ) : (
          <SameAgeDetails data={data} hasAnyRecords={data.availableAges.length > 0} />
        )}
      </div>
      <FullBirthdayNote people={notCompared(people, navigation)} />
    </div>
  );
};

const SameAgeDetails = ({
  data,
  hasAnyRecords,
}: {
  data: server.GetSameAgeResponse;
  hasAnyRecords: boolean;
}) => {
  const rows = data.rows ?? [];
  const recorded = rows.filter(hasSameAgeRecords);
  const missing = rows.length - recorded.length;
  if (recorded.length === 0) {
    return (
      <p className="same-age-empty" role="status">
        {hasAnyRecords ? copy.sameAge.nothingAtAge : copy.sameAge.noSavedRecords}
      </p>
    );
  }
  return (
    <>
      <p className="same-age-none">
        {copy.sameAge.peopleWithRecords(recorded.length)}
        {recorded.length === 1 && ` · ${copy.sameAge.onlyOne}`}
      </p>
      <SameAgeRows
        rows={rows}
        ageMonths={data.ageMonths}
        today={localDateString(new Date())}
        hideEmpty
      />
      {missing > 0 && <p className="same-age-none">{copy.sameAge.missingRecords(missing)}</p>}
    </>
  );
};
