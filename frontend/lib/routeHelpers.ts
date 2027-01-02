import * as server from "../server";

export function getIdFromRoute(route: string, position: number = 2): number | null {
  const parts = route.split("/");
  if (parts.length <= position) {
    return null;
  }
  const id = parseInt(parts[position]);
  return isNaN(id) ? null : id;
}

export const ADD_EXTENDED_ROUTE = "/add-person?group=extended";

export const treePath = (personId: number) => `/tree/${personId}`;

const queryOf = (route: string) => new URLSearchParams(route.split("?")[1] ?? "");

export function addsExtended(route: string): boolean {
  return queryOf(route).get("group") === "extended";
}

const TREE_RELATIONS = {
  parent: server.StatedParent,
  partner: server.StatedPartner,
  sibling: server.StatedSibling,
  child: server.StatedChild,
};

export type TreeRelation = keyof typeof TREE_RELATIONS;

export const addRelativePath = (relation: TreeRelation, personId: number) =>
  `/add-person?add=${relation}&of=${personId}`;

// relativeToAdd reads who the tree asked the add form for.
export function relativeToAdd(route: string): { relationIndex: number; anchorId: number } | null {
  const query = queryOf(route);
  const stated = TREE_RELATIONS[query.get("add") as TreeRelation];
  const relationIndex = RELATION_OPTIONS.findIndex(
    option => option.value === stated && option.gender === null
  );
  const anchorId = Number(query.get("of"));
  return relationIndex >= 0 && anchorId ? { relationIndex, anchorId } : null;
}

export const linkToTreePath = (personId: number, centerId: number) =>
  `/edit-person/${personId}?link=${centerId}`;

// treeToLinkTo is whose tree an edit page was opened from to link someone to.
export function treeToLinkTo(route: string): number | null {
  return Number(queryOf(route).get("link")) || null;
}

export function personSubtitle(person: server.Person): string {
  const age = person.age ? `Age ${person.age}` : "";
  if (!person.relationship) {
    return age;
  }
  return age ? `${person.relationship} • ${age}` : person.relationship;
}

export const RELATION_OPTIONS: { value: number; label: string; gender: number | null }[] = [
  { value: server.StatedChild, label: "daughter", gender: 1 },
  { value: server.StatedChild, label: "son", gender: 0 },
  { value: server.StatedChild, label: "child", gender: null },
  { value: server.StatedParent, label: "mother", gender: 1 },
  { value: server.StatedParent, label: "father", gender: 0 },
  { value: server.StatedParent, label: "parent", gender: null },
  { value: server.StatedSibling, label: "sister", gender: 1 },
  { value: server.StatedSibling, label: "brother", gender: 0 },
  { value: server.StatedSibling, label: "sibling", gender: null },
  { value: server.StatedPartner, label: "wife", gender: 1 },
  { value: server.StatedPartner, label: "husband", gender: 0 },
  { value: server.StatedPartner, label: "partner", gender: null },
  { value: server.StatedFormerPartner, label: "former wife", gender: 1 },
  { value: server.StatedFormerPartner, label: "former husband", gender: 0 },
  { value: server.StatedFormerPartner, label: "former partner", gender: null },
];
