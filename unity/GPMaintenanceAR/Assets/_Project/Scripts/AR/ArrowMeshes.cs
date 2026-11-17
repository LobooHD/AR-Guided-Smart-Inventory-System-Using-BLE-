using System.Collections.Generic;
using UnityEngine;

namespace GP.AR
{
    /// <summary>
    /// Builds the guidance meshes in code, so there are no model files to import or keep in sync:
    /// a solid arrow with bevelled edges (lying flat, pointing along +Z), a ring that marks the
    /// tool's spot on the floor and a thin beam standing on it. Sizes are in metres.
    /// </summary>
    public static class ArrowMeshes
    {
        // Arrow outline seen from above (x right, z forward), anticlockwise from the tail.
        private static readonly Vector2[] Outline =
        {
            new Vector2(-0.035f, -0.13f), new Vector2(0.035f, -0.13f), // tail
            new Vector2(0.035f, 0.02f), new Vector2(0.085f, 0.02f),    // right side of the shaft, right barb
            new Vector2(0f, 0.13f),                                    // tip
            new Vector2(-0.085f, 0.02f), new Vector2(-0.035f, 0.02f),  // left barb, left side of the shaft
        };

        // Top and bottom faces as triangles over the outline: the shaft, then the head.
        private static readonly int[] CapTriangles = { 0, 1, 2, 0, 2, 6, 5, 3, 4 };

        private const float HalfThickness = 0.0175f;
        private const float Bevel = 0.007f;

        private const float RingTube = 0.02f;
        private const float RingStepMetres = 0.1f;

        private const float BeamRadius = 0.022f;
        private const int BeamSides = 6;

        private static readonly Dictionary<int, Mesh> Rings = new Dictionary<int, Mesh>();
        private static Mesh _arrow;
        private static Mesh _beam;

        public static Mesh Arrow() => _arrow != null ? _arrow : _arrow = BuildArrow();

        /// <summary>
        /// A ring lying on the floor around the origin, of this radius to the nearest step. Each
        /// size is built once and kept: the pin's circle only takes a few dozen sizes.
        /// </summary>
        public static Mesh Ring(float radius)
        {
            var step = Mathf.Max(1, Mathf.RoundToInt(radius / RingStepMetres));
            if (!Rings.TryGetValue(step, out var ring) || ring == null) Rings[step] = ring = BuildRing(step * RingStepMetres);
            return ring;
        }

        /// <summary>A thin six-sided post standing on the origin, one metre tall; scale Y for its height.</summary>
        public static Mesh Beam() => _beam != null ? _beam : _beam = BuildBeam();

        private static Mesh BuildBeam()
        {
            var faces = new FlatFaces();
            for (var i = 0; i < BeamSides; i++)
            {
                var a = i / (float)BeamSides * Mathf.PI * 2f;
                var b = (i + 1) / (float)BeamSides * Mathf.PI * 2f;
                var from = new Vector3(Mathf.Cos(a), 0f, Mathf.Sin(a)) * BeamRadius;
                var to = new Vector3(Mathf.Cos(b), 0f, Mathf.Sin(b)) * BeamRadius;
                faces.Add(from + to, from, to, to + Vector3.up, from + Vector3.up);
            }
            return faces.ToMesh("Guidance Beam");
        }

        private static Mesh BuildArrow()
        {
            var count = Outline.Length;

            // The top and bottom faces are the outline pulled in by the bevel width. Moving each
            // corner along its mitre keeps every inset edge parallel to its outer edge.
            var inset = new Vector2[count];
            for (var i = 0; i < count; i++)
            {
                var prev = Outline[(i + count - 1) % count];
                var cur = Outline[i];
                var next = Outline[(i + 1) % count];
                var n1 = Inward(cur - prev);
                var n2 = Inward(next - cur);
                inset[i] = cur + (n1 + n2) / (1f + Vector2.Dot(n1, n2)) * Bevel;
            }

            const float h = HalfThickness;
            var faces = new FlatFaces();
            for (var i = 0; i < count; i++)
            {
                var j = (i + 1) % count;
                var side = -Inward(Outline[j] - Outline[i]);
                var outward = new Vector3(side.x, 0f, side.y);

                Vector3 topI = At(inset[i], h), topJ = At(inset[j], h);
                Vector3 upperI = At(Outline[i], h - Bevel), upperJ = At(Outline[j], h - Bevel);
                Vector3 lowerI = At(Outline[i], -h + Bevel), lowerJ = At(Outline[j], -h + Bevel);
                Vector3 bottomI = At(inset[i], -h), bottomJ = At(inset[j], -h);

                faces.Add(outward + Vector3.up, topI, topJ, upperJ, upperI);
                faces.Add(outward, upperI, upperJ, lowerJ, lowerI);
                faces.Add(outward + Vector3.down, lowerI, lowerJ, bottomJ, bottomI);
            }

            for (var t = 0; t < CapTriangles.Length; t += 3)
            {
                int a = CapTriangles[t], b = CapTriangles[t + 1], c = CapTriangles[t + 2];
                faces.Add(Vector3.up, At(inset[a], h), At(inset[b], h), At(inset[c], h));
                faces.Add(Vector3.down, At(inset[a], -h), At(inset[b], -h), At(inset[c], -h));
            }

            return faces.ToMesh("Guidance Arrow");
        }

