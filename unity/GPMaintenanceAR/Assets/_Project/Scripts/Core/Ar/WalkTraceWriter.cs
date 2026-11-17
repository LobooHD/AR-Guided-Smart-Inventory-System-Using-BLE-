using System;
using System.Globalization;
using System.IO;
using System.Text;
using GP.Core.Domain;

namespace GP.Core.Ar
{
    /// <summary>
    /// Writes down everything one search with the camera view was given, as lines of text, so a
    /// walk in a real room can be replayed through the alignment afterwards (the simulation's
    /// noise is a guess; recorded walks replace it). One line per thing, first field its kind:
    /// <code>
    /// shelfinder-walk,1
    /// E,seconds,name                                   something happened (lost, tracking, jump, forget,
    ///                                                  camera Running, shown Guiding None, ...)
    /// P,seconds,x,z,facingX,facingZ                    the camera, on the AR session's floor plan
    /// T,seconds,x,z,confidence,receivers,room,age      where the receivers place the tool, and how old that is (s)
    /// D,seconds,sentMs,windowMs,steady,run             a document with the phone's track arrived
    /// F,laptopMs,x,z,confidence[,board,dB,ageMs]...    one fit of that document
    /// S,seconds,ms,fits[,yaw,shiftX,shiftZ,yawSigma]   that document's solve: how long it took, on how
    ///                                                  many fits, and the line-up in use after it (radians, metres)
    /// R,seconds,rssi,proximity                         the phone's own reading of the tool's beacon
    /// </code>
    /// E (other than "forget"), S and T are not inputs to the alignment: they are what the search
    /// did with them, to compare a replay with.
    /// Seconds are the session's clock. Numbers are written the same on every phone, whatever its
    /// language. A trace that can't be written (disk full, closed) stops quietly: recording must
    /// never break a search.
    /// </summary>
    public sealed class WalkTraceWriter
    {
        public const string Header = "shelfinder-walk,1";

        private readonly StringBuilder _line = new StringBuilder(128);
        private TextWriter _output;

        public WalkTraceWriter(TextWriter output)
        {
            _output = output ?? throw new ArgumentNullException(nameof(output));
            _line.Append(Header);
            End();
        }

        public void Event(double seconds, string name) => Begin('E', seconds).Text(name).End();

        public void Pose(double seconds, FloorPoint session, FloorPoint facing) =>
            Begin('P', seconds).Number(session.X).Number(session.Z).Number(facing.X).Number(facing.Z).End();

        /// <summary><paramref name="ageSeconds"/>: NaN when the position carries no time.</summary>
        public void Tool(double seconds, ToolPosition tool, double ageSeconds)
        {
            if (tool == null) return;
            Begin('T', seconds).Number(tool.X).Number(tool.Z).Number(tool.Confidence).Number(tool.Receivers).Text(tool.RoomId);
            if (double.IsNaN(ageSeconds)) Text(null);
            else Number(ageSeconds);
            End();
        }

        public void Solved(double seconds, double milliseconds, int fits, AlignmentEstimate inUse)
        {
            Begin('S', seconds).Number(milliseconds).Number(fits);
            if (inUse != null)
                Number(inUse.Alignment.YawRadians).Number(inUse.Alignment.ShiftX).Number(inUse.Alignment.ShiftZ).Number(inUse.YawSigmaRadians);
            End();
        }

        public void Document(double seconds, PhoneTrack track)
        {
            if (track == null) return;
            Begin('D', seconds).Number(track.SentMs).Number(track.WindowMs).Number(track.Steady ? 1 : 0).Text(track.Run).End();
            foreach (var fit in track.Fits)
            {
                Begin('F', fit.LaptopMs).Number(fit.X).Number(fit.Z).Number(fit.Confidence);
                if (fit.Boards != null)
                    foreach (var board in fit.Boards) Text(board.BoardId).Number(board.Db).Number(board.AgeMs);
                End();
            }
        }

        public void Reading(double seconds, int rssi, int proximity) => Begin('R', seconds).Number(rssi).Number(proximity).End();

        private WalkTraceWriter Begin(char kind, double first)
        {
            _line.Append(kind);
            return Number(first);
        }

        // Up to a tenth of a millimetre and of a millisecond: finer than anything measured here.
        private WalkTraceWriter Number(double value)
        {
            _line.Append(',').Append(value.ToString("0.####", CultureInfo.InvariantCulture));
            return this;
        }

        private WalkTraceWriter Text(string value)
        {
            _line.Append(',');
            if (value != null)
                foreach (var c in value) _line.Append(c == ',' || c == '\n' || c == '\r' ? '_' : c);
            return this;
        }

        private void End()
        {
            var line = _line.ToString();
            _line.Clear();
            if (_output == null) return;
            try
            {
                _output.WriteLine(line);
            }
            catch (Exception)
            {
                // Whatever went wrong with the file (full, closed, taken away), the search goes on.
                _output = null;
            }
        }
    }
}
