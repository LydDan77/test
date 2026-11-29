import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { CopyBlock } from "@/components/ui/copy-block";
import { Tag } from "@/components/ui/tag";
import { Group, Specimen } from "../parts";

export const metadata: Metadata = { title: "The kit: Send ahead" };

// /dev/kit/send-ahead: the one part Send ahead added to the system (src/components/ui/copy-block.tsx),
// in every state it has to read well in. Everything else on its screens is the kit as it
// stands. Not served in production.

const LABEL = ["Lydia Hartley", "c/o Hotel Aurora", "HOLD FOR GUEST, ARRIVING DEC 19, 2026", "CONF AUR-88213", "200 Harbor Street", "Portland, ME 04101", "BOX 1 OF 2"].join("\n");
const NOTE =
  "Hi, this is Lydia Hartley, checking in Sat, Dec 19. Would it be all right if I sent a box ahead, to arrive on or after check-in day? What address and name should I use, how early is too early, and is there any fee? I'll share the tracking number when it ships. Thank you.";
const LONG_LABEL = ["Wilhelmina Featherstonehaugh-Cholmondeley", "c/o The Grand Majestic Oceanfront Resort and Conference Center at Kaanapali", "HOLD FOR GUEST, ARRIVING SEP 30, 2027", "CONF 8841290700412", "2525 Kaanapali Parkway, Building C, Receiving Dock 4", "Lahaina, HI 96761", "BOX 1 OF 10, PHONE 808-555-0100"].join("\n");

export default function KitSendAheadPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 pt-8 pb-24 rail:px-10">
      <p className="flex items-center gap-3 text-15 font-semibold text-ink-2">
        <Link href="/dev/kit" className="underline decoration-star-ink decoration-2 underline-offset-4">
          The kit
        </Link>
        <Tag>Not in production</Tag>
      </p>
      <h1 className="moment mt-3 text-40">Send ahead</h1>
      <p className="mt-2 max-w-[44rem] text-18 text-ink-2">One part this tool needed: words to carry somewhere else exactly as they are, with a button that copies them. Everything else on its screens is the kit as it stands.</p>

      <Group
        id="copy-block"
        title="CopyBlock"
        note="What to write on a label, or a note to a host: shown whole in a quiet block, line breaks kept, and one button under it that copies it. The button says “Copied” with a tick for two seconds and a screen reader hears it. Nothing is cut: a long line wraps, a long word breaks."
      >
        <Specimen label="A label" note="With `lines`, each line stands alone in bold, as it is written on the box. Press the button: it says Copied, and keeps its width.">
          <CopyBlock label="The label" text={LABEL} lines copy="Copy the label" />
        </Specimen>

        <Specimen label="A note" note="Without `lines` the words read as a message. A second action sits beside the copy button.">
          <CopyBlock label="A note to your host" text={NOTE} copy="Copy the note" actions={<Button>Open as an email</Button>} />
        </Specimen>

        <Specimen label="Very long lines" note="A long name, a long resort, a receiving dock: every line wraps inside the block, and the block grows.">
          <CopyBlock label="The label" text={LONG_LABEL} lines copy="Copy the label" />
        </Specimen>

        <Specimen label="One line" note="A single line is still a block: the button stays under it.">
          <CopyBlock label="The label" text="GENERAL DELIVERY" lines />
        </Specimen>

        <Specimen label="As the one action" note="Where copying is the step’s main thing to do, the button can be the filled one, full width.">
          <CopyBlock label="The label" text={LABEL} lines copy="Copy the label" kind="primary" size="main" />
        </Specimen>

        <Specimen label="A long note" note="Several paragraphs keep their breaks.">
          <CopyBlock
            label="An email to the hotel"
            text={"Hello,\n\nI have a reservation under Lydia Hartley (confirmation AUR-88213), arriving Sat, Dec 19 and leaving Sat, Dec 26. I'd like to send 2 bags ahead.\n\nCould you let me know:\n1. Do you accept packages for guests who have not arrived yet?\n2. How early can it arrive, and is there a storage charge if it comes sooner?\n\nThank you.\n\nLydia Hartley"}
            copy="Copy the email"
          />
        </Specimen>
      </Group>
    </main>
  );
}
