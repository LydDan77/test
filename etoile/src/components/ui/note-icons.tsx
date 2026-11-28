import { CalendarClock, CalendarDays, Car, CloudSun, Info, Newspaper, Package, Plane, TriangleAlert, UsersRound, type LucideIcon, type LucideProps } from "lucide-react";
import type { BriefingCategory } from "@/lib/intel/briefing-types";

// What leads a Heads up note or card, by what it is about (DESIGN.md section 7, "List rows"
// and "Plates, clocks and small skies"): its own icon, so cards can be told apart at a glance;
// and, for a note about a place (the weather there, the roads, its airport, a holiday), a small
// sky behind that icon: the place's sky at the moment the note is about.
//
//   <ItemCard icon={noteIcon(item.category)} … />
//   lead={noteIsAboutAPlace(item.category) ? <SmallSky place={place} at={item.when ?? now}><NoteIcon category={item.category} /></SmallSky> : undefined}

const ICONS: Record<BriefingCategory, LucideIcon> = {
  weather: CloudSun,
  airport: Plane,
  roads: Car,
  holiday: CalendarDays,
  advisory: Info,
  news: Newspaper,
  deadline: CalendarClock,
  shipping: Package,
  people: UsersRound,
  conflict: TriangleAlert,
};

/** The icon for a kind of note, to hand to a part that takes one (`icon={…}`). */
export function noteIcon(category: BriefingCategory): LucideIcon {
  return ICONS[category] ?? Info;
}

/** The same icon, drawn: for the white icon that stands on a small sky. */
export function NoteIcon({ category, strokeWidth = 2, ...rest }: { category: BriefingCategory } & LucideProps) {
  const props = { strokeWidth, "aria-hidden": true, ...rest } as const;
  switch (category) {
    case "weather":
      return <CloudSun {...props} />;
    case "airport":
      return <Plane {...props} />;
    case "roads":
      return <Car {...props} />;
    case "holiday":
      return <CalendarDays {...props} />;
    case "news":
      return <Newspaper {...props} />;
    case "deadline":
      return <CalendarClock {...props} />;
    case "shipping":
      return <Package {...props} />;
    case "people":
      return <UsersRound {...props} />;
    case "conflict":
      return <TriangleAlert {...props} />;
    default:
      return <Info {...props} />;
  }
}

const PLACES: ReadonlySet<BriefingCategory> = new Set(["weather", "airport", "roads", "holiday"]);

/** True for a note that is about a place at a moment: it leads with a small sky. */
export function noteIsAboutAPlace(category: BriefingCategory): boolean {
  return PLACES.has(category);
}
