using System;
using System.Collections.Generic;
using GP.Core.Domain;

namespace GP.Core.Ar
{
    /// <summary>What the aligner is waiting for.</summary>
    public enum WalkNeed
    {
        /// <summary>Nothing: there is an answer.</summary>
        Nothing,

        /// <summary>The receivers' track of the phone hasn't arrived (yet).</summary>
        Track,

        /// <summary>The phone has to move further: fits from one spot say nothing about the turn.</summary>
        Walk,
    }

    /// <summary>
    /// Finds where the room is in the AR session from nothing but walking. The camera knows its own
    /// path exactly but not where the room is; the receivers know roughly where the phone is in the
    /// room. Laying one path over the other gives the room's place and turn. Pure, so it is unit
    /// tested and can replay a recorded walk.
    ///
    /// Two things a fit is not. It is not where the phone was when it was made: each board's
    /// reading is its median over a few seconds, so the fit is about where the phone was on average
    /// over that window, and it is matched with the camera's average spot over the same window
    /// (skipping this doubled the error in simulation). And it is not centred on the phone: the
    /// body behind the phone and the phone's own aerial make the boards ahead hear it louder, which
    /// pulls every fit the way the phone faces. On a walk with a corner that pull looks like a turn
    /// of the room, so how far it reaches is fitted along with the turn and the shift.
    /// </summary>
    public sealed class WalkAligner
    {
        /// <summary>Fits older than this are forgotten (seconds).</summary>
        public const double KeepSeconds = 180;

        /// <summary>Fewer separate spots than this give no answer.</summary>
        public const int MinPairs = 4;

        /// <summary>Fits whose camera spots lie this close are one spot (metres).</summary>
        public const double SameSpotMetres = 0.4;

        /// <summary>
        /// A spot stood on counts as at most this many fits. Standing still repeats the same body
        /// shadow on the same boards, so twenty fits there know little more than three.
        /// </summary>
        public const int SameSpotCountsAs = 3;

        /// <summary>
        /// How far one fit is off, as assumed before real walks are measured (metres). 1.3 m is the
        /// simulation's figure with 4 dB of fast and 5 dB of slow noise per board. UNVERIFIED in a room.
        /// </summary>
        public const double FitNoiseMetres = 1.3;

        /// <summary>
        /// Neighbouring fits share readings and the slow noise, so it takes about this many for one
        /// that is new (fitted to the simulation: the shift error fell as the fits over this many).
        /// </summary>
        public const double FitsPerIndependentOne = 5;

        /// <summary>Fits that sit further than this from the camera's path, laid over it, are not one walk (metres).</summary>
        public const double MaxResidualMetres = 2.2;

        /// <summary>
        /// The pull towards the phone's facing is looked for between these, in steps (metres). In
        /// simulation 6 to 10 dB of front-to-back difference pulled fits by one to two metres.
        /// </summary>
        public const double MinPullMetres = -1.0;
        public const double MaxPullMetres = 3.0;
        public const double PullStepMetres = 0.25;

        /// <summary>
        /// How firmly the pull is held near none when the walk can't tell (one direction only): a
        /// pull of this many metres must lower the misfit by this much (in metres squared per
        /// metre squared) to be believed. Zero is the middle until recorded walks say otherwise.
        /// </summary>
        public const double PullHold = 0.15;

        /// <summary>
        /// How wrong the pull may still be after fitting, metres. Walking one way only, a wrong
        /// pull moves everything along the walk by as much; walking there and back it cancels.
        /// </summary>
        public const double UnknownPullMetres = 0.7;

        private const int PoorSolvesBeforeForgetting = 3;

        /// <summary>Fits are a second apart; one this close to the last kept is the same fit in the next document (ms).</summary>
        private const double SameFitMs = 400;

        /// <summary>A document this much older than the last is not a late one: the laptop's clock went back (ms).</summary>
        private const double ClockWentBackMs = 10_000;

        /// <summary>
        /// A new answer is used unless its turn is this many times less sure than the best one this
        /// AR session has had. Measured against the best, not the last: against the last, a long
        /// stand wore a good answer down one small step at a time.
        /// </summary>
        private const double KeepBestUnlessWithin = 1.5;

        private readonly PoseHistory _poses;
        private readonly List<TrackFit> _fits = new List<TrackFit>();
        private readonly WalkMatches _matches = new WalkMatches();
        private string _run;
        private double _lastSentMs = double.NegativeInfinity;
        private int _clockVersion;
        private int _poorSolves;
        private AlignmentEstimate _best;

        public WalkAligner(PoseHistory poses = null)
        {
            _poses = poses ?? new PoseHistory(KeepSeconds + 20);
        }

        public ClockOffset Clock { get; } = new ClockOffset();

        /// <summary>
        /// How many seconds of readings one fit is the median of. The service says (`windowMs`);
        /// this is used until it does.
        /// </summary>
        public double WindowSeconds { get; set; } = 4.0;

