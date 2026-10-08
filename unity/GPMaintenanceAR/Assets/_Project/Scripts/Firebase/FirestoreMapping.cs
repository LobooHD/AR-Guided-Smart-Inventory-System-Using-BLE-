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
                Str(d, "nfcTagId"), Str(d, "locationId"),
                Str(d, "status") == "issued" ? EquipmentStatus.Issued : EquipmentStatus.Available,
                ParseCondition(Str(d, "condition")),
                Str(d, "holderUid"), Str(d, "holderName"),
                Str(d, "lastUserUid"), Str(d, "lastUserName"),
                Time(d, "updatedAt"),
                Str(d, "beaconId"));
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

        public static string ToWire(EquipmentCondition condition) => condition == EquipmentCondition.Damaged ? "damaged" : "good";

        private static EquipmentCondition ParseCondition(string value) =>
            value == "damaged" ? EquipmentCondition.Damaged : EquipmentCondition.Good;

        private static string Str(IDictionary<string, object> d, string key) =>
            d.TryGetValue(key, out var v) ? v as string : null;

        private static DateTime? Time(IDictionary<string, object> d, string key) =>
            d.TryGetValue(key, out var v) && v is Timestamp t ? t.ToDateTime() : (DateTime?)null;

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
