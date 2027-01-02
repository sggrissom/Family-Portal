export type Destination =
  | "home"
  | "explore"
  | "photos"
  | "growth"
  | "history"
  | "books"
  | "sameAge"
  | "activities"
  | "interviews"
  | "chat"
  | "people"
  | "search";

const DESTINATION_PREFIXES: [string, Destination][] = [
  ["/dashboard", "home"],
  ["/profile", "home"],
  ["/explore", "explore"],
  ["/photos", "photos"],
  ["/view-photo", "photos"],
  ["/edit-photo", "photos"],
  ["/growth", "growth"],
  ["/view-growth", "growth"],
  ["/edit-growth", "growth"],
  ["/history", "history"],
  ["/books", "books"],
  ["/book", "books"],
  ["/new-book", "books"],
  ["/edit-book", "books"],
  ["/same-age", "sameAge"],
  ["/activities", "activities"],
  ["/season", "activities"],
  ["/competition", "activities"],
  ["/routine", "activities"],
  ["/interviews", "interviews"],
  ["/interview", "interviews"],
  ["/interview-questions", "interviews"],
  ["/chat", "chat"],
  ["/people", "people"],
  ["/tree", "people"],
  ["/search", "search"],
];

function underPrefix(route: string, prefix: string): boolean {
  return route === prefix || route.startsWith(prefix + "/") || route.startsWith(prefix + "?");
}

export function activeDestination(path: string): Destination | null {
  const match = DESTINATION_PREFIXES.find(([prefix]) => underPrefix(path, prefix));
  return match ? match[1] : null;
}

export type Section = "home" | "explore" | "search";

export function activeSection(path: string): Section | null {
  const destination = activeDestination(path);
  if (destination === null) return null;
  if (destination === "home" || destination === "search") return destination;
  return "explore";
}

export const LEGACY_ROUTES: Record<string, string> = {
  "/family-timeline": "/history",
  "/family-chart": "/growth",
  "/compare": "/same-age",
};

export const LEGACY_PREFIXES = [...Object.keys(LEGACY_ROUTES), "/person-activities/"];

export function legacyRedirect(route: string): string | null {
  const personActivities = /^\/person-activities\/(\d+)/.exec(route);
  if (personActivities) return `/profile/${personActivities[1]}?tab=activities`;
  for (const [from, to] of Object.entries(LEGACY_ROUTES)) {
    if (underPrefix(route, from)) {
      return to + route.slice(from.length);
    }
  }
  return null;
}

export function contextPersonId(path: string): number | null {
  const match = /^\/(?:profile|edit-person|tree)\/(\d+)/.exec(path);
  return match ? parseInt(match[1]) : null;
}

let pagePerson: { path: string; personId: number } | null = null;

// setPagePerson records who the page being shown is about, for pages whose
// route names a record rather than a person.
export function setPagePerson(path: string, personId: number | null) {
  pagePerson = personId ? { path, personId } : null;
}

export function pagePersonId(path: string): number | null {
  return contextPersonId(path) ?? (pagePerson?.path === path ? pagePerson.personId : null);
}

export function addPath(
  form: "/add-photo" | "/add-growth" | "/add-milestone",
  personId: number | null
) {
  return personId ? `${form}/${personId}` : form;
}

export function interviewPath(personId: number | null) {
  return personId ? `/interview/new/${personId}` : "/interviews";
}
