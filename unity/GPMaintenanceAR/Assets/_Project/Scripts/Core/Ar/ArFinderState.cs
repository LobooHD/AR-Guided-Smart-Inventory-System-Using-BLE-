namespace GP.Core.Ar
{
    /// <summary>Where the camera view is in finding the tool.</summary>
    public enum ArFinderStatus
    {
        Off,
        Starting,

        /// <summary>The user didn't allow the camera.</summary>
        NeedsCamera,

        /// <summary>This phone can't run the camera view.</summary>
        Unavailable,

        /// <summary>The camera runs; the room isn't lined up with it yet. <see cref="ArFinderIssue"/> says what is missing.</summary>
        LiningUp,

        /// <summary>The receivers have no place for the tool that a pin could stand on. <see cref="ArFinderIssue"/> says why.</summary>
        NoPin,

        /// <summary>A pin is up and the arrow points at its circle.</summary>
        Guiding,

        /// <summary>
        /// In the pin's circle, or the phone hears the tool loudly: the tool is most likely
        /// within a few steps. Inside the circle the arrow goes on to the best guess until that
        /// is within a metre; heard loudly from outside it there is no arrow.
        /// </summary>
        Close,

        /// <summary>The phone is held against the tool.</summary>
        Found,
    }

    /// <summary>What the camera side reports about itself.</summary>
    public enum ArCamera
    {
        Starting,
        Running,
        NotAllowed,
        Unavailable,
    }

    /// <summary>Why there is no pin (yet).</summary>
    public enum ArFinderIssue
    {
        None,

        /// <summary>The receivers' track of this phone isn't arriving.</summary>
        WaitingForReceivers,
        PhoneCannotBroadcast,

        /// <summary>The camera doesn't know where it is (dark, a blank wall, a fast swing).</summary>
        CameraLost,

        /// <summary>The phone has to move further before the room's turn is known.</summary>
        Walk,
        ToolNotPlaced,
        ToolStale,
        ToolVague,
        ToolInOtherRoom,

        /// <summary>The positions couldn't be read at all.</summary>
        CannotRead,
    }

    /// <summary>What the camera view shows right now. Made new on every change; never edited.</summary>
    public sealed class ArFinderState
    {
        public static readonly ArFinderState Off = new ArFinderState(ArFinderStatus.Off, ArFinderIssue.None);

        public ArFinderState(ArFinderStatus status, ArFinderIssue issue, bool hasPin = false, FloorPoint pin = default,
            double pinRadiusMetres = 0, double? distanceMetres = null, double? bearingDegrees = null,
            double progress = 0, bool heard = false, double signal = 0, string roomName = null, bool inCircle = false, bool loud = false, bool arrowLeads = false)
        {
            Status = status;
            Issue = issue;
            HasPin = hasPin;
            Pin = pin;
            PinRadiusMetres = pinRadiusMetres;
            DistanceMetres = distanceMetres;
            BearingDegrees = bearingDegrees;
            Progress = progress;
            Heard = heard;
            Signal = signal;
            RoomName = roomName;
            InCircle = inCircle;
            Loud = loud;
            ArrowLeads = arrowLeads;
        }

        public ArFinderStatus Status { get; }
        public ArFinderIssue Issue { get; }

        public bool HasPin { get; }

        /// <summary>Where the pin stands on the AR session's floor plan. The view glides to it.</summary>
        public FloorPoint Pin { get; }

        /// <summary>The circle's size: how far from the pin the tool may be. Half a metre around a spot the phone touched.</summary>
        public double PinRadiusMetres { get; }

        /// <summary>The camera is inside the pin's circle.</summary>
        public bool InCircle { get; }

        /// <summary>An arrow is drawn: to the circle from outside it, to its middle (the best guess) from inside. Never once the tool is reached.</summary>
        public bool ArrowLeads { get; }

        /// <summary>Along the floor from the camera to the pin. Null without a pin.</summary>
        public double? DistanceMetres { get; }

        /// <summary>How far the pin is to the right (positive) or left of where the phone faces, -180 to 180. Null without a pin.</summary>
        public double? BearingDegrees { get; }

        /// <summary>0 to 1 while lining up: how near the walk is to giving a pin.</summary>
        public double Progress { get; }

        /// <summary>True while the phone itself hears the tool's beacon.</summary>
        public bool Heard { get; }

        /// <summary>0 to 1, how strongly the phone hears the tool's beacon: the arrow's glow and the meter.</summary>
        public double Signal { get; }

        /// <summary>The phone hears the tool's beacon loudly enough to be within a few steps of it.</summary>
        public bool Loud { get; }

        /// <summary>The tool's room, for "it is in another room".</summary>
        public string RoomName { get; }
    }
}
