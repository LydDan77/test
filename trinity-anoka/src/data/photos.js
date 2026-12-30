/**
 * THE PHOTOGRAPHS
 *
 * Every picture on the site, with the words a screen reader will speak for it
 * (`alt`) and who to credit. To swap a picture, put the new file in
 * src/assets/photos/ and change the import here. The site makes the smaller
 * sizes itself.
 *
 * All of these came from the church's own website or from the diocese's two
 * articles about Trinity. Before launch, check that the people in them are
 * happy to be shown (see the launch checklist).
 */
import door from '../assets/photos/senior-center-door.jpg';
import room from '../assets/photos/sunday-in-the-room.jpg';
import popsicles from '../assets/photos/popsicles.jpg';
import altar from '../assets/photos/at-the-altar.jpg';
import dave from '../assets/photos/dave-mceachron.jpg';
import bob from '../assets/photos/bob-pierson.jpg';
import erin from '../assets/photos/erin-berg.jpg';
import stephen from '../assets/photos/stephen-berg.jpg';
import guild from '../assets/photos/trinity-guild.jpg';
import anniversary from '../assets/photos/anniversary-1933.jpg';

export const photos = {
  door: {
    src: door,
    alt: 'The front of the Anoka Senior Center on a sunny afternoon: a low tan building with a dark roof under tall oaks, glass doors, a ramp with black railings, a bench, and an accessible parking sign by the curb.',
    credit: null,
  },
  room: {
    src: room,
    alt: 'Sunday worship in the room at the Senior Center, seen from the back. A priest in a white robe and green stole stands at a music stand. Behind him a blue and gold quilted cross hangs between two windows that look out on parked cars and trees. About a dozen people sit in padded chairs.',
    credit: 'Episcopal Church in Minnesota',
  },
  popsicles: {
    src: popsicles,
    alt: 'A smiling woman in a lilac shirt holds up two freezer pops in a parking lot. On the wall behind her, red letters spell Trinity Episcopal Church beside a red cross in a circle.',
    credit: 'Episcopal Church in Minnesota',
  },
  altar: {
    src: altar,
    alt: 'A priest in a white robe and a green and blue stole reads aloud from a sheet of paper. Two people with white hair listen in the foreground, and a window behind him looks onto trees.',
    credit: null,
  },
  dave: { src: dave, alt: 'Fr. Dave McEachron, smiling, in a gray jacket and clerical collar.', credit: null },
  bob: { src: bob, alt: 'Fr. Bob Pierson, smiling, in a black clerical shirt.', credit: null },
  erin: { src: erin, alt: 'Erin Berg singing at the keyboard in the room at the Senior Center.', credit: null },
  stephen: { src: stephen, alt: 'Stephen Berg playing guitar at a microphone in the room at the Senior Center.', credit: null },
  guild: {
    src: guild,
    alt: 'Three women of the Trinity Guild at a round table set with green decorations.',
    credit: null,
  },
  anniversary: {
    src: anniversary,
    alt: 'A worn paper bulletin cover printed in brown ink. It reads Seventy-Fifth Anniversary, Trinity Episcopal Church, September 17 and 18, 1933, Anoka, Minnesota, around an engraving of a small church with a pointed belfry among trees.',
    credit: null,
  },
};
