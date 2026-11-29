import { Armchair, Baby, BedDouble, BellRing, ChefHat, Gift, Building2, Calendar, CalendarCheck, CalendarClock, Car, CarTaxiFront, Check, Clock, House, KeyRound, Luggage, MapPin, Moon, NotebookPen, Phone, Plane, PlaneLanding, PlaneTakeoff, Route, ShoppingBasket, Sunset, Ticket, UsersRound, Utensils, Wallet, type LucideIcon } from "lucide-react";
import type { IconName } from "./types";

// A row's icon by name. A kind's spec runs on the server and an icon is a function, which
// cannot be handed to a client component: specs say the name, and this says which icon it is.
// No "use client" and no server-only import: both sides may use it.

const ICONS: Record<IconName, LucideIcon> = {
  "map-pin": MapPin,
  calendar: Calendar,
  "calendar-check": CalendarCheck,
  "calendar-clock": CalendarClock,
  car: Car,
  plane: Plane,
  "plane-takeoff": PlaneTakeoff,
  "plane-landing": PlaneLanding,
  users: UsersRound,
  armchair: Armchair,
  bed: BedDouble,
  clock: Clock,
  ticket: Ticket,
  wallet: Wallet,
  building: Building2,
  baby: Baby,
  sunset: Sunset,
  moon: Moon,
  note: NotebookPen,
  utensils: Utensils,
  taxi: CarTaxiFront,
  home: House,
  phone: Phone,
  key: KeyRound,
  luggage: Luggage,
  route: Route,
  shopping: ShoppingBasket,
  check: Check,
  chef: ChefHat,
  gift: Gift,
  bell: BellRing,
};

export function iconFor(name: IconName | undefined): LucideIcon | undefined {
  return name ? ICONS[name] : undefined;
}
