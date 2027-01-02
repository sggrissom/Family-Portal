import { describe, expect, it } from "vitest";
import {
  activeDestination,
  activeSection,
  addPath,
  interviewPath,
  contextPersonId,
  legacyRedirect,
  pagePersonId,
  setPagePerson,
} from "./appNav";

describe("activeDestination", () => {
  it("maps each destination and its detail pages", () => {
    expect(activeDestination("/dashboard")).toBe("home");
    expect(activeDestination("/profile/12")).toBe("home");
    expect(activeDestination("/photos")).toBe("photos");
    expect(activeDestination("/view-photo/3")).toBe("photos");
    expect(activeDestination("/growth")).toBe("growth");
    expect(activeDestination("/view-growth/9")).toBe("growth");
    expect(activeDestination("/history")).toBe("history");
    expect(activeDestination("/books")).toBe("books");
    expect(activeDestination("/book/4")).toBe("books");
    expect(activeDestination("/same-age")).toBe("sameAge");
    expect(activeDestination("/season/2")).toBe("activities");
    expect(activeDestination("/chat")).toBe("chat");
    expect(activeDestination("/interviews")).toBe("interviews");
    expect(activeDestination("/interview/5/ask")).toBe("interviews");
    expect(activeDestination("/interview-questions")).toBe("interviews");
    expect(activeDestination("/search?q=walk")).toBe("search");
  });

  it("does not match a longer word that shares a prefix", () => {
    expect(activeDestination("/photos-archive")).toBeNull();
    expect(activeDestination("/growthy")).toBeNull();
    expect(activeDestination("/bookmarks")).toBeNull();
  });

  it("leaves pages outside the bar unmarked", () => {
    expect(activeDestination("/settings")).toBeNull();
    expect(activeDestination("/add-photo")).toBeNull();
  });
});

describe("activeSection", () => {
  it("files every feature under Explore", () => {
    expect(activeSection("/explore")).toBe("explore");
    expect(activeSection("/photos")).toBe("explore");
    expect(activeSection("/history")).toBe("explore");
    expect(activeSection("/competition/3")).toBe("explore");
    expect(activeSection("/chat")).toBe("explore");
    expect(activeSection("/people")).toBe("explore");
    expect(activeSection("/tree/7")).toBe("explore");
  });

  it("keeps Home and Search their own", () => {
    expect(activeSection("/dashboard")).toBe("home");
    expect(activeSection("/profile/4")).toBe("home");
    expect(activeSection("/search?q=walk")).toBe("search");
    expect(activeSection("/settings")).toBeNull();
  });
});

describe("legacyRedirect", () => {
  it("sends old URLs to their new names, keeping the rest of the route", () => {
    expect(legacyRedirect("/family-timeline")).toBe("/history");
    expect(legacyRedirect("/family-timeline?person=4")).toBe("/history?person=4");
    expect(legacyRedirect("/family-chart")).toBe("/growth");
    expect(legacyRedirect("/compare")).toBe("/same-age");
    expect(legacyRedirect("/person-activities/7")).toBe("/profile/7?tab=activities");
  });

  it("leaves current URLs alone", () => {
    expect(legacyRedirect("/history")).toBeNull();
    expect(legacyRedirect("/family-timelines")).toBeNull();
  });
});

describe("contextPersonId", () => {
  it("reads the person from pages about one person", () => {
    expect(contextPersonId("/profile/7")).toBe(7);
    expect(contextPersonId("/edit-person/7")).toBe(7);
    expect(contextPersonId("/tree/7")).toBe(7);
  });

  it("is null elsewhere", () => {
    expect(contextPersonId("/dashboard")).toBeNull();
    expect(contextPersonId("/view-photo/7")).toBeNull();
  });
});

describe("pagePersonId", () => {
  it("prefers the route, then what the page recorded for that path", () => {
    setPagePerson("/milestone/4", 9);
    expect(pagePersonId("/milestone/4")).toBe(9);
    expect(pagePersonId("/profile/2")).toBe(2);
    expect(pagePersonId("/milestone/5")).toBeNull();
    setPagePerson("/milestone/4", null);
    expect(pagePersonId("/milestone/4")).toBeNull();
  });
});

describe("addPath", () => {
  it("carries the person into the form", () => {
    expect(addPath("/add-growth", 5)).toBe("/add-growth/5");
    expect(addPath("/add-photo", null)).toBe("/add-photo");
  });
});

describe("interviewPath", () => {
  it("starts the person's interview, or picks someone on the Interviews page", () => {
    expect(interviewPath(5)).toBe("/interview/new/5");
    expect(interviewPath(null)).toBe("/interviews");
  });
});
