import { Drama, Medal, Music2, Trophy } from "lucide-preact";
import type { LucideIcon } from "lucide-preact";
import * as server from "../../server";

export interface ActivityLabels {
  event: string;
  eventPlural: string;
  entry: string;
  entryPlural: string;
  appearance: string;
  appearancePlural: string;
  roster: string;
  entryTraits: boolean;
}

const dance: ActivityLabels = {
  event: "Competition",
  eventPlural: "Competitions",
  entry: "Routine",
  entryPlural: "Routines",
  appearance: "Performance",
  appearancePlural: "Performances",
  roster: "Dancers",
  entryTraits: true,
};

const sport: ActivityLabels = {
  event: "Event",
  eventPlural: "Events",
  entry: "Team",
  entryPlural: "Teams",
  appearance: "Game",
  appearancePlural: "Games",
  roster: "Players",
  entryTraits: false,
};

const generic: ActivityLabels = {
  event: "Event",
  eventPlural: "Events",
  entry: "Entry",
  entryPlural: "Entries",
  appearance: "Appearance",
  appearancePlural: "Appearances",
  roster: "Members",
  entryTraits: true,
};

const theater: ActivityLabels = {
  event: "Event",
  eventPlural: "Events",
  entry: "Production",
  entryPlural: "Productions",
  appearance: "Showing",
  appearancePlural: "Showings",
  roster: "Cast and crew",
  entryTraits: false,
};

export const ActivityKindTheater = "theater";
export const ActivityKindDance = "dance";
export const ActivityKindSport = "sport";
export const ActivityKindGeneric = "generic";

export const activityKindOptions: { value: string; label: string }[] = [
  { value: ActivityKindDance, label: "Dance" },
  { value: ActivityKindSport, label: "Sport" },
  { value: ActivityKindTheater, label: "Theater" },
  { value: ActivityKindGeneric, label: "Other" },
];

export function labelsForKind(kind: string): ActivityLabels {
  switch (kind) {
    case ActivityKindDance:
      return dance;
    case ActivityKindSport:
      return sport;
    case ActivityKindTheater:
      return theater;
    default:
      return generic;
  }
}

export function labelsFor(
  activity: server.Activity | null | undefined,
  noncompetitive = false
): ActivityLabels {
  const labels = labelsForKind(activity?.kind ?? ActivityKindGeneric);
  return noncompetitive ? { ...labels, event: "Performance", eventPlural: "Performances" } : labels;
}

export const eventWord = (kind: string, noncompetitive = false) =>
  labelsFor({ kind } as server.Activity, noncompetitive).event;

export function activityKindName(kind: string): string {
  const option = activityKindOptions.find(o => o.value === kind);
  return option ? option.label : "Other";
}

export function activityKindIcon(kind: string): LucideIcon {
  switch (kind) {
    case ActivityKindDance:
      return Music2;
    case ActivityKindSport:
      return Medal;
    case ActivityKindTheater:
      return Drama;
    default:
      return Trophy;
  }
}
