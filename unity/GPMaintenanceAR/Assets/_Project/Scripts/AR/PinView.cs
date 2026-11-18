using GP.Core.Ar;
using UnityEngine;

namespace GP.AR
{
    /// <summary>
    /// The pin over the spot where the receivers place the tool: a beam standing on the spot, a
    /// ring on the floor as wide as the pin's own doubt, and a small arrow hovering over it,
    /// pointing down. The beam is the main cue from across the room: it shows where the circle
    /// is whatever the floor's height is taken to be, which the ring does not. Within a metre of
    /// a pin the receivers placed, where the arrow stops, the small arrow goes and the beam
    /// fades: the middle is only the best guess, and in the room test of 18 November it held
    /// the user 1.8 m from the tool. Drawn by the controller every frame; has no Update of its own.
    /// </summary>
    public sealed class PinView : MonoBehaviour
    {
        private static readonly int ColorId = Shader.PropertyToID("_Color");
        private static readonly int FlowId = Shader.PropertyToID("_FlowStrength");
        private static readonly int OpacityId = Shader.PropertyToID("_Opacity");

        // The theme's accent and success colours (Theme.uss).
        public static readonly Color Lime = new Color(0.839f, 0.953f, 0.416f);
        public static readonly Color Green = new Color(0.455f, 0.863f, 0.584f);

        // The pin glides when the line-up moves it, so a better answer reads as "the estimate
        // moved", not as a second pin; past a few metres it is a new answer and jumps.
        private const float GlideMetresPerSecond = 1.5f;
        private const float JumpBeyondMetres = 4f;
        // Tools mostly sit about this high (the locating service's own default for a room).
        private const float ToolHeightMetres = 1f;
        // The beam ends under the hovering arrow. Running through it, the two took turns hiding
        // each other as the camera bobbed (both are see-through and sorted by distance).
        private const float BeamMetres = ToolHeightMetres + 0.2f;

        [SerializeField] private Transform ring;
        [SerializeField] private Transform beam;
        [SerializeField] private Transform marker;

        private MaterialPropertyBlock _block;
        private MeshFilter _ringFilter;
        private float _radius;
        private bool _dressed, _green, _faint;

        /// <summary>Where the pin stands on the floor right now, in the AR session's space.</summary>
        public Vector3 Position => transform.position;

        public void Show(ArFinderState state, float floorHeight, Vector3 eye)
        {
            if (!state.HasPin)
            {
                Hide();
                return;
            }
            Dress();
            var goal = new Vector3((float)state.Pin.X, floorHeight, (float)state.Pin.Z);
            var radius = (float)state.PinRadiusMetres;
            if (!gameObject.activeSelf || Vector3.Distance(transform.position, goal) > JumpBeyondMetres)
            {
                gameObject.SetActive(true);
                transform.position = goal;
                _radius = radius;
            }
            else
            {
                transform.position = Vector3.MoveTowards(transform.position, goal, GlideMetresPerSecond * Time.deltaTime);
                _radius = Mathf.MoveTowards(_radius, radius, Time.deltaTime);
            }

            // A ring of its own for each size (in steps): scaling one ring up would fatten its line
            // into a band half a step wide.
            var ringMesh = ArrowMeshes.Ring(_radius);
            if (_ringFilter.sharedMesh != ringMesh) _ringFilter.sharedMesh = ringMesh;
            beam.localScale = new Vector3(1f, BeamMetres, 1f);
            // A spot the phone touched is exact, from however near.
            var faint = state.InCircle && !state.ArrowLeads && state.Status != ArFinderStatus.Found && state.PinRadiusMetres > ToolPin.SmallestRadiusMetres;
            if (marker.gameObject.activeSelf == faint) marker.gameObject.SetActive(!faint);

            // The small arrow hovers over the spot at about the tool's height, pointing down at it,
            // its face turned to the camera.
            marker.localPosition = Vector3.up * (ToolHeightMetres + 0.45f + 0.04f * Mathf.Sin(Time.time * 2.5f));
            var toEye = eye - marker.position;
            toEye.y = 0f;
            if (toEye.sqrMagnitude > 0.0001f) marker.rotation = Quaternion.LookRotation(Vector3.down, toEye.normalized);

            var green = state.Status == ArFinderStatus.Found;
            if (green != _green || faint != _faint) Paint(green, faint);
        }

        public void Hide()
        {
            if (gameObject.activeSelf) gameObject.SetActive(false);
        }

        // The meshes are built in code (ArrowMeshes), so the scene only holds empty slots.
        private void Dress()
        {
            if (_dressed) return;
            _dressed = true;
            _block = new MaterialPropertyBlock();
            _ringFilter = ring.GetComponent<MeshFilter>();
            beam.GetComponent<MeshFilter>().sharedMesh = ArrowMeshes.Beam();
            marker.GetComponent<MeshFilter>().sharedMesh = ArrowMeshes.Arrow();
            Paint(false, false);
        }

        private void Paint(bool green, bool faint)
        {
            _green = green;
            _faint = faint;
            var colour = green ? Green : Lime;
            Set(ring, colour, 0.92f);
            // See-through, so it marks the spot without hiding what stands there.
            Set(beam, colour, faint ? 0.15f : 0.5f);
            Set(marker, colour, 0.92f);
        }

        private void Set(Transform part, Color colour, float opacity)
        {
            _block.SetColor(ColorId, colour);
            _block.SetFloat(FlowId, 0f);
            _block.SetFloat(OpacityId, opacity);
            part.GetComponent<Renderer>().SetPropertyBlock(_block);
        }
    }
}
