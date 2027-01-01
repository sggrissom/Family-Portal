import * as preact from "preact";
import * as vlens from "vlens";
import * as rpc from "vlens/rpc";
import { Baby } from "lucide-preact";
import * as server from "../../server";
import * as auth from "../../lib/authCache";
import { Header, Footer } from "../../layout";
import { requireAuthInView } from "../../lib/authHelpers";
import { asHouseholdSees, chipOrder, splitFamily } from "../../lib/familyGroups";
import { compactAge, dueSummary } from "../../lib/familyStrip";
import { copy } from "../../lib/copy";
import { ADD_EXTENDED_ROUTE } from "../../lib/routeHelpers";
import { FamilySelect } from "../../components/FamilySelect";
import { FormError } from "../../components/FormError";
import { Icon } from "../../components/Icon";
import { PageHeader } from "../../components/PageHeader";
import { initial } from "../../components/PersonChips";
import { ProfileImage } from "../../components/ResponsiveImage";
import "./people-styles";

type PeopleData = {
  people: server.Person[];
  households: server.HouseholdPeople[];
};

async function load(): Promise<rpc.Response<PeopleData>> {
  const [[roster, rosterErr], [own, ownErr]] = await Promise.all([
    server.ListPeople({}),
    server.ListHouseholdPeople({}),
  ]);
  if (!roster || !own) return [null, rosterErr || ownErr];
  return rpc.ok({
    people: chipOrder(roster.people ?? [], roster.relations ?? [], auth.getAuth()?.familyId ?? 0, {
      includeUnborn: true,
    }),
    households: own.households,
  });
}

export const fetch = (route: string, prefix: string) => load();

type PeopleState = {
  loaded: PeopleData | null;
  data: PeopleData;
  moving: boolean;
  familyId: number;
  selected: number[];
  saving: boolean;
  error: string;
};

const usePeople = vlens.declareHook(
  (): PeopleState => ({
    loaded: null,
    data: { people: [], households: [] },
    moving: false,
    familyId: 0,
    selected: [],
    saving: false,
    error: "",
  })
);

const movableHouseholds = (data: PeopleData) =>
  data.households.filter(h => auth.canAdmin(h.familyId) && h.personIds.length > 0);

