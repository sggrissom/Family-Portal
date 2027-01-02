import * as preact from "preact";
import * as vlens from "vlens";
import * as server from "../server";
import { navigate } from "../lib/navigate";
import { RELATION_OPTIONS, treePath } from "../lib/routeHelpers";
import { CoAnchorState, CoAnchorSuggestion, syncCoAnchors } from "../lib/relations";
import { CoAnchorPicker } from "./CoAnchorPicker";
import "./family-links-styles";

type PersonRelationsState = {
  relations: server.GetPersonRelationsResponse | null;
  people: server.Person[];
  graph: server.Relation[];
  loadedFor: number;
  relationIndex: number;
  anchorId: number;
  coAnchors: CoAnchorState;
  error: string;
  busy: boolean;
};

const usePersonRelations = vlens.declareHook(
  (): PersonRelationsState => ({
    relations: null,
    people: [],
    graph: [],
    loadedFor: 0,
    relationIndex: -1,
    anchorId: 0,
    coAnchors: { key: "", ids: [] },
    error: "",
    busy: false,
  })
);

async function load(state: PersonRelationsState, personId: number, linkTo: number | null) {
  state.loadedFor = personId;
  const [resp, err] = await server.GetPersonRelations({ personId });
  if (resp) {
    state.relations = resp;
  } else if (err) {
    state.error = err;
  }
  const [peopleResp] = await server.ListPeople({});
  state.graph = peopleResp?.relations ?? [];
  state.people = (peopleResp?.people ?? []).filter(p => p.id !== personId);
  const anchor = state.people.find(p => p.id === linkTo) ?? state.people[0];
  if (state.anchorId === 0 && anchor) {
    state.anchorId = anchor.id;
  }
  vlens.scheduleRedraw();
}

async function applyResult(
  state: PersonRelationsState,
  resp: server.RelationActionResponse | null,
  err: string | null,
  fallback: string
) {
  if (resp && resp.success) {
    const [peopleResp] = await server.ListPeople({});
    state.graph = peopleResp?.relations ?? [];
    state.relations = resp.relations;
    state.relationIndex = -1;
    state.coAnchors = { key: "", ids: [] };
    state.error = "";
  } else {
    state.error = resp?.error || err || fallback;
  }
  state.busy = false;
  vlens.scheduleRedraw();
}

async function onAddClicked(
  state: PersonRelationsState,
  personId: number,
  linkTo: number | null,
  event: Event
) {
  event.preventDefault();
  const relation = RELATION_OPTIONS[state.relationIndex];
  if (!relation || !state.anchorId) {
    return;
  }
  state.busy = true;
  state.error = "";
  vlens.scheduleRedraw();

  const [resp, err] = await server.AddRelation({
    personId,
    anchorId: state.anchorId,
    stated: relation.value,
    additionalAnchorIds: state.coAnchors.ids,
  });
  if (resp?.success && linkTo) {
    navigate(treePath(linkTo));
    return;
  }
  applyResult(state, resp, err, "Could not save that relationship");
}

async function onPartnershipChanged(
  state: PersonRelationsState,
  personId: number,
  partnerId: number,
  stated: server.StatedRelation,
  event: Event
) {
  event.preventDefault();
  state.busy = true;
  state.error = "";
  vlens.scheduleRedraw();

  const [resp, err] = await server.AddRelation({
    personId,
    anchorId: partnerId,
    stated,
    additionalAnchorIds: [],
  });
  applyResult(state, resp, err, "Could not change that relationship");
}

async function onRemoveClicked(
  state: PersonRelationsState,
  relation: server.RelationView,
  event: Event
) {
  event.preventDefault();
  state.busy = true;
  state.error = "";
  vlens.scheduleRedraw();

  const [resp, err] = await server.RemoveRelation({ relationId: relation.id });
  applyResult(state, resp, err, "Could not remove that relationship");
}

const PARTNERSHIP_CHANGES = new Map<
  server.RelationKind,
  { stated: server.StatedRelation; label: string }
>([
  [
    server.RelationPartner,
    { stated: server.StatedFormerPartner, label: "Change to former partner" },
  ],
  [server.RelationFormerPartner, { stated: server.StatedPartner, label: "Change to partner" }],
]);

