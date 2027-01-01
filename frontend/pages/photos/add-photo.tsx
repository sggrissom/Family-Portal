import * as preact from "preact";
import * as vlens from "vlens";
import * as rpc from "vlens/rpc";
import * as auth from "../../lib/authCache";
import { navigate } from "../../lib/navigate";
import * as server from "../../server";
import { Header, Footer } from "../../layout";
import { requireAuthInView } from "../../lib/authHelpers";
import { isVideoFile } from "../../lib/videoFiles";
import { mediaAccept, mediaFileProblem, noVideo, uploadMedia } from "../../lib/mediaUpload";
import { getIdFromRoute } from "../../lib/routeHelpers";
import { chipOrder } from "../../lib/familyGroups";
import { copy } from "../../lib/copy";
import { localDateString } from "../../lib/dateUtils";
import { returnPath, takeHandedOffPhotos, takeReturnPath } from "../../lib/addFlow";
import { NoFamilyMembersPage } from "../../components/NoFamilyMembersPage";
import { scrollSelectedChipIntoView } from "../../components/PersonChips";
import { PersonPicker } from "../../components/PersonPicker";
import { peopleChanges, takenLabel, type QueuedPhoto } from "../../lib/photoUploadQueue";
import "./add-photo-styles";
import "../../components/entry-form-styles";
import { TagPicker } from "../../components/TagPicker";
import {
  WhenField,
  newWhenField,
  setWhenAnchors,
  whenFieldFrom,
  whenSubmit,
} from "../../lib/whenField";
import { RecordWhenControl } from "../../components/RecordWhenControl";

type UploadItem = QueuedPhoto & {
  image: server.Image | null;
  savedPersonIds: number[];
  isVideo: boolean;
  progress: number;
};

type AddPhotoForm = {
  personIds: number[];
  caption: string;
  tagIds: number[];
  items: UploadItem[];
  pumping: boolean;
  validating: number;
  editingDate: boolean;
  newWhen: WhenField;
  finishing: boolean;
  dragActive: boolean;
  handedOff: boolean;
  error: string;
};

const useAddPhotoForm = vlens.declareHook((personId: number | null): AddPhotoForm => {
  scrollSelectedChipIntoView();
  return {
    personIds: personId ? [personId] : [],
    caption: "",
    tagIds: [],
    items: [],
    pumping: false,
    validating: 0,
    editingDate: false,
    newWhen: newWhenField("photo", []),
    finishing: false,
    dragActive: false,
    handedOff: false,
    error: "",
  };
});

type AddPhotoData = {
  people: server.Person[];
  tags: server.Tag[];
  video: server.GetVideoSupportResponse;
};

export async function fetch(route: string, prefix: string): Promise<rpc.Response<AddPhotoData>> {
  const [people, peopleErr] = await server.ListPeople({});
  if (!people) return [null, peopleErr];
  const [tags, tagsErr] = await server.ListTags({});
  if (!tags) return [null, tagsErr];
  const [video] = await server.GetVideoSupport({ familyId: 0 });
  const ordered = chipOrder(
    (people.people || []).filter(person => auth.canContribute(person.familyId)),
    people.relations || [],
    auth.getAuth()?.familyId ?? 0,
    { includeUnborn: true }
  );
  return [
    {
      people: ordered,
      tags: tags.tags.filter(tag => auth.canContribute(tag.familyId)),
      video: video ?? noVideo,
    },
    "",
  ];
}

export function view(route: string, prefix: string, data: AddPhotoData): preact.ComponentChild {
  const currentAuth = requireAuthInView();
  if (!currentAuth) {
    return;
  }

  if (data.people.length === 0) {
    return (
      <NoFamilyMembersPage
        message="Please add family members before adding photos"
        containerClass="entry-container"
      />
    );
  }

  const fromRoute = getIdFromRoute(route);
  const initial = data.people.some(p => p.id === fromRoute) ? fromRoute : null;
  const form = useAddPhotoForm(initial ?? null);

  if (!form.handedOff) {
    form.handedOff = true;
    const files = takeHandedOffPhotos();
    if (files.length > 0) addFiles(form, data.people, data.video, files);
  }

  return (
    <div>
      <Header isHome={false} />
      <main id="app" className="entry-container">
        <AddPhotoPage form={form} people={data.people} tags={data.tags} video={data.video} />
      </main>
      <Footer />
    </div>
  );
}

