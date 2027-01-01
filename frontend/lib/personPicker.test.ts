import { beforeEach, describe, expect, it } from "vitest";
import { lastPersonAmong, rememberPerson } from "./addFlow";
import { newPickerState, pickerView } from "./personPicker";

const person = (id: number, name: string, extended = false) => ({ id, name, extended });

const ann = person(1, "Ann Hill");
const june = person(2, "June Ray", true);
const ben = person(3, "Ben Hill");
const jose = person(4, "José Hill", true);
const everyone = [ann, june, ben, jose];

const names = (people: { name: string }[]) => people.map(p => p.name);

describe("pickerView", () => {
  it("shows immediate people first and keeps the rest behind More family", () => {
    const view = pickerView(everyone, [], newPickerState());
    expect(names(view.first)).toEqual(["Ann Hill", "Ben Hill"]);
    expect(view.expandable).toBe(true);
    expect(view.open).toBe(false);
  });

  it("shows a selected extended person without expanding", () => {
    const view = pickerView(everyone, [june.id], newPickerState());
    expect(names(view.first)).toEqual(["Ann Hill", "Ben Hill", "June Ray"]);
  });

  it("has nothing to expand when nobody is extended", () => {
    const view = pickerView([ann, ben], [], newPickerState());
    expect(view.expandable).toBe(false);
  });

  it("lists everyone not already shown once expanded", () => {
    const state = newPickerState();
    pickerView(everyone, [june.id], state);
    state.open = true;
    const view = pickerView(everyone, [june.id], state);
    expect(names(view.more)).toEqual(["José Hill"]);
  });

  it("keeps people in place while they are picked, then shows them after closing", () => {
    const state = newPickerState();
    pickerView(everyone, [], state);
    state.open = true;
    const picked = pickerView(everyone, [june.id], state);
    expect(names(picked.first)).toEqual(["Ann Hill", "Ben Hill"]);
    expect(names(picked.more)).toEqual(["June Ray", "José Hill"]);

    state.open = false;
    const closed = pickerView(everyone, [june.id], state);
    expect(names(closed.first)).toEqual(["Ann Hill", "Ben Hill", "June Ray"]);
  });

  it("finds anyone by part of their name, immediate people first", () => {
    const state = { ...newPickerState(), open: true, query: " hill" };
    expect(names(pickerView(everyone, [], state).more)).toEqual([
      "Ann Hill",
      "Ben Hill",
      "José Hill",
    ]);
    state.query = "hill jose";
    expect(names(pickerView(everyone, [], state).more)).toEqual(["José Hill"]);
    state.query = "nobody";
    expect(pickerView(everyone, [], state).more).toEqual([]);
  });

  it("starts expanded when nobody is immediate", () => {
    const view = pickerView([june, jose], [], newPickerState());
    expect(view.open).toBe(true);
    expect(view.first).toEqual([]);
    expect(names(view.more)).toEqual(["June Ray", "José Hill"]);
  });
});

describe("the last person picked", () => {
  beforeEach(() => localStorage.clear());

  it("is an immediate person", () => {
    rememberPerson(ann);
    rememberPerson(june);
    expect(lastPersonAmong(everyone)).toBe(ann.id);
  });

  it("is forgotten when cleared", () => {
    rememberPerson(ann);
    rememberPerson(null);
    expect(lastPersonAmong(everyone)).toBeNull();
  });

  it("does not count once they become extended or can't be picked", () => {
    rememberPerson(ann);
    expect(lastPersonAmong([{ ...ann, extended: true }, ben])).toBeNull();
    expect(lastPersonAmong([ben])).toBeNull();
  });
});
