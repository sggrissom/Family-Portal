import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VNode } from "preact";
import { VideoPlayer } from "./VideoPlayer";
import { VideoTranscript } from "./VideoTranscript";
import type { Image, GetVideoPlaybackResponse, GetVideoTranscriptResponse } from "../server";

const mocks = vi.hoisted(() => ({
  state: null as any,
  getPlayback: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock("vlens", () => ({
  declareHook: (init: () => unknown) => () => (mocks.state ??= init()),
  scheduleRedraw: vi.fn(),
}));
vi.mock("vlens/core", () => ({ replaceRoute: vi.fn(), getRoute: () => "" }));
vi.mock("vlens/css", () => ({ block: vi.fn() }));
vi.mock("../server", () => ({ GetVideoPlayback: mocks.getPlayback }));
vi.mock("../hooks/usePhotoStatus", () => ({
  Status: { Unknown: -1, Processing: 1, Failed: 2 },
  usePhotoStatus: () => ({ getStatus: () => -1 }),
}));
vi.mock("./ResponsiveImage", () => ({ FullImage: () => null }));
vi.mock("./VideoTranscript", () => ({ VideoTranscript: () => null }));
vi.mock("../lib/videoUpload", () => ({ uploadUrl: (url: string) => url }));

const playback = {
  playbackUrl: "https://media.example/video.mp4",
  mimeType: 'video/mp4; codecs="avc1.640028"',
  expiresAt: "2099-01-01T00:00:00Z",
} as GetVideoPlaybackResponse;

function render(id = 1) {
  return VideoPlayer({ photo: { id, status: 0 } as Image, playback });
}

function find(node: any, type: unknown): VNode<any> | undefined {
  if (!node || typeof node !== "object") return;
  if (node.type === type) return node;
  for (const child of [node.props?.children].flat(Infinity)) {
    const result = find(child, type);
    if (result) return result;
  }
}

function mountVideo() {
  const vnode = find(render(), "video")!;
  const video = {
    currentSrc: playback.playbackUrl,
    error: { code: 4 },
  };
  (vnode.ref as (el: unknown) => void)(video);
  return { vnode, video };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => (resolve = r));
  return { promise, resolve };
}

beforeEach(() => {
  mocks.state = null;
  vi.clearAllMocks();
  vi.stubGlobal("document", { createElement: () => ({ canPlayType: () => "probably" }) });
  vi.stubGlobal("window", { fetch: mocks.fetch });
});

describe("video error recovery", () => {
  it("ignores a probe that finishes after navigation, including back to the same photo", async () => {
    const pending = deferred<any>();
    mocks.fetch.mockReturnValue(pending.promise);
    const { vnode, video } = mountVideo();
    const checking = vnode.props.onError({ currentTarget: video });
    render(2);
    render(1);
    pending.resolve({ status: 206 });
    await checking;
    expect(mocks.state.problem).toBe("");
    expect(mocks.getPlayback).not.toHaveBeenCalled();
  });

  it("ignores a renewed link that finishes after navigation", async () => {
    mocks.fetch.mockResolvedValue({ status: 403 });
    const pending = deferred<any>();
    mocks.getPlayback.mockReturnValue(pending.promise);
    const { vnode, video } = mountVideo();
    const checking = vnode.props.onError({ currentTarget: video });
    await vi.waitFor(() => expect(mocks.getPlayback).toHaveBeenCalled());
    render(2);
    pending.resolve([{ ...playback, playbackUrl: "https://media.example/old.mp4" }, ""]);
    await checking;
    expect(mocks.state.playback).toBe(playback);
    expect(mocks.state.photoId).toBe(2);
  });

  it("recreates the player on retry even when the signed URL is unchanged", async () => {
    const cancel = vi.fn();
    mocks.fetch.mockResolvedValue({ status: 206, body: { cancel } });
    mocks.getPlayback.mockResolvedValue([playback, ""]);
    const { vnode, video } = mountVideo();
    await vnode.props.onError({ currentTarget: video });
    expect(mocks.state.problem).toBe("unsupported");
    const retryButton = find(render(), "button")!;
    expect(retryButton).toBeDefined();
    await retryButton.props.onClick();
    // onClick starts the asynchronous renewal.
    await vi.waitFor(() => expect(mocks.state.problem).toBe(""));
    expect(find(render(), "video")!.key).not.toBe(vnode.key);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("ignores an error that has cleared while probing", async () => {
    const pending = deferred<any>();
    mocks.fetch.mockReturnValue(pending.promise);
    const { vnode, video } = mountVideo();
    const checking = vnode.props.onError({ currentTarget: video });
    Object.assign(video, { error: null });
    pending.resolve({ status: 206 });
    await checking;
    expect(mocks.state.problem).toBe("");
  });
});

describe("clip bounds", () => {
  let frames: FrameRequestCallback[];

  beforeEach(() => {
    frames = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
  });

  function runFrames() {
    const pending = frames;
    frames = [];
    for (const cb of pending) cb(0);
  }

  type Props = {
    startAt?: number;
    endAt?: number;
    loop?: boolean;
    id?: number;
    playOnChange?: boolean;
    playRequest?: number;
    autoPlay?: boolean;
    onTime?: (seconds: number) => void;
  };

  function renderClip({ id = 1, ...props }: Props = {}, pb = playback) {
    return VideoPlayer({ photo: { id, status: 0 } as Image, playback: pb, ...props });
  }

  function fakeVideo(src = playback.playbackUrl) {
    const video = {
      currentSrc: src,
      currentTime: 0,
      paused: true,
      readyState: 1,
      error: null as { code: number } | null,
      play: vi.fn(() => {
        video.paused = false;
        return Promise.resolve();
      }),
      pause: vi.fn(() => {
        video.paused = true;
      }),
    };
    return video;
  }

  function mount(props: Props = {}, pb = playback) {
    const vnode = find(renderClip(props, pb), "video")!;
    const video = fakeVideo(pb.playbackUrl);
    (vnode.ref as (el: unknown) => void)(video);
    vnode.props.onLoadedMetadata({ currentTarget: video });
    return { vnode, video };
  }

  function fire(vnode: VNode<any>, video: unknown, event: string) {
    vnode.props[event]?.({ currentTarget: video });
  }

  function scrubber(props: Props = {}) {
    return find(renderClip(props), "input");
  }

  it("seeks to the clip start and shows a scrubber from 0:00 to the clip length", () => {
    const clip = { startAt: 24, endAt: 29 };
    const { vnode, video } = mount(clip);
    expect(video.currentTime).toBe(24);
    expect(vnode.props.controls).toBeFalsy();
    const range = scrubber(clip)!;
    expect(range.props.type).toBe("range");
    expect(range.props.min).toBe(0);
    expect(range.props.max).toBe(5);
    expect(range.props.value).toBe(0);
  });

  const clip = { startAt: 24, endAt: 29 };

  function play(vnode: VNode<any>, video: ReturnType<typeof fakeVideo>) {
    video.play();
    fire(vnode, video, "onPlay");
  }

  it("stops at the end, checking the playback clock between timeupdates", () => {
    const { vnode, video } = mount(clip);
    play(vnode, video);
    video.currentTime = 28.5;
    runFrames();
    expect(video.paused).toBe(false);
    video.currentTime = 29.02;
    runFrames();
    expect(video.paused).toBe(true);
    expect(video.currentTime).toBe(29);
  });

  it("stops at the end on timeupdate too", () => {
    const { vnode, video } = mount(clip);
    play(vnode, video);
    video.currentTime = 29.3;
    fire(vnode, video, "onTimeUpdate");
    expect(video.paused).toBe(true);
    expect(video.currentTime).toBe(29);
  });

  it("holds seeks inside the clip", () => {
    const { vnode, video } = mount(clip);
    video.currentTime = 60;
    fire(vnode, video, "onSeeked");
    expect(video.currentTime).toBe(29);
    video.currentTime = 3;
    fire(vnode, video, "onSeeking");
    expect(video.currentTime).toBe(24);
  });

  it("maps the scrubber to video time", () => {
    const { video } = mount(clip);
    scrubber(clip)!.props.onInput({ currentTarget: { value: "2.5" } });
    expect(video.currentTime).toBe(26.5);
    expect(scrubber(clip)!.props.value).toBe(2.5);
  });

  it("keeps transcript jumps inside the clip", () => {
    const { video } = mount(clip);
    const transcript = find(renderClip(clip), VideoTranscript)!;
    transcript.props.onSeek(26);
    expect(video.currentTime).toBe(26);
    transcript.props.onSeek(90);
    expect(video.currentTime).toBe(24);
    transcript.props.onSeek(2);
    expect(video.currentTime).toBe(24);
  });

  it("replays from the start after stopping at the end", () => {
    const { vnode, video } = mount(clip);
    play(vnode, video);
    video.currentTime = 29.1;
    runFrames();
    play(vnode, video);
    expect(video.currentTime).toBe(24);
    expect(video.paused).toBe(false);
  });

  it("keeps the bounds after the playback URL is renewed", async () => {
    mocks.fetch.mockResolvedValue({ status: 403 });
    const renewed = { ...playback, playbackUrl: "https://media.example/renewed.mp4" };
    mocks.getPlayback.mockResolvedValue([renewed, ""]);
    const { vnode, video } = mount(clip);
    play(vnode, video);
    video.currentTime = 27;
    fire(vnode, video, "onTimeUpdate");
    video.error = { code: 2 };
    await vnode.props.onError({ currentTarget: video });

    const fresh = mount(clip, renewed);
    expect(fresh.vnode.key).not.toBe(vnode.key);
    expect(fresh.video.currentTime).toBe(27);
    expect(fresh.vnode.props.controls).toBeFalsy();
    fresh.video.currentTime = 29.5;
    fire(fresh.vnode, fresh.video, "onTimeUpdate");
    expect(fresh.video.currentTime).toBe(29);
    expect(fresh.video.paused).toBe(true);
  });

  it("applies new bounds on the same player", () => {
    const { video } = mount(clip);
    const next = { startAt: 40, endAt: 45 };
    const vnode = find(renderClip(next), "video")!;
    expect(video.currentTime).toBe(40);
    expect(scrubber(next)!.props.max).toBe(5);
    play(vnode, video);
    video.currentTime = 45.2;
    runFrames();
    expect(video.paused).toBe(true);
    expect(video.currentTime).toBe(45);
  });

  it("loops only when asked to", () => {
    const looping = { ...clip, loop: true };
    const { vnode, video } = mount(looping);
    play(vnode, video);
    video.currentTime = 29.05;
    runFrames();
    expect(video.paused).toBe(false);
    expect(video.currentTime).toBe(24);
  });

  it("restarts loop preview after the browser pauses at the source end", () => {
    const { vnode, video } = mount({ ...clip, loop: true });
    play(vnode, video);
    video.currentTime = clip.endAt;
    video.paused = true;
    fire(vnode, video, "onEnded");
    expect(video.currentTime).toBe(clip.startAt);
    expect(video.paused).toBe(false);
  });

  it("replays a selected clip for each explicit list play request", () => {
    const { video } = mount(clip);
    video.currentTime = clip.endAt;
    renderClip({ ...clip, playRequest: 1 });
    expect(video.currentTime).toBe(clip.startAt);
    expect(video.paused).toBe(false);
    video.pause();
    video.currentTime = 26;
    renderClip({ ...clip, playRequest: 1 });
    expect(video.currentTime).toBe(26);
    expect(video.paused).toBe(true);
    renderClip({ ...clip, playRequest: 2 });
    expect(video.currentTime).toBe(clip.startAt);
    expect(video.paused).toBe(false);
  });

  it("behaves as before without an end time", () => {
    const { vnode, video } = mount({ startAt: 24 });
    expect(video.currentTime).toBe(24);
    expect(vnode.props.controls).toBe(true);
    expect(scrubber({ startAt: 24 })).toBeUndefined();
    play(vnode, video);
    video.currentTime = 90;
    fire(vnode, video, "onSeeked");
    fire(vnode, video, "onTimeUpdate");
    runFrames();
    expect(video.currentTime).toBe(90);
    expect(video.paused).toBe(false);
    const transcript = find(renderClip({ startAt: 24 }), VideoTranscript)!;
    transcript.props.onSeek(5);
    expect(video.currentTime).toBe(5);
  });

  it("plays a newly chosen clip from its start when asked to", () => {
    const { vnode, video } = mount({ startAt: 0 });
    video.currentTime = 12;
    renderClip({ ...clip, playOnChange: true });
    expect(video.currentTime).toBe(24);
    expect(video.paused).toBe(false);
    fire(vnode, video, "onPlay");
    renderClip({ ...clip, playOnChange: true });
    expect(video.play).toHaveBeenCalledOnce();
  });

  it("starts playing the next video at its clip when told to play on", () => {
    mount(clip);
    const { video } = mount({ id: 2, startAt: 5, endAt: 8, autoPlay: true });
    expect(video.currentTime).toBe(5);
    expect(video.paused).toBe(false);
  });

  it("waits for a press on a new video unless told to play on", () => {
    mount(clip);
    const { video } = mount({ id: 2, startAt: 5, endAt: 8 });
    expect(video.paused).toBe(true);
  });

  it("leaves play state alone on new bounds unless asked to", () => {
    const { video } = mount(clip);
    renderClip({ startAt: 40, endAt: 45 });
    expect(video.paused).toBe(true);
  });

  it("reports the playhead in video time", () => {
    const onTime = vi.fn();
    const { vnode, video } = mount({ startAt: 0, onTime });
    video.currentTime = 7.5;
    fire(vnode, video, "onTimeUpdate");
    expect(onTime).toHaveBeenLastCalledWith(7.5);
    video.currentTime = 3;
    fire(vnode, video, "onSeeked");
    expect(onTime).toHaveBeenLastCalledWith(3);
  });

  it("doesn't keep seeking when the start reads back a hair early", () => {
    const { vnode, video } = mount({ startAt: 32.3, endAt: 35 });
    expect(video.currentTime * 1000).toBeLessThan(32300);
    const seeks = vi.fn();
    let time = video.currentTime;
    Object.defineProperty(video, "currentTime", {
      get: () => time,
      set: (v: number) => {
        seeks(v);
        time = v;
      },
    });
    fire(vnode, video, "onSeeking");
    fire(vnode, video, "onSeeked");
    expect(seeks).not.toHaveBeenCalled();
  });

  it("replays from the start when the end reads back a hair early", () => {
    const bounds = { startAt: 30, endAt: 32.3 };
    const { vnode, video } = mount(bounds);
    play(vnode, video);
    video.currentTime = 32.35;
    runFrames();
    expect(video.paused).toBe(true);
    expect(video.currentTime * 1000).toBeLessThan(32300);
    play(vnode, video);
    expect(video.currentTime).toBe(30);
    runFrames();
    expect(video.paused).toBe(false);
  });

  it("watches the clock when a clip is chosen while the video is already playing", () => {
    const { vnode, video } = mount({ startAt: 0 });
    play(vnode, video);
    renderClip(clip);
    expect(video.currentTime).toBe(24);
    video.currentTime = 29.05;
    runFrames();
    expect(video.paused).toBe(true);
    expect(video.currentTime).toBe(29);
  });

  it("watches the renewed player's clock even before the old one's frame runs", async () => {
    mocks.fetch.mockResolvedValue({ status: 403 });
    const renewed = { ...playback, playbackUrl: "https://media.example/renewed.mp4" };
    mocks.getPlayback.mockResolvedValue([renewed, ""]);
    const { vnode, video } = mount(clip);
    play(vnode, video);
    video.error = { code: 2 };
    await vnode.props.onError({ currentTarget: video });

    const fresh = mount(clip, renewed);
    play(fresh.vnode, fresh.video);
    fresh.video.currentTime = 29.05;
    runFrames();
    runFrames();
    expect(fresh.video.paused).toBe(true);
    expect(fresh.video.currentTime).toBe(29);
  });

  function controlsFor(props: Props) {
    const buttons: VNode<any>[] = [];
    const walk = (node: any) => {
      if (!node || typeof node !== "object") return;
      if (node.type === "button" || node.type === "input") buttons.push(node);
      for (const child of [node.props?.children].flat(Infinity)) walk(child);
    };
    walk(renderClip(props));
    return (label: string) => buttons.find(b => b.props["aria-label"] === label);
  }

  it("has volume, mute and full screen controls in clip mode", () => {
    const { video } = mount(clip);
    Object.assign(video, { muted: false, volume: 1 });
    let control = controlsFor(clip);
    control("Mute")!.props.onClick();
    expect((video as any).muted).toBe(true);
    control = controlsFor(clip);
    expect(control("Mute")).toBeUndefined();
    control("Unmute")!.props.onClick();
    expect((video as any).muted).toBe(false);

    control("Volume")!.props.onInput({ currentTarget: { value: "0.4" } });
    expect((video as any).volume).toBe(0.4);
    expect(controlsFor(clip)("Volume")!.props.value).toBe(0.4);
  });

  it("goes full screen with the clip controls, or the native player where only that can", () => {
    const { vnode, video } = mount(clip);
    const stage = find(renderClip(clip), "div")!;
    const stageEl = { requestFullscreen: vi.fn(() => Promise.resolve()) };
    for (const child of [stage.props.children].flat(Infinity)) {
      if (child?.props?.className === "video-player-stage") child.ref(stageEl);
    }
    controlsFor(clip)("Full screen")!.props.onClick();
    expect(stageEl.requestFullscreen).toHaveBeenCalled();

    const iosVideo = Object.assign(video, { webkitEnterFullscreen: vi.fn() });
    for (const child of [find(renderClip(clip), "div")!.props.children].flat(Infinity)) {
      if (child?.props?.className === "video-player-stage") child.ref({});
    }
    (vnode.ref as (el: unknown) => void)(iosVideo);
    controlsFor(clip)("Full screen")!.props.onClick();
    expect(iosVideo.webkitEnterFullscreen).toHaveBeenCalled();
  });

  it("returns to the full video at the same moment when the end time goes away", () => {
    const { vnode, video } = mount(clip);
    play(vnode, video);
    video.currentTime = 26;
    renderClip({ startAt: 24 });
    expect(video.currentTime).toBe(26);
    video.currentTime = 40;
    fire(vnode, video, "onTimeUpdate");
    expect(video.currentTime).toBe(40);
    expect(video.paused).toBe(false);
  });
});

describe("captions", () => {
  const transcript = (texts: string[]) =>
    ({
      captionUrl: "/api/photo/1/captions",
      automatic: true,
      language: "en",
      segments: texts.map((text, i) => ({ startMs: i * 1000, endMs: i * 1000 + 900, text })),
    }) as GetVideoTranscriptResponse;

  function mountWith(t: GetVideoTranscriptResponse | null, video: any) {
    const vnode = find(
      VideoPlayer({ photo: { id: 1, status: 0 } as Image, playback, transcript: t }),
      "video"
    )!;
    (vnode.ref as (el: unknown) => void)(video);
    return vnode;
  }

  it("adds cues in script instead of a <track>, which stops iOS Safari playing the video", () => {
    vi.stubGlobal(
      "VTTCue",
      class {
        constructor(
          public startTime: number,
          public endTime: number,
          public text: string
        ) {}
      }
    );
    const cues: any[] = [];
    const track = {
      cues,
      addCue: (c: any) => cues.push(c),
      removeCue: (c: any) => cues.splice(cues.indexOf(c), 1),
    };
    const video = { addTextTrack: vi.fn(() => track) };

    const vnode = mountWith(transcript(["hi", "there"]), video);
    expect(find(vnode, "track")).toBeUndefined();
    expect(video.addTextTrack).toHaveBeenCalledWith("captions", "English (automatic)", "en");
    expect(cues.map(c => [c.startTime, c.endTime, c.text])).toEqual([
      [0, 0.9, "hi"],
      [1, 1.9, "there"],
    ]);

    mountWith(transcript(["edited"]), video);
    expect(video.addTextTrack).toHaveBeenCalledTimes(1);
    expect(cues.map(c => c.text)).toEqual(["edited"]);
  });

  it("keeps only the clip's part of the captions while a clip plays", () => {
    vi.stubGlobal(
      "VTTCue",
      class {
        constructor(
          public startTime: number,
          public endTime: number,
          public text: string
        ) {}
      }
    );
    const cues: any[] = [];
    const track = {
      cues,
      addCue: (c: any) => cues.push(c),
      removeCue: (c: any) => cues.splice(cues.indexOf(c), 1),
    };
    const video = { addTextTrack: vi.fn(() => track) };
    const t = transcript(["a", "b", "c", "d"]);
    const withClip = (endAt?: number) =>
      (
        find(
          VideoPlayer({
            photo: { id: 1, status: 0 } as Image,
            playback,
            transcript: t,
            startAt: 1.5,
            endAt,
          }),
          "video"
        )!.ref as (el: unknown) => void
      )(video);

    withClip(2.5);
    expect(cues.map(c => [c.startTime, c.endTime, c.text])).toEqual([
      [1.5, 1.9, "b"],
      [2, 2.5, "c"],
    ]);
    withClip(undefined);
    expect(cues.map(c => c.text)).toEqual(["a", "b", "c", "d"]);
  });

  it("adds no track without a transcript", () => {
    const video = { addTextTrack: vi.fn() };
    mountWith(null, video);
    expect(video.addTextTrack).not.toHaveBeenCalled();
  });
});
