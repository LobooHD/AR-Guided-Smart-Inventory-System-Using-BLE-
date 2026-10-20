using GP.Core.Navigation;
using UnityEngine;

namespace GP.AR
{
    /// <summary>
    /// The 3D arrow floating in front of the camera, and the marker that appears on the tool's
    /// spot once you're there (a ring on the floor with a small arrow hovering over it).
    /// The meshes come from <see cref="ArrowMeshes"/>; the arrow points along its local +Z.
    /// </summary>
    public sealed class GuidanceArrowView : MonoBehaviour
    {
        private static readonly int ColorId = Shader.PropertyToID("_Color");
        private static readonly int FlowId = Shader.PropertyToID("_FlowStrength");

        // The theme's accent and success colours (Theme.uss).
        private static readonly Color Lime = new Color(0.839f, 0.953f, 0.416f); // the theme's accent, #D6F36A
        private static readonly Color Green = new Color(0.455f, 0.863f, 0.584f); // the theme's success colour, #74DC95

        [SerializeField] private Transform arrow;
        [SerializeField] private GameObject reachedRing;

        [Tooltip("Optional: the small arrow hovering over the ring, pointing down at the tool.")]
        [SerializeField] private Transform reachedPin;

        [Tooltip("How fast the arrow turns to its new direction, degrees per second.")]
        [SerializeField] private float turnSpeed = 360f;

        [Tooltip("Pulse speed when the tool is close.")]
        [SerializeField] private float pulseSpeed = 4f;

        private Quaternion _targetLocalRotation = Quaternion.identity;
        private bool _pulse;
        private float _shownAt;
        private Vector3 _arrowRest;
        private Vector3 _pinRest;

        public void Show(GuidanceCue cue, Vector3 targetWorld)
        {
            var showArrow = cue != GuidanceCue.None && cue != GuidanceCue.Reached;
            if (showArrow && !arrow.gameObject.activeSelf) _shownAt = Time.time;
            arrow.gameObject.SetActive(showArrow);
            reachedRing.SetActive(cue == GuidanceCue.Reached);
            _pulse = cue == GuidanceCue.ToolClose;

            if (cue == GuidanceCue.Reached) reachedRing.transform.position = targetWorld;

            switch (cue)
            {
                case GuidanceCue.Forward: _targetLocalRotation = Quaternion.identity; break;
                case GuidanceCue.Right: _targetLocalRotation = Quaternion.Euler(0f, 90f, 0f); break;
                case GuidanceCue.Left: _targetLocalRotation = Quaternion.Euler(0f, -90f, 0f); break;
                case GuidanceCue.Backward: _targetLocalRotation = Quaternion.Euler(0f, 180f, 0f); break;
                case GuidanceCue.ToolClose:
                    // Close up, point straight at the tool instead of the four coarse directions.
                    var local = arrow.parent.InverseTransformPoint(targetWorld);
                    local.y = 0f;
                    if (local.sqrMagnitude > 0.0001f) _targetLocalRotation = Quaternion.LookRotation(local);
                    break;
            }
        }

        /// <summary>
        /// Points the arrow straight at <paramref name="targetWorld"/> (on the floor plane) instead of
        /// the four coarse directions, for a tool found by its beacon, where the direction is
        /// worked out continuously.
        /// </summary>
        public void ShowPointing(Vector3 targetWorld, bool pulse)
        {
            if (!arrow.gameObject.activeSelf) _shownAt = Time.time;
            arrow.gameObject.SetActive(true);
            reachedRing.SetActive(false);
            _pulse = pulse;
            var local = arrow.parent.InverseTransformPoint(targetWorld);
            local.y = 0f;
            if (local.sqrMagnitude > 0.0001f) _targetLocalRotation = Quaternion.LookRotation(local);
        }

        public void Hide()
        {
            arrow.gameObject.SetActive(false);
            reachedRing.SetActive(false);
        }

        private void Awake()
        {
            _arrowRest = arrow.localPosition;
            Dress(arrow, ArrowMeshes.Arrow(), Lime, runningLight: true);
            Dress(reachedRing.transform, ArrowMeshes.Ring(), Green, runningLight: false);
            if (reachedPin != null)
            {
                _pinRest = reachedPin.localPosition;
                Dress(reachedPin, ArrowMeshes.Arrow(), Green, runningLight: false);
            }
        }

        private void Update()
        {
            if (arrow.gameObject.activeSelf)
            {
                arrow.localRotation = Quaternion.RotateTowards(arrow.localRotation, _targetLocalRotation, turnSpeed * Time.deltaTime);

                // Grows in over a quarter second instead of popping up, then floats gently.
                var appear = Mathf.SmoothStep(0.6f, 1f, (Time.time - _shownAt) / 0.25f);
                var pulse = _pulse ? 1f + 0.12f * Mathf.Sin(Time.time * pulseSpeed) : 1f;
                arrow.localScale = Vector3.one * (appear * pulse);
                arrow.localPosition = _arrowRest + Vector3.up * (0.01f * Mathf.Sin(Time.time * 2.2f));
            }

            if (reachedRing.activeSelf)
            {
                reachedRing.transform.localScale = Vector3.one * (1f + 0.06f * Mathf.Sin(Time.time * 3f));
                if (reachedPin != null)
                {
                    reachedPin.localPosition = _pinRest + Vector3.up * (0.04f * Mathf.Sin(Time.time * 2.5f));

                    // Point down at the tool, with the arrow's face turned towards the camera
                    // (this view hangs off the camera).
                    var eye = transform.parent != null ? transform.parent.position : transform.position;
                    var toCamera = eye - reachedPin.position;
                    toCamera.y = 0f;
                    if (toCamera.sqrMagnitude > 0.0001f) reachedPin.rotation = Quaternion.LookRotation(Vector3.down, toCamera.normalized);
                }
            }
        }

        // Gives an object its generated mesh (unless it already has one) and its colour.
        private static void Dress(Transform target, Mesh mesh, Color colour, bool runningLight)
        {
            var filter = target.GetComponent<MeshFilter>();
            if (filter != null && filter.sharedMesh == null) filter.sharedMesh = mesh;

            var renderer = target.GetComponent<Renderer>();
            if (renderer == null) return;
            var block = new MaterialPropertyBlock();
            block.SetColor(ColorId, colour);
            block.SetFloat(FlowId, runningLight ? 0.35f : 0f);
            renderer.SetPropertyBlock(block);
        }
    }
}
