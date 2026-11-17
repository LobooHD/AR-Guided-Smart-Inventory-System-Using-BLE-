using System;
using System.Collections.Generic;
using GP.Core.Ar;
using GP.Core.Domain;

namespace GP.Core.Tests
{
    /// <summary>
    /// The whole chain in miniature, for tests: a person walks the home test room, four boards in
    /// its corners hear the phone once a second through noise, the service turns each board's
    /// median over a few seconds into a fit, writes the last fits every two seconds, and the
    /// document reaches the phone a little later. Mirrors receivers/service (track.ts, locate.ts)
    /// and docs/research/2026-11-17-ar-walk-alignment-sim.py.
    ///
    /// The noise figures are guesses (no walk has been recorded yet), so tests on this guard the
    /// maths against regressions; they don't prove how well it works in a room.
    /// </summary>
    internal sealed class WalkSimulation
    {
        public const double Width = 3.89;
        public const double Depth = 6.43;

        private static readonly FloorPoint[] Boards =
        {
            new FloorPoint(0, 0), new FloorPoint(Width, 0), new FloorPoint(Width, 6.0), new FloorPoint(0, 6.0),
        };

        private const double RiseMetres = 1.0; // boards at about 2.3 m, the phone in a hand at about 1.3 m
        private const double PowerAt1m = -57;
        private const double Exponent = 3.5;
        private const double GridMetres = 0.1;

        private readonly Rng _rng;
        private readonly List<(FloorPoint Point, double Pause)> _path = new List<(FloorPoint, double)>();

        public WalkSimulation(ulong seed)
        {
            _rng = new Rng(seed);
            Truth = new RoomAlignment(_rng.Range(-Math.PI, Math.PI), _rng.Range(-3, 3), _rng.Range(-3, 3));
        }

        /// <summary>Where the room really is in the camera's session.</summary>
        public RoomAlignment Truth { get; set; }

        public double FastNoiseDb { get; set; } = 4;
        public double SlowNoiseDb { get; set; } = 5;

        /// <summary>
        /// How much louder a board straight ahead of the phone hears it, and how much quieter one
        /// straight behind (dB): the body is behind the phone and the phone's own aerial has a front.
        /// </summary>
        public double FacingBiasDb { get; set; }
        public double SpeedMetresPerSecond { get; set; } = 0.8;
        public int WindowSeconds { get; set; } = 4;

        /// <summary>The fastest trip a document makes from the laptop to the phone, and the average extra on top.</summary>
        public double FastestTripSeconds { get; set; } = 0.3;
        public double ExtraTripSeconds { get; set; } = 0.2;

        /// <summary>The phone's clock at the start of the walk, and the laptop's (ms): unrelated, as in life.</summary>
        public double PhoneClockStart { get; set; } = 5_000;
        public double LaptopClockStartMs { get; set; } = 1_760_000_000_000;

        /// <summary>Called with the walk's time before each second; lets a test move a clock mid-walk.</summary>
        public Action<double> EachSecond { get; set; }

        public string Run { get; set; } = "run-1";

        /// <summary>False plays a service from before the steady clock: its times are the laptop's time of day.</summary>
        public bool Steady { get; set; } = true;

        public WalkSimulation From(double x, double z)
        {
            _path.Clear();
            _path.Add((new FloorPoint(x, z), 0));
            return this;
        }

        public WalkSimulation WalkTo(double x, double z)
        {
            _path.Add((new FloorPoint(x, z), 0));
            return this;
        }

        public WalkSimulation Stand(double seconds)
        {
            var last = _path[_path.Count - 1];
            _path[_path.Count - 1] = (last.Point, last.Pause + seconds);
            return this;
        }

        /// <summary>In from the door along the left side, then across the far end.</summary>
        public WalkSimulation LShapedWalk() => From(1.0, 0.8).WalkTo(1.0, 5.6).WalkTo(3.2, 5.6);

