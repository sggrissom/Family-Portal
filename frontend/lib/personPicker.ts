import { fold } from "./search";

export interface Pickable {
  id: number;
  name: string;
  extended: boolean;
}

export interface PickerState {
  open: boolean | null;
  query: string;
  // Extended people who have a place in the first row. Nobody joins it while the
  // list is open, so a chip never moves out from under the keyboard.
  pinned: number[] | null;
}

export const newPickerState = (): PickerState => ({ open: null, query: "", pinned: null });

export interface PickerView<P extends Pickable> {
  first: P[];
  more: P[];
  expandable: boolean;
  open: boolean;
}

export function pickerView<P extends Pickable>(
  people: P[],
  selected: number[],
  state: PickerState
): PickerView<P> {
  const immediate = people.filter(p => !p.extended);
  const extended = people.filter(p => p.extended);
  const open = extended.length > 0 && (state.open ?? immediate.length === 0);

  if (!open || !state.pinned) {
    state.pinned = [...new Set([...(state.pinned ?? []), ...selected])];
  }
  const pinned = state.pinned;
  const isPinned = (p: P) => pinned.includes(p.id);
  const hidden = extended.filter(p => !isPinned(p));

  return {
    first: [...immediate, ...extended.filter(isPinned)],
    more: state.query.trim() ? matchingNames([...immediate, ...extended], state.query) : hidden,
    expandable: open || hidden.length > 0,
    open,
  };
}

function matchingNames<P extends Pickable>(people: P[], query: string): P[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return people.filter(p => {
    const name = fold(p.name);
    return words.every(word => name.includes(word));
  });
}
