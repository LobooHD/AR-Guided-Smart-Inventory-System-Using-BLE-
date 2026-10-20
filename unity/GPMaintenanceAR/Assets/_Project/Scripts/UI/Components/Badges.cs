using GP.Core.Domain;
using UnityEngine.UIElements;

namespace GP.UI.Components
{
    /// <summary>Status and condition labels: coloured text, so the word and the colour both carry it.</summary>
    public static class Badges
    {
        /// <summary>Hides a badge while there is nothing to show (an empty pill would still be drawn).</summary>
        public static void Clear(Label label)
        {
            label.text = string.Empty;
            label.style.display = DisplayStyle.None;
        }

        /// <summary>
        /// Where the tool is, next to a separate condition badge: In use, Available, or In storage
        /// for a damaged tool on the shelf (it is there but can't be borrowed, so not "Available").
        /// </summary>
        public static void SetStatus(Label label, Equipment item)
        {
            var issued = EquipmentTabs.IsInUse(item);
            var available = EquipmentTabs.IsAvailable(item);
            label.text = issued ? "In use" : available ? "Available" : "In storage";
            label.EnableInClassList("gp-badge--issued", issued);
            label.EnableInClassList("gp-badge--available", available);
            label.style.display = DisplayStyle.Flex;
        }

        /// <summary>
        /// The one badge that best says where a tool is, by the same rules as the status tabs:
        /// In use, Available (in storage and working), or Damaged (on the shelf, can't be borrowed).
        /// </summary>
        public static void SetPrimary(Label label, Equipment item)
        {
            var inUse = EquipmentTabs.IsInUse(item);
            var available = EquipmentTabs.IsAvailable(item);
            label.text = inUse ? "In use" : available ? "Available" : "Damaged";
            label.EnableInClassList("gp-badge--issued", inUse);
            label.EnableInClassList("gp-badge--available", available);
            label.EnableInClassList("gp-badge--damaged", !inUse && !available);
            label.style.display = DisplayStyle.Flex;
        }

        public enum Tone { Muted, Good, Warning, Bad }

        /// <summary>Any short status in one of the status colours (the Tracking picker's beacon signal).</summary>
        public static void SetText(Label label, string text, Tone tone)
        {
            label.text = text;
            label.EnableInClassList("gp-badge--available", tone == Tone.Good);
            label.EnableInClassList("gp-badge--issued", tone == Tone.Warning);
            label.EnableInClassList("gp-badge--damaged", tone == Tone.Bad);
            label.EnableInClassList("gp-badge--good", false);
            label.style.display = DisplayStyle.Flex;
        }

        public static void SetCondition(Label label, EquipmentCondition condition)
        {
            var damaged = condition == EquipmentCondition.Damaged;
            label.text = damaged ? "Damaged" : "Good";
            label.EnableInClassList("gp-badge--damaged", damaged);
            label.EnableInClassList("gp-badge--good", !damaged);
            label.style.display = DisplayStyle.Flex;
        }
    }
}
