import { describe, expect, it } from "vitest";
import * as server from "@app/server";
import {
  asHouseholdSees,
  chipLabels,
  chipOrder,
  groupFamily,
  splitFamily,
} from "@app/lib/familyGroups";

let nextRelationId = 1;
const parent = (fromId: number, toId: number): server.Relation => ({
  id: nextRelationId++,
  fromId,
  toId,
  kind: server.RelationParent,
});
const partner = (fromId: number, toId: number): server.Relation => ({
  id: nextRelationId++,
  fromId,
  toId,
  kind: server.RelationPartner,
});

const formerPartner = (fromId: number, toId: number): server.Relation => ({
  ...partner(fromId, toId),
  kind: server.RelationFormerPartner,
});

const sibling = (fromId: number, toId: number): server.Relation => ({
  ...partner(fromId, toId),
  kind: server.RelationSibling,
});

const person = (id: number, name: string, birthday: string): server.Person => ({
  id,
  familyId: 1,
  name,
  gender: server.Unknown,
  birthday,
  statedBirth: { kind: "day", value: birthday.slice(0, 10) },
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
  extended: false,
});

const dad = person(1, "Dad", "1980-01-01");
const mom = person(2, "Mom", "1982-01-01");
const ann = person(3, "Ann", "2010-01-01");
const ben = person(4, "Ben", "2012-01-01");
const gran = person(5, "Gran", "1955-01-01");

const names = (groups: ReturnType<typeof groupFamily>) =>
  groups.map(g => [g.title, g.people.map(p => p.name)] as const);

describe("groupFamily", () => {
  it("titles generations from the youngest up and lists the oldest first", () => {
    const groups = groupFamily(
      [ann, dad, ben, mom],
      [parent(1, 3), parent(2, 3), parent(1, 4), parent(2, 4), partner(1, 2)]
    );
    expect(names(groups)).toEqual([
      ["Parents", ["Dad", "Mom"]],
      ["Children", ["Ann", "Ben"]],
    ]);
  });

  it("renames the generations as an older one is added", () => {
    const groups = groupFamily([ann, dad, gran], [parent(5, 1), parent(1, 3)]);
    expect(names(groups)).toEqual([
      ["Grandparents", ["Gran"]],
      ["Parents", ["Dad"]],
      ["Children", ["Ann"]],
    ]);
  });

  it("calls a single generation Family rather than Children", () => {
    const groups = groupFamily([dad, mom], [partner(1, 2)]);
    expect(names(groups)).toEqual([["Family", ["Dad", "Mom"]]]);
  });

  it("keeps partners side by side even when ages would separate them", () => {
    // Two couples whose ages interleave: by age alone the order would be
    // Amy, Cal, Bob, Dee, splitting both pairs.
    const amy = person(10, "Amy", "1970-01-01");
    const bob = person(11, "Bob", "1990-01-01");
    const cal = person(12, "Cal", "1975-01-01");
    const dee = person(13, "Dee", "1995-01-01");
    const groups = groupFamily([bob, dee, amy, cal], [partner(10, 11), partner(12, 13)]);
    expect(names(groups)).toEqual([["Family", ["Amy", "Bob", "Cal", "Dee"]]]);
  });

  it("levels partners into the same generation as their spouse", () => {
    // Mom has no parent edge of her own; her partnership with Dad places her.
    const groups = groupFamily([dad, mom, gran], [parent(5, 1), partner(1, 2)]);
    expect(names(groups)).toEqual([
      ["Parents", ["Gran"]],
      ["Children", ["Dad", "Mom"]],
    ]);
  });

  it("keeps a former partner in the same generation, after the current one", () => {
    const ex = person(6, "Ex", "1979-01-01");
    const groups = groupFamily(
      [ex, dad, mom, gran, ann, ben],
      [
        parent(5, 1),
        partner(1, 2),
        formerPartner(6, 1),
        parent(1, 3),
        parent(6, 3),
        parent(1, 4),
        parent(2, 4),
      ]
    );
    expect(names(groups)).toEqual([
      ["Grandparents", ["Gran"]],
      ["Parents", ["Dad", "Mom", "Ex"]],
      ["Children", ["Ann", "Ben"]],
    ]);
  });

  it("keeps a former partner beside whoever they are with now", () => {
    const ex = person(6, "Ex", "1981-01-01");
    const neighbour = person(7, "Neighbour", "1983-01-01");
    const ned = person(8, "Ned", "1990-01-01");
    const groups = groupFamily(
      [dad, mom, ex, neighbour, ned],
      [partner(1, 2), formerPartner(1, 6), partner(6, 8), sibling(7, 1)]
    );
    expect(names(groups)).toEqual([["Family", ["Dad", "Mom", "Ex", "Ned", "Neighbour"]]]);
  });

  it("sorts an unlinked generation by age, oldest first", () => {
    const groups = groupFamily([ben, ann], []);
    expect(names(groups)).toEqual([["Not linked yet", ["Ann", "Ben"]]]);
  });

  it("puts people no relation reaches in a trailing group", () => {
    const groups = groupFamily([ann, dad, gran], [parent(1, 3)]);
    expect(names(groups)).toEqual([
      ["Parents", ["Dad"]],
      ["Children", ["Ann"]],
      ["Not linked yet", ["Gran"]],
    ]);
  });

  it("ignores relations pointing at people outside the given list", () => {
    const groups = groupFamily([ann, dad], [parent(1, 3), parent(99, 1)]);
    expect(names(groups)).toEqual([
      ["Parents", ["Dad"]],
      ["Children", ["Ann"]],
    ]);
  });

  it("terminates on a parent cycle instead of looping forever", () => {
    const groups = groupFamily([dad, mom], [parent(1, 2), parent(2, 1)]);
    expect(groups.flatMap(g => g.people.map(p => p.name)).sort()).toEqual(["Dad", "Mom"]);
  });

  it("returns no groups for an empty family", () => {
    expect(groupFamily([], [])).toEqual([]);
  });
});

