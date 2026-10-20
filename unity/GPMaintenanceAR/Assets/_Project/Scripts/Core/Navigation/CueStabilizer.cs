namespace GP.Core.Navigation
{
    /// <summary>
    /// Stops the arrow flickering between left and forward when the user is right on the edge.
    /// A new cue has to show up several updates in a row before we switch to it.
    /// "Reached" is the exception: it switches at once, because that is the moment users care about.
    /// A frame with no answer (<see cref="GuidanceCue.None"/>, for example the phone pointing at the
    /// floor) keeps the current arrow instead of blanking it.
    /// </summary>
    public sealed class CueStabilizer
    {
        private readonly int _framesToConfirm;
        private GuidanceCue _candidate = GuidanceCue.None;
        private int _candidateFrames;

        public CueStabilizer(int framesToConfirm)
        {
            _framesToConfirm = framesToConfirm < 1 ? 1 : framesToConfirm;
        }

        public GuidanceCue Current { get; private set; } = GuidanceCue.None;

        public GuidanceCue Push(GuidanceCue next)
        {
            if (next == GuidanceCue.None) return Current;

            if (next == Current)
            {
                _candidateFrames = 0;
                return Current;
            }

            if (next == GuidanceCue.Reached || Current == GuidanceCue.None)
            {
                Accept(next);
                return Current;
            }

            if (next == _candidate) _candidateFrames++;
            else
            {
                _candidate = next;
                _candidateFrames = 1;
            }

            if (_candidateFrames >= _framesToConfirm) Accept(next);
            return Current;
        }

        /// <summary>
        /// Like <see cref="Push"/>, but a frame with no answer clears the cue instead of keeping it.
        /// For cues that come from the tool's beacon alone: there "no answer" means the beacon stopped
        /// saying the tool is close, so keeping the old cue would leave "You've reached the equipment"
        /// or "Tool close" on screen after the user walked away.
        /// </summary>
        public GuidanceCue PushOrClear(GuidanceCue next)
        {
            if (next == GuidanceCue.None) Reset();
            return Push(next);
        }

        public void Reset()
        {
            Current = GuidanceCue.None;
            _candidate = GuidanceCue.None;
            _candidateFrames = 0;
        }

        private void Accept(GuidanceCue cue)
        {
            Current = cue;
            _candidate = GuidanceCue.None;
            _candidateFrames = 0;
        }
    }
}
