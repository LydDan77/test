import {
  Backpack,
  BedDouble,
  Bell,
  Check,
  CircleAlert,
  ConciergeBell,
  Gift,
  House,
  Lock,
  Luggage,
  Mail,
  MapPinHouse,
  Package,
  PackageCheck,
  RotateCw,
  ShoppingBasket,
  Store,
  ThumbsUp,
  Truck,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import type { ShipmentDestinationType, ShipmentKind } from "@/lib/domain";
import type { Stage } from "./model";

// Send ahead's icons by name. An icon is a function, and a function cannot be handed from a
// server component to a client one: the screens say the name, and this says which icon it is.
// No "use client" and no server-only import: both sides may use it.

const ICONS = {
  gift: Gift,
  luggage: Luggage,
  gear: Backpack,
  groceries: ShoppingBasket,
  mail: Mail,
  order: Store,
  package: Package,
  stay: BedDouble,
  desk: ConciergeBell,
  home: House,
  counter: Store,
  locker: Lock,
  elsewhere: MapPinHouse,
  truck: Truck,
  arrived: PackageCheck,
  problem: CircleAlert,
  yes: ThumbsUp,
  again: RotateCw,
  back: Undo2,
  bell: Bell,
  check: Check,
} as const satisfies Record<string, LucideIcon>;

export type SendIcon = keyof typeof ICONS;

export function sendIcon(name: SendIcon): LucideIcon {
  return ICONS[name];
}

export const KIND_ICON: Record<ShipmentKind, SendIcon> = { gift: "gift", luggage: "luggage", gear: "gear", box: "groceries", mail: "mail", retail_order: "order" };

export const STAGE_ICON: Record<Stage, SendIcon> = { planned: "package", on_its_way: "truck", waiting: "arrived", problem: "problem" };

/** The icon for a kind of place: a desk for somewhere staffed, a house, a counter, a locker. */
export function placeIcon(type: ShipmentDestinationType | null): SendIcon {
  switch (type) {
    case "hotel":
    case "resort":
    case "conference_venue":
    case "cruise_precruise_hotel":
      return "desk";
    case "vacation_rental":
    case "relative_home":
      return "home";
    case "ups_access_point":
    case "fedex_hold_at_location":
      return "counter";
    case "usps_general_delivery":
      return "mail";
    case "amazon_locker":
    case "amazon_counter":
      return "locker";
    default:
      return "elsewhere";
  }
}
