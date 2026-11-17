using System;

namespace GP.Core.Ar
{
    /// <summary>Where the room is in the AR session, and how far that can be trusted.</summary>
    public sealed class AlignmentEstimate
    {
        public AlignmentEstimate(RoomAlignment alignment, int pairs, double spread, double residual, double yawSigmaRadians, double shiftSigmaMetres, FloorPoint roomCentre, double pullMetres = 0, double turnPerPullMetre = 0)
        {
            Alignment = alignment;
            Pairs = pairs;
            Spread = spread;
            Residual = residual;
            YawSigmaRadians = yawSigmaRadians;
            ShiftSigmaMetres = shiftSigmaMetres;
            RoomCentre = roomCentre;
            PullMetres = pullMetres;
            TurnPerPullMetre = turnPerPullMetre;
        }

        public RoomAlignment Alignment { get; }

        /// <summary>Separate spots the answer rests on (a stand in one place is one spot).</summary>
        public int Pairs { get; }

        /// <summary>How far those spots spread around their middle, metres.</summary>
        public double Spread { get; }

        /// <summary>How far the receivers' fits sit from the camera's path once laid over it, metres.</summary>
        public double Residual { get; }

        /// <summary>The likely error of the turn (one standard deviation).</summary>
        public double YawSigmaRadians { get; }

        /// <summary>The likely error of the shift, in the middle of the walked spots, metres.</summary>
        public double ShiftSigmaMetres { get; }

        /// <summary>The middle of the walked spots, in the room.</summary>
        public FloorPoint RoomCentre { get; }

        /// <summary>
        /// How far the receivers' fits were found to be pulled the way the phone faces, metres. Not
        /// a measurement of the body's shadow: while walking, a lag that is off by a second looks
        /// like a pull of one second's walk, and both end up in this number.
        /// </summary>
        public double PullMetres { get; }

        /// <summary>
        /// How far the answer's turn would move if the pull were a metre off, radians. Near zero
        /// for a walk there and back; large for a single corner, where a pull and a turn look alike.
        /// </summary>
        public double TurnPerPullMetre { get; }

        /// <summary>
        /// The likely error of a spot in the room once drawn in the camera view, metres. A wrong
        /// turn swings far spots further, so it grows with the distance from where the walk was.
        /// </summary>
        public double SigmaAt(FloorPoint room)
        {
            var swing = YawSigmaRadians * RoomCentre.DistanceTo(room);
            return Math.Sqrt(ShiftSigmaMetres * ShiftSigmaMetres + swing * swing);
        }
    }
}
