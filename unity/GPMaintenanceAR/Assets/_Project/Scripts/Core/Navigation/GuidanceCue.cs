namespace GP.Core.Navigation
{
    /// <summary>What the AR overlay tells the user to do next.</summary>
    public enum GuidanceCue
    {
        None,
        Forward,
        Left,
        Right,
        Backward,
        ToolClose,
        Reached,
    }
}
