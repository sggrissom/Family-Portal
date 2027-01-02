import * as preact from "preact";
import * as vlens from "vlens";
import { copy } from "../lib/copy";
import { MONTH_NAMES, StatedForm, StatedKind, setStatedKind } from "../lib/statedDate";
import "./stated-date-styles";

const KINDS: StatedKind[] = ["day", "month", "year", "around", "unknown"];

interface StatedDateFieldProps {
  id: string;
  label: string;
  inexactLabel?: string;
  form: StatedForm;
  disabled: boolean;
  fullOnly?: boolean;
  hint?: string;
}

// StatedDateField asks for a date as exactly as the family knows it, opening
// on a full date.
export const StatedDateField = ({
  id,
  label,
  inexactLabel = label,
  form,
  disabled,
  fullOnly = false,
  hint,
}: StatedDateFieldProps) => {
  const t = copy.statedDate;
  const choose = (kind: StatedKind) => {
    setStatedKind(form, kind);
    vlens.scheduleRedraw();
  };

  if (fullOnly || form.kind === "day") {
    return (
      <div className="form-group">
        <label htmlFor={id}>{label}</label>
        <div className="stated-date-row">
          <input
            type="date"
            id={id}
            {...vlens.attrsBindInput(vlens.ref(form, "day"))}
            required
            disabled={disabled}
          />
          {!fullOnly && (
            <button
              type="button"
              className="stated-date-inexact"
              onClick={() => choose("year")}
              disabled={disabled}
            >
              {t.dontKnow}
            </button>
          )}
        </div>
        {hint && <small>{hint}</small>}
      </div>
    );
  }

  return (
    <fieldset className="form-group stated-date">
      <legend>{inexactLabel}</legend>
      <div className="stated-date-row">
        <select
          id={`${id}-kind`}
          aria-label={t.known}
          value={form.kind}
          onInput={event => choose((event.currentTarget as HTMLSelectElement).value as StatedKind)}
          disabled={disabled}
        >
          {KINDS.map(kind => (
            <option key={kind} value={kind}>
              {t.kinds[kind]}
            </option>
          ))}
        </select>
        {form.kind === "month" && (
          <select
            id={`${id}-month`}
            aria-label={t.month}
            {...vlens.attrsBindInput(vlens.ref(form, "month"))}
            required
            disabled={disabled}
          >
            <option value="">{t.month}</option>
            {MONTH_NAMES.map((name, i) => (
              <option key={name} value={String(i + 1).padStart(2, "0")}>
                {name}
              </option>
            ))}
          </select>
        )}
        {form.kind !== "unknown" && (
          <input
            type="text"
            id={`${id}-year`}
            aria-label={t.year}
            placeholder={t.year}
            inputMode="numeric"
            pattern="[1-9][0-9]{3}"
            title={t.yearHint}
            maxLength={4}
            {...vlens.attrsBindInput(vlens.ref(form, "year"))}
            required
            disabled={disabled}
          />
        )}
      </div>
    </fieldset>
  );
};
