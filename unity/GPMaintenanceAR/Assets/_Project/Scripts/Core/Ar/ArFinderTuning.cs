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
        /// </summary>
        public const double PinNearMetres = 0.8;

        /// <summary>
        /// From further away the pin may be off by this share of the way to the tool: across a
        /// room a pin two metres off still shows which way to walk. UNVERIFIED: a guess (half is
        /// about 27 degrees off the true way). The home room is too small for it to come into
        /// play in either recorded search.
        /// </summary>
        public const double PinShareOfTheWay = 0.5;

        /// <summary>However far away, a pin never goes up past the first, and one that is up comes down past the second (metres).</summary>
        public const double PinFromMetres = 2.5;
        public const double PinUntilMetres = 3.2;

        /// <summary>
        /// Nearer than the first the pin is too rough to lead and the phone's own signal takes
        /// over, until the phone is further than the second again (metres).
        /// </summary>
        public const double CloseMetres = 1.5;
        public const double CloseUntilMetres = 2.0;

        /// <summary>"You've reached it" stays this long after the beacon last read "immediate" (seconds).</summary>
        public const double HeldSeconds = 3;

        /// <summary>
        /// The beacon must read "immediate" for this long before the phone's own spot becomes the
        /// pin: one stray reading from across the room must not move it (seconds).
        /// </summary>
        public const double AgainstSeconds = 1.0;

        /// <summary>"Close" by the signal stays this long after the beacon last read close (seconds).</summary>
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
