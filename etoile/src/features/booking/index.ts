// The booking flow that Flights, Stay, Car, Rides and Food stand on.
// Étoile sells nothing: it plans the booking, opens the seller with everything filled in, and
// records what was booked. This folder is that, written once.
//
// HOW TO BUILD A TOOL ON IT (Stay, Food, Rides: this is the whole job)
//
// 1. The tool's page is three lines. It passes the kind, and the two promises Next hands it:
//
//      // src/app/(app)/plans/[planId]/stay/page.tsx
//      import { BookingToolPage } from "@/features/booking";
//      export default function StayPage({ params, searchParams }: PageProps<"/plans/[planId]/stay">) {
//        return <BookingToolPage kind="lodging" params={params} searchParams={searchParams} />;
//      }
//
//      // src/app/(app)/plans/[planId]/stay/[bookingId]/page.tsx   (one booking's own screen)
//      import { BookingDetailPage } from "@/features/booking";
//      export default function StayBookingPage({ params }: PageProps<"/plans/[planId]/stay/[bookingId]">) {
//        return <BookingDetailPage kind="lodging" params={params} />;
//      }
//
//    The page stays synchronous: BookingToolPage brings its own <Suspense> and skeleton, signs
//    the person in, loads the plan once (loadPlanView with "booking") and decides the step.
//
// 2. The kind's own questions and fields go in ONE file: ./kinds/<kind>.ts, a KindSpec
//    (./types.ts), added to SPECS in ./kinds/index.ts. Read ./kinds/car.ts first: it is the
//    shortest whole example. A spec is data and small pure functions, no React:
//
//      toolName, firstStep, star     "Stay", "What you need", "the stay's star"
//      noun()                        "place to stay": the word in the question and in "Your … is booked."
//      ready()                       false while the search lacks what a seller cannot do without
//      question()                    "Ready to look for a place for nine." and the sentence under it
//      rows()                        "Here's what we'll look for": one RowSpec per line, built from
//                                    target.search (its `fields` carry each line's reason). A row's
//                                    `change` is its Change sheet, described as FieldSpecs (a date,
//                                    a time, a place, a stepper, tick boxes of people, big choices …)
//      change()                      reads that sheet: returns a patch for the booking's details
//                                    (only what she changed, so the other lines keep following the
//                                    plan) or a sentence per field
//      assure()                      one sentence of reassurance where it helps (optional)
//      theirOwn()                    who could book it themselves (optional; Flights uses it)
//      choose()                      the title of the list when the tool has several things to book
//      record.pasteLead              the sentence under "Paste your confirmation."
//      record.form()                 the save form as FieldSpecs, already holding what the search knows
//      record.fromParsed()           a pasted confirmation (parseConfirmation) as values for that form,
//                                    and which fields to mark "Check this"
//      record.toDraft()              the form as a booking (title, times, details), or a sentence per field
//      bookedRows(), bookedLine()    a booking on record as plain rows, and as one line in a list
//      moments(), place()            its times that stand alone, and somewhere to get directions to
//      afterSave()                   rows to write besides the booking (a flight's arrivals)
//
//    Nothing else changes: the screens, the sheets, the hand-off, the question on return, the
//    save, the next steps and every action below work for any kind that has a spec.
//
// 3. A kind whose first step is a screen of its own (Rides' "Who lands when", Food's "Which
//    night") gives the flow one thing per choice: the plan already proposes one search per
//    landing and per meal (view.booking.ride.proposals, .meal.proposals), so the list step
//    ("Still to book") shows them without more code; `choose()` words its title.
//
// WHAT THE FLOW DOES (so a tool does not do it again)
//   the step        from what is on record and the address: ./tool-screen.tsx
//   Change          one line of the search, saved on the planned booking: changeSearch
//   a seller        one tap opens it in a new tab and records the hand-off: openSeller
//   coming back     "Did you book it?", once per hand-off, today or tomorrow: answerHandoff
//   Save it         paste, read, check, save; a failure holds what was typed: readConfirmation, saveBooking
//   afterwards      "Your … is booked.", the next steps to take or wave away: takeNextStep, dismissNextStep
//   one booking     its own screen, calendar links and file, cancel, remove: ./detail-screen.tsx
//
// Addresses (all under /plans/<planId>/<tool>): see the top of ./tool-screen.tsx; build them
// with toolHref().

export { BookingToolPage, BookingToolLoading } from "./tool-screen";
export { BookingDetailPage } from "./detail-screen";
export { flowModel, findTarget, findBooked, toolHref, handoffsOf } from "./model";
export { kindSpec, isFlowKind, flowContext } from "./kinds";
export type * from "./types";