async function addFiles(
  form: AddPhotoForm,
  people: server.Person[],
  video: server.GetVideoSupportResponse,
  files: File[]
) {
  if (form.finishing) return;
  form.validating++;
  vlens.scheduleRedraw();
  const problems: string[] = [];
  try {
    for (const file of files) {
      const problem = await mediaFileProblem(file, video);
      if (problem) {
        problems.push(problem);
        continue;
      }
      form.items.push({
        file,
        previewUrl: URL.createObjectURL(file),
        state: "queued",
        error: "",
        image: null,
        savedPersonIds: [],
        isVideo: isVideoFile(file),
        progress: 0,
      });
    }
  } catch {
    problems.push("Couldn't check the selected files.");
  } finally {
    form.validating--;
  }
  form.error = problems.length > 0 ? `Skipped: ${problems.join("; ")}` : "";
  vlens.scheduleRedraw();
  pump(form, people, video);
}

async function pump(
  form: AddPhotoForm,
  people: server.Person[],
  video: server.GetVideoSupportResponse
) {
  if (form.pumping) return;
  form.pumping = true;

  let next: UploadItem | undefined;
  while ((next = form.items.find(item => item.state === "queued"))) {
    const item = next;
    item.state = "uploading";
    item.savedPersonIds = [...form.personIds];
    vlens.scheduleRedraw();

    const familyId = people.find(p => item.savedPersonIds.includes(p.id))?.familyId;
    try {
      item.image = await uploadMedia(
        item.file,
        item.savedPersonIds,
        familyId,
        fraction => {
          item.progress = fraction;
          vlens.scheduleRedraw();
        },
        video.multipartThreshold
      );
      item.state = "done";
    } catch (error) {
      item.state = "failed";
      item.error = error instanceof Error ? error.message : "The upload failed.";
    }
    vlens.scheduleRedraw();
  }

  form.pumping = false;
  if (form.finishing) {
    finish(form);
  }
}

function onFileSelect(
  form: AddPhotoForm,
  people: server.Person[],
  video: server.GetVideoSupportResponse,
  event: Event
) {
  const target = event.target as HTMLInputElement;
  const files = Array.from(target.files ?? []);
  target.value = "";
  if (files.length > 0) addFiles(form, people, video, files);
}

function onDragOver(form: AddPhotoForm, event: DragEvent) {
  event.preventDefault();
  form.dragActive = true;
  vlens.scheduleRedraw();
}

function onDragLeave(form: AddPhotoForm, event: DragEvent) {
  event.preventDefault();
  form.dragActive = false;
  vlens.scheduleRedraw();
}

function onDrop(
  form: AddPhotoForm,
  people: server.Person[],
  video: server.GetVideoSupportResponse,
  event: DragEvent
) {
  event.preventDefault();
  form.dragActive = false;
  const files = Array.from(event.dataTransfer?.files ?? []);
  if (files.length > 0) addFiles(form, people, video, files);
  vlens.scheduleRedraw();
}

function retry(
  form: AddPhotoForm,
  people: server.Person[],
  video: server.GetVideoSupportResponse,
  item: UploadItem
) {
  item.state = "queued";
  item.error = "";
  item.progress = 0;
  form.error = "";
  pump(form, people, video);
}

function remove(form: AddPhotoForm, item: UploadItem) {
  const index = form.items.indexOf(item);
  if (index >= 0) form.items.splice(index, 1);
  URL.revokeObjectURL(item.previewUrl);
  vlens.scheduleRedraw();
}

function tagged(form: AddPhotoForm, people: server.Person[]) {
  return people.filter(p => form.personIds.includes(p.id));
}

function togglePerson(form: AddPhotoForm, people: server.Person[], personId: number) {
  const index = form.personIds.indexOf(personId);
  if (index >= 0) form.personIds.splice(index, 1);
  else form.personIds.push(personId);
  setWhenAnchors(form.newWhen, tagged(form, people));
  vlens.scheduleRedraw();
}

function editDate(form: AddPhotoForm, people: server.Person[]) {
  form.editingDate = true;
  const first = form.items.find(item => item.image)?.image;
  form.newWhen = whenFieldFrom(
    "photo",
    first?.recordTime,
    first ? first.photoDate.split("T")[0] : localDateString(new Date()),
    tagged(form, people)
  );
  vlens.scheduleRedraw();
}

