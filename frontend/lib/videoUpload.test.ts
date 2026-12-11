import { afterEach, expect, test, vi } from "vitest";
import * as server from "../server";
import { uploadVideo } from "./videoUpload";

vi.mock("./authCache", () => ({ getAuth: () => ({ id: 1, familyId: 5 }) }));
vi.mock("../hooks/usePhotoStatus", () => ({ Status: { Processing: 1 } }));
vi.mock("../server", async importOriginal => ({
  ...(await importOriginal<typeof server>()),
  BeginVideoUpload: vi.fn(),
  ResumeVideoUpload: vi.fn(),
  CompleteVideoUpload: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

test("retrying the same video sends only the missing part", async () => {
  const saved = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
    removeItem: (key: string) => saved.delete(key),
  });
  const sent: string[] = [];
  vi.stubGlobal(
    "XMLHttpRequest",
    class {
      upload = {};
      status = 200;
      onload = () => {};
      async send(blob: Blob) {
        sent.push(await blob.text());
        this.onload();
      }
      open() {}
    }
  );
  const session = { uploadId: 7 };
  vi.mocked(server.BeginVideoUpload).mockResolvedValueOnce([
    { ...session, multipart: true, upload: {} as server.UploadInstructions },
    "",
  ]);
  vi.mocked(server.ResumeVideoUpload)
    .mockResolvedValueOnce([null, "Connection lost"])
    .mockResolvedValueOnce([
      { partBytes: 4, missing: [{ number: 2, url: "https://bucket/part" }] },
      "",
    ]);
  const image = { id: 10, status: 0 } as server.Image;
  vi.mocked(server.CompleteVideoUpload).mockResolvedValueOnce([{ image }, ""]);

  const file = new File(["12345678"], "clip.mp4", { type: "video/mp4" });
  await expect(uploadVideo(file, [], undefined, () => {}, 1)).rejects.toThrow("Connection lost");
  expect(saved.size).toBe(1);

  const progress = vi.fn();
  await expect(uploadVideo(file, [], undefined, progress, 1)).resolves.toEqual(image);
  expect(server.BeginVideoUpload).toHaveBeenCalledTimes(1);
  expect(server.ResumeVideoUpload).toHaveBeenLastCalledWith(session);
  expect(sent).toEqual(["5678"]);
  expect(progress.mock.calls).toEqual([[0.5], [1]]);
  expect(saved.size).toBe(0);
});