describe("chipOrder", () => {
  const cousin = { ...person(6, "Cousin", "2011-01-01"), familyId: 2 };
  const due = { ...person(7, "Due", "2027-01-01"), isPregnancy: true };
  const loner = person(8, "Loner", "1990-01-01");

  it("puts the children first, then older generations, then linked households", () => {
    const order = chipOrder(
      [dad, mom, ann, ben, gran, cousin, due, loner],
      [parent(5, 1), parent(1, 3), parent(2, 3), parent(1, 4), parent(2, 4), partner(1, 2)],
      1
    );
    expect(order.map(p => p.name)).toEqual(["Ann", "Ben", "Dad", "Mom", "Gran", "Loner", "Cousin"]);
  });

  it("puts immediate people first, wherever they live", () => {
    const uncle = { ...person(9, "Uncle", "1985-01-01"), extended: true };
    const order = chipOrder([uncle, cousin, dad, ann], [parent(1, 3)], 1);
    expect(order.map(p => p.name)).toEqual(["Ann", "Dad", "Cousin", "Uncle"]);
  });

  it("puts an expected baby first when asked to", () => {
    const order = chipOrder([dad, ann, due], [parent(1, 3)], 1, { includeUnborn: true });
    expect(order.map(p => p.name)).toEqual(["Due", "Ann", "Dad"]);
  });
});

describe("chipLabels", () => {
  it("uses first names unless two people share one", () => {
    const labels = chipLabels([
      person(1, "Ann Smith", "2010-01-01"),
      person(2, "Ben Smith", "2012-01-01"),
      person(3, "Ben Jones", "2011-01-01"),
    ]);
    expect([...labels.values()]).toEqual(["Ann", "Ben Smith", "Ben Jones"]);
  });
});

describe("splitFamily", () => {
  const aunt = { ...person(6, "Aunt", "1984-01-01"), extended: true };

  it("separates immediate from extended, keeping the order it was given", () => {
    const { immediate, extended } = splitFamily([ben, aunt, ann]);
    expect(immediate).toEqual([ben, ann]);
    expect(extended).toEqual([aunt]);
  });

  it("follows one household's own choice over the signed-in user's", () => {
    const household = {
      familyId: 2,
      name: "Cabin",
      personIds: [ann.id, aunt.id],
      extendedIds: [ann.id],
    };
    const { immediate, extended } = splitFamily(asHouseholdSees([ben, aunt, ann], household));
    expect(immediate.map(p => p.name)).toEqual(["Aunt"]);
    expect(extended.map(p => p.name)).toEqual(["Ann"]);
  });
});

describe("people with an incomplete birth date", () => {
  const born = (id: number, name: string, kind: string, value: string): server.Person => ({
    ...person(id, name, "0001-01-01"),
    statedBirth: { kind, value },
  });

  it("sort by the earliest day it allows, with unknown last", () => {
    const siblings = [
      born(20, "Unknown", "unknown", ""),
      born(21, "May", "month", "1950-05"),
      born(22, "Around", "around", "1951"),
      born(23, "Year", "year", "1950"),
      person(24, "Exact", "1950-03-09"),
    ];
    const edges = siblings.map(p => parent(1, p.id));
    const group = groupFamily([dad, ...siblings], edges).find(g => g.title === "Children");
    expect(group?.people.map(p => p.name)).toEqual(["Year", "Exact", "May", "Around", "Unknown"]);
  });
});
