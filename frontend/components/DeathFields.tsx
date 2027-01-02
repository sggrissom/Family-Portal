import * as preact from "preact";
import * as vlens from "vlens";
import { copy } from "../lib/copy";
import { DeathForm } from "../lib/statedDate";
import { StatedDateField } from "./StatedDateField";

// DeathFields marks that someone has died, with a date only if it is known.
export const DeathFields = ({ form, disabled }: { form: DeathForm; disabled: boolean }) => (
  <div className="death-fields">
    <label className="checkbox-option">
      <input
        type="checkbox"
        checked={form.died}
        onInput={event => {
          form.died = (event.currentTarget as HTMLInputElement).checked;
          vlens.scheduleRedraw();
        }}
        disabled={disabled}
      />
      <span>{copy.death.mark}</span>
    </label>
    {form.died && (
      <>
        <StatedDateField
          id="death-date"
          label={copy.death.date}
          form={form.date}
          disabled={disabled}
        />
        <small>{copy.death.hint}</small>
      </>
    )}
  </div>
);
