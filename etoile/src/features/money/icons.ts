import { BedDouble, Car, CarTaxiFront, Fuel, Gauge, HandCoins, Package, Paperclip, Plane, Presentation, Receipt, ShoppingBag, SquareParking, Ticket, TrainFront, Utensils, Wifi, type LucideIcon } from "lucide-react";
import type { BookingKind, ExpenseCategory } from "@/lib/domain";

// The icon of each kind of cost, so a list of costs can be told apart at a glance. The six
// kinds a booking can be use the icon of that booking's tool.

const ICONS: Record<ExpenseCategory, LucideIcon> = {
  airfare: Plane,
  lodging: BedDouble,
  car_rental: Car,
  fuel: Fuel,
  rideshare_taxi: CarTaxiFront,
  rail_transit: TrainFront,
  parking_tolls: SquareParking,
  mileage: Gauge,
  meals: Utensils,
  meals_with_others: Utensils,
  conference: Presentation,
  shipping: Package,
  phone_internet: Wifi,
  supplies: Paperclip,
  tips: HandCoins,
  activities: Ticket,
  shopping: ShoppingBag,
  other: Receipt,
};

export function categoryIcon(category: ExpenseCategory): LucideIcon {
  return ICONS[category] ?? Receipt;
}

const BOOKING_ICONS: Record<BookingKind, LucideIcon> = { flight: Plane, lodging: BedDouble, car: Car, ride: CarTaxiFront, meal: Utensils, shipment: Package };

export function bookingIcon(kind: BookingKind): LucideIcon {
  return BOOKING_ICONS[kind];
}
