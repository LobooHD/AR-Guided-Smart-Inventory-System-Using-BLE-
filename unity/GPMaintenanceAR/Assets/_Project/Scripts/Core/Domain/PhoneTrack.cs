using System;
using System.Collections.Generic;

namespace GP.Core.Domain
{
    /// <summary>What one board counted with in a fit.</summary>
    public readonly struct BoardHeard
    {
        public BoardHeard(string boardId, double db, double ageMs)
        {
            BoardId = boardId;
            Db = db;
            AgeMs = ageMs;
        }

        public string BoardId { get; }

        /// <summary>The signal the board counted with, dB: its median over the window, hearing correction added.</summary>
        public double Db { get; }

        /// <summary>How old the board's newest reading was when the fit was made, ms. Seconds old: the board had lost the phone.</summary>
        public double AgeMs { get; }
    }

    /// <summary>Where the receivers put the phone on one of their ticks, before the map's smoothing.</summary>
    public readonly struct TrackFit
    {
        public TrackFit(double laptopMs, double x, double z, double confidence, IReadOnlyList<BoardHeard> boards = null)
        {
            LaptopMs = laptopMs;
            X = x;
            Z = z;
            // Not a number counts as no confidence: Math.Max would pass a NaN on into every sum.
            Confidence = double.IsNaN(confidence) ? 0.0 : Math.Min(1.0, Math.Max(0.0, confidence));
            Boards = boards;
        }

        /// <summary>
        /// What the fit was made from, board by board. Null from a service that doesn't say. Not
        /// used for the alignment yet: recorded with each walk, so that how the body behind the
        /// phone shades the boards can be measured before anything is built on it.
        /// </summary>
        public IReadOnlyList<BoardHeard> Boards { get; }

        /// <summary>
        /// When the fit was made, in ms on the laptop's clock. A double: a float cannot hold a clock
        /// reading to better than minutes. Only differences mean anything on the phone.
        /// </summary>
        public double LaptopMs { get; }

        /// <summary>Metres in the room's frame (see <see cref="ToolPosition"/>).</summary>
        public double X { get; }
        public double Z { get; }

        /// <summary>0 to 1, the fit's own confidence.</summary>
        public double Confidence { get; }
    }

    /// <summary>
    /// The phone's last few seconds as the receivers saw them, from its toolPositions document
    /// (`track`, `sentAt` and friends). The AR finder lays this over the camera's own path to find
    /// where the room is.
    /// </summary>
    public sealed class PhoneTrack
    {
        /// <summary>More fits than the service ever sends at once; a document with more is cut to the newest.</summary>
        public const int MaxFits = 64;

        private const double OldestFitMs = 60_000;
        private const int MaxBoards = 16;

        public PhoneTrack(IReadOnlyList<TrackFit> fits, double sentMs, string run, int windowMs, bool steady = false)
        {
            Fits = fits ?? Array.Empty<TrackFit>();
            SentMs = sentMs;
            Run = run ?? "";
            WindowMs = windowMs;
            Steady = steady;
        }

        /// <summary>Oldest first.</summary>
        public IReadOnlyList<TrackFit> Fits { get; }

        /// <summary>The laptop's clock when the document was written, ms, on the same clock as the fits.</summary>
        public double SentMs { get; }

        /// <summary>
        /// Names one run of the locating service. Its clock starts afresh with each run, so times
        /// from two runs can't be compared. Empty from a service that doesn't say.
        /// </summary>
        public string Run { get; }

        /// <summary>
        /// True when the times are on the service's steady clock, which can't step within a run.
        /// False from an older service, whose times are the laptop's time of day.
        /// </summary>
        public bool Steady { get; }

        /// <summary>How many ms of readings each fit is the median of; 0 when the service doesn't say.</summary>
        public int WindowMs { get; }

        /// <summary>
        /// Reads the track out of a position document's fields. Null when the document carries none
        /// (a tool, or a service from before the track). A fit that is half written is skipped.
        /// </summary>
        public static PhoneTrack Parse(IDictionary<string, object> document)
        {
            if (document == null) return null;
            if (!document.TryGetValue("track", out var raw) || !(raw is IEnumerable<object> items)) return null;
            if (!TryNumber(document, "sentAt", out var sentAt)) return null;

            // From an older service `t` and `sentAt` are the laptop's time of day, which a network
            // sync can move. A newer one keeps a clock that never steps and also says when it
            // wrote on it: each fit keeps its age at the write and is placed on that clock instead.
            var hasSteady = TryNumber(document, "sentSteady", out var steady);
            var sent = hasSteady ? steady : sentAt;

            var fits = new List<TrackFit>();
            foreach (var item in items)
            {
                if (!(item is IDictionary<string, object> fit)) continue;
                if (!TryNumber(fit, "t", out var t) || !TryNumber(fit, "x", out var x) || !TryNumber(fit, "z", out var z)) continue;
                var age = sentAt - t;
                if (age < 0 || age > OldestFitMs) continue;
                if (!TryNumber(fit, "c", out var c)) c = 0;
                fits.Add(new TrackFit(sent - age, x, z, c, Boards(fit)));
            }
            fits.Sort((a, b) => a.LaptopMs.CompareTo(b.LaptopMs));
            if (fits.Count > MaxFits) fits.RemoveRange(0, fits.Count - MaxFits);

            var run = document.TryGetValue("run", out var r) ? r as string : null;
            var window = TryNumber(document, "windowMs", out var w) && w >= 500 && w <= 30_000 ? (int)w : 0;
            return new PhoneTrack(fits, sent, run, window, hasSteady);
        }

        // `b`: board id -> [signal in dB, age of its newest reading in ms].
        private static IReadOnlyList<BoardHeard> Boards(IDictionary<string, object> fit)
        {
            if (!fit.TryGetValue("b", out var raw) || !(raw is IDictionary<string, object> byBoard)) return null;
            var boards = new List<BoardHeard>();
            foreach (var entry in byBoard)
            {
                if (boards.Count >= MaxBoards || !(entry.Value is IList<object> pair) || pair.Count < 2) continue;
                if (TryNumber(pair[0], out var db) && TryNumber(pair[1], out var age)) boards.Add(new BoardHeard(entry.Key, db, age));
            }
            boards.Sort((a, b) => string.CompareOrdinal(a.BoardId, b.BoardId));
            return boards;
        }

        private static bool TryNumber(IDictionary<string, object> d, string key, out double value)
        {
            value = 0;
            return d.TryGetValue(key, out var v) && TryNumber(v, out value);
        }

        // Firestore hands whole numbers back as long and the rest as double.
        private static bool TryNumber(object v, out double value)
        {
            value = 0;
            switch (v)
            {
                case double dbl: value = dbl; break;
                case long lng: value = lng; break;
                case int i: value = i; break;
                case float f: value = f; break;
                default: return false;
            }
            return !double.IsNaN(value) && !double.IsInfinity(value);
        }
    }
}
