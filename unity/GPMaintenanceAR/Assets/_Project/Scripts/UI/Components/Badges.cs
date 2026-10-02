using GP.Core.Domain;
using UnityEngine.UIElements;

namespace GP.UI.Components
{
    /// <summary>Status and condition pills. Text plus colour, so colour-blind users still get it.</summary>
    public static class Badges
    {
        public static void SetStatus(Label label, EquipmentStatus status)
        {
            var issued = status == EquipmentStatus.Issued;
            label.text = issued ? "In use" : "Available";
            label.EnableInClassList("gp-badge--issued", issued);
            label.EnableInClassList("gp-badge--available", !issued);
        }

        public static void SetCondition(Label label, EquipmentCondition condition)
        {
            var damaged = condition == EquipmentCondition.Damaged;
            label.text = damaged ? "Damaged" : "Good";
            label.EnableInClassList("gp-badge--damaged", damaged);
            label.EnableInClassList("gp-badge--good", !damaged);
        }
    }
}