interface PersonRelationsProps {
  personId: number;
  personName: string;
  // linkTo is whose family tree this was opened from, preselected unless it is
  // this person's own. Saving goes back there.
  linkTo?: number | null;
}

export const PersonRelationsSection = ({
  personId,
  personName,
  linkTo = null,
}: PersonRelationsProps): preact.ComponentChild => {
  const state = usePersonRelations();

  if (state.loadedFor !== personId) {
    load(state, personId, linkTo);
    return null;
  }

  const relations = state.relations;
  if (!relations || !relations.manageable) {
    return null;
  }

  const stored = relations.relations.filter(r => r.stored);
  const derived = relations.relations.filter(r => !r.stored);
  const picked = RELATION_OPTIONS[state.relationIndex];
  const suggestions: CoAnchorSuggestion[] = picked
    ? syncCoAnchors(state.coAnchors, state.graph, picked.value, personId, state.anchorId)
    : [];

  return (
    <div className="form-group">
      <label>Relationships</label>

      {state.error && (
        <div className="error-message" role="alert">
          {state.error}
        </div>
      )}

      {stored.length > 0 ? (
        <div className="person-sharing-list">
          {stored.map(relation => {
            const change = PARTNERSHIP_CHANGES.get(
              state.graph.find(row => row.id === relation.id)?.kind ?? -1
            );
            return (
              <div key={relation.id} className="person-sharing-row">
                <span>
                  {relation.personName}
                  <span className="person-sharing-role">
                    {" · "}
                    {personName}'s {relation.label}
                  </span>
                </span>
                <div className="family-link-actions">
                  {change && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={state.busy}
                      onClick={vlens.cachePartial(
                        onPartnershipChanged,
                        state,
                        personId,
                        relation.personId,
                        change.stated
                      )}
                    >
                      {change.label}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={state.busy}
                    onClick={vlens.cachePartial(onRemoveClicked, state, relation)}
                  >
                    Remove
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="family-link-note">
          Nobody is recorded as related to {personName} yet. Everyone else's relationship is worked
          out from the ones you add here.
        </p>
      )}

      {derived.length > 0 && (
        <>
          <p className="family-link-note">
            Worked out from the above — nothing to enter for these:
          </p>
          <div className="person-sharing-list">
            {derived.map(relation => (
              <div key={relation.personId} className="person-sharing-row is-derived">
                <span>
                  {relation.personName}
                  <span className="person-sharing-role">
                    {" · "}
                    {personName}'s {relation.label}
                  </span>
                </span>
                <span className="person-sharing-derived">implied</span>
              </div>
            ))}
          </div>
        </>
      )}

      {state.people.length > 0 && (
        <div className="person-sharing-form">
          <div className="form-group">
            <label htmlFor="relationKind">Add a relationship</label>
            <div className="relation-row">
              <select
                id="relationKind"
                ref={linkTo ? focusOnce : undefined}
                value={String(state.relationIndex)}
                disabled={state.busy}
                onInput={event => {
                  state.relationIndex = Number((event.currentTarget as HTMLSelectElement).value);
                  vlens.scheduleRedraw();
                }}
              >
                <option value="-1">Pick one</option>
                {RELATION_OPTIONS.map((option, index) => (
                  <option key={`${option.value}-${option.label}`} value={String(index)}>
                    {option.label}
                  </option>
                ))}
              </select>
              <span className="relation-joiner">of</span>
              <select
                id="relationAnchor"
                value={String(state.anchorId)}
                disabled={state.busy}
                onInput={event => {
                  state.anchorId = Number((event.currentTarget as HTMLSelectElement).value);
                  vlens.scheduleRedraw();
                }}
              >
                {state.people.map(person => (
                  <option key={person.id} value={String(person.id)}>
                    {person.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <CoAnchorPicker
            suggestions={suggestions}
            state={state.coAnchors}
            people={state.people}
            relationLabel={picked ? picked.label : ""}
            disabled={state.busy}
          />

          <button
            type="button"
            className="btn btn-secondary"
            disabled={state.busy || state.relationIndex < 0 || !state.anchorId}
            onClick={vlens.cachePartial(onAddClicked, state, personId, linkTo)}
          >
            Add relationship
          </button>
        </div>
      )}
    </div>
  );
};

// A stable ref runs only when the field appears, which is after the rest of the
// page because relationships load later.
function focusOnce(field: HTMLSelectElement | null) {
  field?.focus();
}