        /// <summary>
        /// How long after the end of a fit's readings the fit carries its time: the boards report
        /// once a second, so a reading is half a second old on average when it is stamped (0.5 s),
        /// and the clock offset is late by the fastest trip a document makes (assumed 0.3 s).
        /// UNVERIFIED: both are estimates until a recorded walk is fitted. Half a second either way
        /// costs little (simulation: about a tenth more error at 0.4 s off).
        /// </summary>
        public double LagSeconds { get; set; } = 0.8;

        /// <summary>
        /// False takes the fits as centred on the phone instead of fitting the pull. Only there to
        /// show what the fitting is worth (the accuracy tests compare the two).
        /// </summary>
        public bool FitsPull { get; set; } = true;

        /// <summary>The answer in use: the newest, or the best of this AR session while the newest is much less sure. Null until there is one.</summary>
        public AlignmentEstimate Current { get; private set; }

        /// <summary>What the last <see cref="Solve"/> found on its own, even when an older answer was kept. Null when it found none.</summary>
        public AlignmentEstimate Latest { get; private set; }

        public WalkNeed Need { get; private set; } = WalkNeed.Track;

        public int FitCount => _fits.Count;

        /// <summary>
        /// Where the camera is now, on the phone's clock, and the way the phone's back faces along
        /// the floor (length one; leave out when unknown).
        /// </summary>
        public void AddPose(double seconds, FloorPoint session, FloorPoint facing = default) => _poses.Add(seconds, session, facing);

        /// <summary>
        /// A fresh document of the phone's position from the server (never one from the phone's
        /// cache), with the phone's clock at the moment it arrived.
        /// </summary>
        public void AddTrack(PhoneTrack track, double arrivedAtSeconds)
        {
            if (track == null) return;
            if (track.Run == _run && track.SentMs <= _lastSentMs)
            {
                // The same document again (only its metadata changed), or an older one arriving late.
                if (track.SentMs > _lastSentMs - ClockWentBackMs) return;
                Clock.Clear();
            }

            Clock.Add(arrivedAtSeconds, track.SentMs, track.Run, track.Steady);
            if (Clock.Version != _clockVersion)
            {
                // The clocks no longer line up with the fits kept. The room hasn't moved in the
                // camera's view, so the answer stays; only the fits start again.
                _clockVersion = Clock.Version;
                _fits.Clear();
            }
            _run = track.Run;
            _lastSentMs = track.SentMs;
            if (track.WindowMs > 0) WindowSeconds = track.WindowMs / 1000.0;

            // Each document repeats the last few seconds, so one that goes missing loses nothing.
            var newest = _fits.Count > 0 ? _fits[_fits.Count - 1].LaptopMs : double.NegativeInfinity;
            foreach (var fit in track.Fits)
            {
                if (fit.LaptopMs < newest + SameFitMs) continue;
                _fits.Add(fit);
                newest = fit.LaptopMs;
            }
            var cut = 0;
            while (cut < _fits.Count && _fits[cut].LaptopMs < newest - KeepSeconds * 1000) cut++;
            if (cut > 0) _fits.RemoveRange(0, cut);
        }

        /// <summary>
        /// Lays the receivers' track over the camera's path. Returns the answer in use, which is
        /// the new one unless the best one of this AR session is clearly better (the user walked,
        /// then stood: the walk's answer still holds). Null until there has been one.
        /// </summary>
        public AlignmentEstimate Solve()
        {
            Latest = null;
            if (!Clock.HasValue || _fits.Count == 0) return Keep(WalkNeed.Track);

            _matches.Match(_fits, _poses, Clock, WindowSeconds, LagSeconds);
            var fit = _matches.Solve(FitsPull, out var counted, out var pull);
            if (fit == null) return Keep(WalkNeed.Walk);

            if (fit.RmsResidual > MaxResidualMetres)
            {
                // The two paths don't fit each other: most likely the camera's map moved without
                // saying so, and the older fits belong to the old map. Let go of the older half.
                if (++_poorSolves >= PoorSolvesBeforeForgetting)
                {
                    _fits.RemoveRange(0, _fits.Count / 2);
                    _poorSolves = 0;
                    Current = _best = null;
                }
                return Keep(WalkNeed.Walk);
            }
            _poorSolves = 0;

            Latest = _matches.Estimate(fit, counted, pull);
            if (_best == null || Latest.YawSigmaRadians <= _best.YawSigmaRadians) _best = Latest;
            Current = Latest.YawSigmaRadians <= _best.YawSigmaRadians * KeepBestUnlessWithin ? Latest : _best;
            Need = WalkNeed.Nothing;
            return Current;
        }

        /// <summary>
        /// The camera lost its place (tracking lost, its map jumped, the app came back): its path
        /// before and after are not one path, so everything starts again. The clock offset stays;
        /// it has nothing to do with the camera.
        /// </summary>
        public void ResetSession()
        {
            _poses.Clear();
            _fits.Clear();
            _poorSolves = 0;
            Current = Latest = _best = null;
            Need = WalkNeed.Track;
        }

        private AlignmentEstimate Keep(WalkNeed needWithoutAnAnswer)
        {
            Need = Current != null ? WalkNeed.Nothing : needWithoutAnAnswer;
            return Current;
        }
    }
}
