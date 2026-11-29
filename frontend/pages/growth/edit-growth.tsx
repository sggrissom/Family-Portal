import * as preact from "preact";
import * as vlens from "vlens";
import * as rpc from "vlens/rpc";
import { navigate } from "../../lib/navigate";
import * as server from "../../server";
import { Header, Footer } from "../../layout";
import { requireAuthInView } from "../../lib/authHelpers";
import { getIdFromRoute } from "../../lib/routeHelpers";
import { copy } from "../../lib/copy";
import { WhenField, newWhenField, whenSubmit } from "../../lib/whenField";
import { CheckupEntry, entryForRecord, heightValue, weightValue } from "../../lib/checkup";
import { ErrorPage, ViewOnlyPage } from "../../components/ErrorPage";
import { canContribute } from "../../lib/authCache";
import { HeightField, WeightField } from "../../components/MeasurementFields";
import { SegmentedControl } from "../../components/SegmentedControl";
import { RecordWhenControl } from "../../components/RecordWhenControl";
import { FormError } from "../../components/FormError";
import "../../components/entry-form-styles";

type MeasurementKind = "height" | "weight";

const KINDS: { value: MeasurementKind; label: string }[] = [
  { value: "height", label: copy.measurement.height },
  { value: "weight", label: copy.measurement.weight },
];

type EditGrowthForm = {
  kind: MeasurementKind;
  entry: CheckupEntry;
  when: WhenField;
  error: string;
  saving: boolean;
};

const useEditGrowthForm = vlens.declareHook(
  (record: server.GrowthData, people: server.Person[]): EditGrowthForm => ({
    kind: record.measurementType === server.Height ? "height" : "weight",
    entry: entryForRecord(record),
    when: {
      ...newWhenField("measurement", people, "date"),
      date: record.measurementDate.split("T")[0],
    },
    error: "",
    saving: false,
  })
);

export async function fetch(route: string, prefix: string) {
  const growthId = getIdFromRoute(route);

  if (!growthId) {
    throw new Error("Growth record ID is required");
  }

  const [resp, err] = await server.GetGrowthData({ id: growthId });
  if (!resp) return [null, err] as rpc.Response<EditGrowthData>;
  const [peopleResp] = await server.ListPeople({});
  const person = peopleResp?.people.find(p => p.id === resp.growthData.personId);
  return [{ ...resp, people: person ? [person] : [] }, ""] as rpc.Response<EditGrowthData>;
}

type EditGrowthData = server.GetGrowthDataResponse & { people: server.Person[] };

export function view(route: string, prefix: string, data: EditGrowthData): preact.ComponentChild {
  const currentAuth = requireAuthInView();
  if (!currentAuth) {
    return;
  }

  if (!data.growthData) {
    return (
      <ErrorPage
        title="Growth Record Not Found"
        message="The growth record you're trying to edit could not be found"
        containerClass="entry-container"
      />
    );
  }

  if (!canContribute(data.growthData.familyId)) {
    return <ViewOnlyPage backLink={`/view-growth/${data.growthData.id}`} />;
  }

  const form = useEditGrowthForm(data.growthData, data.people);

  return (
    <div>
      <Header isHome={false} />
      <main id="app" className="entry-container">
        <EditGrowthPage form={form} record={data.growthData} />
      </main>
      <Footer />
    </div>
  );
}

function setKind(form: EditGrowthForm, kind: MeasurementKind) {
  form.kind = kind;
  form.error = "";
  vlens.scheduleRedraw();
}

async function save(form: EditGrowthForm, record: server.GrowthData, event: Event) {
  event.preventDefault();
  if (form.saving) return;

  const parsed = form.kind === "height" ? heightValue(form.entry) : weightValue(form.entry);
  const when = whenSubmit(form.when, new Date());
  const problem =
    parsed.error ||
    (parsed.value ? "" : `Enter a ${form.kind}`) ||
    ("problem" in when ? when.problem : "");
  if (problem || !parsed.value || "problem" in when) {
    form.error = problem;
    vlens.scheduleRedraw();
    return;
  }

  form.saving = true;
  form.error = "";
  vlens.scheduleRedraw();

  const [resp, err] = await server.UpdateGrowthData({
    id: record.id,
    measurementType: form.kind,
    value: parsed.value.value,
    unit: parsed.value.unit,
    recordTime: when.recordTime,
  });
  if (!resp) {
    form.error = err || "That measurement could not be saved.";
    form.saving = false;
    vlens.scheduleRedraw();
    return;
  }
  navigate(`/profile/${record.personId}`);
}

const EditGrowthPage = ({ form, record }: { form: EditGrowthForm; record: server.GrowthData }) => {
  const disabled = form.saving;
  return (
    <div className="entry-card">
      <h1 className="entry-title">Edit measurement</h1>
      {record.recordedBy && (
        <p className="entry-hint entry-recorded">{copy.recordedBy(record.recordedBy)}</p>
      )}

      <form className="entry-form" onSubmit={vlens.cachePartial(save, form, record)} noValidate>
        <div className="entry-subject">
          <SegmentedControl
            label="Measurement type"
            options={KINDS}
            value={form.kind}
            onChange={vlens.cachePartial(setKind, form)}
            disabled={disabled}
          />
          <RecordWhenControl when={form.when} disabled={disabled} />
        </div>

        <FormError message={form.error} />

        {form.kind === "height" ? (
          <HeightField entry={form.entry} disabled={disabled} />
        ) : (
          <WeightField entry={form.entry} disabled={disabled} />
        )}

        <div className="entry-actions">
          <a href={`/profile/${record.personId}`} className="btn btn-secondary">
            {copy.measurement.cancel}
          </a>
          <button type="submit" className="btn btn-primary" disabled={disabled}>
            {form.saving ? copy.measurement.saving : copy.measurement.save}
          </button>
        </div>
      </form>
    </div>
  );
};
