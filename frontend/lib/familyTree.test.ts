import { describe, expect, it } from "vitest";
import * as server from "@app/server";
import { familyTree, offTree, treeStart } from "@app/lib/familyTree";

const edge =
  (kind: server.RelationKind) =>
  (fromId: number, toId: number): server.Relation => ({
    id: kind * 10000 + fromId * 100 + toId,
    fromId,
    toId,
    kind,
  });
const parent = edge(server.RelationParent);
const partner = edge(server.RelationPartner);
const formerPartner = edge(server.RelationFormerPartner);
const sibling = edge(server.RelationSibling);

const person = (id: number, name: string, birthday: string, extended = false): server.Person => ({
  id,
  familyId: 1,
  name,
  gender: server.Unknown,
  birthday,
  statedBirth: birthday ? { kind: "day", value: birthday } : { kind: "unknown", value: "" },
  died: false,
  statedDeath: { kind: "unknown", value: "" },
  age: "",
  profilePhotoId: 0,
  profileCropX: 0,
  profileCropY: 0,
  profileCropScale: 1,
  isPregnancy: false,
  birthTime: "",
  birthPlace: "",
  relationship: "",
  extended,
});

const dad = person(1, "Dad", "1980-01-01");
const mom = person(2, "Mom", "1982-01-01");
const ann = person(3, "Ann", "2010-01-01");
const ben = person(4, "Ben", "2012-01-01");
const gran = person(5, "Gran", "1955-01-01");
const grandpa = person(6, "Grandpa", "1950-01-01");
const nana = person(7, "Nana", "1957-01-01");
const sam = person(8, "Sam", "1979-01-01");

const everyone = [ben, ann, mom, dad, nana, gran, grandpa, sam];
const household = [
  parent(1, 3),
  parent(2, 3),
  parent(1, 4),
  parent(2, 4),
  partner(1, 2),
  parent(5, 1),
  parent(6, 1),
  parent(7, 2),
  formerPartner(5, 6),
];

const names = (people: server.Person[]) => people.map(p => p.name);

function drawn(centerId: number, people: server.Person[], relations: server.Relation[]) {
  const tree = familyTree(centerId, people, relations);
  if (!tree) return null;
  return {
    above: tree.parents.map(b => [b.person.name, names(b.parents)]),
    siblings: names(tree.siblings),
    center: tree.center.name,
    partners: names(tree.partners),
    formerPartners: names(tree.formerPartners),
    children: names(tree.children),
  };
}

describe("familyTree", () => {
  it("puts parents and grandparents above and siblings beside", () => {
    expect(drawn(ann.id, everyone, household)).toEqual({
      above: [
        ["Dad", ["Grandpa", "Gran"]],
        ["Mom", ["Nana"]],
      ],
      siblings: ["Ben"],
      center: "Ann",
      partners: [],
      formerPartners: [],
      children: [],
    });
  });

  it("puts partners beside, former ones apart, and children below oldest first", () => {
    expect(drawn(mom.id, everyone, [...household, formerPartner(8, 2)])).toEqual({
      above: [["Nana", []]],
      siblings: [],
      center: "Mom",
      partners: ["Dad"],
      formerPartners: ["Sam"],
      children: ["Ann", "Ben"],
    });
  });

  it("tells which parents and grandparents are former partners of each other", () => {
    const ofAnn = familyTree(ann.id, everyone, household)!;
    expect(ofAnn.parentsAreFormer).toBe(false);
    expect(ofAnn.parents.map(b => b.parentsAreFormer)).toEqual([true, false]);
    expect(familyTree(dad.id, everyone, household)!.parentsAreFormer).toBe(true);
  });

  it("draws siblings whose parents nobody recorded", () => {
    expect(drawn(ann.id, [ann, ben], [sibling(4, 3)])).toMatchObject({
      above: [],
      siblings: ["Ben"],
    });
  });

  it("puts someone with no birth date after their dated siblings", () => {
    const opal = person(9, "Opal", "");
    const relations = [sibling(9, 3), sibling(4, 3)];
    expect(drawn(ann.id, [opal, ann, ben], relations)).toMatchObject({ siblings: ["Ben", "Opal"] });
  });

  it("leaves no trace of someone missing from the roster", () => {
    const withoutDad = everyone.filter(p => p !== dad);
    expect(drawn(ann.id, withoutDad, household)).toMatchObject({
      above: [["Mom", ["Nana"]]],
      siblings: ["Ben"],
    });
    expect(drawn(ann.id, [ann, ben, dad], household)).toMatchObject({ above: [["Dad", []]] });
  });

  it("does not find siblings through a parent who is missing", () => {
    expect(drawn(ann.id, [ann, ben], household)).toMatchObject({ above: [], siblings: [] });
  });

  it("is empty for a person who is missing", () => {
    expect(drawn(99, everyone, household)).toBeNull();
  });

  it("draws a grandparent shared by both parents above each of them", () => {
    const relations = [parent(1, 3), parent(2, 3), parent(5, 1), parent(5, 2)];
    expect(drawn(ann.id, everyone, relations)).toMatchObject({
      above: [
        ["Dad", ["Gran"]],
        ["Mom", ["Gran"]],
      ],
    });
  });

  it("draws someone related in several ways once, in the closest place", () => {
    const relations = [parent(1, 3), parent(1, 3), partner(1, 3), sibling(1, 3), parent(3, 1)];
    expect(drawn(ann.id, [ann, dad], relations)).toEqual({
      above: [["Dad", []]],
      siblings: [],
      center: "Ann",
      partners: [],
      formerPartners: [],
      children: [],
    });
  });

  it("draws a parent cycle from anywhere on it", () => {
    const cycle = [parent(1, 2), parent(2, 3), parent(3, 1), parent(3, 3)];
    const people = [dad, mom, ann];
    expect(drawn(ann.id, people, cycle)).toMatchObject({ above: [["Mom", []]], children: ["Dad"] });
    expect(drawn(dad.id, people, cycle)).toMatchObject({ above: [["Ann", []]], children: ["Mom"] });
  });
});

