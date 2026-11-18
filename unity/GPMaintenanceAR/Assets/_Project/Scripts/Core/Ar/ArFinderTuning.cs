namespace GP.Core.Ar
{
    /// <summary>
    /// Every number the camera view decides by, in one place. UNVERIFIED: all of them are first
    /// guesses made at a desk; the walks recorded in the first room test are what to set them from.
    /// </summary>
    public static class ArFinderTuning
    {
        /// <summary>
        /// No fresh track of the phone for this long: the receivers aren't following it (seconds).
        /// A standing phone is written every 4 s, so this is two missed documents and some.
        /// </summary>
        public const double TrackSilenceSeconds = 10;

        /// <summary>
        /// The camera may lose its place for this long (a blur, a hand over the lens) and carry on
        /// with the same line-up, as long as it comes back where it left (seconds).
        /// </summary>
        public const double BriefLossSeconds = 1.0;

        /// <summary>A loss shorter than this isn't shown at all: the view would only blink (seconds).</summary>
        public const double LossShownAfterSeconds = 0.4;

        /// <summary>The camera can't have moved further than this between two looks, plus walking pace for the time between (metres).</summary>
        public const double JumpMetres = 0.5;

        /// <summary>
        /// Next to the tool a pin goes up once the line-up is likely within this at the tool
        /// (metres). Set from the two searches recorded in the home room on 17 November
        /// (Tests/EditMode/Walks): pins let up at 2.5 went up 8 to 12 s into the walk, 1.2 m from
        /// the tool with the user a step from it in the second search and 2.5 m from where the
        /// pin ended in the first. At 0.8 they go up 25 to 32 s in, 0.1 and 0.3 m from the tool
        /// in the second search and 1.0 m from where the pin ended in the first. See the research
        /// note of 17 November, "Second room test".
        /// Since the circle became a zone of 2 m (ADR 0009) a pin no longer has to be within a
        /// step when it goes up, only inside its circle, and 0.8 kept the user waiting: played
        /// over the six stretches of the five recorded searches at 1.2, the pins of three go up
        /// 9 to 14 s sooner (after 13 to 16 s instead of 23 to 30 s) and three are unchanged;
        /// where the tool's place is known none starts further from it, and the worst look
        /// before the touch is 1.2 m instead of 1.1 m in one. At 2.0 one goes up 3.7 m off.
        /// UNVERIFIED beyond those recordings.
        /// </summary>
        public const double PinNearMetres = 1.2;

        /// <summary>
        /// From further away the pin may be off by this share of the way to the tool: across a
        /// room a rough pin still shows which way to walk, and it sharpens as the user walks to
        /// it. Set from the first search on a room map drawn the right way round (home room,
        /// 18 November, Tests/EditMode/Walks), replayed: at a half the pin went up 56 s after the
        /// camera's first pose, 0.4 m from the tool; at three quarters it goes up after 25 s,
        /// 0.8 m off with the user 2.3 m from the tool, and is within 0.6 m by the time the user
        /// is there. One search: UNVERIFIED beyond it.
        /// </summary>
        public const double PinShareOfTheWay = 0.75;

        /// <summary>However far away, a pin never goes up past the first, and one that is up comes down past the second (metres).</summary>
        public const double PinFromMetres = 2.5;
        public const double PinUntilMetres = 3.2;

        /// <summary>
        /// The circle around a pin the receivers placed is never drawn smaller than this
        /// (metres): the pin is only that good. Over the three searches recorded in the home
        /// room that ended with the phone on the tool (17 and 18 November, played on the room map
        /// as it is drawn now), the pin stood 1.7 m from the tool at the median look and 2.5 m at
        /// the worst; a circle of 1.5 m held the tool in 40 % of 91 looks, one of 2 m in 85 %
        /// (56 %, 87 % and all of them, search by search). Neither the line-up's own figure nor
        /// the receivers' confidence said which look was which. Three searches in one room with
        /// one phone, and the looks of one search are much alike: UNVERIFIED beyond them.
        /// </summary>
        public const double ZoneMetres = 2.0;

        /// <summary>
        /// Inside the circle the arrow goes on pointing at its middle, the best guess, until the
        /// phone is this near it (metres). Nearer, the direction turns with every step and says
        /// nothing: the pin itself is a metre or two off. Salem asked for the arrow inside the
        /// circle after the first walk with the zone (18 November, 18:22), where the pin went up
        /// with him already inside it and no arrow ever showed. Between one and two metres from
        /// the pin the arrow was 13, 40 and 88 degrees off the tool at the median in the three
        /// searches that reached it, and 43 to 110 within a metre (research note, "Seventh room
        /// test"). UNVERIFIED as a number.
        /// </summary>
        public const double ArrowStopsMetres = 1.0;

        /// <summary>
        /// Once inside the circle, or inside the arrow's last metre, the phone has to be this far
        /// back out to be out again (metres), so a hand swaying at the line doesn't flip the view.
        /// </summary>
        public const double CircleSlackMetres = 0.5;

        /// <summary>"You've reached it" stays this long after the beacon last read "immediate" (seconds).</summary>
        public const double HeldSeconds = 3;

        /// <summary>
        /// The beacon must read "immediate" for this long before the phone's own spot becomes the
        /// pin: one stray reading from across the room must not move it (seconds).
        /// </summary>
        public const double AgainstSeconds = 1.0;

        /// <summary>
        /// The phone's own reading of the tool's beacon says "close" from this strength up
        /// (dBm). The plugin's own "close" is no use here: in the home room it read "close" 85 %
        /// of the time from 2 to 3 m away. Measured against the touched spot in three stretches
        /// of two searches (17 and 18 November, S23 Ultra, the DFRobot beacon): -54 or louder is
        /// 71 % of readings within 0.6 m, 39 % from 0.6 to 1.2 m, 9 % from 1.2 to 2 m and none
        /// from 2 to 3 m. UNVERIFIED for another phone or beacon.
        /// </summary>
        public const int CloseBySignalDbm = -54;

        /// <summary>
        /// Once it has said "close", the reading goes on saying so down to this (dBm). Over the
        /// five recordings of 17 and 18 November the headline's "close" by signal changed 57
        /// times with one level and 45 with this one, and holds 95 % of the time within 0.6 m
        /// (89 % with one level), for 9 % from 2 to 3 m (4 %).
        /// </summary>
        public const int CloseBySignalUntilDbm = -58;

        /// <summary>"Close" by the signal stays this long after the beacon last read that loud (seconds).</summary>
        public const double CloseHeldSeconds = 2;

        /// <summary>
        /// The receivers place the tool this far from where they did when the phone touched it:
        /// someone has moved it, and the touched spot is let go (metres).
        /// </summary>
        public const double MovedMetres = 3.0;

        /// <summary>
        /// A camera that runs this long without once knowing where it is (a dark room, a bare
        /// wall) is said to be lost, not "starting" (seconds).
        /// </summary>
        public const double StartPatienceSeconds = 5;
    }
}