function onDone(form: AddPhotoForm, event: Event) {
  event.preventDefault();
  if (form.finishing || form.validating > 0 || form.items.length === 0) return;
  const when = form.editingDate ? whenSubmit(form.newWhen, new Date()) : null;
  if (when && "problem" in when) {
    form.error = when.problem;
    vlens.scheduleRedraw();
    return;
  }
  form.finishing = true;
  form.error = "";
  vlens.scheduleRedraw();
  if (!form.pumping) finish(form);
}

async function finish(form: AddPhotoForm) {
  if (!form.items.some(item => item.image)) {
    form.finishing = false;
    form.error = "None of these uploaded. Retry or remove them.";
    vlens.scheduleRedraw();
    return;
  }
  const caption = form.caption.trim();
  const problems: string[] = [];
  const when = form.editingDate ? whenSubmit(form.newWhen, new Date()) : null;
  const recordTime = when && "recordTime" in when ? when.recordTime : null;

  try {
    for (const item of form.items) {
      const image = item.image;
      if (!image) continue;

      // Keep successful edits so a retry only submits the remaining people changes.
      const { add, remove } = peopleChanges(item.savedPersonIds, form.personIds);
      if (add.length > 0) {
        const [resp, err] = await server.AddPeopleToPhoto({ photoId: image.id, personIds: add });
        if (resp?.success) item.savedPersonIds.push(...add);
        else problems.push(err || "Couldn't add people to the photo.");
      }
      for (const personId of remove) {
        const [resp, err] = await server.RemovePersonFromPhotoProc({ photoId: image.id, personId });
        if (resp?.success) item.savedPersonIds = item.savedPersonIds.filter(id => id !== personId);
        else problems.push(err || "Couldn't remove a person from the photo.");
      }

      if (caption || form.editingDate) {
        const [resp, err] = await server.UpdatePhoto({
          id: image.id,
          title: caption || (form.editingDate ? "" : image.title),
          description: image.description,
          recordTime,
          tagIds: null,
          addPersonIds: [],
        });
        if (resp) item.image = resp.image;
        else problems.push(err || "Couldn't save the photo details.");
      }

      if (form.tagIds.length > 0) {
        const [, err] = await server.UpdatePhotoTags({ photoId: image.id, tagIds: form.tagIds });
        if (err) problems.push(err);
      }
    }
  } catch {
    problems.push("Couldn't finish saving the photos. Please try again.");
  }

  if (problems.length > 0) {
    form.finishing = false;
    form.error = problems[0];
    vlens.scheduleRedraw();
    return;
  }

  form.items.forEach(item => URL.revokeObjectURL(item.previewUrl));
  const fallback = form.personIds.length === 1 ? `/profile/${form.personIds[0]}` : "/photos";
  navigate(takeReturnPath(fallback));
}

function cancel(event: Event) {
  event.preventDefault();
  navigate(takeReturnPath("/dashboard"));
}

function statusLabel(item: UploadItem): string {
  switch (item.state) {
    case "uploading":
      return item.isVideo && item.progress > 0
        ? `${copy.photos.uploading} ${Math.floor(item.progress * 100)}%`
        : copy.photos.uploading;
    case "queued":
      return copy.photos.uploading;
    case "done":
      return item.isVideo ? copy.photos.videoProcessing : copy.photos.uploaded;
    case "failed":
      return copy.photos.failed;
  }
}

interface AddPhotoPageProps {
  form: AddPhotoForm;
  people: server.Person[];
  tags: server.Tag[];
  video: server.GetVideoSupportResponse;
}

