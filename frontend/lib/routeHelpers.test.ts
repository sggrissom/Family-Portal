import { describe, expect, it } from "vitest";
import * as server from "@app/server";
import {
  RELATION_OPTIONS,
  addRelativePath,
  getIdFromRoute,
  linkToTreePath,
  relativeToAdd,
  treeToLinkTo,
} from "@app/lib/routeHelpers";

describe("adding a relative from the tree", () => {
  it.each([
    ["parent", server.StatedParent],
    ["partner", server.StatedPartner],
    ["sibling", server.StatedSibling],
    ["child", server.StatedChild],
  ] as const)("opens the form on a %s, leaving the gender open", (relation, stated) => {
    const adding = relativeToAdd(addRelativePath(relation, 12));
    expect(adding?.anchorId).toBe(12);
    expect(RELATION_OPTIONS[adding!.relationIndex]).toEqual({
      value: stated,
      label: relation,
      gender: null,
    });
  });

  it.each(["/add-person", "/add-person?group=extended", "/add-person?add=parent&of=x"])(
    "is nothing for %s",
    route => expect(relativeToAdd(route)).toBeNull()
  );

  it("is nothing for a relation the form doesn't offer", () => {
    expect(relativeToAdd("/add-person?add=cousin&of=12")).toBeNull();
  });
});

describe("linking someone from the tree", () => {
  it("opens their edit page and remembers whose tree it came from", () => {
    const path = linkToTreePath(7, 12);
    expect(getIdFromRoute(path)).toBe(7);
    expect(treeToLinkTo(path)).toBe(12);
  });

  it("is nobody's tree otherwise", () => {
    expect(treeToLinkTo("/edit-person/7")).toBeNull();
    expect(treeToLinkTo("/edit-person/7?link=x")).toBeNull();
  });
});
