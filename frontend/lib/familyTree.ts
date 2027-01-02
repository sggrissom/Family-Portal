import * as server from "../server";
import { byAge, chipOrder } from "./familyGroups";
import { childrenOf, formerPartnersOf, parentsOf, partnersOf, siblingsOf } from "./relations";

export interface TreeBranch {
  person: server.Person;
  parents: server.Person[];
  parentsAreFormer: boolean;
}

export interface FamilyTree {
  center: server.Person;
  parents: TreeBranch[];
  parentsAreFormer: boolean;
  siblings: server.Person[];
  partners: server.Person[];
  formerPartners: server.Person[];
  children: server.Person[];
}

function visibleEdges(people: server.Person[], relations: server.Relation[]): server.Relation[] {
  const ids = new Set(people.map(person => person.id));
  return relations.filter(
    rel => rel.fromId !== rel.toId && ids.has(rel.fromId) && ids.has(rel.toId)
  );
}

// familyTree lays out the people around one person. Someone related in several
// ways, as in a parent cycle, is drawn once in the closest place, except that a
// grandparent both parents share appears above each of them.
export function familyTree(
  centerId: number,
  people: server.Person[],
  relations: server.Relation[]
): FamilyTree | null {
  const byId = new Map(people.map(person => [person.id, person]));
  const center = byId.get(centerId);
  if (!center) return null;

  const edges = visibleEdges(people, relations);
  const drawn = new Set([centerId]);
  const unplaced = (ids: number[]) =>
    [...new Set(ids)]
      .filter(id => !drawn.has(id))
      .map(id => byId.get(id)!)
      .sort(byAge);
  const place = (ids: number[]) => {
    const placed = unplaced(ids);
    placed.forEach(person => drawn.add(person.id));
    return placed;
  };
  const areFormer = (couple: server.Person[]) =>
    couple.length === 2 && formerPartnersOf(edges, couple[0].id).includes(couple[1].id);

  const parents = place(parentsOf(edges, centerId));
  const partners = place(partnersOf(edges, centerId));
  const formerPartners = place(formerPartnersOf(edges, centerId));
  const siblings = place(siblingsOf(edges, centerId));
  const children = place(childrenOf(edges, centerId));

  return {
    center,
    parents: parents.map(person => {
      const above = unplaced(parentsOf(edges, person.id));
      return { person, parents: above, parentsAreFormer: areFormer(above) };
    }),
    parentsAreFormer: areFormer(parents),
    siblings,
    partners,
    formerPartners,
    children,
  };
}

export interface OffTree {
  alsoRelated: server.Person[];
  notConnected: server.Person[];
}

// offTree lists the people no walk through the tree from the centered person
// comes to: those labelled as related to them, and those with no visible
// relation to anyone.
export function offTree(
  centerId: number,
  people: server.Person[],
  relations: server.Relation[],
  labels: Map<number, string>
): OffTree {
  const edges = visibleEdges(people, relations);
  const linked = new Set(edges.flatMap(rel => [rel.fromId, rel.toId]));
  const reached = new Set([centerId]);
  for (const id of reached) {
    for (const rel of edges) {
      if (rel.fromId === id) reached.add(rel.toId);
      else if (rel.toId === id) reached.add(rel.fromId);
    }
  }
  const unreached = people.filter(person => !reached.has(person.id)).sort(byAge);
  return {
    alsoRelated: unreached.filter(person => labels.get(person.id)),
    notConnected: unreached.filter(
      person => !linked.has(person.id) && !labels.get(person.id) && !person.relationship
    ),
  };
}

// treeStart is who the tree opens on: the viewer's own person, or else the
// first immediate child.
export function treeStart(
  people: server.Person[],
  relations: server.Relation[],
  familyId: number,
  ownPersonId: number
): number | null {
  if (people.some(person => person.id === ownPersonId)) return ownPersonId;
  const [first] = chipOrder(people, relations, familyId);
  return (first ?? people[0])?.id ?? null;
}