        /// <summary>Where the person is in the room, this many seconds into the walk. Stands at the end.</summary>
        public FloorPoint PositionAt(double seconds)
        {
            if (seconds <= 0) return _path[0].Point;
            var t = seconds;
            for (var i = 0; i < _path.Count; i++)
            {
                var here = _path[i];
                if (t < here.Pause || i + 1 == _path.Count) return here.Point;
                t -= here.Pause;
                var next = _path[i + 1].Point;
                var leg = here.Point.DistanceTo(next) / SpeedMetresPerSecond;
                if (t < leg)
                {
                    var f = t / leg;
                    return new FloorPoint(here.Point.X + (next.X - here.Point.X) * f, here.Point.Z + (next.Z - here.Point.Z) * f);
                }
                t -= leg;
            }
            return _path[_path.Count - 1].Point;
        }

        /// <summary>The way the person faces in the room: along the leg being walked, and as last walked while standing.</summary>
        public FloorPoint FacingAt(double seconds)
        {
            var t = Math.Max(0, seconds);
            var leg = 0;
            for (var i = 0; i + 1 < _path.Count; i++)
            {
                leg = i;
                t -= _path[i].Pause;
                if (t < 0) { leg = Math.Max(0, i - 1); break; }
                t -= _path[i].Point.DistanceTo(_path[i + 1].Point) / SpeedMetresPerSecond;
                if (t < 0) break;
            }
            if (_path.Count < 2) return new FloorPoint(0, 1);
            var a = _path[leg].Point;
            var b = _path[leg + 1].Point;
            var d = a.DistanceTo(b);
            return d > 0 ? new FloorPoint((b.X - a.X) / d, (b.Z - a.Z) / d) : new FloorPoint(0, 1);
        }

        /// <summary>
        /// Walks for this long, feeding the aligner the camera's path ten times a second and each
        /// document as it arrives, solving after each. Can be called again to walk on.
        /// </summary>
        public void Feed(WalkAligner aligner, double seconds) => Feed(seconds, aligner.AddPose, (at, track) =>
        {
            aligner.AddTrack(track, at);
            aligner.Solve();
        });

        /// <summary>The same walk for anything that takes poses and documents, each with the phone's time.</summary>
        public void Feed(double seconds, Action<double, FloorPoint, FloorPoint> onPose, Action<double, PhoneTrack> onTrack)
        {
            var until = _walked + seconds;
            while (_walked < until - 1e-9)
            {
                var second = (int)Math.Round(_walked);
                if (Math.Abs(_walked - second) < 1e-9)
                {
                    EachSecond?.Invoke(_walked);
                    if (second >= 1) Tick(second);
                }
                onPose(PhoneClockStart + _walked, Truth.ToSession(PositionAt(_walked)), Truth.TurnToSession(FacingAt(_walked)));
                for (var i = 0; i < _inFlight.Count; i++)
                {
                    if (_inFlight[i].ArrivesAt > _walked) continue;
                    onTrack(PhoneClockStart + _inFlight[i].ArrivesAt, _inFlight[i].Track);
                    _inFlight.RemoveAt(i--);
                }
                _walked += 0.1;
            }
        }

        /// <summary>How wrong the aligner's turn is, in degrees.</summary>
        public double YawErrorDegrees(AlignmentEstimate estimate) =>
            RoomAlignment.AngleBetween(estimate.Alignment.YawRadians, Truth.YawRadians) * 180 / Math.PI;

        /// <summary>How far from its true place a spot in the room would be drawn in the camera view, metres.</summary>
        public double DrawnErrorMetres(AlignmentEstimate estimate, FloorPoint room) =>
            estimate.Alignment.ToSession(room).DistanceTo(Truth.ToSession(room));

        private double _walked;
        private readonly List<(PhoneTrack Track, double ArrivesAt)> _inFlight = new List<(PhoneTrack, double)>();
        private readonly List<double[]> _readings = new List<double[]>(); // one row a second: what each board reported
        private readonly List<TrackFit> _fits = new List<TrackFit>();
        private double[] _slow;
        private double[] _phase;

