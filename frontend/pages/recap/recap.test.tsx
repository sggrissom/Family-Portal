import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VNode } from "preact";
import type * as server from "../../server";

vi.mock("vlens/css", () => ({ block: () => {} }));
vi.mock("vlens", () => ({
  declareHook:
    <P extends any[], R>(make: (...p: P) => R) =>
    (...p: P) =>
      make(...p),
  cachePartial:
    (fn: (...args: any[]) => any, ...args: any[]) =>
    (...rest: any[]) =>
      fn(...args, ...rest),
  scheduleRedraw: () => {},
}));
vi.mock("../../layout", () => ({ Header: () => null, Footer: () => null }));
const playback = vi.hoisted(() => vi.fn());
vi.mock("../../server", () => ({
  GetRecap: vi.fn(),
  GetRecapVideoPlayback: (req: unknown) => playback(req),
}));

import { view } from "./recap";

/** Expands function components so the test can read the page as the browser would. */
function expand(node: any): any {
  if (Array.isArray(node)) return node.map(expand);
  if (!node || typeof node !== "object") return node;
  if (typeof node.type === "function") return expand(node.type(node.props));
  const children = node.props?.children;
  return { ...node, props: { ...node.props, children: expand(children) } };
}

function findAll(node: any, match: (node: VNode<any>) => boolean, found: VNode<any>[] = []) {
  if (Array.isArray(node)) node.forEach(child => findAll(child, match, found));
  else if (node && typeof node === "object") {
    if (match(node)) found.push(node);
    findAll(node.props?.children, match, found);
  }
  return found;
}

const token = "0123456789abcdef0123456789abcdef";

const recap = (media: server.RecapMedia[]): server.PublishedRecap => ({
  eventName: "Recap Classic",
  subtitle: "",
  place: "",
  snapshotLabel: "",
  media,
  routines: [
    {
      name: "Crew Battle",
      descriptors: "",
      roster: "",
      summary: "",
      performances: [{ when: "", matchup: "", results: [], media: [] }],
    },
  ],
});

describe("recap page", () => {
  beforeEach(() => {
    playback.mockReset();
    playback.mockResolvedValue([null, "This link isn't available"]);
  });

  it("shows each photo thumbnail at medium size", () => {
    const url = `/recap/${token}/media/0`;
    const page = expand(
      view(`/recap/${token}`, "/recap", {
        recap: recap([{ kind: "photo", url, index: 0, status: "" }]),
      })
    );
    const thumbs = findAll(page, node => node.type === "img");
    expect(thumbs.map(img => img.props.src)).toEqual([`${url}?size=medium`]);
  });

  it("asks for a video's playback by the page's token and the item's index", () => {
    expand(
      view(`/recap/${token}`, "/recap", {
        recap: recap([{ kind: "video", url: "/somewhere/else.jpg", index: 4, status: "ready" }]),
      })
    );
    expect(playback).toHaveBeenCalledWith({ token, index: 4 });
  });
});
