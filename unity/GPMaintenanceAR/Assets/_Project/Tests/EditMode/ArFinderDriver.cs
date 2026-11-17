using System;
using System.Collections.Generic;
using System.Linq;
using GP.Core.Ar;
using GP.Core.Domain;

namespace GP.Core.Tests
{
    /// <summary>What the camera does at one moment of a scripted walk.</summary>
    internal sealed class CamFrame
    {
        public bool Skip = false;
        public bool Tracking = true;
        public bool Relocalizing;
        /// <summary>Added to every session position from now on: the camera's map was re-placed or drifted.</summary>
        public double ShiftX, ShiftZ;
    }

    /// <summary>
    /// Walks a <see cref="WalkSimulation"/> through an <see cref="ArFinderRig"/> like the rig does, but lets a test
    /// bend the camera (lost, shifted, other frame rates) and the network (late, twice, out of order, cached, silent).
    /// </summary>
    internal sealed class ArFinderDriver
    {
        public readonly ArFinderRig Rig;
        public readonly WalkSimulation Sim;
        public Func<double, CamFrame> Camera;
        /// <summary>For each document the sim sends, at this walk time: every delivery as (seconds after the sim's own arrival, from cache).</summary>
        public Func<PhoneTrack, double, IEnumerable<(double Delay, bool Cache)>> Network;
        public int PoseHz = 10;
        public double Walked;

        private readonly List<(double Due, PhoneTrack Track, bool Cache)> _queue = new List<(double, PhoneTrack, bool)>();
        private double _prevAt = double.NaN;
        private FloorPoint _prev;
        private int _count;
        private double _shiftX, _shiftZ;

        public ArFinderDriver(ArFinderRig rig, WalkSimulation sim)
        {
            Rig = rig;
            Sim = sim;
        }

        public double ShiftX => _shiftX;
        public double ShiftZ => _shiftZ;

        /// <summary>The tool's true spot on the camera's floor plan right now.</summary>
        public FloorPoint TrueTool => new FloorPoint(Sim.Truth.ToSession(ArFinderRig.ToolSpot).X + _shiftX, Sim.Truth.ToSession(ArFinderRig.ToolSpot).Z + _shiftZ);

        public void Run(double seconds, Action<double> eachSecond = null)
        {
            var whole = (int)Math.Round(seconds);
            for (var s = 0; s < whole; s++)
            {
                Sim.Feed(1, OnPose, OnTrack);
                Walked += 1;
                eachSecond?.Invoke(Walked);
            }
        }

        private void OnPose(double at, FloorPoint session, FloorPoint facing)
        {
            if (PoseHz == 10) Emit(at, session, facing);
            else if (PoseHz == 2) { if (_count++ % 5 == 0) Emit(at, session, facing); }
            else
            {
                var steps = PoseHz / 10;
                if (double.IsNaN(_prevAt)) Emit(at, session, facing);
                else
                    for (var k = 1; k <= steps; k++)
                    {
                        var f = (double)k / steps;
                        Emit(_prevAt + (at - _prevAt) * f, new FloorPoint(_prev.X + (session.X - _prev.X) * f, _prev.Z + (session.Z - _prev.Z) * f), facing);
                    }
            }
            _prevAt = at;
            _prev = session;
        }

        private void Emit(double at, FloorPoint session, FloorPoint facing)
        {
            Rig.Clock.Seconds = Math.Max(Rig.Clock.Seconds, at);
            var frame = Camera?.Invoke(at - Sim.PhoneClockStart) ?? new CamFrame();
            _shiftX = frame.ShiftX;
            _shiftZ = frame.ShiftZ;
            if (!frame.Skip)
                Rig.Session.PushPose(new FloorPoint(session.X + _shiftX, session.Z + _shiftZ), facing, frame.Tracking, frame.Relocalizing);
            Flush(at);
        }

        private void OnTrack(double at, PhoneTrack track)
        {
            var plans = Network == null ? new[] { (0.0, false) } : Network(track, at - Sim.PhoneClockStart).ToArray();
            foreach (var p in plans) _queue.Add((at + p.Item1, track, p.Item2));
            Flush(at);
        }

        private void Flush(double upTo)
        {
            if (_queue.Count == 0) return;
            var due = _queue.Where(q => q.Due <= upTo).OrderBy(q => q.Due).ToList();
            foreach (var d in due)
            {
                _queue.Remove(d);
                Rig.Clock.Seconds = Math.Max(Rig.Clock.Seconds, d.Due);
                Deliver(d.Track, d.Cache);
            }
        }

        public void Deliver(PhoneTrack track, bool cache)
        {
            var last = track.Fits[track.Fits.Count - 1];
            Rig.Positions.Send(new ToolPosition(ArFinderRig.Phone, ArFinderRig.Room, (float)last.X, (float)last.Z, 0.6f, 4, ArFinderRig.Now, track), cache);
        }

        public double PinError => Rig.State.HasPin ? Rig.State.Pin.DistanceTo(TrueTool) : double.NaN;
    }
}
