#if UNITY_EDITOR
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.XR.ARSubsystems;

namespace GP.AR
{
    /// <summary>
    /// Editor-only test mode for the Tracking screen, for when there is no phone. With no AR running
    /// (no ARCore, no XR Simulation) it acts as if the storage marker was seen on the floor in front
    /// of you, draws a simple room (floor grid, the marker, the tool's spot) and lets you walk to
    /// the tool with the keyboard and mouse, so the arrow and the cues can be checked.
    /// Compiled only in the Editor: it is never part of a phone build.
    /// </summary>
    internal sealed class EditorGuidanceSimulator : MonoBehaviour
    {
        private const float EyeHeight = 1.5f;
        private const float WalkSpeed = 1.4f;
        private const float RunSpeed = 3f;
        private const float TurnSpeed = 90f;
        private const float LookSpeed = 2.5f;

        // You start 1.5 m behind the marker, looking at it, like standing at the storage door.
        private static readonly Vector3 StartPosition = new Vector3(0f, EyeHeight, -1.5f);

        private const string Help =
            "Editor test mode   W/S walk   A/D step   ←/→ turn   hold right mouse to look   Shift faster   R restart";

        private Transform _rig;
        private Transform _camera;
        private Transform _room;
        private Transform _toolSpot;
        private float _yaw;
        private float _pitch;
        private GUIStyle _helpStyle;

        /// <summary>Starts test mode when no real AR is available; otherwise does nothing.</summary>
        public static void BeginIfNoAr(MarkerOrigin markerOrigin, Camera arCamera, Vector3 targetMarkerSpace)
        {
            // A phone, or Unity's XR Simulation, creates an AR session subsystem. Without one,
            // nothing would ever see the marker.
            var sessions = new List<XRSessionSubsystem>();
            SubsystemManager.GetSubsystems(sessions);
            if (sessions.Count > 0) return;

            var simulator = markerOrigin.GetComponent<EditorGuidanceSimulator>();
            if (simulator == null) simulator = markerOrigin.gameObject.AddComponent<EditorGuidanceSimulator>();
            simulator.Begin(markerOrigin, arCamera.transform, targetMarkerSpace);
        }

        private void Begin(MarkerOrigin markerOrigin, Transform arCamera, Vector3 targetMarkerSpace)
        {
            // The XR Origin is moved rather than the camera, so the camera's own tracking
            // component can't undo the movement.
            _rig = markerOrigin.transform;
            _camera = arCamera;
            if (_room == null) BuildRoom(_rig.parent);

            // The marker lies flat at the world origin, so marker space and world space match.
            _toolSpot.localPosition = new Vector3(targetMarkerSpace.x, 0f, targetMarkerSpace.z);
            Restart();
            markerOrigin.SetOriginForEditorTest(new Pose(Vector3.zero, Quaternion.identity));
        }

        private void Restart()
        {
            _yaw = 0f;
            _pitch = 0f;
            MoveCameraTo(StartPosition);
        }

        private void Update()
        {
            if (_rig == null) return;
            if (Input.GetKeyDown(KeyCode.R))
            {
                Restart();
                return;
            }

            _yaw += Axis(KeyCode.RightArrow, KeyCode.RightArrow, KeyCode.LeftArrow, KeyCode.LeftArrow) * TurnSpeed * Time.deltaTime;
            if (Input.GetMouseButton(1))
            {
                _yaw += Input.GetAxis("Mouse X") * LookSpeed;
                _pitch = Mathf.Clamp(_pitch - Input.GetAxis("Mouse Y") * LookSpeed, -80f, 80f);
            }

            var heading = Quaternion.Euler(0f, _yaw, 0f);
            var walk = heading * new Vector3(
                Axis(KeyCode.D, KeyCode.D, KeyCode.A, KeyCode.A),
                0f,
                Axis(KeyCode.W, KeyCode.UpArrow, KeyCode.S, KeyCode.DownArrow));
            var speed = Input.GetKey(KeyCode.LeftShift) || Input.GetKey(KeyCode.RightShift) ? RunSpeed : WalkSpeed;

            var position = _camera.position + Vector3.ClampMagnitude(walk, 1f) * (speed * Time.deltaTime);
            position.y = EyeHeight;
            MoveCameraTo(position);
        }

        // Turns the rig to the current yaw and pitch, then shifts it so the camera ends up at 'position'.
        private void MoveCameraTo(Vector3 position)
        {
            _rig.rotation = Quaternion.Euler(_pitch, _yaw, 0f);
            _rig.position += position - _camera.position;
        }

        private static float Axis(KeyCode plus, KeyCode plusAlt, KeyCode minus, KeyCode minusAlt) =>
            (Input.GetKey(plus) || Input.GetKey(plusAlt) ? 1f : 0f) - (Input.GetKey(minus) || Input.GetKey(minusAlt) ? 1f : 0f);

