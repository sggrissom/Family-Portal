import { formatDate as formatPhotoDate } from "../../lib/dateUtils";
import * as preact from "preact";
import * as vlens from "vlens";
import { navigate } from "../../lib/navigate";
import * as rpc from "vlens/rpc";
import * as auth from "../../lib/authCache";
import * as server from "../../server";
import { Header, Footer } from "../../layout";
import { ThumbnailImage } from "../../components/ResponsiveImage";
import { ViewOnlyPage } from "../../components/ErrorPage";
import "./edit-photo-styles";
import "../../components/entry-form-styles";
import { copy } from "../../lib/copy";
import { TagPicker, toggleId } from "../../components/TagPicker";

import { getIdFromRoute } from "../../lib/routeHelpers";
import { recordDateLabel } from "../../lib/recordTime";
import { WhenField, newWhenField, whenFieldFrom, whenSubmit } from "../../lib/whenField";
import { RecordWhenControl } from "../../components/RecordWhenControl";

type EditPhotoData = {
  photo: server.GetPhotoResponse;
  tags: server.Tag[];
  suggestions: server.VideoMetadataSuggestions | null;
};

export async function fetch(route: string, prefix: string): Promise<rpc.Response<EditPhotoData>> {
  const photoId = getIdFromRoute(route) || 0;
  const [photo, photoErr] = await server.GetPhoto({ id: photoId });
  if (photoErr) return [null, photoErr];
  const [[tagsResp], [suggestions]] = await Promise.all([
    server.ListTags({}),
    photo?.image.mediaKind === server.MediaVideo
      ? server.GetVideoMetadataSuggestions({ id: photoId })
      : Promise.resolve([null] as const),
  ]);
  return [{ photo: photo!, tags: tagsResp?.tags ?? [], suggestions }, ""];
}

type EditPhotoForm = {
  title: string;
  description: string;
  when: WhenField;
  tagIds: number[];
  addPersonIds: number[];
  loading: boolean;
  error: string;
};

const useEditPhotoForm = vlens.declareHook(
  (photo: server.Image | undefined, people: server.Person[]): EditPhotoForm => {
    if (!photo) {
      return {
        title: "",
        description: "",
        when: newWhenField("photo", people),
        tagIds: [],
        addPersonIds: [],
        loading: false,
        error: "",
      };
    }

    return {
      title: photo.title || "",
      description: photo.description || "",
      when: whenFieldFrom("photo", photo.recordTime, photo.photoDate, people),
      tagIds: [...(photo.tagIds ?? [])],
      addPersonIds: [],
      loading: false,
      error: "",
    };
  }
);

