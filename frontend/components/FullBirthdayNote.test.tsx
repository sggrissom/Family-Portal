import * as preact from "preact";
import type { ComponentChild, VNode } from "preact";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Person, StatedDate } from "../server";
import { FullBirthdayNote } from "./FullBirthdayNote";

const auth = vi.hoisted(() => ({ canContribute: vi.fn() }));
vi.mock("vlens/css", () => ({ block: () => {} }));
vi.mock("../lib/authCache", () => auth);

const person = (id: number, name: string, birth: StatedDate, more: Partial<Person> = {}) =>
  ({
    id,
    name,
    familyId: 1,
    isPregnancy: false,
    statedBirth: birth,
    birthday: birth.kind === "day" ? `${birth.value}T00:00:00Z` : "0001-01-01T00:00:00Z",
    ...more,
  }) as Person;

const year = { kind: "year", value: "1950" };
const unknown = { kind: "unknown", value: "" };
const day = { kind: "day", value: "2020-06-15" };

function read(node: ComponentChild): { text: string; links: string[] } {
  if (Array.isArray(node)) {
    const parts = node.map(read);
    return { text: parts.map(p => p.text).join(""), links: parts.flatMap(p => p.links) };
  }
  if (node === null || node === undefined || typeof node === "boolean")
    return { text: "", links: [] };
  if (typeof node !== "object") return { text: String(node), links: [] };
  const { type, props } = node as VNode<any>;
  if (typeof type === "function") return read((type as (props: any) => ComponentChild)(props));
  const inner = read(props.children);
  return type === "a" ? { text: inner.text, links: [props.href, ...inner.links] } : inner;
}

const note = (people: Person[]) => read(<FullBirthdayNote people={people} />);

beforeEach(() => auth.canContribute.mockReset().mockReturnValue(true));

describe("the full birthday note", () => {
  it("links a contributor to the edit form of each person without a full birthday", () => {
    const people = [
      person(1, "Gran", year),
      person(2, "Ada", day),
      person(3, "Rose", unknown),
      person(4, "Tom", { kind: "month", value: "1950-05" }),
    ];
    expect(note(people)).toEqual({
      text: "This goes by exact age. Add a full birthday for Gran, Rose and Tom.",
      links: ["/edit-person/1", "/edit-person/3", "/edit-person/4"],
    });
  });

  it("only explains to someone who can't edit the person", () => {
    auth.canContribute.mockImplementation((familyId: number) => familyId === 1);
    const shared = person(5, "Aunt June", year, { familyId: 2 });
    expect(note([shared])).toEqual({
      text: "This goes by exact age. Aunt June has no full birthday.",
      links: [],
    });
    expect(note([person(1, "Gran", year), shared, { ...shared, name: "Ray" }])).toEqual({
      text: "This goes by exact age. Add a full birthday for Gran. Aunt June and Ray have no full birthday.",
      links: ["/edit-person/1"],
    });
  });

  it("says nothing about full birthdays or an expected baby", () => {
    const baby = person(6, "Baby", day, { isPregnancy: true });
    expect(note([person(2, "Ada", day), baby]).text).toBe("");
  });

  it("doesn't ask for the birthday of someone who has died", () => {
    expect(note([person(1, "Gran", year, { died: true })]).text).toBe("");
  });
});
