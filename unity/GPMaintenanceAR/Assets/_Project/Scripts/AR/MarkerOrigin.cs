using System;
using UnityEngine;
using UnityEngine.XR.ARFoundation;
using UnityEngine.XR.ARSubsystems;

namespace GP.AR
{
    /// <summary>
    /// Every AR session starts with its own random coordinate system, so stored tool positions
    /// mean nothing until we know where the storage area is. A printed marker, laid flat at the
    /// storage entrance, gives us that anchor: once the camera sees it, marker space and the
    /// real room line up, and locations from Firestore can be placed in the world.
    /// </summary>
    public sealed class MarkerOrigin : MonoBehaviour
    {
        [SerializeField] private ARTrackedImageManager imageManager;

        [Tooltip("Name of the marker in the Reference Image Library.")]
        [SerializeField] private string markerName = "gp-storage-marker";

        public bool HasOrigin { get; private set; }
        public Pose Origin { get; private set; } = Pose.identity;

        public event Action<bool> OriginChanged;

        /// <summary>Converts a point in marker space (metres) to a world position.</summary>
        public Vector3 ToWorld(Vector3 markerSpacePoint) => Origin.position + Origin.rotation * markerSpacePoint;

        private void OnEnable() => imageManager.trackablesChanged.AddListener(OnImagesChanged);

        private void OnDisable()
        {
            imageManager.trackablesChanged.RemoveListener(OnImagesChanged);
            // A new AR session gets a new coordinate system, so the old anchor is worthless.
            ResetOrigin();
        }

        private void OnImagesChanged(ARTrackablesChangedEventArgs<ARTrackedImage> changes)
        {
            foreach (var image in changes.added) Consider(image);
            foreach (var image in changes.updated) Consider(image);
        }

        private void Consider(ARTrackedImage image)
        {
            if (image.referenceImage.name != markerName) return;
            if (image.trackingState != TrackingState.Tracking) return;

            // Keep only the marker's heading. A slightly tilted print should not tilt the whole map.
            var yaw = image.transform.rotation.eulerAngles.y;
            Origin = new Pose(image.transform.position, Quaternion.Euler(0f, yaw, 0f));

            if (HasOrigin) return;
            HasOrigin = true;
            OriginChanged?.Invoke(true);
        }

#if UNITY_EDITOR
        /// <summary>Editor test mode only (EditorGuidanceSimulator): act as if the marker was seen here.</summary>
        internal void SetOriginForEditorTest(Pose pose)
        {
            Origin = pose;
            if (HasOrigin) return;
            HasOrigin = true;
            OriginChanged?.Invoke(true);
        }
#endif

        /// <summary>
        /// The marker's job done by the person: they stand where the marker would lie, facing the
        /// way its top would point, and tap. The phone is in a hand about this far above the floor,
        /// so the anchor goes down to the floor under it. A marker seen later takes over, as it is
        /// the better of the two.
        /// </summary>
        public void SetOriginFromCamera(Transform camera, float phoneHeightMetres)
        {
            var yaw = camera.rotation.eulerAngles.y;
            Origin = new Pose(camera.position - Vector3.up * phoneHeightMetres, Quaternion.Euler(0f, yaw, 0f));
            if (HasOrigin) return;
            HasOrigin = true;
            OriginChanged?.Invoke(true);
        }

        /// <summary>Forget the anchor, for example when the AR session restarts.</summary>
        public void ResetOrigin()
        {
            if (!HasOrigin) return;
            HasOrigin = false;
            Origin = Pose.identity;
            OriginChanged?.Invoke(false);
        }
    }
}