describe("offTree", () => {
  const cousin = person(9, "Theo", "2018-01-01");
  const opal = person(10, "Opal", "");

  function off(
    centerId: number,
    people: server.Person[],
    relations: server.Relation[],
    labels: [number, string][]
  ) {
    const { alsoRelated, notConnected } = offTree(centerId, people, relations, new Map(labels));
    return { alsoRelated: names(alsoRelated), notConnected: names(notConnected) };
  }

  it("keeps a cousin whose connecting aunt is hidden", () => {
    const hiddenAunt = [...household, parent(50, 9), sibling(50, 2)];
    expect(off(ann.id, [cousin, ...everyone], hiddenAunt, [[9, "cousin"]])).toEqual({
      alsoRelated: ["Theo"],
      notConnected: ["Sam"],
    });
  });

  it("leaves out anyone visible edges reach, drawn or not", () => {
    const aunt = person(11, "Kate", "1984-01-01");
    const relations = [...household, sibling(11, 2), parent(11, 9), partner(8, 11)];
    const labels: [number, string][] = [
      [11, "aunt"],
      [9, "cousin"],
    ];
    expect(off(ann.id, [cousin, aunt, ...everyone], relations, labels)).toEqual({
      alsoRelated: [],
      notConnected: [],
    });
  });

  it("lists people with no visible relation as not connected, unknown birth dates last", () => {
    expect(off(ann.id, [opal, cousin, sam, ann], [parent(50, 10), sibling(9, 9)], [])).toEqual({
      alsoRelated: [],
      notConnected: ["Sam", "Theo", "Opal"],
    });
  });

  it("does not call someone related to another visible person not connected", () => {
    expect(off(ann.id, [ann, sam, gran], [parent(5, 8)], [])).toEqual({
      alsoRelated: [],
      notConnected: [],
    });
  });

  it("does not call someone labelled as the viewer's relative not connected", () => {
    const nephew = { ...cousin, relationship: "nephew" };
    expect(off(ann.id, [ann, nephew], [], [])).toEqual({ alsoRelated: [], notConnected: [] });
  });

  it("never lists the person in the center", () => {
    expect(off(ann.id, [ann, ben], [], [])).toEqual({ alsoRelated: [], notConnected: ["Ben"] });
  });
});

describe("treeStart", () => {
  it("is the viewer's own person", () => {
    expect(treeStart(everyone, household, 1, mom.id)).toBe(mom.id);
  });

  it("is the first immediate child for a viewer without one, or whose person is not shown", () => {
    const cousin = person(9, "Cousin", "2008-01-01", true);
    const people = [cousin, ...everyone];
    const relations = [...household, parent(8, 9), sibling(8, 1)];
    expect(treeStart(people, relations, 1, 0)).toBe(ann.id);
    expect(treeStart(people, relations, 1, 99)).toBe(ann.id);
  });

  it("prefers a child who is here to one on the way", () => {
    const baby = { ...person(9, "Baby", "2027-05-01"), isPregnancy: true };
    const relations = [...household, parent(1, 9)];
    expect(treeStart([baby, ...everyone], relations, 1, 0)).toBe(ann.id);
    expect(treeStart([baby], [], 1, 0)).toBe(baby.id);
  });

  it("is null with nobody to show", () => {
    expect(treeStart([], [], 1, 0)).toBeNull();
  });
});