const AddPhotoPage = ({ form, people, tags, video }: AddPhotoPageProps) => {
  const hasItems = form.items.length > 0;
  const uploaded = form.items.filter(item => item.image).map(item => item.image!.photoDate);
  const taken = takenLabel(uploaded);
  const busy = form.items.some(item => item.state === "queued" || item.state === "uploading");
  const uploadErrors = new Set(
    form.items.filter(item => item.state === "failed").map(item => item.error || copy.photos.failed)
  );

  return (
    <div className="entry-card">
      <h1 className="entry-title">{copy.photos.title}</h1>

      <input
        id="photo-input"
        type="file"
        accept={mediaAccept(video)}
        multiple
        hidden
        onChange={vlens.cachePartial(onFileSelect, form, people, video)}
      />

      <div
        className={`photo-drop${form.dragActive ? " drag-active" : ""}${hasItems ? " has-items" : ""}`}
        onDragOver={vlens.cachePartial(onDragOver, form)}
        onDragLeave={vlens.cachePartial(onDragLeave, form)}
        onDrop={vlens.cachePartial(onDrop, form, people, video)}
      >
        {!hasItems ? (
          <div className="photo-drop-empty">
            <label htmlFor="photo-input" className="btn btn-primary">
              {video.enabled ? copy.photos.chooseWithVideo : copy.photos.choose}
            </label>
            <small>{copy.photos.dropHint}</small>
          </div>
        ) : (
          <div className="upload-grid">
            {form.items.map(item => (
              <div key={item.previewUrl} className={`upload-tile upload-${item.state}`}>
                {item.isVideo ? (
                  <video src={item.previewUrl} muted playsInline preload="metadata" />
                ) : (
                  <img src={item.previewUrl} alt="" />
                )}
                <span className="upload-tile-status" title={item.error || undefined}>
                  {statusLabel(item)}
                </span>
                {item.state === "failed" && (
                  <span className="upload-tile-actions">
                    <button
                      type="button"
                      disabled={form.finishing}
                      onClick={() => retry(form, people, video, item)}
                    >
                      Retry
                    </button>
                    <button
                      type="button"
                      disabled={form.finishing}
                      onClick={() => remove(form, item)}
                    >
                      Remove
                    </button>
                  </span>
                )}
              </div>
            ))}
            {!form.finishing && (
              <label htmlFor="photo-input" className="upload-tile upload-add">
                <span aria-hidden="true">+</span>
                {copy.photos.addMore}
              </label>
            )}
          </div>
        )}
      </div>

      {uploadErrors.size > 0 && (
        <div className="error-message" role="alert">
          {Array.from(uploadErrors, error => (
            <div key={error}>{error}</div>
          ))}
        </div>
      )}

      <form className="entry-form" onSubmit={vlens.cachePartial(onDone, form)} noValidate>
        <div className="entry-field">
          <span className="entry-label">{copy.photos.whoIsIn}</span>
          <PersonPicker
            pickerKey="photo-people"
            people={people}
            selected={form.personIds}
            onToggle={vlens.cachePartial(togglePerson, form, people)}
            label={copy.photos.whoIsIn}
            disabled={form.finishing}
          />
        </div>

        <div className="entry-field">
          <label htmlFor="caption">{copy.photos.caption}</label>
          <input
            id="caption"
            type="text"
            placeholder={copy.photos.captionPlaceholder}
            disabled={form.finishing}
            {...vlens.attrsBindInput(vlens.ref(form, "caption"))}
          />
        </div>

        <TagPicker
          label={copy.photos.tags}
          tags={tags}
          selected={form.tagIds}
          disabled={form.finishing}
        />

        {(taken || form.editingDate) && (
          <div className="photo-taken">
            <span className="entry-label">{copy.photos.taken}</span>
            {form.editingDate ? (
              <RecordWhenControl when={form.newWhen} disabled={form.finishing} />
            ) : (
              <span>
                {taken} ·{" "}
                <button
                  type="button"
                  className="link-button"
                  onClick={vlens.cachePartial(editDate, form, people)}
                >
                  {copy.photos.change}
                </button>
              </span>
            )}
          </div>
        )}

        {form.error && (
          <div className="error-message" role="alert">
            {form.error}
          </div>
        )}

        {!form.finishing && form.items.some(item => item.state === "failed") && (
          <p className="form-hint">Done skips the ones that didn’t upload.</p>
        )}

        <div className="entry-actions">
          {!hasItems && (
            <a href={returnPath("/dashboard")} className="btn btn-secondary" onClick={cancel}>
              {copy.measurement.cancel}
            </a>
          )}
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!hasItems || form.finishing || form.validating > 0}
          >
            {form.finishing
              ? busy
                ? `${copy.photos.uploading}…`
                : copy.photos.finishing
              : copy.photos.done}
          </button>
        </div>
      </form>
    </div>
  );
};
