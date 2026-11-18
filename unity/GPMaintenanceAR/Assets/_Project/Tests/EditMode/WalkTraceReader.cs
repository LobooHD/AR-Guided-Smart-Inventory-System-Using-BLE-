using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using GP.Core.Ar;
using GP.Core.Domain;

namespace GP.Core.Tests
{
    /// <summary>
    /// Plays a recorded walk (<see cref="WalkTraceWriter"/>) through an aligner again: the same
    /// poses, the same documents at the same moments, the line-up forgotten where the search
    /// forgot it. With walks recorded in a real room, this is what the alignment is tuned against.
    /// </summary>
    internal static class WalkTraceReader
    {
        /// <summary>
        /// Returns how many lines were understood; throws on a file that isn't a trace.
        /// <paramref name="afterEachDocument"/> is told the moment, where the camera stood (null
        /// right after the line-up was forgotten) and where the receivers placed the tool (null
        /// until they did).
        /// </summary>
        public static int Replay(TextReader trace, WalkAligner aligner, Action<double, FloorPoint?, FloorPoint?> afterEachDocument = null)
        {
            if (trace.ReadLine() != WalkTraceWriter.Header) throw new FormatException("Not a walk trace.");
            var understood = 0;
            double arrivedAt = 0, sentMs = 0;
            var windowMs = 0;
            var steady = false;
            string run = null;
            List<TrackFit> fits = null;
            FloorPoint? camera = null, tool = null;

            void Deliver()
            {
                if (fits == null) return;
                aligner.AddTrack(new PhoneTrack(fits, sentMs, run, windowMs, steady), arrivedAt);
                aligner.Solve();
                afterEachDocument?.Invoke(arrivedAt, camera, tool);
                fits = null;
            }

            string line;
            while ((line = trace.ReadLine()) != null)
            {
                var f = line.Split(',');
                if (f[0] != "F") Deliver();
                switch (f[0])
                {
                    case "P":
                        camera = new FloorPoint(Num(f[2]), Num(f[3]));
                        aligner.AddPose(Num(f[1]), camera.Value, new FloorPoint(Num(f[4]), Num(f[5])));
                        break;
                    case "D":
                        arrivedAt = Num(f[1]);
                        sentMs = Num(f[2]);
                        windowMs = (int)Num(f[3]);
                        steady = f[4] == "1";
                        run = f[5];
                        fits = new List<TrackFit>();
                        break;
                    case "F":
                        if (fits == null) throw new FormatException("A fit without a document.");
                        var boards = new List<BoardHeard>();
                        for (var i = 5; i + 2 < f.Length; i += 3) boards.Add(new BoardHeard(f[i], Num(f[i + 1]), Num(f[i + 2])));
                        fits.Add(new TrackFit(Num(f[1]), Num(f[2]), Num(f[3]), Num(f[4]), boards.Count > 0 ? boards : null));
                        break;
                    case "E":
                        if (f[2] != "forget") break;
                        aligner.ResetSession();
                        camera = null;
                        break;
                    case "T":
                        tool = new FloorPoint(Num(f[2]), Num(f[3]));
                        break;
                    case "R":
                        break;
                    default:
                        continue;
                }
                understood++;
            }
            Deliver();
            return understood;
        }

        private static double Num(string text) => double.Parse(text, NumberStyles.Float, CultureInfo.InvariantCulture);
    }
}
