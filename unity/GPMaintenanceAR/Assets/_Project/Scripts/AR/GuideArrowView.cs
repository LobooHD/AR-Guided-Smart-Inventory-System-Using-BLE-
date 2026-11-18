using GP.Core.Ar;
using UnityEngine;

namespace GP.AR
{
    /// <summary>
    /// The arrow that floats in front of the camera and points along the floor at the pin: the
    /// thing to follow. It glows and beats harder the stronger the phone itself hears the tool's
    /// beacon, so it gets livelier on the way to the circle. There is no arrow without a pin: one
    /// pointing straight ahead would look like a direction. And none within a metre of a pin the
    /// receivers placed (inside the small circle of a spot the phone touched): the pin is a
    /// metre or two off itself, and in the room test of 18 November the arrow held the user on
    /// the pin's spot, 1.8 m from the tool, for two minutes. Whether it leads is decided in
    /// GP.Core (PinReach). Drawn by the controller every frame.
    /// The mesh comes from <see cref="ArrowMeshes"/> and points along its local +Z.
    /// </summary>
    public sealed class GuideArrowView : MonoBehaviour
    {
        private static readonly int ColorId = Shader.PropertyToID("_Color");
        private static readonly int FlowId = Shader.PropertyToID("_FlowStrength");
        private static readonly int RimId = Shader.PropertyToID("_RimStrength");

        private const float TurnDegreesPerSecond = 360f;
        // Looking steeper down than this, "along the floor" means nothing on screen.
        private const float SteepestLookDown = -0.87f;

        [SerializeField] private Transform arrow;

        private MaterialPropertyBlock _block;
        private Renderer _renderer;
        private Quaternion _goal = Quaternion.identity;
        private Vector3 _rest;
        private float _shownAt, _glow, _beat;
        private bool _dressed;

        /// <summary><paramref name="eye"/> is the camera; <paramref name="pin"/> where the pin stands now.</summary>
        public void Show(ArFinderState state, Vector3 pin, Transform eye)
        {
            var guiding = state.HasPin && state.ArrowLeads;
            if (!guiding || transform.forward.y < SteepestLookDown)
            {
                Hide();
                return;
            }
            Dress();
            if (!arrow.gameObject.activeSelf)
            {
                arrow.gameObject.SetActive(true);
                _shownAt = Time.time;
            }

            // The pin's bearing along the floor, the same one the words use, laid into the arrow's
            // own tilted plane. (Aiming at the pin's point itself, a metre and more below the
            // arrow, came out through the tilt as "behind you" for a pin just ahead.)
            var at = eye.position;
            var forward = eye.forward;
            var up = eye.up;
            var bearing = FloorFacing.BearingDegrees(FloorFacing.Of(forward.x, forward.y, forward.z, up.x, up.z), pin.x - at.x, pin.z - at.z);
            if (bearing.HasValue) _goal = Quaternion.Euler(0f, (float)bearing.Value, 0f);
            // Turning rather than snapping.
            arrow.localRotation = Quaternion.RotateTowards(arrow.localRotation, _goal, TurnDegreesPerSecond * Time.deltaTime);

            // The glow follows the signal a little behind it, so a flickering reading doesn't flash.
            _glow = Mathf.MoveTowards(_glow, Glow((float)state.Signal), 1.5f * Time.deltaTime);
            // The beat is counted here, not from the clock times a speed: a speed that changes
            // would make the beat jump.
            _beat += Time.deltaTime * Mathf.Lerp(2f, 9f, _glow);
            var appear = Mathf.SmoothStep(0.6f, 1f, (Time.time - _shownAt) / 0.25f);
            var beat = 1f + Mathf.Lerp(0.02f, 0.14f, _glow) * Mathf.Sin(_beat);
            arrow.localScale = Vector3.one * (appear * beat);
            arrow.localPosition = _rest + Vector3.up * (0.01f * Mathf.Sin(Time.time * 2.2f));

            _block.SetColor(ColorId, PinView.Lime);
            _block.SetFloat(FlowId, Mathf.Lerp(0.2f, 1f, _glow));
            _block.SetFloat(RimId, Mathf.Lerp(0.6f, 2f, _glow));
            _renderer.SetPropertyBlock(_block);
        }

        public void Hide()
        {
            if (arrow.gameObject.activeSelf) arrow.gameObject.SetActive(false);
        }

        // The signal's strength runs from "barely heard" to "against the beacon", and most of a
        // room sits in its lower half: by the tape in the home room (28 October) 5 m read about
        // 0.24, 2 m 0.42, 1 m 0.53 and half a metre 0.76. Stretched over that range, the arrow
        // is dim across the room and at its liveliest within arm's reach.
        // UNVERIFIED: the two ends are a first guess, to be set from how it looks in the room.
        private static float Glow(float signal) => Mathf.Clamp01((signal - 0.15f) / 0.6f);

        private void Dress()
        {
            if (_dressed) return;
            _dressed = true;
            _block = new MaterialPropertyBlock();
            _renderer = arrow.GetComponent<Renderer>();
            _rest = arrow.localPosition;
            arrow.GetComponent<MeshFilter>().sharedMesh = ArrowMeshes.Arrow();
        }
    }
}
