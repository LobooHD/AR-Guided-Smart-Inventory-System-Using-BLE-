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
        // Counts the searches, so a mark ARCore answers for after its search ended is thrown away.
        private int _search;
        private bool _dropping;

        /// <summary>ARCore keeps turning the marks down: this search runs without them.</summary>
        public bool GaveUp => _refusals >= GiveUpAfterRefusals;

        /// <summary>
        /// Every frame the camera tracks: drops a mark where the camera is when the last one is a
        /// few steps back, and says whether any mark has moved since it was last looked at.
        /// </summary>
        public bool Moved(Vector3 eye, ARAnchorManager anchors)
        {
            var due = (_marks.Count == 0 && _refusals == 0) || Flat(eye - _lastDrop) >= EveryMetres;
            if (due && !GaveUp && !_dropping && anchors.isActiveAndEnabled && anchors.subsystem != null) Drop(eye, anchors);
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
            // Destroying its object is how an anchor is given back: ARAnchor removes itself from
            // ARCore when it is disabled.
            foreach (var mark in _marks)
                if (mark.Anchor != null) Object.Destroy(mark.Anchor.gameObject);
            _marks.Clear();
            _refusals = 0;
            // An answer still awaited belongs to the search that ended; it may never come (the
            // AR session was switched off), and the next search must not wait for it.
            _dropping = false;
            _search++;
        }

        // Asked of the anchor manager. An ARAnchor component added to an object of our own is
        // mishandled by AR Foundation 6.6.2: it files the anchor before giving it its id, so the
        // anchor stays "pending" for good (no mark was ever watched) and the second one trips an
        // assertion (first room test, 17 November).
        private async void Drop(Vector3 eye, ARAnchorManager anchors)
        {
            _lastDrop = eye;
            _dropping = true;
            var search = _search;
            ARAnchor anchor = null;
            try
            {
                var answer = await anchors.TryAddAnchorAsync(new Pose(eye, Quaternion.identity));
                if (answer.status.IsSuccess()) anchor = answer.value;
            }
            catch (System.Exception e)
            {
                // A fault inside AR Foundation counts as a refusal: without this it would be
                // thrown again every frame, and three in a row end in "gave up" like any other.
                Debug.LogException(e);
            }
            finally
            {
                if (search == _search) _dropping = false;
            }
            if (search != _search)
            {
                if (anchor != null) Object.Destroy(anchor.gameObject);
                return;
            }
            if (anchor == null)
            {
                // ARCore turned the anchor down (it does when its own frame isn't tracking). The
                // next try is a few steps on; after three in a row the search goes on without the
                // marks, on the jump of the camera's pose alone.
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
