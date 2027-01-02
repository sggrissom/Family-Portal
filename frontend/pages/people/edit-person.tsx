import * as preact from "preact";
import * as vlens from "vlens";
import * as rpc from "vlens/rpc";
import { navigate } from "../../lib/navigate";
import * as server from "../../server";
import { Header, Footer } from "../../layout";
import { requireAuthInView } from "../../lib/authHelpers";
import { copy } from "../../lib/copy";
import { canContribute } from "../../lib/authCache";
import { ViewOnlyPage } from "../../components/ErrorPage";
import { getIdFromRoute, treeToLinkTo } from "../../lib/routeHelpers";
import { PersonSharingSection } from "../../components/PersonSharing";
import { PersonRelationsSection } from "../../components/PersonRelations";
import { PersonDeletionSection } from "../../components/PersonDeletion";
import { FormError } from "../../components/FormError";
import { BirthDetailsFields } from "../../components/BirthDetailsFields";
import { DeathFields } from "../../components/DeathFields";
import { StatedDateField } from "../../components/StatedDateField";
import { BirthForm, birthFormFor, newBirthForm, personBirthRequest } from "../../lib/birthDetails";
import {
  DeathForm,
  StatedForm,
  deathFormFrom,
  deathRequest,
  newStatedForm,
  statedFormFrom,
} from "../../lib/statedDate";
import "./add-person-styles";

type EditPersonForm = {
  name: string;
  gender: number;
  born: StatedForm;
  isPregnancy: boolean;
  birth: BirthForm;
  death: DeathForm;
  error: string;
  loading: boolean;
};

const useEditPersonForm = vlens.declareHook(
  (): EditPersonForm => ({
    name: "",
    gender: 0,
    born: newStatedForm(),
    isPregnancy: false,
    birth: newBirthForm(),
    death: deathFormFrom(null),
    error: "",
    loading: false,
  })
);

export async function fetch(route: string, prefix: string) {
  const personId = getIdFromRoute(route) || 0;
  return server.GetPerson({ id: personId });
}