export function view(route: string, prefix: string, data: EditPhotoData): preact.ComponentChild {
  const currentAuth = auth.getAuth();
  if (!currentAuth || currentAuth.id <= 0) {
    auth.clearAuth();
    navigate("/login");
    return;
  }

  if (!data.photo || !data.photo.image) {
    return (
      <div>
        <Header isHome={false} />
        <main id="app" className="entry-container">
          <div className="error-page">
            <h1>Error</h1>
            <p>Photo not found or access denied</p>
            <a href="/dashboard" className="btn btn-primary">
              Back to Dashboard
            </a>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  if (!auth.canContribute(data.photo.image.familyId)) {
    return <ViewOnlyPage backLink={`/view-photo/${data.photo.image.id}`} />;
  }

  const form = useEditPhotoForm(data.photo.image, data.photo.people ?? []);

  return (
    <div>
      <Header isHome={false} />
      <main id="app" className="entry-container">
        <EditPhotoPage
          form={form}
          photo={data.photo.image}
          allTags={data.tags}
          suggestions={data.suggestions}
        />
      </main>
      <Footer />
    </div>
  );
}

async function onSubmitEdit(form: EditPhotoForm, photo: server.Image, event: Event) {
  event.preventDefault();
  form.loading = true;
  form.error = "";

  const when = whenSubmit(form.when, new Date());
  if ("problem" in when) {
    form.error = when.problem;
    form.loading = false;
    vlens.scheduleRedraw();
    return;
  }
  await saveEdit(form, photo, when.recordTime);
}

async function saveEdit(form: EditPhotoForm, photo: server.Image, recordTime: server.RecordTime) {
  try {
    const updateRequest: server.UpdatePhotoRequest = {
      id: photo.id,
      title: form.title.trim(),
      description: form.description.trim(),
      recordTime,
      tagIds: form.tagIds,
      addPersonIds: form.addPersonIds,
    };

    const [resp, err] = await server.UpdatePhoto(updateRequest);

    if (err) {
      form.error = err;
      form.loading = false;
      vlens.scheduleRedraw();
      return;
    }

    if (resp && resp.image) {
      navigate(`/view-photo/${photo.id}`);
    } else {
      form.error = copy.photos.saveFailed;
      form.loading = false;
      vlens.scheduleRedraw();
    }
  } catch (error) {
    form.error = copy.photos.saveFailed;
    form.loading = false;
    vlens.scheduleRedraw();
  }
}

interface EditPhotoPageProps {
  form: EditPhotoForm;
  photo: server.Image;
  allTags: server.Tag[];
  suggestions: server.VideoMetadataSuggestions | null;
}

const EditPhotoPage = ({ form, photo, allTags, suggestions }: EditPhotoPageProps) => {
  const suggestedTags = allTags.filter(tag => suggestions?.tagIds.includes(tag.id));
  return (
    <div className="entry-card">
      <h1 className="entry-title">{copy.photos.editTitle}</h1>

      <div className="edit-photo-preview">
        <ThumbnailImage photoId={photo.id} alt={photo.title} className="preview-image" />
        <div className="photo-info">
          <span>{recordDateLabel(photo.recordTime, photo.photoDate, formatPhotoDate)}</span>
          <span>
            {copy.photos.uploadedOn} {formatPhotoDate(photo.createdAt)}
          </span>
        </div>
      </div>

      <form
        className="entry-form"
        onSubmit={vlens.cachePartial(onSubmitEdit, form, photo)}
        noValidate
      >
        {form.error && (
          <div className="error-message" role="alert">
            {form.error}
          </div>
        )}

        {suggestions &&
          (suggestions.title || suggestedTags.length > 0 || suggestions.people.length > 0) && (
            <fieldset className="entry-field" disabled={form.loading}>
              <legend className="entry-label">Suggestions from the transcript</legend>
              {suggestions.title && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    form.title = suggestions.title;
                    vlens.scheduleRedraw();
                  }}
                >
                  Use as title: {suggestions.title}
                </button>
              )}
              {suggestedTags.length > 0 && (
                <TagPicker
                  label="Suggested tags"
                  tags={suggestedTags}
                  selected={form.tagIds}
                  disabled={form.loading}
                />
              )}
              {suggestions.people.length > 0 && (
                <div className="entry-field">
                  <span className="entry-label" id="transcript-people-label">
                    People mentioned
                  </span>
                  <div
                    className="tag-picker"
                    role="group"
                    aria-labelledby="transcript-people-label"
                  >
                    {suggestions.people.map(person => (
                      <button
                        key={person.id}
                        type="button"
                        className={`tag-pill${form.addPersonIds.includes(person.id) ? " selected" : ""}`}
                        aria-pressed={form.addPersonIds.includes(person.id)}
                        onClick={() => toggleId(form.addPersonIds, person.id)}
                      >
                        {person.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </fieldset>
          )}

        <div className="entry-field">
          <label htmlFor="title">{copy.photos.caption}</label>
          <input
            id="title"
            type="text"
            placeholder={copy.photos.captionPlaceholder}
            disabled={form.loading}
            {...vlens.attrsBindInput(vlens.ref(form, "title"))}
          />
        </div>

        <div className="entry-field">
          <label htmlFor="description">{copy.photos.description}</label>
          <textarea
            id="description"
            rows={3}
            placeholder={copy.photos.captionPlaceholder}
            disabled={form.loading}
            {...vlens.attrsBindInput(vlens.ref(form, "description"))}
          />
        </div>

        <div className="entry-subject">
          <span className="entry-label">{copy.photos.taken}</span>
          <RecordWhenControl when={form.when} disabled={form.loading} />
        </div>

        <TagPicker
          label={copy.photos.tags}
          tags={allTags}
          selected={form.tagIds}
          disabled={form.loading}
        />

        <div className="entry-actions">
          <a href={`/view-photo/${photo.id}`} className="btn btn-secondary">
            {copy.measurement.cancel}
          </a>
          <button type="submit" className="btn btn-primary" disabled={form.loading}>
            {form.loading ? copy.photos.finishing : copy.photos.save}
          </button>
        </div>
      </form>
    </div>
  );
};
