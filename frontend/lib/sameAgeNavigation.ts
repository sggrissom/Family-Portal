import type { GetSameAgeResponse, Person } from "../server";
import type { SameAgeView } from "./sameAge";
import { lacksFullBirthday } from "./statedDate";

export interface SameAgeNavigation {
  data: GetSameAgeResponse;
  view: SameAgeView;
  // Who the page was opened for. data.fromPersonId is who the server settled on.
  fromPersonId: number;
  everyone: boolean;
  loadedEveryone: boolean;
  selectedAge: number;
  loading: boolean;
  error: string;
  request: number;
}

export function sameAgeNavigation(
  data: GetSameAgeResponse,
  view: SameAgeView = "portraits",
  fromPersonId = 0,
  everyone = false
): SameAgeNavigation {
  return {
    data,
    view,
    fromPersonId,
    everyone,
    loadedEveryone: everyone,
    selectedAge: data.ageMonths,
    loading: false,
    error: "",
    request: 0,
  };
}

// The people the page would compare if their full birthday were known. Extended
// people count once it shows them, or has no more family to offer.
export function notCompared(people: Person[], state: SameAgeNavigation): Person[] {
  const everyone = state.everyone || state.data.moreFamilyCount === 0;
  return people.filter(
    p => lacksFullBirthday(p) && (everyone || !p.extended || p.id === state.fromPersonId)
  );
}

type LoadAge = (age: number, discoverAges: boolean) => Promise<[GetSameAgeResponse | null, string]>;

// Resolve the latest selection even if an earlier request finishes last.
// Navigation within this page does not use the router, which drops changes
// while a route fetch is in progress.
export async function selectSameAge(
  state: SameAgeNavigation,
  age: number,
  load: LoadAge,
  updateURL: (age: number) => void,
  redraw: () => void
): Promise<void> {
  if (age === state.selectedAge && state.loading) return;
  if (age === state.data.ageMonths && !state.loading && !state.error) {
    state.selectedAge = age;
    redraw();
    return;
  }
  await loadSelection(state, age, load, updateURL, redraw);
}

export async function selectFamily(
  state: SameAgeNavigation,
  everyone: boolean,
  load: LoadAge,
  updateURL: (age: number) => void,
  redraw: () => void
): Promise<void> {
  state.everyone = everyone;
  await loadSelection(state, state.selectedAge, load, updateURL, redraw);
}

async function loadSelection(
  state: SameAgeNavigation,
  age: number,
  load: LoadAge,
  updateURL: (age: number) => void,
  redraw: () => void
): Promise<void> {
  const discoverAges = state.everyone !== state.loadedEveryone;
  const request = ++state.request;
  state.selectedAge = age;
  state.loading = true;
  state.error = "";
  updateURL(age);
  redraw();
  try {
    const [data, error] = await load(age, discoverAges);
    if (request !== state.request) return;
    if (data) {
      // Ages are discovered when the people compared change, not on every age change.
      state.data = discoverAges
        ? data
        : {
            ...data,
            availableAges: state.data.availableAges,
            portraitAges: state.data.portraitAges,
          };
      state.loadedEveryone = state.everyone;
    } else {
      state.error = error || "Could not load records. Please try again.";
    }
  } catch {
    if (request !== state.request) return;
    state.error = "Could not load records. Please try again.";
  }
  if (request === state.request) {
    state.loading = false;
    redraw();
  }
}