        /// <summary>A smooth ring lying flat, centred on the origin.</summary>
        private static Mesh BuildRing(float radius)
        {
            const int around = 96;
            const int tube = 12;
            var vertices = new List<Vector3>();
            var normals = new List<Vector3>();
            var triangles = new List<int>();

            for (var i = 0; i <= around; i++)
            {
                var u = i / (float)around * Mathf.PI * 2f;
                var radial = new Vector3(Mathf.Cos(u), 0f, Mathf.Sin(u));
                for (var j = 0; j <= tube; j++)
                {
                    var v = j / (float)tube * Mathf.PI * 2f;
                    var normal = radial * Mathf.Cos(v) + Vector3.up * Mathf.Sin(v);
                    vertices.Add(radial * radius + normal * RingTube);
                    normals.Add(normal);
                }
            }

            for (var i = 0; i < around; i++)
            {
                for (var j = 0; j < tube; j++)
                {
                    var a = i * (tube + 1) + j;
                    var b = (i + 1) * (tube + 1) + j;
                    AddFacing(triangles, vertices, normals[a], a, b, b + 1);
                    AddFacing(triangles, vertices, normals[a], a, b + 1, a + 1);
                }
            }

            var mesh = new Mesh { name = "Guidance Ring" };
            mesh.SetVertices(vertices);
            mesh.SetNormals(normals);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateBounds();
            return mesh;
        }

        // For an anticlockwise outline, the inside is on the left of each edge.
        private static Vector2 Inward(Vector2 edge) => new Vector2(-edge.y, edge.x).normalized;

        private static Vector3 At(Vector2 p, float y) => new Vector3(p.x, y, p.y);

        // Unity draws the side where the corners run clockwise, so pick the order that faces 'outward'.
        private static void AddFacing(List<int> triangles, List<Vector3> vertices, Vector3 outward, int a, int b, int c)
        {
            var normal = Vector3.Cross(vertices[b] - vertices[a], vertices[c] - vertices[a]);
            if (Vector3.Dot(normal, outward) < 0f) (b, c) = (c, b);
            triangles.Add(a);
            triangles.Add(b);
            triangles.Add(c);
        }

        /// <summary>
        /// Collects flat faces. Each face gets its own corners and one normal, so the bevels catch
        /// the light as crisp bands instead of being smoothed away.
        /// </summary>
        private sealed class FlatFaces
        {
            private readonly List<Vector3> _vertices = new List<Vector3>();
            private readonly List<Vector3> _normals = new List<Vector3>();
            private readonly List<int> _triangles = new List<int>();

            /// <param name="outward">Roughly which way the face looks; fixes the winding.</param>
            /// <param name="corners">A flat, convex polygon (triangle or quad), in order around its edge.</param>
            public void Add(Vector3 outward, params Vector3[] corners)
            {
                var normal = Vector3.Cross(corners[1] - corners[0], corners[2] - corners[0]).normalized;
                var flip = Vector3.Dot(normal, outward) < 0f;
                if (flip) normal = -normal;

                var start = _vertices.Count;
                foreach (var corner in corners)
                {
                    _vertices.Add(corner);
                    _normals.Add(normal);
                }
                for (var k = 1; k < corners.Length - 1; k++)
                {
                    _triangles.Add(start);
                    _triangles.Add(start + (flip ? k + 1 : k));
                    _triangles.Add(start + (flip ? k : k + 1));
                }
            }

            public Mesh ToMesh(string name)
            {
                var mesh = new Mesh { name = name };
                mesh.SetVertices(_vertices);
                mesh.SetNormals(_normals);
                mesh.SetTriangles(_triangles, 0);
                mesh.RecalculateBounds();
                return mesh;
            }
        }
    }
}
