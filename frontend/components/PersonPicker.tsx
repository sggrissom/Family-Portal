import { ChevronDown } from "lucide-preact";
import * as preact from "preact";
import * as vlens from "vlens";
import * as server from "../server";
import { copy } from "../lib/copy";
import { chipLabels } from "../lib/familyGroups";
import { Pickable, PickerState, PickerView, newPickerState, pickerView } from "../lib/personPicker";
import { Icon } from "./Icon";
import { PersonChips, scrollSelectedChipIntoView } from "./PersonChips";
import "./person-picker-styles";

const t = copy.personPicker;

const usePicker = vlens.declareHook((_pickerKey: string): PickerState => newPickerState());

// resetPicker closes a picker and clears its search, for forms that reopen on
// the same page.
export function resetPicker(pickerKey: string) {
  Object.assign(usePicker(pickerKey), newPickerState());
}

interface FamilyPickerProps<P extends Pickable> {
  // Unique on the page. The open state and search are kept under it.
  pickerKey: string;
  people: P[];
  selected: number[];
  disabled?: boolean;
  list: (people: P[], place: "first" | "more") => preact.ComponentChildren;
}

// FamilyPicker lists immediate people, and anyone already selected, above a
// searchable "More family" expansion. The caller draws each list.
export const FamilyPicker = <P extends Pickable>({
  pickerKey,
  people,
  selected,
  disabled,
  list,
}: FamilyPickerProps<P>) => {
  const state = usePicker(pickerKey);
  const view = pickerView(people, selected, state);
  return (
    <div className="person-picker">
      {view.first.length > 0 && list(view.first, "first")}
      {view.expandable && (
        <MoreFamily
          id={`${pickerKey}-more`}
          state={state}
          view={view}
          disabled={disabled}
          list={list}
        />
      )}
    </div>
  );
};

interface MoreFamilyProps<P extends Pickable> {
  id: string;
  state: PickerState;
  view: PickerView<P>;
  disabled?: boolean;
  list: FamilyPickerProps<P>["list"];
}

const MoreFamily = <P extends Pickable>({
  id,
  state,
  view,
  disabled,
  list,
}: MoreFamilyProps<P>) => (
  <>
    <button
      type="button"
      className={view.open ? "person-picker-toggle open" : "person-picker-toggle"}
      aria-expanded={view.open ? "true" : "false"}
      aria-controls={id}
      disabled={disabled}
      onClick={() => toggleMore(state, view.open)}
    >
      {t.more}
      <Icon symbol={ChevronDown} size={16} />
    </button>
    <div id={id} className="person-picker-more" hidden={!view.open}>
      {view.open && (
        <>
          <input
            type="search"
            className="person-picker-search"
            aria-label={t.search}
            placeholder={t.search}
            value={state.query}
            disabled={disabled}
            onKeyDown={ignoreEnter}
            onInput={e => {
              state.query = e.currentTarget.value;
              vlens.scheduleRedraw();
            }}
          />
          {view.more.length > 0 && (
            <div className="person-picker-list">{list(view.more, "more")}</div>
          )}
          <p className="person-picker-none" role="status">
            {view.more.length === 0 && state.query.trim() ? t.nobody(state.query.trim()) : ""}
          </p>
        </>
      )}
    </div>
  </>
);

function toggleMore(state: PickerState, open: boolean) {
  state.open = !open;
  state.query = "";
  vlens.scheduleRedraw();
  if (open) scrollSelectedChipIntoView();
}

// The search box sits inside entry forms, where Enter would save the record.
function ignoreEnter(event: KeyboardEvent) {
  if (event.key === "Enter") event.preventDefault();
}

interface PersonPickerProps {
  pickerKey: string;
  people: server.Person[];
  selected: number[];
  onToggle: (personId: number) => void;
  label: string;
  disabled?: boolean;
}

export const PersonPicker = ({
  pickerKey,
  people,
  selected,
  onToggle,
  label,
  disabled,
}: PersonPickerProps) => {
  const shortNames = chipLabels(people);
  return (
    <FamilyPicker
      pickerKey={pickerKey}
      people={people}
      selected={selected}
      disabled={disabled}
      list={(shown, place) => (
        <PersonChips
          people={shown}
          selected={selected}
          onToggle={onToggle}
          label={place === "first" ? label : t.more}
          disabled={disabled}
          nameOf={p => (place === "first" && shortNames.get(p.id)) || p.name}
          wrap={place === "more"}
        />
      )}
    />
  );
};

interface PersonSelectProps {
  pickerKey: string;
  people: server.Person[];
  chosen: number;
  placeholder: string;
  label: string;
  onChoose: (personId: number) => void;
}

const useSelect = vlens.declareHook((_pickerKey: string) => ({ open: false }));

// PersonSelect folds a picker behind one button, for pages that ask about many
// faces at once.
export const PersonSelect = ({
  pickerKey,
  people,
  chosen,
  placeholder,
  label,
  onChoose,
}: PersonSelectProps) => {
  const state = useSelect(pickerKey);
  const name = people.find(p => p.id === chosen)?.name;
  const buttonId = `${pickerKey}-button`;
  const choose = (personId: number) => {
    state.open = false;
    resetPicker(pickerKey);
    document.getElementById(buttonId)?.focus();
    onChoose(personId);
    vlens.scheduleRedraw();
  };
  return (
    <div className="person-select">
      <button
        id={buttonId}
        type="button"
        className={state.open ? "person-select-button open" : "person-select-button"}
        aria-label={name ? `${label} ${name}` : label}
        aria-expanded={state.open ? "true" : "false"}
        onClick={() => {
          state.open = !state.open;
          resetPicker(pickerKey);
          vlens.scheduleRedraw();
        }}
      >
        {name ?? placeholder}
        <Icon symbol={ChevronDown} size={16} />
      </button>
      {state.open && (
        <PersonPicker
          pickerKey={pickerKey}
          people={people}
          selected={chosen ? [chosen] : []}
          onToggle={choose}
          label={label}
        />
      )}
    </div>
  );
};