        private void OnGUI()
        {
            _helpStyle ??= new GUIStyle(GUI.skin.box) { fontSize = 14, wordWrap = true, alignment = TextAnchor.MiddleCenter };
            var width = Mathf.Min(Screen.width - 20f, 720f);
            GUI.Box(new Rect((Screen.width - width) / 2f, Screen.height * 0.36f, width, 44f), Help, _helpStyle);
        }

        // ---------- the pretend room ----------

        private void BuildRoom(Transform parent)
        {
            // Lives under the AR root, so it disappears with the AR camera when tracking stops.
            _room = new GameObject("Editor test room (Editor only)").transform;
            _room.SetParent(parent, false);

            var lineShader = Shader.Find("Unlit/Color");
            var gridColour = new Color(0.07f, 0.2f, 0.23f);
            Lines("Floor grid", _room, Grid(-8, 8, -4, 12), lineShader, gridColour);

            // The printed marker: nested squares, like a real fiducial.
            Square("Marker", _room, 0.30f, 0.002f, lineShader, new Color(0.9f, 0.9f, 0.9f));
            Square("Marker inner", _room, 0.20f, 0.003f, lineShader, Color.black);
            Square("Marker centre", _room, 0.08f, 0.004f, lineShader, new Color(0.9f, 0.9f, 0.9f));

            // The tool's storage spot: an outline on the floor with a box standing on it.
            _toolSpot = new GameObject("Tool spot").transform;
            _toolSpot.SetParent(_room, false);
            Lines("Spot outline", _toolSpot, Outline(0.5f), lineShader, new Color(1f, 0.843f, 0.251f));

            var box = GameObject.CreatePrimitive(PrimitiveType.Cube);
            box.name = "Tool";
            Destroy(box.GetComponent<Collider>());
            box.transform.SetParent(_toolSpot, false);
            box.transform.localPosition = new Vector3(0f, 0.1f, 0f);
            box.transform.localScale = Vector3.one * 0.2f;
            var boxMaterial = new Material(Shader.Find("GP/Guidance") ?? lineShader);
            boxMaterial.SetColor("_Color", new Color(1f, 0.843f, 0.251f));
            boxMaterial.SetFloat("_Opacity", 1f);
            boxMaterial.SetFloat("_FlowStrength", 0f);
            box.GetComponent<Renderer>().sharedMaterial = boxMaterial;
        }

        private static void Lines(string name, Transform parent, List<Vector3> points, Shader shader, Color colour)
        {
            var mesh = new Mesh { name = name };
            mesh.SetVertices(points);
            var indices = new int[points.Count];
            for (var i = 0; i < indices.Length; i++) indices[i] = i;
            mesh.SetIndices(indices, MeshTopology.Lines, 0);

            var go = new GameObject(name, typeof(MeshFilter), typeof(MeshRenderer));
            go.transform.SetParent(parent, false);
            go.GetComponent<MeshFilter>().sharedMesh = mesh;
            go.GetComponent<MeshRenderer>().sharedMaterial = new Material(shader) { color = colour };
        }

        private static void Square(string name, Transform parent, float size, float height, Shader shader, Color colour)
        {
            var quad = GameObject.CreatePrimitive(PrimitiveType.Quad);
            quad.name = name;
            Destroy(quad.GetComponent<Collider>());
            quad.transform.SetParent(parent, false);
            quad.transform.localPosition = new Vector3(0f, height, 0f);
            quad.transform.localRotation = Quaternion.Euler(90f, 0f, 0f); // face up
            quad.transform.localScale = Vector3.one * size;
            quad.GetComponent<Renderer>().sharedMaterial = new Material(shader) { color = colour };
        }

        private static List<Vector3> Grid(int minX, int maxX, int minZ, int maxZ)
        {
            var points = new List<Vector3>();
            for (var x = minX; x <= maxX; x++)
            {
                points.Add(new Vector3(x, 0f, minZ));
                points.Add(new Vector3(x, 0f, maxZ));
            }
            for (var z = minZ; z <= maxZ; z++)
            {
                points.Add(new Vector3(minX, 0f, z));
                points.Add(new Vector3(maxX, 0f, z));
            }
            return points;
        }

        private static List<Vector3> Outline(float size)
        {
            var h = size / 2f;
            var corners = new[] { new Vector3(-h, 0.002f, -h), new Vector3(h, 0.002f, -h), new Vector3(h, 0.002f, h), new Vector3(-h, 0.002f, h) };
            var points = new List<Vector3>();
            for (var i = 0; i < corners.Length; i++)
            {
                points.Add(corners[i]);
                points.Add(corners[(i + 1) % corners.Length]);
            }
            return points;
        }
    }
}
#endif
