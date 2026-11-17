using System;

namespace GP.Core.Tests
{
    /// <summary>
    /// A small random source that gives the same numbers on every runtime (System.Random promises
    /// that only within one), so the simulated walks below are the same walks in CI and in Unity.
    /// </summary>
    internal sealed class Rng
    {
        private ulong _state;

        public Rng(ulong seed)
        {
            _state = seed * 0x9E3779B97F4A7C15UL + 0x2545F4914F6CDD1DUL;
            if (_state == 0) _state = 1;
            for (var i = 0; i < 8; i++) Next();
        }

        private ulong Next()
        {
            _state ^= _state >> 12;
            _state ^= _state << 25;
            _state ^= _state >> 27;
            return _state * 0x2545F4914F6CDD1DUL;
        }

        /// <summary>0 up to, not including, 1.</summary>
        public double NextDouble() => (Next() >> 11) * (1.0 / 9007199254740992.0);

        public double Range(double from, double to) => from + (to - from) * NextDouble();

        public double Gaussian()
        {
            var u = 1.0 - NextDouble();
            var v = NextDouble();
            return Math.Sqrt(-2.0 * Math.Log(u)) * Math.Cos(2.0 * Math.PI * v);
        }
    }
}
