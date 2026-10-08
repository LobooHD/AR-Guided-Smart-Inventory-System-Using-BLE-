namespace GP.Core.Navigation
{
    /// <summary>Tuning numbers for guidance. Defaults suit a small workshop; tweak after field tests.</summary>
    public sealed class GuidanceSettings
    {
        /// <summary>
        /// Within this many metres we say "you've reached the equipment". Holding the phone against
        /// the tool's beacon also says it, whatever the AR distance.
        /// </summary>
        public float ReachedDistance { get; set; } = 1.0f;

        /// <summary>Within this many metres we say "tool close".</summary>
        public float CloseDistance { get; set; } = 3.0f;

        /// <summary>Target within this angle of straight ahead counts as forward (degrees).</summary>
        public float ForwardHalfAngle { get; set; } = 30f;

        /// <summary>Target beyond this angle counts as behind you (degrees).</summary>
        public float BackwardHalfAngle { get; set; } = 150f;

        /// <summary>A new cue must hold for this many updates before it replaces the old one.</summary>
        public int FramesToConfirmChange { get; set; } = 8;
    }
}
