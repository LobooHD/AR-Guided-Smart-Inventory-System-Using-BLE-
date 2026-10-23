using System;
using System.Collections.Generic;
using Firebase.Firestore;
using GP.Core.Domain;

namespace GP.Firebase
{
    /// <summary>Converts Firestore documents to domain objects and back. No Firebase types leak past here.</summary>
    internal static class FirestoreMapping
    {
        public static Equipment ToEquipment(DocumentSnapshot doc)
        {
            var d = doc.ToDictionary();
            return new Equipment(
                doc.Id,
                Str(d, "name"), Str(d, "category"), Str(d, "serialNumber"),
                Str(d, "beaconId"), Str(d, "locationId"),
                Str(d, "status") == "issued" ? EquipmentStatus.Issued : EquipmentStatus.Available,
                ParseCondition(Str(d, "condition")),
                Str(d, "holderUid"), Str(d, "holderName"),
                Str(d, "lastUserUid"), Str(d, "lastUserName"),
                Time(d, "updatedAt"));
        }

        public static UserProfile ToUser(DocumentSnapshot doc)
        {
            var d = doc.ToDictionary();
            var role = Str(d, "role") switch
            {
                "admin" => UserRole.Admin,
                "technician" => UserRole.Technician,
                _ => UserRole.Employee,
            };
            var active = d.TryGetValue("active", out var a) && a is bool b && b;
            return new UserProfile(doc.Id, Str(d, "displayName"), Str(d, "email"), Str(d, "employeeId"), role, active);
        }

        public static ConditionNote ToNote(DocumentSnapshot doc)
        {
            var d = doc.ToDictionary();
            return new ConditionNote(doc.Id, Str(d, "authorName"), ParseCondition(Str(d, "condition")), Str(d, "message"), Time(d, "createdAt"));
        }

        public static StorageLocation ToLocation(DocumentSnapshot doc)
        {
            var d = doc.ToDictionary();
            var pos = d.TryGetValue("position", out var p) ? p as Dictionary<string, object> : null;
            return new StorageLocation(doc.Id, Str(d, "name"), Str(d, "zone"), Num(pos, "x"), Num(pos, "y"), Num(pos, "z"));
        }

        public static ToolPosition ToPosition(DocumentSnapshot doc)
        {
            var d = doc.ToDictionary();
            var receivers = d.TryGetValue("receivers", out var r) ? r switch { long l => (int)l, double dbl => (int)dbl, _ => 0 } : 0;
            return new ToolPosition(doc.Id, Str(d, "room"), Num(d, "x"), Num(d, "z"), Num(d, "confidence"), receivers, Time(d, "at"));
        }

        /// <summary>Null when the plan has no usable box, like the dashboard: a half-written room must not draw.</summary>
        public static RoomPlan ToRoomPlan(DocumentSnapshot doc)
        {
            var d = doc.ToDictionary();
            var b = d.TryGetValue("bounds", out var raw) ? raw as Dictionary<string, object> : null;
            if (b == null || !Has(b, "minX") || !Has(b, "maxX") || !Has(b, "minZ") || !Has(b, "maxZ")) return null;
            float minX = Num(b, "minX"), maxX = Num(b, "maxX"), minZ = Num(b, "minZ"), maxZ = Num(b, "maxZ");
            if (minX >= maxX || minZ >= maxZ) return null;

            var receivers = new List<RoomReceiver>();
            if (d.TryGetValue("receivers", out var list) && list is IEnumerable<object> items)
            {
                foreach (var item in items)
                {
                    if (item is Dictionary<string, object> receiver)
                        receivers.Add(new RoomReceiver(Str(receiver, "id") ?? "?", Num(receiver, "x"), Num(receiver, "z")));
                }
            }
            MarkerPlacement? marker = null;
            if (d.TryGetValue("marker", out var m) && m is Dictionary<string, object> mk && Has(mk, "x") && Has(mk, "z"))
                marker = new MarkerPlacement(Num(mk, "x"), Num(mk, "z"), Num(mk, "heading"));
            return new RoomPlan(doc.Id, Str(d, "name"), minX, maxX, minZ, maxZ, receivers, marker);
        }

        public static string ToWire(EquipmentCondition condition) => condition == EquipmentCondition.Damaged ? "damaged" : "good";

        private static EquipmentCondition ParseCondition(string value) =>
            value == "damaged" ? EquipmentCondition.Damaged : EquipmentCondition.Good;

        private static string Str(IDictionary<string, object> d, string key) =>
            d.TryGetValue(key, out var v) ? v as string : null;

        private static DateTime? Time(IDictionary<string, object> d, string key) =>
            d.TryGetValue(key, out var v) && v is Timestamp t ? t.ToDateTime() : (DateTime?)null;

        private static bool Has(IDictionary<string, object> d, string key) =>
            d.TryGetValue(key, out var v) && (v is double || v is long);

        private static float Num(IDictionary<string, object> d, string key)
        {
            if (d == null || !d.TryGetValue(key, out var v)) return 0f;
            return v switch
            {
                double dbl => (float)dbl,
                long lng => lng,
                _ => 0f,
            };
        }
    }
}