        // One second of the service: every board reports, the fit is made, and every other second
        // the document is written.
        private void Tick(int second)
        {
            if (_slow == null)
            {
                _slow = new double[Boards.Length];
                _phase = new double[Boards.Length];
                for (var b = 0; b < Boards.Length; b++)
                {
                    _slow[b] = SlowNoiseDb * _rng.Gaussian();
                    _phase[b] = _rng.NextDouble();
                }
            }
            var row = new double[Boards.Length];
            for (var b = 0; b < Boards.Length; b++)
            {
                // A board's report holds what it heard over the last second (on average half a second
                // old), and each board reports at its own moment within the service's second.
                var when = second - _phase[b] - 0.5;
                var heardAt = PositionAt(when);
                var facing = FacingAt(when);
                var away = heardAt.DistanceTo(Boards[b]);
                var ahead = away > 1e-6 ? ((Boards[b].X - heardAt.X) * facing.X + (Boards[b].Z - heardAt.Z) * facing.Z) / away : 0;
                // Body and heading shadow a board for a few seconds at a time, not reading by reading.
                _slow[b] = 0.7 * _slow[b] + Math.Sqrt(1 - 0.49) * SlowNoiseDb * _rng.Gaussian();
                row[b] = Rssi(heardAt, Boards[b]) + FacingBiasDb * ahead + _slow[b] + FastNoiseDb * _rng.Gaussian();
            }
            _readings.Add(row);
            if (_readings.Count < WindowSeconds) return;

            var medians = new double[Boards.Length];
            var window = new double[WindowSeconds];
            for (var b = 0; b < Boards.Length; b++)
            {
                for (var i = 0; i < WindowSeconds; i++) window[i] = _readings[_readings.Count - 1 - i][b];
                Array.Sort(window);
                medians[b] = WindowSeconds % 2 == 1 ? window[WindowSeconds / 2] : (window[WindowSeconds / 2 - 1] + window[WindowSeconds / 2]) / 2;
            }
            var place = Locate(medians);
            var laptopMs = LaptopClockStartMs + second * 1000.0;
            _fits.Add(new TrackFit(laptopMs, place.X, place.Z, 0.6));
            _fits.RemoveAll(f => f.LaptopMs <= laptopMs - 8000 || f.LaptopMs > laptopMs);

            if (second % 2 != 0) return;
            var trip = FastestTripSeconds + (ExtraTripSeconds > 0 ? -ExtraTripSeconds * Math.Log(1.0 - _rng.NextDouble()) : 0);
            _inFlight.Add((new PhoneTrack(_fits.ToArray(), laptopMs, Run, WindowSeconds * 1000, Steady), second + trip));
        }

        private static double Rssi(FloorPoint phone, FloorPoint board)
        {
            var flat = phone.DistanceTo(board);
            var d = Math.Sqrt(flat * flat + RiseMetres * RiseMetres);
            return PowerAt1m - 10 * Exponent * Math.Log10(Math.Max(d, 0.05));
        }

        // The spot in the room whose expected signal is closest to what the boards heard.
        private static FloorPoint Locate(double[] heard)
        {
            var best = new FloorPoint(0, 0);
            var bestError = double.MaxValue;
            for (var x = 0.0; x <= Width; x += GridMetres)
            {
                for (var z = 0.0; z <= Depth; z += GridMetres)
                {
                    var here = new FloorPoint(x, z);
                    double error = 0;
                    for (var b = 0; b < Boards.Length; b++)
                    {
                        var miss = Rssi(here, Boards[b]) - heard[b];
                        error += miss * miss;
                    }
                    if (error < bestError)
                    {
                        bestError = error;
                        best = here;
                    }
                }
            }
            return best;
        }
    }
}