export function view(
  route: string,
  prefix: string,
  data: server.GetPersonResponse
): preact.ComponentChild {
  const currentAuth = requireAuthInView();
  if (!currentAuth) {
    return null;
  }

  if (!data.person) {
    return (
      <div>
        <Header isHome={false} />
        <main id="app" className="add-person-container">
          <div className="error-page">
            <h1>Error</h1>
            <p>Person not found</p>
            <a href="/dashboard" className="btn btn-primary">
              Back to Dashboard
            </a>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  if (!canContribute(data.person.familyId)) {
    return <ViewOnlyPage backLink={`/profile/${data.person.id}`} />;
  }

  const form = useEditPersonForm();

  if (!form.name && data.person.name) {
    form.name = data.person.name;
    form.gender = data.person.gender;
    form.isPregnancy = data.person.isPregnancy;
    form.born = statedFormFrom(data.person.statedBirth);
    form.birth = birthFormFor(data.person, data.growthData ?? []);
    form.death = deathFormFrom(data.person);
  }

  return (
    <div>
      <Header isHome={false} />
      <main id="app" className="add-person-container">
        <EditPersonPage
          form={form}
          personId={data.person.id}
          personName={data.person.name}
          linkTo={treeToLinkTo(route)}
        />
      </main>
      <Footer />
    </div>
  );
}

async function onUpdatePersonClicked(form: EditPersonForm, personId: number, event: Event) {
  event.preventDefault();
  const birthRequest = personBirthRequest(form.born, form.birth, form.isPregnancy);
  if (birthRequest.error) {
    form.error = birthRequest.error;
    vlens.scheduleRedraw();
    return;
  }
  form.loading = true;
  form.error = "";

  try {
    let [resp, err] = await server.UpdatePerson({
      id: personId,
      name: form.name,
      gender: form.gender,
      birthdate: birthRequest.birthdate,
      statedBirth: birthRequest.statedBirth,
      isPregnancy: form.isPregnancy,
      ...birthRequest.details,
      ...deathRequest(form.death, form.isPregnancy),
    });

    form.loading = false;

    if (resp) {
      navigate(`/profile/${personId}`);
    } else {
      form.error = err || "Failed to update family member";
    }
  } catch (error) {
    form.loading = false;
    form.error = "Network error. Please try again.";
  }

  vlens.scheduleRedraw();
}

function todayInputValue(): string {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
}

function showsPregnancyOption(form: EditPersonForm): boolean {
  return form.isPregnancy || (form.born.kind === "day" && form.born.day > todayInputValue());
}

function onBornNowClicked(form: EditPersonForm) {
  form.isPregnancy = false;
  form.born = { ...newStatedForm(), day: todayInputValue() };
  vlens.scheduleRedraw();
}

interface EditPersonPageProps {
  form: EditPersonForm;
  personId: number;
  personName: string;
  linkTo: number | null;
}

const EditPersonPage = ({ form, personId, personName, linkTo }: EditPersonPageProps) => (
  <div className="add-person-page">
    <div className="auth-card">
      <div className="auth-header">
        <h1>Edit Family Member</h1>
        <p>Update person details</p>
      </div>

      <FormError message={form.error} />

      <form
        className="auth-form"
        onSubmit={vlens.cachePartial(onUpdatePersonClicked, form, personId)}
      >
        <div className="form-group">
          <label htmlFor="name">Name</label>
          <input
            type="text"
            id="name"
            placeholder="Enter full name"
            {...vlens.attrsBindInput(vlens.ref(form, "name"))}
            required
            disabled={form.loading}
          />
        </div>

        <div className="form-group">
          <label htmlFor="gender">Gender</label>
          <select
            id="gender"
            {...vlens.attrsBindInput(vlens.ref(form, "gender"))}
            disabled={form.loading}
          >
            <option value={2}>Not specified</option>
            <option value={0}>Male</option>
            <option value={1}>Female</option>
          </select>
        </div>

        {form.isPregnancy && (
          <div className="born-now-card">
            <div>
              <strong>Baby has arrived?</strong>
              <p>Set their birthday to today, then adjust it if needed before saving.</p>
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={vlens.cachePartial(onBornNowClicked, form)}
              disabled={form.loading}
            >
              Mark as born today
            </button>
          </div>
        )}

        {showsPregnancyOption(form) && (
          <label className="checkbox-option">
            <input
              type="checkbox"
              checked={form.isPregnancy}
              onInput={event => {
                form.isPregnancy = (event.currentTarget as HTMLInputElement).checked;
              }}
              disabled={form.loading}
            />
            <span>Baby isn’t born yet</span>
          </label>
        )}

        <StatedDateField
          id="birthdate"
          label={form.isPregnancy ? "Due Date" : "Birthdate"}
          inexactLabel={copy.birth.date}
          form={form.born}
          fullOnly={form.isPregnancy}
          disabled={form.loading}
        />

        {!form.isPregnancy && (
          <BirthDetailsFields
            form={form.birth}
            fullBirthday={form.born.kind === "day"}
            disabled={form.loading}
          />
        )}

        {!form.isPregnancy && <DeathFields form={form.death} disabled={form.loading} />}

        <div className="form-actions">
          <button
            type="submit"
            className="btn btn-primary btn-large auth-submit"
            disabled={form.loading}
          >
            {form.loading ? "Saving..." : "Save Changes"}
          </button>

          <a href={`/profile/${personId}`} className="btn btn-secondary btn-large">
            Cancel
          </a>
        </div>
      </form>

      <PersonRelationsSection personId={personId} personName={personName} linkTo={linkTo} />

      <PersonSharingSection personId={personId} personName={personName} />

      <PersonDeletionSection personId={personId} personName={personName} />
    </div>
  </div>
);
