using GP.Core.Navigation;
using UnityEngine;

namespace GP.AR
{
    /// <summary>
    /// The 3D arrow floating in front of the camera, plus the ring that marks the tool.
    /// The arrow mesh must point along its local +Z.
    /// </summary>
    public sealed class GuidanceArrowView : MonoBehaviour
    {
        [SerializeField] private Transform arrow;
        [SerializeField] private GameObject reachedRing;

        [Tooltip("How fast the arrow turns to its new direction, degrees per second.")]
        [SerializeField] private float turnSpeed = 360f;

        [Tooltip("Pulse speed when the tool is close.")]
        [SerializeField] private float pulseSpeed = 4f;

        private Quaternion _targetLocalRotation = Quaternion.identity;
        private bool _pulse;

        public void Show(GuidanceCue cue, Vector3 targetWorld)
        {
            var showArrow = cue != GuidanceCue.None && cue != GuidanceCue.Reached;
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

        public void Hide()
        {
            arrow.gameObject.SetActive(false);
            reachedRing.SetActive(false);
        }

        private void Update()
        {
            if (!arrow.gameObject.activeSelf) return;

            arrow.localRotation = Quaternion.RotateTowards(arrow.localRotation, _targetLocalRotation, turnSpeed * Time.deltaTime);
            var scale = _pulse ? 1f + 0.15f * Mathf.Sin(Time.time * pulseSpeed) : 1f;
            arrow.localScale = Vector3.one * scale;
        }
    }
}
