using GP.Core.Domain;
using UnityEngine.UIElements;

namespace GP.UI.Components
{
    /// <summary>
    /// Status labels: coloured text, so the word and the colour both carry it. One set of words
    /// everywhere on the phone (lists, a tool's page, the finder, the filter chips): In use,
    /// Available, Damaged.
    /// </summary>
    public static class Badges
    {
        /// <summary>Hides a badge while there is nothing to show (an empty pill would still be drawn).</summary>
        public static void Clear(Label label)
        {
            label.text = string.Empty;
            label.style.display = DisplayStyle.None;
        }

        /// <summary>
        /// The one badge that best says where a tool is, by the same rules as the status tabs:
        /// In use, Available (in storage and working), or Damaged (on the shelf, can't be borrowed).
        /// </summary>
        public static void SetPrimary(Label label, Equipment item)
        {
            var inUse = EquipmentTabs.IsInUse(item);
            var available = EquipmentTabs.IsAvailable(item);
            label.text = EquipmentTabs.Label(inUse ? StatusTab.Active : available ? StatusTab.Idle : StatusTab.Maintenance);
            label.EnableInClassList("gp-badge--issued", inUse);
            label.EnableInClassList("gp-badge--available", available);
            label.EnableInClassList("gp-badge--damaged", !inUse && !available);
            label.style.display = DisplayStyle.Flex;
        }

        /// <summary>
        /// A second badge, only for a tool that is damaged while someone has it. In every other
        /// case the first badge already says it all, and "Good" next to "Available" was only noise.
        /// </summary>
        public static void SetDamagedWhileOut(Label label, Equipment item)
        {
            if (!item.IsIssued || !EquipmentTabs.IsDamaged(item))
            {
                Clear(label);
                return;
            }
            label.text = EquipmentTabs.Label(StatusTab.Maintenance);
            label.EnableInClassList("gp-badge--damaged", true);
            label.style.display = DisplayStyle.Flex;
        }

        public enum Tone { Muted, Good, Warning, Bad }

        /// <summary>Any short status in one of the status colours (how near a tool is, in the Find list).</summary>
        public static void SetText(Label label, string text, Tone tone)
        {
            label.text = text;
            label.EnableInClassList("gp-badge--available", tone == Tone.Good);
            label.EnableInClassList("gp-badge--issued", tone == Tone.Warning);
            label.EnableInClassList("gp-badge--damaged", tone == Tone.Bad);
            label.style.display = DisplayStyle.Flex;
        }
    }
}
