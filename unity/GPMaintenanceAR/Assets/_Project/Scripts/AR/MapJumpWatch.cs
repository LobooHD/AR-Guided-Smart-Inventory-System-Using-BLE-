using System.Collections.Generic;
using UnityEngine;
using UnityEngine.XR.ARFoundation;
using UnityEngine.XR.ARSubsystems;

namespace GP.AR
{
    /// <summary>
    /// Notices when ARCore re-places its map. It never says so: the camera stays "tracking" while
    /// everything it placed slides or turns (22 October: 2 to 4 m in six walks of nine). Anchors
    /// are what ARCore moves along with its map, so a few are dropped along the walk and watched:
    /// one that moves or turns by more than a correction's worth means the camera's path before
    /// and after are not one path, and the line-up has to start again.
    /// </summary>
    internal sealed class MapJumpWatch
    {
        private const float EveryMetres = 2f;
        private const int Keep = 6;
        // ARCore nudges anchors by centimetres all the time; this is well past that, and still
        // small against the metre or so the pin is good to.
        private const float MovedMetres = 0.3f;
        private const float TurnedDegrees = 5f;
        private const float CheckEverySeconds = 0.25f;
        private const int GiveUpAfterRefusals = 3;

        private sealed class Mark
        {
            public ARAnchor Anchor;
            public Vector3 At;
            public Quaternion Turned;
            public bool Known;
        }

        private readonly List<Mark> _marks = new List<Mark>();
        private Vector3 _lastDrop;
        private float _checkedAt;
        private int _refusals;

        /// <summary>ARCore keeps turning the marks down: this search runs without them.</summary>
        public bool GaveUp => _refusals >= GiveUpAfterRefusals;

        /// <summary>
        /// Every frame the camera tracks: drops a mark where the camera is when the last one is a
        /// few steps back, and says whether any mark has moved since it was last looked at.
        /// </summary>
        public bool Moved(Vector3 eye, Transform parent)
        {
            var due = (_marks.Count == 0 && _refusals == 0) || Flat(eye - _lastDrop) >= EveryMetres;
            if (due && !GaveUp) Drop(eye, parent);
            if (Time.unscaledTime - _checkedAt < CheckEverySeconds) return false;
            _checkedAt = Time.unscaledTime;

            var moved = false;
            foreach (var mark in _marks)
            {
                // Destroyed with the session, still being placed, or not held by the map just now.
                if (mark.Anchor == null || mark.Anchor.pending || mark.Anchor.trackingState != TrackingState.Tracking) continue;
                var now = mark.Anchor.transform;
                if (!mark.Known)
                {
                    mark.At = now.position;
                    mark.Turned = now.rotation;
                    mark.Known = true;
                }
                // Against where it was first seen, not the last look: a correction spread over a
                // second counts the same as one made in a frame.
                else if (Vector3.Distance(now.position, mark.At) > MovedMetres || Quaternion.Angle(now.rotation, mark.Turned) > TurnedDegrees)
                    moved = true;
            }
            // The map is where it is now: every mark is learned again from here.
            if (moved)
                foreach (var mark in _marks) mark.Known = false;
            return moved;
        }

        public void Clear()
        {
            foreach (var mark in _marks)
                if (mark.Anchor != null) Object.Destroy(mark.Anchor.gameObject);
            _marks.Clear();
            _refusals = 0;
        }

        private void Drop(Vector3 eye, Transform parent)
        {
            var holder = new GameObject("Map mark");
            holder.transform.SetParent(parent, false);
            holder.transform.SetPositionAndRotation(eye, Quaternion.identity);
            var anchor = holder.AddComponent<ARAnchor>();
            _lastDrop = eye;
            if (!anchor.enabled)
            {
                // ARCore turned the anchor down (it does when its own frame isn't tracking) and
                // AR Foundation logged it. The next try is a few steps on; after three in a row
                // the search goes on without the marks, on the jump of the camera's pose alone.
                Object.Destroy(holder);
                _refusals++;
                return;
            }
            _refusals = 0;
            _marks.Add(new Mark { Anchor = anchor });
            if (_marks.Count <= Keep) return;
            if (_marks[0].Anchor != null) Object.Destroy(_marks[0].Anchor.gameObject);
            _marks.RemoveAt(0);
        }

        private static float Flat(Vector3 v) => new Vector2(v.x, v.z).magnitude;
    }
}