export function view(route: string, prefix: string, data: PeopleData): preact.ComponentChild {
  if (!requireAuthInView()) return;
  const state = usePeople();
  if (state.loaded !== data) {
    Object.assign(state, { loaded: data, data, moving: false, selected: [], error: "" });
  }
  const household = state.data.households.find(h => h.familyId === state.familyId);
  const people =
    state.moving && household ? asHouseholdSees(state.data.people, household) : state.data.people;
  const { immediate, extended } = splitFamily(people);

  return (
    <div>
      <Header isHome={false} />
      <main id="app" className="people-page">
        <PageHeader title={copy.people.title} lede={copy.people.lede}>
          {movableHouseholds(state.data).length > 0 && (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={state.saving}
              onClick={vlens.cachePartial(toggleMoving, state)}
            >
              {state.moving ? copy.people.done : copy.people.move}
            </button>
          )}
        </PageHeader>

        {state.moving && (
          <>
            <FamilySelect
              id="peopleFamilyId"
              label={copy.people.household}
              minRole={auth.ROLE_ADMIN}
              value={state.familyId}
              disabled={state.saving}
              onChange={vlens.cachePartial(chooseHousehold, state)}
            />
            {state.data.households.length > 1 && (
              <p className="people-hint">{copy.people.householdHint}</p>
            )}
          </>
        )}

        {people.length === 0 ? (
          <p className="people-empty">{copy.people.nobody}</p>
        ) : (
          <>
            <Group
              id="immediate"
              title={copy.people.immediate}
              empty={copy.people.nobodyImmediate}
              people={immediate}
              state={state}
            />
            <Group
              id="extended"
              title={copy.people.extended}
              empty={copy.people.nobodyExtended}
              people={extended}
              state={state}
              addHref={auth.canContributeAnywhere() ? ADD_EXTENDED_ROUTE : undefined}
            />
          </>
        )}

        <FormError message={state.error} />
        {state.moving && state.selected.length > 0 && (
          <div className="people-move-bar" role="group" aria-label={copy.people.move}>
            <span aria-live="polite">{copy.people.selected(state.selected.length)}</span>
            {extended.some(p => state.selected.includes(p.id)) && (
              <button
                type="button"
                className="btn btn-primary btn-small"
                disabled={state.saving}
                onClick={vlens.cachePartial(moveSelected, state, false)}
              >
                {copy.people.toImmediate}
              </button>
            )}
            {immediate.some(p => state.selected.includes(p.id)) && (
              <button
                type="button"
                className="btn btn-primary btn-small"
                disabled={state.saving}
                onClick={vlens.cachePartial(moveSelected, state, true)}
              >
                {copy.people.toExtended}
              </button>
            )}
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}

const Group = ({
  id,
  title,
  empty,
  people,
  state,
  addHref,
}: {
  id: string;
  title: string;
  empty: string;
  people: server.Person[];
  state: PeopleState;
  addHref?: string;
}) => {
  const ids = people.map(p => p.id);
  const allSelected = ids.every(personId => state.selected.includes(personId));
  return (
    <section className="people-group" aria-labelledby={`people-${id}`}>
      <div className="people-group-head">
        <h2 id={`people-${id}`}>{title}</h2>
        {!state.moving && addHref && (
          <a className="btn btn-secondary btn-small" href={addHref}>
            {copy.people.add}
          </a>
        )}
        {state.moving && people.length > 0 && (
          <button
            type="button"
            className="btn btn-secondary btn-small"
            aria-label={`${allSelected ? copy.people.clear : copy.people.selectAll}: ${title}`}
            disabled={state.saving}
            onClick={vlens.cachePartial(selectGroup, state, ids, !allSelected)}
          >
            {allSelected ? copy.people.clear : copy.people.selectAll}
          </button>
        )}
      </div>
      {people.length === 0 ? (
        <p className="people-empty">{empty}</p>
      ) : (
        <ul className="people-list">
          {people.map(person => (
            <li key={person.id}>
              {state.moving ? (
                <label className="people-row">
                  <input
                    type="checkbox"
                    checked={state.selected.includes(person.id)}
                    disabled={state.saving}
                    onChange={vlens.cachePartial(togglePerson, state, person.id)}
                  />
                  <PersonSummary person={person} />
                </label>
              ) : (
                <a className="people-row" href={`/profile/${person.id}`}>
                  <PersonSummary person={person} />
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

const PersonSummary = ({ person }: { person: server.Person }) => {
  const today = new Date();
  const age = person.isPregnancy
    ? dueSummary(person.birthday, today)
    : compactAge(person.birthday, today);
  return (
    <>
      <span className="people-avatar" aria-hidden="true">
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
      <span className="people-who">
        <strong>{person.name}</strong>
        <span>{[person.relationship, age].filter(Boolean).join(" · ")}</span>
      </span>
    </>
  );
};

function toggleMoving(state: PeopleState) {
  state.moving = !state.moving;
  state.selected = [];
  state.error = "";
  if (state.moving) {
    state.familyId = movableHouseholds(state.data)[0]?.familyId ?? 0;
  }
  vlens.scheduleRedraw();
}

function chooseHousehold(state: PeopleState, familyId: number) {
  state.familyId = familyId;
  state.selected = [];
  state.error = "";
  vlens.scheduleRedraw();
}

function togglePerson(state: PeopleState, personId: number) {
  selectGroup(state, [personId], !state.selected.includes(personId));
}

function selectGroup(state: PeopleState, personIds: number[], select: boolean) {
  const others = state.selected.filter(id => !personIds.includes(id));
  state.selected = select ? [...others, ...personIds] : others;
  vlens.scheduleRedraw();
}

async function moveSelected(state: PeopleState, extended: boolean) {
  const { familyId } = state;
  const household = state.data.households.find(h => h.familyId === familyId);
  const personIds = state.selected.filter(id => household?.extendedIds.includes(id) !== extended);
  state.saving = true;
  state.error = "";
  vlens.scheduleRedraw();

  const [moved, err] = await server.SetPeopleExtended({ familyId, personIds, extended });
  if (moved) {
    state.data = {
      ...state.data,
      households: state.data.households.map(h => (h.familyId === familyId ? moved.household : h)),
    };
    state.selected = state.selected.filter(id => !personIds.includes(id));
    const [fresh] = await load();
    if (fresh) state.data = fresh;
  } else {
    state.error = err || copy.people.moveFailed;
  }
  state.saving = false;
  vlens.scheduleRedraw();
}
